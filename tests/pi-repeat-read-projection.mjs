import assert from 'node:assert/strict';
import {projectRepeatedNeutrinoReads,validRepeatReadCutoff} from '../messages/pi-repeat-read-projection.mjs';
import {createLocalPiRuntime,isLocalPiProfile,isMacPiProfile,validPiProvider} from '../messages/pi-local-provider.mjs';
const cutoff=1798195000000; // synthetic test-only fixed epoch
const assistant=(id,name,args)=>({role:'assistant',content:[{type:'toolCall',id,name,arguments:args}],timestamp:cutoff+1});
const result=(id,name,text,isError=false)=>({role:'toolResult',toolCallId:id,toolName:name,isError,content:[{type:'text',text}],timestamp:cutoff+2,durationMs:1});
const pair=(id,name,args,text,error=false)=>[assistant(id,name,args),result(id,name,text,error)];
const read={command:{op:'table-read',table:'fixture-table'}};
const readReorder={command:{table:'fixture-table',op:'table-read'}};
const readOther={command:{op:'table-read',table:'another-table'}};
const fullItem={command:{op:'table-read',id:'fixture-item'}};
const save={command:{op:'table-save',base:1,item:{id:'fixture-item',body:'synthetic'}}};
const work={};
const oldTable=JSON.stringify({table:'fixture-table',total:5,items:Array.from({length:5},(_,i)=>({id:'fixture-item-'+i,title:'Fixture item '+i,body:'Synthetic unchanged public test fixture. '.repeat(13),revision:1,code:i===0?'AZURE-FEN-291':'ITEM-'+i}))});
const changedTable=JSON.stringify({...JSON.parse(oldTable),items:JSON.parse(oldTable).items.map((x,i)=>i?x:{...x,revision:2,code:'CHANGED-432'})});
const fullWork=JSON.stringify({enabled:true,counts:{running:0,queued:0},active:[],attention:Array.from({length:11},(_,i)=>({id:'work-'+i,title:'Synthetic work '+i,stage:'Waiting',detail:'Same work remains open. '.repeat(5)}))});
const bad=JSON.stringify({error:'fixture failure'});
const base={systemPrompt:'Synthetic only',tools:[],messages:[
 {role:'user',content:'Fixture reads',timestamp:0},
 ...pair('a','workspace_table',read,oldTable),
 ...pair('b','workspace_table',readReorder,oldTable),
 ...pair('c','workspace_table',read,changedTable),
 ...pair('d','workspace_table',read,changedTable),
 ...pair('e','workspace_table',readOther,oldTable),
 ...pair('f','workspace_table',save,oldTable),
 ...pair('g','workspace_table',save,oldTable),
 ...pair('h','workspace_table',fullItem,oldTable),
 ...pair('i','workspace_table',fullItem,oldTable),
 ...pair('j','workspace_table',read,bad,true),
 ...pair('k','workspace_table',read,bad,true),
 ...pair('l','work_status',work,fullWork),
 ...pair('m','work_status',work,fullWork),
 ...pair('n','other_tool',work,fullWork),
 ...pair('o','other_tool',work,fullWork),
 result('missing','workspace_table',oldTable)
]};
const originalJSON=JSON.stringify(base),projected=projectRepeatedNeutrinoReads(base,cutoff);
assert.equal(JSON.stringify(base),originalJSON,'Original SDK context must not be changed');
assert.equal(projected.systemPrompt,base.systemPrompt);assert.equal(projected.tools,base.tools);assert.equal(projected.messages.length,base.messages.length);
const get=(ctx,id)=>ctx.messages.find(m=>m.role==='toolResult'&&m.toolCallId===id);
const payload=(ctx,id)=>JSON.parse(get(ctx,id).content[0].text);
for(const id of ['a','c','e','f','g','h','i','j','k','l','n','o','missing'])assert.equal(get(projected,id),get(base,id),'Unique/full/error/mutation/unsupported: '+id);
for(const [id,prior] of [['b','a'],['d','c'],['m','l']]){
 const p=payload(projected,id);assert.equal(p.result_unchanged,true);assert.equal(p.identical_to_visible_full_result.tool_call_id,prior);
 const {content,...meta}=get(projected,id),{content:sourceContent,...sourceMeta}=get(base,id);assert.deepEqual(meta,sourceMeta);
 assert.equal(payload(projected,prior).items?.[0]?.code??'work',JSON.parse(get(base,id).content[0].text).items?.[0]?.code??'work');
}
const resolved=(ctx,id)=>{const v=payload(ctx,id);return v.result_unchanged?payload(ctx,v.identical_to_visible_full_result.tool_call_id):v};
assert.equal(resolved(projected,'b').items[0].code,'AZURE-FEN-291');
assert.equal(resolved(projected,'d').items[0].code,'CHANGED-432');
assert.deepEqual(resolved(projected,'m'),JSON.parse(fullWork));
// Prior full result absent from the outgoing context (for example after compaction).
const compacted={...base,messages:[...pair('b','workspace_table',read,oldTable)]};
assert.equal(projectRepeatedNeutrinoReads(compacted,cutoff),compacted);
const detail={messages:[...pair('u','workspace_table',fullItem,oldTable),...pair('v','workspace_table',fullItem,oldTable)]};
assert.equal(projectRepeatedNeutrinoReads(detail,cutoff),detail);
const malformed={messages:[...pair('x','workspace_table',read,oldTable),...pair('x','workspace_table',read,oldTable),...pair('y','workspace_table',read,oldTable)]};
assert.equal(projectRepeatedNeutrinoReads(malformed,cutoff),malformed);
// Prefix remains stable as new results append; no global cache or hidden state.
const more={...base,messages:[...base.messages,...pair('z','workspace_table',read,changedTable)]};
const projectedMore=projectRepeatedNeutrinoReads(more,cutoff);
assert.deepEqual(projectedMore.messages.slice(0,projected.messages.length),projected.messages);
assert.deepEqual(projectRepeatedNeutrinoReads(base,cutoff),projected);
assert.equal(projectRepeatedNeutrinoReads(projected,cutoff),projected);
const syntheticPair={messages:[...pair('ta','workspace_table',read,oldTable),...pair('wa','work_status',work,fullWork),...pair('tb','workspace_table',read,oldTable),...pair('wb','work_status',work,fullWork)]};
const projectedPair=projectRepeatedNeutrinoReads(syntheticPair,cutoff);
const bytes0=Buffer.byteLength(JSON.stringify(syntheticPair)),bytes1=Buffer.byteLength(JSON.stringify(projectedPair));
assert(bytes1<bytes0);
// Both Neutrino observer and the no-observer path project; Glimmer/foreign
// models never project. Public progress stays unchanged and private thinking
// events are not emitted to the observer.
for(const [id,provider,withObserver,wantProjection,configuredCutoff] of [['neutrino-2','th-mac-neutrino',true,true,cutoff],['neutrino-2','th-mac-neutrino',false,true,cutoff],['neutrino-2','th-mac-neutrino',true,false,undefined],['neutrino-2','th-mac-neutrino',false,false,'invalid'],['glimmer','th-local-llama',true,false,cutoff]]){
 const model={id,provider},observed=[],captured=[];
 const stream={async *[Symbol.asyncIterator](){yield {type:'start'};yield {type:'thinking_start'};yield {type:'thinking_delta',delta:'PRIVATE_FIXTURE'};yield {type:'text_delta',delta:'Visible fixture'}},result:async()=>({})};
 const stub={registerProvider(){},getModel:()=>model,streamSimple(requestModel,context){captured.push(context);return stream},async dispose(){}};
 const runtime=await createLocalPiRuntime({ModelRuntime:{create:async()=>stub}},{InMemoryCredentialStore:class{},InMemoryModelsStore:class{}},{model:id,baseUrl:'http://127.0.0.1:18791/v1',apiKey:'synthetic',contextWindow:131072,repeatReadProjectionSince:configuredCutoff},withObserver?x=>observed.push(x):undefined);
 for await(const e of runtime.streamSimple(model,syntheticPair,{})){}
 const foreign={id:'other-model',provider:'other-provider'};
 for await(const e of runtime.streamSimple(foreign,syntheticPair,{})){}
 assert.deepEqual(captured[0],wantProjection?projectedPair:syntheticPair);
 assert.equal(captured[1],syntheticPair);
 assert.deepEqual(observed,withObserver?[{stage:'Reading prompt.'},{text:'Visible fixture',stage:'Writing.'}]:[]);
 await runtime.dispose();
}
console.log('PASS exact matching read projection, changed/unique/error/mutation/full item/compacted context preservation, stable prefix, Neutrino-only observer integration, synthetic retrieval equivalence',JSON.stringify({duplicatePairOriginalBytes:bytes0,projectedBytes:bytes1,savedBytes:bytes0-bytes1}));


