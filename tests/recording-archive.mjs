import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {randomUUID} from 'node:crypto'
import {readFile,mkdtemp} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import {execFileSync} from 'node:child_process'
import {recordingStore} from '../messages/recording-store.mjs'
import {encodeRecording} from '../messages/public/recording-data.mjs'
import {identity,channel} from '../messages/public/keys.mjs'
const home=await mkdtemp(resolve('work/voice-storage-')),path=join(home,'lookup.sqlite')
const phone=await identity(),pc=await identity(),device='ABCDEF012345'
const user=await channel(phone,pc.pk,'phone',device),reader=await channel(pc,phone.pk,'pc',device)
let who={keys:reader,device},db=new DatabaseSync(path),online=true
const data=new Map()
const open=()=>recordingStore({db,root:join(home,'audio'),identity:()=>who,download:async(msg,id,d)=>{assert(online);assert.equal(d,device);return data.get(id)}})
let store=open()
const raw=execFileSync('ffmpeg',['-loglevel','error','-i','work/artifacts/Supertonic-F4.wav','-ac','1','-ar','16000','-f','s16le','pipe:1'],{windowsHide:true})
const parts=[]
for(const source of ['pc','browser','enroll']){
 const id=randomUUID(),captured=encodeRecording(raw,'Original '+source,source)
 data.set(id,await user.photoSeal(captured,id,'dictation'));parts.push({id,source})
}
const m={id:randomUUID(),author:'you',body:'My revised wording',dictations:parts.slice(0,2)}
await store.retain(m)
assert(!store.info())
await assert.rejects(store.sample())
const choose={author:'you',id:randomUUID(),action:'choose',kind:'voiceProfile',dictations:[parts[0]]}
await assert.rejects(store.retain(choose))
await store.retain({...choose,dictations:[parts[2]]})
const expected=await store.sample()
assert.deepEqual(expected.subarray(44),raw)
db.close()
db=new DatabaseSync(path);online=false;store=open()
for(const [index,which] of ['pc','browser'].entries()){
 const copy=await store.read(m,index)
 assert.equal(copy.transcript,'Original '+which)
 assert.deepEqual(Buffer.from(copy.data,'base64').subarray(44),raw)
 const r=db.prepare('SELECT hash FROM recording_files WHERE message=? AND clip=?').get(m.id,parts[index].id)
 const cipher=await store.load('dictation',r.hash)
 assert(!cipher.includes(Buffer.from(copy.transcript)));assert(!cipher.includes(raw.subarray(10000,14000)))
}
// Recreate the legacy single-reference schema as it existed before named profiles.
db.exec('DROP TABLE voice_profiles')
store=open()
assert.equal(store.info().name,'Normal')
assert.equal(store.list().length,1)
assert.deepEqual(await store.sample('normal'),expected)
online=true
const make=async(name,seconds)=>{
 const id=randomUUID(),pcm=new Uint8Array(Math.round(seconds*48000)*2)
 pcm.set(raw)
 data.set(id,await user.photoSeal(encodeRecording(pcm,'','enroll',48000),id,'dictation'))
 return {...choose,id:randomUUID(),profileName:name,dictations:[{id}]}
}
const deep=await make('Low voice',30)
await store.retain(deep)
const bound=randomUUID(),clip=deep.dictations[0].id
store.bind(bound,clip)
assert.equal(store.list().length,2)
assert.equal(store.info().name,'Normal')
assert.equal(store.info('LOW voice').clip,clip)
assert.equal((await store.sample(store.picked(bound))).readUInt32LE(24),48000)
assert.equal((await store.sample(clip)).length,2880044)
await assert.rejects(store.retain(await make('Too long',30.1)))
await assert.rejects(store.retain(await make('Low Voice',5)))
await store.retain({...choose,action:'default',profileId:clip})
db.close();db=new DatabaseSync(path);store=open()
assert.equal(store.info().clip,clip)
assert.equal(store.picked(bound),clip)
await store.retain({...choose,action:'forget',profileId:clip})
assert.equal(store.list().length,1)
await assert.rejects(store.sample(store.picked(bound)))
assert.deepEqual(await store.sample('Normal'),expected)
await store.retain({...choose,action:'forget',profileId:parts[2].id})
console.log('PASS migrated original, independent 30 s / 48 kHz profile, named selection, default, stale choice and targeted deletion')
assert(!store.info());await assert.rejects(store.sample())
assert.equal((await store.read(m,1)).source,'browser')
const fromChat={request:randomUUID(),name:'Impassioned',select:true,active:()=>true}
await assert.rejects(store.enroll(m,fromChat),/dictation number/)
await assert.rejects(store.enroll(m,{...fromChat,index:4}),/Invalid/)
await assert.rejects(store.enroll(m,{...fromChat,index:1,seconds:31}),/4–30/)
const selection={...fromChat,index:1,seconds:4}
const out=await store.enroll(m,selection)
assert(out.bound&&out.preferred)
assert.equal(out.seconds,4)
const ref=await store.reference(out.clip)
assert(!ref.includes(raw.subarray(0,300)))
assert((await user.photoOpen(ref,out.clip,'pc','dictation')).length>4*32000)
db.close();db=new DatabaseSync(path);store=open()
assert.equal((await store.enroll(m,selection)).clip,out.clip)
assert.equal(store.info(out.clip).fromPC,1)
assert.deepEqual((await store.sample(out.clip)).subarray(44),raw.subarray(0,128000))
await assert.rejects(store.enroll(m,{...selection,request:randomUUID()}),/in use/)
await assert.rejects(store.enroll(m,{...selection,name:'New'}),/different selection/)
const second=await store.enroll(m,{...selection,name:'Bright',request:randomUUID(),makeDefault:true,select:false})
assert.equal(store.info().clip,second.clip)
assert.equal(store.picked(fromChat.request),out.clip)
assert.equal((await store.read(m,1)).transcript,'Original browser')
console.log('PASS PC-sealed profile, exact PCM, restart, selection, distinct default, collision and original intact')
db.exec(`ALTER TABLE voice_profiles RENAME TO voice_profiles_new;
 CREATE TABLE voice_profiles(device TEXT,clip TEXT,name TEXT COLLATE NOCASE,hash TEXT,at INTEGER,seconds REAL,PRIMARY KEY(device,clip),UNIQUE(device,name));
 INSERT INTO voice_profiles SELECT device,clip,name,hash,at,seconds FROM voice_profiles_new ORDER BY rowid;
 DROP TABLE voice_profiles_new;`)
store=open()
assert.deepEqual(store.list('Cyrus').map(p=>p.clip),[out.clip,second.clip])
assert.equal(store.info().clip,second.clip)
const riley={...await make('Bright',5),profilePerson:'Riley'}
await store.retain(riley)
const rileyClip=riley.dictations[0].id
assert.equal(store.info(rileyClip).person,'Riley')
assert.equal(store.info('Bright').clip,second.clip)
assert.equal(store.info(undefined,'Riley').clip,rileyClip)
assert.deepEqual(store.list('Cyrus').map(p=>p.clip),[out.clip,second.clip])
await assert.rejects(store.retain({...riley,profilePerson:'Cyrus'}),/in use|another profile/)
console.log('PASS existing voices migrate into Cyrus and a second person can save the same voice name with an independent default')
who={device:'NEW',keys:reader}
await assert.rejects(store.read(m))
db.close()
console.log('PASS encrypted archive reload, edited wording, independent segments, explicit sample enrollment and deletion, replacement pairing')
