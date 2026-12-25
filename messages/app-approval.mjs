import {channel,hash} from './public/keys.mjs'
import {setTimeout as delay} from 'node:timers/promises'

const deny=()=>({action:'decline',content:null})
const validText=(v,max=180)=>typeof v==='string'&&v.trim()&&v.length<=max&&!/[\x00-\x08\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/.test(v)&&!/Bearer\s|sk-[\w-]{16,}|BEGIN .*PRIVATE KEY/i.test(v)
export function approvalForm(params){
 // Narrow peer approvals use the same encrypted, expiring, phone-only
 // decision as Computer Use. No free text, URL, permission or shell grants.
 const peer=params?.serverName==='turtle_hares_peer'
 const computer=['cua_repl','computer_use','computer-use'].includes(params?.serverName)
 if(!peer&&!computer||!['form','openai/form','openaiForm'].includes(params.mode))return
 if(peer&&!/\bboard_(save|hold)\b/.test(params.message))return
 const schema=params.requestedSchema
 if(!schema||schema.type!=='object'||!validText(params.message,1600))return
 if(schema.properties!==undefined&&(!schema.properties||typeof schema.properties!=='object'||Array.isArray(schema.properties)))return
 if(schema.required!==undefined&&!Array.isArray(schema.required))return
 const fields=[]
 for(const [key,field] of Object.entries(schema.properties||{})){
   if(!/^[a-zA-Z][\w-]{0,48}$/.test(key)||['constructor','prototype'].includes(key)||fields.length>=5||!field) return
   const label=field.title||key
   if(!validText(label)||field.description&&!validText(field.description,450))return
   let choices
   if(field.type==='boolean')choices=[{value:true,label:'Yes'},{value:false,label:'No'}]
   if(field.type==='string'&&Array.isArray(field.enum))choices=field.enum.map((value,i)=>({value,label:field.enumNames?.[i]||value}))
   if(Array.isArray(field.oneOf))choices=field.oneOf.map(t=>({value:t?.const,label:t?.title||t?.const}))
   if(!choices?.length||choices.length>8||!choices.every(c=>(typeof c.value==='boolean'||!!validText(c.value,90))&&validText(c.label)))return
   if(new Set(choices.map(c=>c.value)).size!==choices.length||new Set(choices.map(c=>c.label.trim())).size!==choices.length)return
   fields.push({key,label,choices,description:field.description})
 }
 if(schema.required?.some(k=>!fields.find(f=>f.key===k)))return
 return {message:params.message,fields,...(peer?{category:'board'}:{})}
}
export async function requestAppDecision({params,agent,order,user,label,post,signal,interval=1700,report=()=>{}}){
 const form=approvalForm(params)
 if(!form||signal.aborted)return deny()
 const id=crypto.randomUUID(),base={id,order}
 const {pk}=await post('app-key',base)
 if(signal.aborted)return deny()
 const keys=await channel(user,pk,'pc','approval/'+agent+'/'+order)
 const request=await keys.seal({kind:'appPermission',order,body:form.message,label,fields:form.fields,category:form.category},id)
 const target=await hash(pk)
 if(signal.aborted)return deny()
 const {expires}=await post('app-request',{...base,target,request})
 try{
   report(form.category==='board'?'Review the board change in Cards.':'Open Cards on your paired phone to review a Computer Use request.')
   const end=Math.min(expires,Date.now()+240000)
   while(!signal.aborted&&Date.now()<end){
     const {decision}=await post('app-answer',base)
     if(decision){
       const packet=JSON.parse(decision)
       if(packet.id!==id||packet.from!=='phone')return deny()
       const answer=await keys.open(packet)
       if(signal.aborted||Date.now()>=end||answer.order!==order||answer.kind!=='appDecision'||answer.action!=='accept')return deny()
       const content={}
       for(const f of form.fields){
         if(!Object.hasOwn(answer.values||{},f.key))return deny()
         const v=answer.values[f.key]
         if(!f.choices.some(c=>c.value===v))return deny()
         content[f.key]=v
       }
       return {action:'accept',content}
     }
     await delay(interval,undefined,{signal}).catch(()=>{})
   }
 }finally{await post('app-close',base).catch(()=>{})}
 return deny()
}
