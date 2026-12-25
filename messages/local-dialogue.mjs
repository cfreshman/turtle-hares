import {join} from 'node:path'
import {lstat,readFile,writeFile,rename} from 'node:fs/promises'
import {hash,random,decode,encode} from './public/keys.mjs'

const bytes=text=>new TextEncoder().encode(text)
// Twelve retained turns may contain multibyte text and encrypted base64 overhead.
// Keep the same limit for reading and writing the encrypted envelope.
const maxDialogueBytes=1024*1024
export function modelMenu(mode,details,cloud=[]){
 const available=new Map()
 for(const m of mode==='codex'?cloud:[]){
   if(/^[a-z0-9][\w.-]{1,79}$/i.test(m.model))available.set('codex/'+m.model,{provider:'codex',model:m.model,efforts:m.efforts||[]})
 }
 for(const m of details.local||[]){
   if(!['ollama','llama','mlx'].includes(m.runtime))continue
   const provider=m.runtime==='llama'?'llama.cpp':m.runtime
   available.set(provider+'/'+m.model,{provider,model:m.model,...(provider==='mlx'&&m.model==='loyal-puli-30b'?{label:'Puli 30B'}:{})})
 }
 return [...available.values()]
}
export function chooseTarget(menu,target){
 if(!target||!Array.isArray(menu))throw Error('The selected receiver does not advertise a direct model route.')
 const item=menu.find(m=>m.provider===target.provider&&m.model===target.model)
 if(!item)throw Error('That model is not available on this computer. Refresh the model catalog.')
 if(target.effort&&!item.efforts?.includes(target.effort))throw Error('This model does not support the selected effort.')
 return {provider:item.provider,model:item.model,...(item.provider==='codex'?{effort:target.effort||(item.efforts?.includes('xhigh')?'xhigh':undefined)}:{})}
}

// One small encrypted conversation per local model and worker binding. Only
// the selected model's own exchanges are included in subsequent requests.
export async function localDialogue(folder,connection,link,target,turn,invoke){
 const namespace=await hash(JSON.stringify([connection.id,link,target.provider,target.model]))
 const path=join(folder,'local-'+namespace+'.json')
 const material=await crypto.subtle.importKey('raw',decode(connection.token),'HKDF',false,['deriveKey'])
 const key=await crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:bytes('turtle-hares/local-dialogue/v1'),info:bytes(namespace)},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])
 const opts=iv=>({name:'AES-GCM',iv:decode(iv),additionalData:bytes(namespace)})
 const exists=await lstat(path).catch(e=>{if(e.code==='ENOENT')return null;throw e})
 let previous=[]
 if(exists){
   if(!exists.isFile()||exists.isSymbolicLink()||exists.size>maxDialogueBytes)throw Error('Check the local conversation file.')
   const packet=JSON.parse(await readFile(path,'utf8'))
   previous=JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt(opts(packet.iv),key,decode(packet.box))))
 }
 const duplicate=previous.find(p=>p.id===turn.id)
 if(duplicate)return storedReply(duplicate)
 const channelOf=item=>item.channel??(item.body.startsWith('Desktop coordination message. Reply directly to the desktop.')?'desktop':'phone')
 const channel=channelOf(turn)
 const visible=[]
 let room=Math.max(0,12500-turn.body.length)
 for(const item of previous.slice().reverse()){
   if(channelOf(item)!==channel||/^\[question\]\s*$/i.test(item.answer))continue
   const body=channel==='phone'?item.body.replace(/^Direct message from Cyrus on his phone\. Your final answer goes back to him in Chat\.\nRequest [a-f0-9-]{36}\n(?:Goal [^\n]*\n)?/i,''):item.body
   const amount=body.length+item.answer.length
   if(amount>room)break
   room-=amount
   visible.unshift({role:'user',content:body},{role:'assistant',content:item.answer})
 }
 const result=await invoke(visible)
 const answer=String(result?.answer??result).trim().slice(0,6500)
 const row={id:turn.id,body:turn.body,answer,channel,...(result?.imageRequest?{imageRequest:result.imageRequest}:{}),
   ...(Array.isArray(result?.toolCalls)?{toolCalls:result.toolCalls}:{})}
 const next=[...previous,row]
 const retained=new Set([...next.filter(item=>channelOf(item)==='phone').slice(-6),...next.filter(item=>channelOf(item)==='desktop').slice(-6)])
 let rows=next.filter(item=>retained.has(item)),packet
 for(;;){
   const iv=random(12),box=encode(await crypto.subtle.encrypt(opts(iv),key,bytes(JSON.stringify(rows))))
   packet=JSON.stringify({iv,box})
   if(bytes(packet).length<=maxDialogueBytes)break
   if(rows.length===1)throw Error('The local conversation reply is too large to save.')
   rows=rows.slice(1)
 }
 const temporary=path+'.'+crypto.randomUUID()+'.tmp'
 await writeFile(temporary,packet,{mode:0o600,flag:'wx'})
 await rename(temporary,path)
 return storedReply(row)
}

function storedReply({answer,imageRequest,toolCalls}){
 return imageRequest||toolCalls?{answer,imageRequest,toolCalls}:answer
}
