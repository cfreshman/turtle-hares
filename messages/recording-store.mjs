import {encodeRecording,readRecording,wav} from './public/recording-data.mjs'
import {archiveSeconds,dictationSeconds,noteSeconds} from './archive-duration.mjs'
import {createHash,randomUUID} from 'node:crypto'
import {mkdir,readFile,writeFile,unlink} from 'node:fs/promises'
import {join} from 'node:path'

const valid=id=>typeof id==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
export function recordingStore({db,root,identity,download}){
 db.exec('CREATE TABLE IF NOT EXISTS recording_files(device TEXT,message TEXT,clip TEXT,kind TEXT,hash TEXT,PRIMARY KEY(device,message,clip)); CREATE TABLE IF NOT EXISTS selected_voice(device TEXT PRIMARY KEY,clip TEXT,hash TEXT,at INTEGER)')
 if(!db.prepare('PRAGMA table_info(recording_files)').all().some(c=>c.name==='duration_seconds'))db.exec('ALTER TABLE recording_files ADD COLUMN duration_seconds REAL')
 const columns="device TEXT,clip TEXT,name TEXT COLLATE NOCASE,hash TEXT,at INTEGER,seconds REAL,person TEXT COLLATE NOCASE NOT NULL DEFAULT 'Cyrus',PRIMARY KEY(device,clip),UNIQUE(device,person,name)"
 db.exec(`CREATE TABLE IF NOT EXISTS voice_profiles(${columns});
 CREATE TABLE IF NOT EXISTS voice_person_defaults(device TEXT,person TEXT COLLATE NOCASE,clip TEXT,PRIMARY KEY(device,person));
 CREATE TABLE IF NOT EXISTS voice_enrollments(device TEXT,request TEXT,clip TEXT,selection TEXT,PRIMARY KEY(device,request),UNIQUE(device,clip));
 CREATE TABLE IF NOT EXISTS voice_picks(device TEXT,message TEXT,clip TEXT,PRIMARY KEY(device,message));`)
 if(!db.prepare('PRAGMA table_info(voice_profiles)').all().some(column=>column.name==='person')){
   db.exec('BEGIN IMMEDIATE')
   try{
     db.exec(`CREATE TABLE voice_profiles_grouped(${columns});
     INSERT INTO voice_profiles_grouped(device,clip,name,hash,at,seconds)
       SELECT device,clip,name,hash,at,seconds FROM voice_profiles ORDER BY rowid;
     DROP TABLE voice_profiles;
     ALTER TABLE voice_profiles_grouped RENAME TO voice_profiles;`)
     db.exec('COMMIT')
   }catch(error){db.exec('ROLLBACK');throw error}
 }
 db.exec(`INSERT OR IGNORE INTO voice_profiles(device,clip,name,hash,at,seconds)
   SELECT device,clip,'Normal',hash,at,NULL FROM selected_voice;
 INSERT OR IGNORE INTO voice_person_defaults
   SELECT s.device,p.person,s.clip FROM selected_voice s JOIN voice_profiles p
   ON p.device=s.device AND p.clip=s.clip WHERE p.person='Cyrus';`)
 const session=()=>{const s=identity();if(!s?.device||!s.keys)throw Error('No paired device.');return s}
 const current=s=>{if(s.keys!==session().keys||s.device!==session().device)throw Error('The phone changed.')}
 const path=(kind,hash)=>{
   if(!['reference','dictation','note'].includes(kind)||!/^[0-9a-f]{64}$/.test(hash))throw Error('Incorrect audio key.')
   return join(root,kind,hash.slice(0,2),hash+'.enc')
 }
 async function persist(kind,bytes){
   const hash=sha(bytes),file=path(kind,hash)
   await mkdir(join(root,kind,hash.slice(0,2)),{recursive:true})
   try{await writeFile(file,bytes,{flag:'wx',flush:true,mode:0o600})}catch(e){if(e.code!=='EEXIST')throw e}
   if(sha(await readFile(file))!==hash)throw Error('Stored media mismatch.')
   return hash
 }
 async function load(kind,hash){
   const bytes=await readFile(path(kind,hash))
   if(sha(bytes)!==hash)throw Error('The archived media does not match its digest.')
   return bytes
 }
 async function archive(device,message,clip,kind,box,seconds){
   const hash=await persist(kind,box)
   db.prepare(`INSERT INTO recording_files(device,message,clip,kind,hash,duration_seconds) VALUES(?,?,?,?,?,?)
     ON CONFLICT(device,message,clip) DO UPDATE SET kind=excluded.kind,hash=excluded.hash,duration_seconds=COALESCE(excluded.duration_seconds,CASE WHEN recording_files.hash=excluded.hash THEN recording_files.duration_seconds ELSE NULL END)`).run(device,message,clip,kind,hash,archiveSeconds(seconds))
   return hash
 }
 const decode=async(s,ref,box,origin='phone')=>{
   const raw=await s.keys.photoOpen(box,ref,origin,'dictation')
   current(s);return readRecording(raw)
 }
 const list=(person=null)=>db.prepare(`SELECT p.clip,p.name,p.person,p.at,p.seconds,
   CASE WHEN e.clip IS NULL THEN 0 ELSE 1 END AS fromPC,CASE WHEN s.clip=p.clip THEN 1 ELSE 0 END AS preferred
   FROM voice_profiles p LEFT JOIN voice_enrollments e ON p.device=e.device AND p.clip=e.clip
   LEFT JOIN voice_person_defaults s ON s.device=p.device AND s.person=p.person
   WHERE p.device=? AND (? IS NULL OR p.person=?) ORDER BY p.at,p.rowid`).all(session().device,person,person)
 function info(which,person='Cyrus'){
   if(valid(which))return list().find(p=>p.clip===which)
   const profiles=list(person)
   return which?profiles.find(p=>p.name.toLowerCase()===String(which).trim().toLowerCase()):profiles.find(p=>p.preferred)
 }
 const picked=message=>db.prepare('SELECT clip FROM voice_picks WHERE device=? AND message=?').get(session().device,message)?.clip
 function bind(message,clip){
   if(!valid(message)||!valid(clip)||info(clip)?.clip!==clip)throw Error('Missing named voice.')
   db.prepare('INSERT OR REPLACE INTO voice_picks VALUES(?,?,?)').run(session().device,message,clip)
 }
 async function reference(which){
   const s=session(),p=info(which)
   if(!p)throw Error('Choose a saved voice in Chat.')
   const row=db.prepare('SELECT hash FROM voice_profiles WHERE device=? AND clip=?').get(s.device,p.clip)
   const data=await load('reference',row.hash)
   current(s)
   if(!info(p.clip))throw Error('Voice removed.')
   return data
 }
 async function sample(which){
   const s=session(),p=info(which)
   if(!p)throw Error('Choose a saved voice in Chat.')
   const result=await decode(s,p.clip,await reference(p.clip),p.fromPC?'pc':'phone')
   if(result.source!=='enroll'||!info(p.clip))throw Error('Invalid voice selection.')
   return Buffer.from(wav(result.pcm,result.rate))
 }
 function prefer(device,clip){
   db.prepare('INSERT OR REPLACE INTO voice_person_defaults SELECT device,person,clip FROM voice_profiles WHERE device=? AND clip=?').run(device,clip)
   db.prepare("INSERT OR REPLACE INTO selected_voice SELECT device,clip,hash,at FROM voice_profiles WHERE device=? AND clip=? AND person='Cyrus'").run(device,clip)
 }
 function profileName(value,label='voice'){
   const name=String(value??'').trim().replace(/\s+/g,' ')
   if(typeof value!=='string'||!name||name.length>40||valid(name)||/[\x00-\x1f]/.test(name))throw Error('Choose a short '+label+' name.')
   return name
 }
 function personName(raw){
   const person=profileName(raw??'Cyrus','profile')
   if(person.toLowerCase()==='cyrus')return 'Cyrus'
   return list().find(p=>p.person.toLowerCase()===person.toLowerCase())?.person||person
 }
 function sampleLength(seconds){
   if(!Number.isFinite(seconds)||seconds<4||seconds>30)throw Error('Choose 4–30 seconds of your own speech.')
 }
 async function retain(m){
   if(m.author!=='you'||!valid(m.id))throw Error('Expected a submitted dictation.')
   const s=session()
   if(m.kind==='voiceProfile'&&['forget','use','default'].includes(m.action)){
     const p=info(m.profileId)
     if(!p||m.profileId&&p.clip!==m.profileId||!m.profileId&&m.action!=='forget')throw Error('Unknown voice.')
     if(m.action==='use')return 'Using “'+p.name+'” for this note.'
     if(m.action==='default'){prefer(s.device,p.clip);return '“'+p.name+'” is your default voice.'}
     const old=db.prepare('SELECT hash FROM voice_profiles WHERE device=? AND clip=?').get(s.device,p.clip)
     db.prepare('DELETE FROM selected_voice WHERE device=? AND clip=?').run(s.device,p.clip)
     db.prepare('DELETE FROM voice_person_defaults WHERE device=? AND clip=?').run(s.device,p.clip)
     db.prepare('DELETE FROM voice_profiles WHERE device=? AND clip=?').run(s.device,p.clip)
     // Bound requests must fail on removal, never switch to a different voice.
     await unlink(path('reference',old.hash)).catch(()=>{})
     return 'Removed “'+p.name+'” from this PC.'
   }
   if(!Array.isArray(m.dictations)||!m.dictations.length||m.dictations.length>128)throw Error('Invalid recording list.')
   for(const ref of m.dictations){
     if(!valid(ref.id))throw Error('Invalid recording.')
     const existing=!m.kind&&db.prepare("SELECT hash FROM recording_files WHERE device=? AND message=? AND clip=? AND kind='dictation'").get(s.device,m.id,ref.id)
     const box=existing?await load('dictation',existing.hash):Buffer.from(await download(m.id,ref.id,s.device))
     const record=await decode(s,ref.id,box)
     if(m.kind==='voiceProfile'){
       if(m.action!=='choose'||m.dictations.length!==1||record.source!=='enroll')throw Error('Expected a voice sample.')
       sampleLength(record.seconds)
       const name=profileName(m.profileName??'Normal')
       const requestedPerson=profileName(m.profilePerson??'Cyrus','profile')
       const hash=await persist('reference',box)
       current(s)
       db.exec('BEGIN IMMEDIATE')
       try{
         const person=personName(requestedPerson)
         const existing=info(name,person)
         if(existing&&existing.clip!==ref.id)throw Error('Voice name in use.')
         const sameClip=db.prepare('SELECT name,person,hash FROM voice_profiles WHERE device=? AND clip=?').get(s.device,ref.id)
         if(sameClip&&(sameClip.person!==person||sameClip.name!==name||sameClip.hash!==hash))
           throw Error('This sample already has a different saved profile or recording.')
         db.prepare('INSERT INTO voice_profiles(device,clip,name,hash,at,seconds,person) VALUES(?,?,?,?,?,?,?) ON CONFLICT(device,clip) DO NOTHING')
           .run(s.device,ref.id,name,hash,Date.now(),record.seconds,person)
         if(!info(undefined,person))prefer(s.device,ref.id)
         db.exec('COMMIT')
       }catch(error){db.exec('ROLLBACK');throw error}
       return 'Saved “'+name+'” to My voices.'
     }
     if(!m.kind&&record.source!=='enroll')await archive(s.device,m.id,ref.id,'dictation',box,record.seconds)
   }
 }
 async function encryptedOriginal(device,message,clip){
   if(!valid(message)||!valid(clip))throw Error('Invalid dictation')
   const s=session(),row=db.prepare("SELECT hash FROM recording_files WHERE device=? AND message=? AND clip=? AND kind='dictation'").get(device,message,clip)
   if(!row)throw Error('No retained dictation')
   const box=await load('dictation',row.hash);current(s);return {box,hash:row.hash}
 }
 async function original(s,m,index){
   const ref=m.dictations?.[index]
   if(!valid(m.id)||m.kind||m.author!=='you'||!valid(ref?.id))throw Error('No submitted recording on that message.')
   const existing=db.prepare('SELECT hash FROM recording_files WHERE device=? AND message=? AND clip=? AND kind=?').get(s.device,m.id,ref.id,'dictation')
   const box=existing?await load('dictation',existing.hash):Buffer.from(await download(m.id,ref.id,s.device))
   const clip=await decode(s,ref.id,box)
   if(clip.source==='enroll')throw Error('This is a voice selection.')
   return clip
 }
 async function read(m,index=0){
   const clip=await original(session(),m,index)
   return {message:m.id,index,total:m.dictations.length,source:clip.source,seconds:clip.seconds,transcript:clip.transcript,data:Buffer.from(wav(clip.pcm,clip.rate)).toString('base64')}
 }
 async function enroll(m,{request,name:raw,index,startSeconds=0,seconds,select=false,makeDefault=false,active}){
   const s=session(),name=profileName(raw)
   const check=()=>{current(s);if(!active?.())throw Error('The paired request is no longer active.')}
   check()
   if(!valid(request)||!valid(m?.id)||m.author!=='you'||m.kind||!Array.isArray(m.dictations)||!m.dictations.length)throw Error('Choose your original dictated message.')
   if(index===undefined&&m.dictations.length!==1)throw Error('Choose the dictation number for this message.')
   index??=0
   if(!Number.isInteger(index)||index<0||!m.dictations[index]||!Number.isFinite(startSeconds)||startSeconds<0)throw Error('Invalid recording selection.')
   if(seconds!==undefined)sampleLength(seconds)
   const selection=sha(JSON.stringify([m.id,m.dictations[index].id,index,name,startSeconds,seconds,select,makeDefault]))
   function prior(){
     const r=db.prepare('SELECT clip,selection FROM voice_enrollments WHERE device=? AND request=?').get(s.device,request)
     if(!r)return
     if(r.selection!==selection)throw Error('This request already saved a different selection.')
     const p=info(r.clip)
     if(!p)throw Error('This voice was removed. Use a new request to save it again.')
     return {...p,replay:true,bound:picked(request)===p.clip}
   }
   const saved=prior()
   if(saved)return saved
   if(info(name))throw Error('Voice name in use.')
   const source=await original(s,m,index)
   check()
   const start=Math.round(startSeconds*source.rate)*2
   const size=seconds===undefined?Math.min(30*source.rate*2,source.pcm.length-start):Math.round(seconds*source.rate)*2
   if(start+size>source.pcm.length)throw Error('The selection exceeds the recording.')
   const duration=size/(2*source.rate)
   sampleLength(duration)
   const clip=randomUUID()
   const sample=encodeRecording(source.pcm.subarray(start,start+size),'','enroll',source.rate)
   const sealed=await s.keys.photoSeal(sample,clip,'dictation')
   const hash=await persist('reference',sealed)
   let committed=false
   try{
     check()
     db.exec('BEGIN IMMEDIATE')
     try{
       const duplicate=prior()
       if(duplicate){db.exec('ROLLBACK');return duplicate}
       if(info(name))throw Error('Voice name in use.')
       if(select&&picked(request))throw Error('This note already has a voice selection.')
       db.prepare('INSERT INTO voice_profiles(device,clip,name,hash,at,seconds) VALUES(?,?,?,?,?,?)').run(s.device,clip,name,hash,Date.now(),duration)
       db.prepare('INSERT INTO voice_enrollments VALUES(?,?,?,?)').run(s.device,request,clip,selection)
       if(!info()||makeDefault)prefer(s.device,clip)
       if(select)bind(request,clip)
       db.exec('COMMIT')
       committed=true
       return {...info(clip),bound:select}
     }catch(e){if(db.isTransaction)db.exec('ROLLBACK');throw e}
   }finally{if(!committed)await unlink(path('reference',hash)).catch(()=>{})}
 }
 // One bounded, sequential metadata-only pass through archives reachable by the
 // currently authenticated owner app. No keys, transcript, PCM or bytes leave it.
 let durationBackfill=null
 async function backfillDurations({noteMetadata,active=()=>true,pauseMs=100}={}){
   if(durationBackfill)return durationBackfill
   const s=session()
   durationBackfill=(async()=>{
     const rows=db.prepare("SELECT message,clip,kind,hash FROM recording_files WHERE device=? AND kind IN ('dictation','note') AND duration_seconds IS NULL").all(s.device)
     let indexed=0
     for(const row of rows){
       if(!active())break
       let raw
       try{
         current(s)
         const box=await load(row.kind,row.hash)
         const meta=row.kind==='note'?await noteMetadata?.(s,row.message):null
         if(row.kind==='note'&&!meta)continue
         raw=await s.keys.photoOpen(box,row.kind==='note'?row.message:row.clip,row.kind==='note'?'pc':'phone',row.kind==='note'?'note':'dictation')
         current(s)
         if(!active())break
         const bytes=raw instanceof ArrayBuffer?new Uint8Array(raw):raw
         const seconds=row.kind==='dictation'?dictationSeconds(bytes):meta.size===bytes.byteLength&&sha(bytes)===meta.sha256?noteSeconds(bytes,meta):null
         if(archiveSeconds(seconds)!==null){
           const result=db.prepare('UPDATE recording_files SET duration_seconds=? WHERE device=? AND message=? AND clip=? AND kind=? AND hash=? AND duration_seconds IS NULL').run(seconds,s.device,row.message,row.clip,row.kind,row.hash)
           indexed+=result.changes
         }
       }catch{}finally{if(raw){const bytes=raw instanceof ArrayBuffer?new Uint8Array(raw):raw;bytes.fill?.(0)}}
       if(pauseMs>0)await new Promise(resolve=>setTimeout(resolve,pauseMs))
     }
     return {indexed}
   })().finally(()=>{durationBackfill=null})
   return durationBackfill
 }
 // Historical notes already belong to restored, authenticated owner pairing
 // channels. Existing exact outbound receipt and archived ciphertext identify
 // the container; only its numeric duration is retained. No playback, export
 // or transcript/media output. Leave missing/unsupported entries unknown.
 let historicalNoteBackfill=null
 async function backfillHistoricalNoteDurations({readers,active=()=>false,busy=()=>false,pauseMs=250}={}){
   if(historicalNoteBackfill)return historicalNoteBackfill
   const s=session(),allowed=new Map([...readers||[]].filter(([d,r])=>d!==s.device&&r&&typeof r.open==='function'&&typeof r.photoOpen==='function'))
   const owns=()=>{if(!active())return false;try{current(s);return true}catch{return false}}
   historicalNoteBackfill=(async()=>{
     const counts={indexed:0,failed:0,unsupported:0,candidates:0}
     if(!owns()||!allowed.size)return counts
     const rows=db.prepare("SELECT device,message,clip,hash FROM recording_files WHERE kind='note' AND duration_seconds IS NULL AND message=clip AND device IN (SELECT value FROM json_each(?))").all(JSON.stringify([...allowed.keys()]))
     const receipt=db.prepare('SELECT envelope FROM outgoing WHERE device=? AND id=?')
     const update=db.prepare("UPDATE recording_files SET duration_seconds=? WHERE device=? AND message=? AND clip=? AND kind='note' AND hash=? AND duration_seconds IS NULL")
     counts.candidates=rows.length
     for(const row of rows){
       if(!owns())break
       // Defer this optional metadata pass while any live dictation/receipt is
       // active, without indefinitely waiting or waking another task.
       let waits=0
       while(owns()&&busy()&&waits++<120)await new Promise(resolve=>setTimeout(resolve,250))
       if(!owns()||busy())break
       let raw
       try{
         if(!valid(row.message)||row.clip!==row.message||!/^[0-9a-f]{64}$/.test(row.hash)){counts.failed++;continue}
         const reader=allowed.get(row.device),stored=receipt.get(row.device,row.message)
         if(!stored){counts.failed++;continue}
         const packet=JSON.parse(stored.envelope)
         if(packet?.from!=='pc'||packet.device!==row.device||packet.id!==row.message){counts.failed++;continue}
         const m=await reader.open(packet),note=m?.id===row.message&&m.note
         if(!owns())break
         if(!note||!Number.isSafeInteger(note.size)||note.size<=0||note.size>19200000||typeof note.sha256!=='string'||!/^[0-9a-f]{64}$/.test(note.sha256)){counts.failed++;continue}
         const box=await load('note',row.hash)
         if(!owns())break
         raw=await reader.photoOpen(box,row.message,'pc','note')
         if(!owns())break
         const bytes=raw instanceof ArrayBuffer?new Uint8Array(raw):raw
         if(note.size!==bytes.byteLength||sha(bytes)!==note.sha256){counts.failed++;continue}
         const seconds=noteSeconds(bytes,note)
         if(archiveSeconds(seconds)===null){counts.unsupported++;continue}
         if(!owns())break
         counts.indexed+=update.run(seconds,row.device,row.message,row.clip,row.hash).changes
       }catch{if(!owns())break;counts.failed++}
       finally{if(raw){const bytes=raw instanceof ArrayBuffer?new Uint8Array(raw):raw;bytes.fill?.(0)}if(pauseMs>0)await new Promise(resolve=>setTimeout(resolve,pauseMs))}
     }
     return counts
   })().finally(()=>{historicalNoteBackfill=null})
   return historicalNoteBackfill
 }
 return {read,retain,enroll,sample,info,archive,load,list,picked,bind,reference,encryptedOriginal,backfillDurations,backfillHistoricalNoteDurations}
}
