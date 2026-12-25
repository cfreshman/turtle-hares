import {channel} from './keys.mjs'

export const renderer='ming-image-0.2-design'
export const formats=Object.freeze({'1:1':[1024,1024],'16:9':[1280,720],'9:16':[720,1280]})
const uuid=s=>typeof s==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(s)
const valid=p=>p?.model===renderer&&Object.hasOwn(formats,p.shape)&&
 typeof p.body==='string'&&p.body.trim()&&p.body.length<=1400&&!p.body.includes('\0')&&
 Number.isSafeInteger(p.seed)&&p.seed>=0&&p.seed<=2147483647
export async function imageOrder(owner,from,machine,device,body,shape='1:1',id=crypto.randomUUID()){
 if(!uuid(id)||!uuid(machine.agent)||machine.renderer!==renderer||!['pc','phone'].includes(from))throw Error('Choose an available image renderer.')
 const seed=crypto.getRandomValues(new Uint32Array(1))[0]&0x7fffffff
 const data={kind:'draw',body:body.trim(),model:renderer,shape,seed,device}
 if(!valid(data))throw Error('Enter an image description of up to 1,400 characters.')
 const {agent,pk}=machine
 const request=await (await channel(owner,pk,from,'draw/'+agent+'/'+id)).seal(data,id)
 return {id,agent,device,pk,request}
}
export async function readImageOrder(who,pcKey,agent,offer){
 const {id,task,recipient}=offer,p=JSON.parse(offer.request)
 if(!uuid(id)||!uuid(agent)||offer.revision!==-1||!['phone','pc'].includes(p.from)||p.id!==id||!/^B[\w-]{86}$/.test(recipient))throw Error('Invalid image order.')
 const msg=await (await channel(who,p.from==='phone'?recipient:pcKey,'pc','draw/'+agent+'/'+id)).open(p)
 if(!valid(msg)||msg.kind!=='draw'||task!=='image/'+msg.device)throw Error('Invalid image input.')
 return {body:msg.body,shape:msg.shape,seed:msg.seed,from:p.from}
}
export const galleryKey=(owner,peer,side,row)=>channel(owner,peer,side,'picture/'+row.agent+'/'+row.id)
export const digest=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('')
export function pngSize(bytes,shape){
 if(!Object.hasOwn(formats,shape)||bytes.byteLength<45||bytes.byteLength>5000000)throw Error('Invalid image size.')
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
 if(view.getUint32(0)!==0x89504e47||view.getUint32(4)!==0x0d0a1a0a||view.getUint32(8)!==13||
   view.getUint32(12)!==0x49484452||view.getUint32(bytes.length-8)!==0x49454e44)throw Error('Invalid image data.')
 const [width,height]=formats[shape]
 if(view.getUint32(16)!==width||view.getUint32(20)!==height)throw Error('Wrong output dimensions.')
 return {width,height}
}
export async function openPicture(owner,row){
 const packet=JSON.parse(row.result)
 if(!uuid(row.id)||!uuid(row.agent)||packet.id!==row.id||packet.from!=='pc')throw Error('Unexpected renderer.')
 const keys=await galleryKey(owner,row.pk,'phone',row)
 const result=await keys.open(packet)
 if(result.kind!=='picture'||result.model!==renderer||result.state!==row.status)throw Error('Invalid render result.')
 return {result,async decode(box){
   const bytes=await keys.photoOpen(box,row.id,'pc','picture')
   if(await digest(bytes)!==result.sha256)throw Error('The picture does not match this request.')
   pngSize(bytes,result.shape)
   return bytes
 }}
}
