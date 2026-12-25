import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {chatDiagnostics,safePiFailure,classifyPiFailure} from '../control/chat-diagnostics.mjs';

const db=new DatabaseSync(':memory:');
db.exec('CREATE TABLE phone_receipts(device TEXT,message TEXT,job TEXT); CREATE TABLE jobs(id TEXT,data TEXT); CREATE TABLE updates(seq INTEGER,id TEXT,kind TEXT,at INTEGER);');
const message='00000000-0000-4000-8000-000000000001',other='00000000-0000-4000-8000-000000000002',job='00000000-0000-4000-8000-000000000003';
let current='paired';const mobile={currentDevice:()=>current,owns:d=>d===current,piDiagnostic:()=>({state:'failed',failure:safePiFailure('start-turn',429,100)})};
db.prepare('INSERT INTO phone_receipts VALUES(?,?,?)').run(current,message,job);
db.prepare('INSERT INTO jobs VALUES(?,?)').run(job,JSON.stringify({id:job,type:'controller',status:'answered',updated:300,query:'private transcript',phone:{message,device:current,ack:{body:'private'},sent:true},desktop:{state:'delivered',worker:{kind:'pi',state:'acknowledged',sentAt:100,acknowledgedAt:120}},work:{state:'blocked',title:'private context'}}));
for(let n=0;n<103;n++)db.prepare('INSERT INTO updates VALUES(?,?,?,?)').run(n,job,'answered',n);
const d=await chatDiagnostics({db,mobile},message);
assert.equal(d.job,job); assert.equal(d.timeline.length,100); assert.ok(d.truncated);
assert.equal(d.pi.failure.stage,'start-turn'); assert.equal(d.pi.failure.status,429);
assert.equal(d.outcome,'reply-recorded-with-pi-error');
mobile.piDiagnostic=()=>({state:'done'});
assert.equal((await chatDiagnostics({db,mobile},message)).outcome,'reply-recorded');
const row=JSON.parse(db.prepare('SELECT data FROM jobs WHERE id=?').get(job).data);
delete row.phone.sent;
db.prepare('UPDATE jobs SET data=? WHERE id=?').run(JSON.stringify(row),job);
assert.equal((await chatDiagnostics({db,mobile},message)).outcome,'answer-without-recorded-reply');
mobile.piDiagnostic=()=>({state:'failed',failure:safePiFailure('resume-turn',503,200)});
assert.equal((await chatDiagnostics({db,mobile},message)).outcome,'pi-failed-before-recorded-reply');
assert.ok(!JSON.stringify(d).includes('private')); assert.equal((await chatDiagnostics({db,mobile},other)).state,'no-recorded-job');
current='other-device'; assert.equal((await chatDiagnostics({db,mobile},message)).state,'no-recorded-job');
current='paired'; mobile.piDiagnostic=async()=>{current='other-device';return {state:'failed'}};
await assert.rejects(chatDiagnostics({db,mobile},message),/Pairing changed/);
assert.equal(safePiFailure('secret message',999,0).stage,'unknown');assert.equal(safePiFailure('secret message',999,0).status,undefined);
db.close();console.log('PASS bounded read-only correlation, no private payloads, pairing change, sanitized Pi failure.');

const secret='PRIVATE_FIXTURE_TOKEN'
const provider=classifyPiFailure({errorMessage:'HTTP 429: '+secret},77,{stage:'start-turn',assistant:true})
assert.equal(provider.category,'provider');assert.equal(provider.code,'rate-limit');assert.equal(provider.status,429)
const network=classifyPiFailure({cause:{code:'ECONNREFUSED',message:secret}},77,{stage:'start-turn'})
assert.equal(network.category,'transport');assert.equal(network.code,'connection-refused')
const sessionFailure=classifyPiFailure(new Error(secret),77,{stage:'start-turn',hint:'session-setup'})
assert.equal(sessionFailure.category,'session');assert.equal(sessionFailure.code,'session-setup')
const unknown=classifyPiFailure({code:secret,message:secret},77,{stage:'start-turn'})
assert.equal(unknown.category,'unknown');assert.equal(unknown.code,undefined)
assert.ok(!JSON.stringify([provider,network,sessionFailure,unknown]).includes(secret))
assert.equal(safePiFailure('start-turn',429,1,{category:secret,code:secret}).category,undefined)
console.log('PASS safe provider, transport, session and unknown classification.')