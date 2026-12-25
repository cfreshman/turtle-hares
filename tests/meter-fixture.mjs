import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {channel} from '../messages/public/keys.mjs'
import {phoneMeters} from '../messages/meters.mjs'
import {relay} from './board-relay.mjs'
export const samples=JSON.parse(readFileSync(new URL('./jev-sample.json',import.meta.url),'utf8'))
export async function meterFixture(d1=false){
 const env=await relay({d1})
 const {pc,phone,device,desk,mobile,db}=env
 const sender=await channel(pc,phone.pk,'pc',device)
 const user=await channel(phone,pc.pk,'phone',device)
 db.exec('CREATE TABLE received (id TEXT PRIMARY KEY,device TEXT,box TEXT)')
 const capture=(text)=>{const r=samples.find(s=>s.text===text);assert(r);return r.result}
 const meters=phoneMeters({db,device:()=>device,owner:c=>c===device,keys:()=>sender,
   api:desk,judge:async text=>capture(text),review:async(_,text)=>capture(text)})
 async function message(n,person=true,ref){
   const s=samples[n-1]
   const detail={body:s.text,author:person?'you':'astra',to:person?'auto':undefined,jev:true,reply:ref}
   const pack=await (person?user:sender).seal(detail)
   const stamp=await (person?mobile:desk)('send',pack)
   const m={...detail,id:pack.id,at:stamp.at}
   db.prepare('INSERT INTO received VALUES (?,?,?)').run(m.id,device,JSON.stringify(pack))
   if(person)await meters.measure(m.id,m.body,null,{reason:'example'},device)
   else await meters.response(m,device)

   return m
 }
 return {...env,sender,user,meters,message}
}