// Immutable activation boundary: all old byte-for-byte messages stay full,
// can anchor newer exact repeats, and survive fresh module/runtime replay.
// Invalid/missing dates never compact and never make an old prefix change.
const oldStamp=(messages,timestamp)=>messages.map(m=>({...m,timestamp}));
const oldHistory=[
 ...oldStamp(pair('pre-a','workspace_table',read,oldTable),cutoff-5),
 ...oldStamp(pair('pre-b','workspace_table',read,oldTable),cutoff),
 ...oldStamp(pair('pre-work','work_status',work,fullWork),cutoff)
];
const afterActivation=[
 ...pair('new-a','workspace_table',read,oldTable),
 ...pair('new-work','work_status',work,fullWork),
 ...pair('new-changed','workspace_table',read,changedTable),
 ...pair('new-changed-repeat','workspace_table',read,changedTable)
];
const boundary={systemPrompt:'Synthetic activation boundary',messages:[...oldHistory,...afterActivation,
 ...pair('bad-date','workspace_table',read,oldTable).map(m=>({...m,timestamp:'not a date'})),
 ...pair('missing-date','workspace_table',read,oldTable).map(({timestamp,...m})=>m),
 ...pair('zero-date','workspace_table',read,oldTable).map(m=>({...m,timestamp:0})),
]};
const oldContext={...boundary,messages:oldHistory};
assert.equal(projectRepeatedNeutrinoReads(oldContext,cutoff),oldContext);
for(const invalid of [undefined,null,0,-1,NaN,Infinity,'1798195000000',1.5,8640000000000001]){
 assert.equal(validRepeatReadCutoff(invalid),false);assert.equal(projectRepeatedNeutrinoReads(boundary,invalid),boundary);
}
assert(validRepeatReadCutoff(cutoff));const boundaryOut=projectRepeatedNeutrinoReads(boundary,cutoff);
assert.equal(JSON.stringify(boundaryOut.messages.slice(0,oldHistory.length)),JSON.stringify(oldHistory));
assert.equal(payload(boundaryOut,'new-a').identical_to_visible_full_result.tool_call_id,'pre-a');
assert.equal(payload(boundaryOut,'new-work').identical_to_visible_full_result.tool_call_id,'pre-work');
assert.equal(get(boundaryOut,'new-changed'),get(boundary,'new-changed'));
assert.equal(payload(boundaryOut,'new-changed-repeat').identical_to_visible_full_result.tool_call_id,'new-changed');
for(const id of ['bad-date','missing-date','zero-date'])assert.equal(get(boundaryOut,id),get(boundary,id));
const {projectRepeatedNeutrinoReads:replay}=await import('../messages/pi-repeat-read-projection.mjs?restart-fixture');
assert.deepEqual(replay(structuredClone(boundary),cutoff),boundaryOut);
const afterCompaction={...boundary,messages:[...pair('kept-new','workspace_table',read,oldTable),...pair('new-repeat','workspace_table',read,oldTable)]};
const compactedOut=replay(afterCompaction,cutoff);
assert.equal(get(compactedOut,'kept-new'),get(afterCompaction,'kept-new'));
assert.equal(payload(compactedOut,'new-repeat').identical_to_visible_full_result.tool_call_id,'kept-new');
console.log('PASS fixed activation epoch preserves all old bytes, invalid dates stay full, restart replay and compaction preserve correct anchors');


