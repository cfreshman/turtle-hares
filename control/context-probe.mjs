// A fixed, synthetic exchange through the real handler and model. No relay,
// no desktop wake, and no records from the user's paired conversation.
import {DatabaseSync} from 'node:sqlite'
import {randomUUID} from 'node:crypto'
import {createDesk} from './dispatch.mjs'
import {phoneContext} from '../bridge.mjs'
export async function probeContext({route,models}){
 const db=new DatabaseSync(':memory:')
 db.exec('CREATE TABLE jobs(id TEXT PRIMARY KEY, data TEXT,modified INTEGER);CREATE TABLE phone_receipts(device,message,job)')
 const write=j=>db.prepare('INSERT OR REPLACE INTO jobs VALUES(?,?,?)').run(j.id,JSON.stringify(j),Date.now())
 const read=k=>JSON.parse(db.prepare('SELECT data FROM jobs WHERE id=?').get(k).data)
 const device=randomUUID(),user=randomUUID(),agent=randomUUID()
 let reply,trace
 const mobile={owns:id=>id===device,activity:async()=>{},send:async m=>{reply=m;return {id:randomUUID()}}}
 const enqueue=async()=>{throw Error('The test cannot send a desktop wake.')}
 const desk=createDesk({db,mobile,models,enqueue,read,write,handlerEnabled:true,route:async data=>{
   trace={turns:data.recent.length,actors:data.recent.map(m=>m.speaker),parent:!!data.reply}
   return route(data)
 }})
 const prior=[
  {id:user,author:'you',body:'Name the test folder Sandstone and use seven samples.'},
  {id:agent,author:'qwen4',reply:user,body:'I suggest Sandstone with seven.'},
  {id:randomUUID(),author:'you',body:'Correction for this folder. Use Blue Heron instead. The sample count is 19.'},
  {id:randomUUID(),author:'sol',body:'A separate project is using the name Reed with 6.'}
 ].map((m,i)=>({...m,seq:i+1}))
 const m={id:randomUUID(),author:'you',seq:5,reply:agent,to:'auto',body:'For the folder in the message I replied to, what was my corrected name and count? Just those two values.'}
 const recent=phoneContext(prior,m)
 const id=desk.authorize(m,{device,message:m.id,reply:m.reply,recent,quote:prior[1].body,jev:false})
 db.prepare('INSERT INTO phone_receipts VALUES(?,?,?)').run(device,m.id,id)
 try{
   const result=await desk.intake(id)
   return {actor:reply?.author,answer:reply?.body,trace,decision:result.decision}
 }finally{db.close()}
}
