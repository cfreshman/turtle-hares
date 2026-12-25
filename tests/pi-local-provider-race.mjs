import assert from 'node:assert/strict';
import http from 'node:http';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {randomUUID} from 'node:crypto';
import {existsSync} from 'node:fs';
import {compactionPolicy} from '../work/dot-pi-durable/node_modules/@earendil-works/pi-durable/dist/harness/compaction.js';
import {localCompaction,createLocalPiRuntime} from '../messages/pi-local-provider.mjs';
import {makeNeutrinoRelay,loadRelayToken} from '../KioskArchive/neutrino-relay.mjs';
const runtimePackage=['messages','work/puli-pi-sdk-check'].map(p=>join(process.cwd(),p,'node_modules','@earendil-works','pi-coding-agent','dist','index.js')).find(existsSync);
assert(runtimePackage);const pi=await import(pathToFileURL(runtimePackage).href),ai=await import(pathToFileURL(join(dirname(runtimePackage),'..','..','pi-ai','dist','index.js')).href);
for(const context of [32768,131072]){
 const cfg=localCompaction(context);
 assert.equal(cfg.backgroundTokens,0);
 assert.equal(cfg.reserveTokens,Math.floor(context/4));
 assert.equal(cfg.keepRecentTokens,Math.floor(context/3));
 const policy=compactionPolicy({compaction:{enabled:true,...cfg}},{provider:'th-mac-neutrino',modelId:'neutrino-2'},undefined);
 assert.equal(policy.enabled,true);
 assert.equal(policy.backgroundTokens,0);
 assert.equal(context-policy.reserveTokens,context*0.75);
}
const file=join(mkdtempSync(join(tmpdir(),'th-neutrino-provider-race-')),'token');
const relay=makeNeutrinoRelay({keyFile:file,port:0,managementRoot:null});
const remote=http.createServer(async(req,res)=>{if(!await relay.handle(req,res)){res.writeHead(404);res.end()}});
await new Promise(r=>remote.listen(0,'127.0.0.1',r));
while(!relay.address())await new Promise(r=>setTimeout(r,5));
const proxy='http://127.0.0.1:'+relay.address().port,mac='http://127.0.0.1:'+remote.address().port,worker=randomUUID(),token=loadRelayToken(file);
const headers={'Content-Type':'application/json','Authorization':'Bearer '+token};
const post=(path,data)=>fetch(mac+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
const valid={model:'neutrino-2',stream:true,messages:[{role:'user',content:'synthetic fixture'}]};
const body=JSON.stringify(valid);
const request=input=>fetch(proxy+'/v1/chat/completions',{method:'POST',headers,body:JSON.stringify(input)});
const poll=async()=>(await (await post('/neutrino_poll',{worker,model:'neutrino-2',context:131072})).json()).job;
async function nextJob(){for(let n=0;n<400;n++){const j=await poll();if(j)return j;await new Promise(r=>setTimeout(r,5));}throw Error('Fixture relay never got job')}
async function finish(j,text){assert.equal((await post('/neutrino_chunk',{id:j.id,worker,seq:0,kind:'chunk',data:Buffer.from(text).toString('base64')})).status,200);assert.equal((await post('/neutrino_chunk',{id:j.id,worker,seq:1,kind:'done'})).status,200);}
let runtime;
try{
 await poll();assert(relay.state().available);
 for(const bad of [{...valid,model:'wrong'},{...valid,stream:false},{...valid,messages:[]}]){
   assert.equal((await request(bad)).status,400);
 }
 // Expect:100-continue ensures the held valid request reaches the HTTP handler
 // before another request claims the engine. Its body is intentionally delayed.
 let held;const heldResult=new Promise((resolve,reject)=>{held=http.request(proxy+'/v1/chat/completions',{method:'POST',headers:{...headers,'Expect':'100-continue','Content-Length':Buffer.byteLength(body)}},res=>{let s='';res.on('data',x=>s+=x);res.on('end',()=>resolve({status:res.statusCode,body:JSON.parse(s)}))});held.on('error',reject);});
 await new Promise((resolve,reject)=>{held.once('continue',resolve);held.once('error',reject);held.flushHeaders()});
 const ownerReq=request(valid),ownerRes=await ownerReq;
 assert.equal(ownerRes.status,200);assert(relay.state().busy);
 held.end(body);const conflict=await heldResult;assert.equal(conflict.status,503);assert.equal(conflict.body.error,'Mac model unavailable or busy');
 assert.equal((await request(valid)).status,503);
 const j=await nextJob();assert.equal(j.body.model,'neutrino-2');await finish(j,'data: [DONE]\n\n');assert.equal(await ownerRes.text(),'data: [DONE]\n\n');
 assert(!relay.state().busy);
 // Actual installed Pi provider serializes real OpenAI-shaped payloads, but
 // the only inference endpoint here is this ephemeral mock relay.
 runtime=await createLocalPiRuntime(pi,ai,{baseUrl:proxy+'/v1',apiKey:token,contextWindow:131072,model:'neutrino-2'});
 const model=runtime.getModel('th-mac-neutrino','neutrino-2');assert.equal(model.contextWindow,131072);assert.equal(model.maxTokens,131072);
 const stream=runtime.streamSimple(model,{systemPrompt:'Fixture.',messages:[{role:'user',content:'Synthetic call only.',timestamp:1}],tools:[{name:'fixture_tool',description:'Synthetic only.',parameters:{type:'object',properties:{value:{type:'number'}},required:['value']}}]},{reasoning:'high'});
 const actual=await nextJob();
 assert.equal(actual.body.model,'neutrino-2');assert.equal(actual.body.stream,true);assert.equal(actual.body.reasoning_effort,'high');assert(actual.body.messages.length>0);assert.equal(actual.body.tools[0].function.name,'fixture_tool');
 const packet=(delta,finish_reason=null)=>'data: '+JSON.stringify({id:'mock',object:'chat.completion.chunk',created:1,model:'neutrino-2',choices:[{index:0,delta,finish_reason}]})+'\n\n';
 await finish(actual,packet({role:'assistant'})+packet({content:'Synthetic result.'})+packet({},'stop')+'data: [DONE]\n\n');
 for await(const event of stream){}
 const reply=await stream.result();assert.notEqual(reply.stopReason,'error');assert.equal(reply.content.find(x=>x.type==='text').text,'Synthetic result.');assert(!relay.state().busy);
 console.log('PASS: single-engine background compaction disabled; blocking policy and full context preserved; deterministic dual-body race returns 503; real invalid inputs return 400; installed Pi request and SSE stream validated at 131072 context, no actual model inference.');
}finally{await runtime?.dispose();relay.close();remote.close()}
