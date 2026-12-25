import {machine as thMachineConfig} from "../config/machines.mjs"
import {fileURLToPath} from 'node:url'
import {readFile,lstat,realpath,mkdir,writeFile} from 'node:fs/promises'
import {createHmac,createHash} from 'node:crypto'
import {resolve,extname,basename,join} from 'node:path'
import {loadDesk} from './credentials.mjs'
import {link} from './link.mjs'
import {channel} from './public/keys.mjs'
const origin=(thMachineConfig.hubOrigin)
const limit=3100000

// Files are authored locally. The hosted service never accepts server paths,
// reads local files or executes the contents of an attachment.
async function source({path,title}){
 const file=resolve(path)
 if(!/^\.html?$/i.test(extname(file))||!title?.trim()||title.length>110)throw Error('Choose an HTML document and a short title.')
 const stat=await lstat(file)
 if(!stat.isFile()||stat.size>limit||!stat.size||(await realpath(file))!==file)throw Error('Use an ordinary file up to 3.1 MB.')
 const bytes=await readFile(file)
 const html=new TextDecoder('utf-8',{fatal:true}).decode(bytes)
 if(!/<html[\s>]/i.test(html)||!/<\/html>/i.test(html)||html.includes('\0')||bytes.length>limit)throw Error('Send a complete UTF-8 HTML document.')
 const name=basename(file).replace(/[^a-z0-9 _.-]/ig,'-').slice(-110)
 return {name,title:title.trim(),bytes,sha256:createHash('sha256').update(bytes).digest('hex')}
}
export async function prepareDocuments({files,requestKey,body,reply,model},test){
 if(!Array.isArray(files)||files.length<1||files.length>4||!/^[\w.:-]{8,128}$/.test(requestKey)||!body?.trim()||body.length>1800)throw Error('Specify a stable key, a short caption and one to four reports.')
 const list=await Promise.all(files.map(source))
 const pc=test?.pc||await loadDesk(join(process.env.LOCALAPPDATA,'OrbitLocal'))
 if(!pc)throw Error('Pair the phone before sending a document.')
 const send=test?.desk||((path,data)=>link(origin)(path,data,pc.token))
 const state=await send('status',{})
 if(!state.paired||!state.code||!state.pk)throw Error('No paired phone.')
 const keys=await channel(pc,state.pk,'pc',state.code)
 const docs=[]
 for(const {name,title,bytes,sha256} of list){
   const id=createHmac('sha256',pc.token).update(JSON.stringify(['document-v1',state.code,requestKey,name,sha256])).digest('base64url')
   const box=await keys.photoSeal(bytes,id,'document')
   const upload=await (test?.client||fetch)(origin+'/v1/document-write',{method:'POST',credentials:'omit',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(45000),
     headers:{'Content-Type':'application/octet-stream','x-th-key':pc.token,'x-th-device':state.code,'x-th-id':id},body:box})
   if(!upload.ok||!(await upload.json()).ok)throw Error('The encrypted document could not be stored. Retry with the same request key.')
   if(!test&&/^[A-HJ-NP-Z2-9]{12}$/.test(state.code)){
     const dir=join(process.env.LOCALAPPDATA,'OrbitLocal','authored',state.code)
     await mkdir(dir,{recursive:true,mode:0o700}).then(()=>writeFile(join(dir,id+'.box'),new Uint8Array(box),{flag:'wx',mode:0o600})).catch(()=>{})
   }
   docs.push({id,name,title,sha256,bytes:bytes.length})
 }
 const verify=await send('status',{})
 if(verify.code!==state.code||verify.pk!==state.pk)throw Error('The phone changed during delivery.')
 return {body,reply,model,requestKey,detail:'th-documents/1\n'+JSON.stringify(docs)}
}

// Only documents previously authored here and identified by the exact
// attachment digest qualify. No relay-supplied path is ever opened.
export async function originalDocument(reader,device,item){
 if(!/^[\w-]{43}$/.test(item.id)||!/^\w{12}$/.test(device)||!/^[-a-z0-9 _.]+\.html?$/i.test(item.name))throw Error('Invalid report')
 const archive=join(process.env.LOCALAPPDATA,'OrbitLocal','authored',device,item.id+'.box')
 const stored=await readFile(archive).catch(()=>null)
 if(stored){
   const bytes=Buffer.from(await reader.photoOpen(stored,item.id,'pc','document'))
   if(createHash('sha256').update(bytes).digest('hex')===item.sha256)return bytes
 }
 const dirs=[new URL('../work/',import.meta.url),new URL('../work/artifacts/',import.meta.url)]
 if(item.name==='reader.html')dirs.push(new URL('../../101GB-operations/1gb/cycle-01/',import.meta.url),new URL('../../101GB-operations/1gb/message-01/',import.meta.url))
 for(const base of dirs){
   const path=fileURLToPath(new URL(item.name,base))
   const src=await source({path,title:item.title}).catch(()=>null)
   if(src&&src.sha256===item.sha256)return src.bytes
 }
 throw Object.assign(Error('Local copy unavailable'),{status:404})
}
