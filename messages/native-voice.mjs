import {readFileSync,lstatSync,writeFileSync,renameSync,unlinkSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {join} from 'node:path'
const uuid=s=>typeof s==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(s)
export const preferencePath=root=>join(root,'jarvis-enabled.json')
export const statusPath=root=>join(root,'jarvis-status.json')
export function preference(root){
 try{
   const file=preferencePath(root),stat=lstatSync(file)
   if(!stat.isFile()||stat.nlink!==1||stat.size>512)return null
   const pref=JSON.parse(readFileSync(file,'utf8'))
   return pref.enabled===true&&uuid(pref.lease)&&(pref.device===undefined||typeof pref.device==='string'&&pref.device.length<=128)?pref:null
 }catch{return null}
}
export function nextPreference(prior,enabled,device){
 if(typeof enabled!=='boolean'||typeof device!=='string'||!device||device.length>128)throw Error('Use the current paired Chat to change Jarvis.')
 if(enabled&&prior?.device===device)return prior
 return enabled?{enabled:true,lease:randomUUID(),device}:{enabled:false}
}
export function setPreference(root,enabled,device){
 const prior=preference(root),next=nextPreference(prior,enabled,device)
 if(next===prior)return prior
 const path=preferencePath(root),tmp=path+'.'+randomUUID()+'.tmp'
 writeFileSync(tmp,JSON.stringify(next)+'\n',{encoding:'utf8',mode:0o600,flag:'wx'})
 try{renameSync(tmp,path)}catch(error){try{unlinkSync(tmp)}catch{}throw error}
 return enabled?next:null
}
export function nativeVoiceMessage(body,request,now=Date.now()){
 if(!uuid(request)||typeof body!=='string'||!body.trim()||body.length>8000)throw Error('Invalid PC voice message.')
 return {author:'system',body:body.trim(),to:'auto',dictated:true,jev:true,origin:'pc-voice',voiceRequest:request,voiceCapturedAt:now}
}
export function localVoiceReceipt(message,row,outgoing){
 return !!(row?.from==='pc'&&message?.origin==='pc-voice'&&message.author==='you'&&
   message.to==='auto'&&message.dictated===true&&uuid(message.voiceRequest)&&
   Number.isSafeInteger(message.voiceCapturedAt)&&outgoing?.k===row.device+':pc-voice.'+message.voiceRequest&&outgoing?.id===row.id)
}
export function expiredVoice(message,now=Date.now()){
 return message.voiceCapturedAt>now+10000||now-message.voiceCapturedAt>120000
}
export function recordStatus(root,phase){
 try{writeFileSync(statusPath(root),JSON.stringify({phase,at:Date.now()})+'\n',{encoding:'utf8',mode:0o600})}catch{}
}