// Exercise the actual owner-profile parser with synthetic configuration only;
// use no real profile file. Check both named runtime paths forward the value.
const {readFileSync}=await import('node:fs');
const {resolve:resolvePath,isAbsolute}=await import('node:path');
const src=readFileSync(new URL('../messages/pi-agent-chat.mjs',import.meta.url),'utf8');
const begin=src.indexOf('export async function readOwnerProfiles(){');
const end=src.indexOf('\n// Pi is another worker kind',begin);
assert(begin>=0&&end>begin);
const parse=src.slice(begin,end).replace('export async function','async function');
const syntheticProfiles=[
 {id:'10000000-0000-4000-8000-000000000001',name:'Synthetic Neutrino active',provider:'th-mac-neutrino',model:'neutrino-2',runtime:'durable',repeatReadProjectionSince:cutoff},
 {id:'10000000-0000-4000-8000-000000000002',name:'Synthetic Neutrino missing',provider:'th-mac-neutrino',model:'neutrino-2',runtime:'durable'},
 {id:'10000000-0000-4000-8000-000000000003',name:'Synthetic Neutrino invalid',provider:'th-mac-neutrino',model:'neutrino-2',runtime:'durable',repeatReadProjectionSince:'invalid'},
 {id:'10000000-0000-4000-8000-000000000004',name:'Synthetic Glimmer',provider:'th-local-llama',model:'glimmer',runtime:'durable',repeatReadProjectionSince:cutoff},
 {id:'10000000-0000-4000-8000-000000000005',name:'Synthetic API',provider:'openrouter',model:'synthetic-model',runtime:'durable',repeatReadProjectionSince:cutoff}
];
const uuid=id=>typeof id==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id);
const profileLoader=new Function('readFile','ownerProfilesPath','uuid','validPiProvider','isLocalPiProfile','isMacPiProfile','validRepeatReadCutoff','projectRoot','resolve','isAbsolute',parse+'\nreturn readOwnerProfiles;');
const configured=await profileLoader(async()=>JSON.stringify(syntheticProfiles),'synthetic-only',uuid,validPiProvider,isLocalPiProfile,isMacPiProfile,validRepeatReadCutoff,process.cwd(),resolvePath,isAbsolute)();
assert.equal(configured[0].repeatReadProjectionSince,cutoff);
for(const p of configured.slice(1))assert(!Object.hasOwn(p,'repeatReadProjectionSince'));
const forward='operation.localRuntime=await loadLocalRuntime(isMacPiProfile(p)?{...operation.localLease,repeatReadProjectionSince:p.repeatReadProjectionSince}:operation.localLease);';
assert.equal(src.split(forward).length-1,2);
console.log('PASS synthetic actual owner-profile admission accepts only valid Neutrino epoch and both runtime construction paths forward it');

