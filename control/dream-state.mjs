import {machine as thMachineConfig} from "../config/machines.mjs"
// Only a locally enabled pairing may receive autonomous creations. Keep
// drafts in sealed storage, separate from messages, notes and worker history.
import {DatabaseSync} from 'node:sqlite'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {loadDesk} from '../messages/credentials.mjs'
import {channel} from '../messages/public/keys.mjs'
import {link} from '../messages/link.mjs'

export function dreamState(db,identity,receipt){
 db.exec('CREATE TABLE IF NOT EXISTS dream_worker (id INTEGER PRIMARY KEY CHECK(id=1),device TEXT,packet TEXT)')
 db.exec('CREATE TABLE IF NOT EXISTS dream_previews(job TEXT PRIMARY KEY,device TEXT NOT NULL,envelope TEXT NOT NULL,attachment BLOB NOT NULL)')
 db.exec('CREATE TABLE IF NOT EXISTS dream_windows_art(device TEXT PRIMARY KEY,job TEXT,art TEXT,payload BLOB NOT NULL)')
 db.exec('CREATE TABLE IF NOT EXISTS dream_take(device TEXT PRIMARY KEY,job TEXT,voice TEXT,payload BLOB NOT NULL)')
 const row=db.prepare('SELECT packet FROM dream_worker WHERE id=1 AND device=?')
 const save=db.prepare('UPDATE dream_worker SET packet=? WHERE id=1 AND device=?')
 const get=db.prepare('SELECT * FROM outgoing WHERE k=? AND device=?')
 const active=device=>{
   const who=identity()
   if(!device||who?.device!==device||!who.keys)throw Error('Pairing changed.')
   return who.keys
 }
 return {
   async load(device){
     const keys=active(device),stored=row.get(device)
     if(!stored)return null
     if(!stored.packet)return {}
     const item=await keys.open(JSON.parse(stored.packet))
     if(item.kind!=='dreamState'||!item.state)throw Error('Invalid Dreaming checkpoint.')
     return item.state
   },
   async saveTake(device,job,id,audio){
     const keys=active(device)
     const bytes=await keys.photoSeal(audio,id,'note')
     if(keys!==active(device)||!row.get(device))throw Error('Dreaming disabled.')
     db.prepare('INSERT OR REPLACE INTO dream_take VALUES(?,?,?,?)').run(device,job,id,new Uint8Array(bytes))
   },
   async readTake(device,job,id){
     const keys=active(device)
     const stored=db.prepare('SELECT payload FROM dream_take WHERE device=? AND job=? AND voice=?').get(device,job,id)
     if(!stored||!row.get(device))return null
     const audio=Buffer.from(await keys.photoOpen(stored.payload,id,'pc','note'))
     if(keys!==active(device))throw Error('Pairing changed.')
     return audio
   },
   async saveArt(device,job,id,bytes){
     const keys=active(device)
     const payload=await keys.photoSeal(bytes,id,'picture')
     if(keys!==active(device)||!row.get(device))throw Error('Dreaming disabled.')
     db.prepare('INSERT OR REPLACE INTO dream_windows_art VALUES(?,?,?,?)').run(device,job,id,new Uint8Array(payload))
   },
   async readArt(device,job,id){
     const keys=active(device)
     const r=db.prepare('SELECT payload FROM dream_windows_art WHERE device=? AND job=? AND art=?').get(device,job,id)
     if(!r||!row.get(device))throw Error('Missing Dreaming artwork.')
     return Buffer.from(await keys.photoOpen(r.payload,id,'pc','picture'))
   },
   async save(device,state){
     const keys=active(device)
     const packet=await keys.seal({kind:'dreamState',body:'Local checkpoint',state})
     if(keys!==active(device)||!save.run(JSON.stringify(packet),device).changes)throw Error('Dreaming disabled.')
     if(!state.pending?.audio)db.prepare('DELETE FROM dream_take WHERE device=?').run(device)
     if(!state.pending?.pcArt)db.prepare('DELETE FROM dream_windows_art WHERE device=?').run(device)
   },
   clear(device,job){db.prepare('DELETE FROM dream_previews WHERE device=? AND job=?').run(device,job)},
   receipt(device,key){
     active(device)
     const record=get.get(device+':'+key,device)
     if(record)return receipt(record)
   },
   enabled(device){return !!device&&!!row.get(device)}
 }
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const root=join(process.env.LOCALAPPDATA,'OrbitLocal'),op=process.argv[2]
 if(!['enable','disable','status','writer'].includes(op))throw Error('Use enable, disable, writer or status.')
 const db=new DatabaseSync(join(root,'phone-messages.sqlite'))
 db.exec('PRAGMA busy_timeout=4000')
 const desk=await loadDesk(root),peer=db.prepare('SELECT code,pk FROM pairing WHERE id=1').get()
 const device=peer?.code
 if(!device)throw Error('No pairing.')
 const keys=await channel(desk,peer.pk,'pc',device)
 const store=dreamState(db,()=>({device,keys}))
 if(op==='enable'){
   const current=await link((thMachineConfig.hubOrigin))('status',{},desk.token)
   if(!current.paired||current.code!==device||current.pk!==peer.pk)throw Error('Pairing changed.')
   db.prepare('INSERT INTO dream_worker VALUES(1,?,NULL) ON CONFLICT(id) DO UPDATE SET device=excluded.device,packet=NULL WHERE device<>excluded.device').run(device)
 }
 if(op==='disable'){
   db.prepare('DELETE FROM dream_take WHERE device=?').run(device)
   db.prepare('DELETE FROM dream_worker WHERE device=?').run(device)
   db.prepare('DELETE FROM dream_windows_art WHERE device=?').run(device)
 }
 const state=await store.load(device)
 if(op==='writer'){
   const {validWriter}=await import('../messages/local-dream.mjs')
   const writer=process.argv[3]
   if(!state||state.pending||!validWriter({provider:'ollama',model:writer}))throw Error('Use an approved local writer on an idle, enabled pairing.')
   state.writer=writer
   await store.save(device,state)
 }
 const pending=state?.pending
 console.log(JSON.stringify({enabled:!!state,writer:state?.writer||'qwen3:8b',lastCheck:state?.lastCheck,phase:state?.phase,next:state?.next,failures:state?.failures,
   pending:pending&&{stage:pending.plan?.kind||pending.ideation?.stage||'idea',art:pending.artOrder,order:pending.order,job:pending.job,interruptions:pending.interruptions},
   last:state?.last}))
 db.close()
}