// Real installed Pi SDK, with a synthetic loopback transport only. Verify that
// the references survive openai-completions normalization and preserve values.
const {createServer}=await import('node:http');
const {randomUUID}=await import('node:crypto');
const {pathToFileURL}=await import('node:url');
const {resolve}=await import('node:path');
const {existsSync}=await import('node:fs');
const sdkRoot=existsSync(resolve('messages/node_modules/@earendil-works/pi-coding-agent/dist/index.js'))?'messages/node_modules':'work/puli-pi-sdk-check/node_modules';
const pi=await import(pathToFileURL(resolve(sdkRoot,'@earendil-works/pi-coding-agent/dist/index.js')).href);
const ai=await import(pathToFileURL(resolve(sdkRoot,'@earendil-works/pi-ai/dist/index.js')).href);
const token=randomUUID();const seen=[];let wireError;
const usage={input:100,output:1,cacheRead:0,cacheWrite:0,totalTokens:101,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}};
const wireContext={systemPrompt:'Synthetic fixture only.',tools:[{name:'workspace_table',description:'Read synthetic workspace fixture.',parameters:{type:'object',properties:{command:{type:'object'}},required:['command']}},{name:'work_status',description:'Read synthetic work fixture.',parameters:{type:'object',properties:{}}}],messages:[
 {role:'user',content:'Fixture table checks.',timestamp:0},
 ...pair('call_a','workspace_table',read,oldTable),...pair('call_b','workspace_table',readReorder,oldTable),...pair('call_c','workspace_table',read,changedTable),...pair('call_d','workspace_table',read,changedTable),
 ...pair('call_e','work_status',work,fullWork),...pair('call_f','work_status',work,fullWork),
 {role:'user',content:'Give both old and new codes, and number of items in current work.',timestamp:3}
].map(m=>m.role==='assistant'?{...m,api:'openai-completions',provider:'th-mac-neutrino',model:'neutrino-2',usage,stopReason:'toolUse'}:m)};
const expected={old:'AZURE-FEN-291',current:'CHANGED-432',workItems:11};
const server=createServer(async(req,res)=>{
 try{
  let raw='';for await(const c of req)raw+=c;const body=JSON.parse(raw||'{}');
  assert.equal(req.url,'/v1/chat/completions');assert.equal(req.headers.authorization,'Bearer '+token);assert.equal(body.model,'neutrino-2');
  const toolMessages=body.messages.filter(x=>x.role==='tool'), ids=toolMessages.map(x=>x.tool_call_id);
  assert.deepEqual(ids,['call_a','call_b','call_c','call_d','call_e','call_f']);
  const parse=id=>JSON.parse(toolMessages.find(x=>x.tool_call_id===id).content);
  for(const [id,source] of [['call_b','call_a'],['call_d','call_c'],['call_f','call_e']]){
   const value=parse(id);assert(value.result_unchanged);assert.equal(value.identical_to_visible_full_result.tool_call_id,source);
  }
  const deref=id=>{const v=parse(id);return v.result_unchanged?parse(v.identical_to_visible_full_result.tool_call_id):v};
  const answer={old:deref('call_b').items[0].code,current:deref('call_d').items[0].code,workItems:deref('call_f').attention.length};
  assert.deepEqual(answer,expected);seen.push({wireTools:ids.length,full:toolMessages.filter(x=>!JSON.parse(x.content).result_unchanged).length,unchanged:toolMessages.filter(x=>JSON.parse(x.content).result_unchanged).length});
  res.writeHead(200,{'Content-Type':'text/event-stream'});
  const emit=(delta,finish_reason=null)=>res.write('data: '+JSON.stringify({id:'mock-wire',object:'chat.completion.chunk',created:1,model:'neutrino-2',choices:[{index:0,delta,finish_reason}]})+'\n\n');
  emit({role:'assistant'});emit({content:JSON.stringify(answer)});emit({},'stop');res.end('data: [DONE]\n\n');
 }catch(e){wireError=e;res.writeHead(500);res.end('Synthetic fixture error');}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));let runtime;
try{
 runtime=await createLocalPiRuntime(pi,ai,{baseUrl:'http://127.0.0.1:'+server.address().port+'/v1',apiKey:token,contextWindow:131072,model:'neutrino-2',repeatReadProjectionSince:cutoff});
 const model=runtime.getModel('th-mac-neutrino','neutrino-2');assert(model);
 const stream=runtime.streamSimple(model,wireContext,{reasoning:'high'});
 for await(const event of stream){}
 if(wireError)throw wireError;
 const value=await stream.result();assert.equal(value.stopReason,'stop');assert.deepEqual(JSON.parse(value.content.filter(x=>x.type==='text').map(x=>x.text).join('')),expected);
 assert.equal(seen.length,1);console.log('PASS actual installed Pi SDK serialized full results, references, changed values, and exact synthetic retrieval:',JSON.stringify(seen));
}finally{await runtime?.dispose();await new Promise(r=>server.close(r));}