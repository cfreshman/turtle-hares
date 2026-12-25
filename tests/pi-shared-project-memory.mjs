import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const repo=process.cwd(),base=resolve(dirname(fileURLToPath(import.meta.url)),'..'),url=p=>pathToFileURL(resolve(repo,p)).href;
const path=resolve(base,'messages/pi-project-memory.mjs');
const {piProjectMemory}=await import(pathToFileURL(path).href);
const rules=await readFile(resolve(repo,'AGENTS.md'),'utf8');
const fixture=[{name:'fixture-core',layer:'core',note:'Exact synthetic memory text.',source:'fixture',updated:1}];
let reads=0,allowed=true;
const direct=piProjectMemory({readRules:async()=>rules,authorize:async()=>{if(!allowed)throw Error('Not authorized')},loadCore:async()=>{reads++;return fixture}});
assert.equal(await direct.sections[0].render(),rules);
const initial=await direct.sections[1].render();assert(initial.includes(JSON.stringify(fixture)));assert(initial.includes('contextual notes are retrieved on demand'));assert.equal(await direct.sections[1].render(),initial);assert.equal(reads,1);
const result={content:[{type:'text',text:JSON.stringify({id:'job',coreMemory:fixture,query:'fixture request'})}]};
const projected=JSON.parse(direct.omitDuplicateCore(result).content[0].text);assert.equal(projected.coreMemory,undefined);assert.equal(projected.query,'fixture request');assert(projected.coreMemoryIncluded);
const different={content:[{type:'text',text:JSON.stringify({coreMemory:[{...fixture[0],note:'changed'}]})}]};assert.equal(direct.omitDuplicateCore(different),different);
direct.refreshCore();assert.equal(direct.omitDuplicateCore(result),result);await direct.sections[1].render();assert.equal(reads,2);allowed=false;await assert.rejects(direct.sections[1].render(),/Not authorized/);
const sdkRoot='work/dot-pi-durable/node_modules/@earendil-works';
const sdk=await import(url(sdkRoot+'/pi-durable/dist/index.js'));
const {BACKGROUND_CONTEXT:ctx}=await import(url(sdkRoot+'/chord/dist/context/index.js'));
const {createModels}=await import(url(sdkRoot+'/pi-ai/dist/models.js'));
const {openaiProvider}=await import(url(sdkRoot+'/pi-ai/dist/providers/openai.js'));
const {createAssistantMessageEventStream}=await import(url(sdkRoot+'/pi-ai/dist/index.js'));
const src=(await readFile(resolve(base,'messages/pi-durable-mcp.mjs'),'utf8'))
 .replace("'../control/tool-discovery.mjs'",JSON.stringify(url('control/tool-discovery.mjs')))
 .replace("'./pi-local-provider.mjs'",JSON.stringify(url('messages/pi-local-provider.mjs')))
 .replace("'./pi-tool-index.mjs'",JSON.stringify(url('messages/pi-tool-index.mjs')))
 .replace("'./pi-project-memory.mjs'",JSON.stringify(pathToFileURL(path).href))
 .replace('createRequire(import.meta.url)','createRequire('+JSON.stringify(url('messages/pi-durable-mcp.mjs'))+')');
const {createScopedDurableMcp}=await import('data:text/javascript;base64,'+Buffer.from(src).toString('base64'));
const profiles=[
 {id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',provider:'openrouter',model:'fixture',workspace:repo},
 {id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',provider:'th-local-llama',model:'glimmer',runtime:'durable',workspace:repo},
 {id:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',provider:'th-mac-neutrino',model:'neutrino-2',runtime:'durable',workspace:repo}
];
const tools=['memory_core','memory_search','memory_list','memory_put','memory_forget','read_local_task'].map(name=>({name,description:name,inputSchema:{type:'object',properties:{}},annotations:{readOnlyHint:name!=='memory_put'}}));
for(const [i,profile] of profiles.entries()){
 const owner={device:'fixture-owner'},job={id:'dddddddd-dddd-4ddd-8ddd-dddddddddddd',phone:{device:owner.device},desktop:{worker:{kind:'pi',threadId:profile.id,model:profile.model}}};
 let count=0;const client={listTools:async()=>({tools}),callTool:async({name})=>{assert.equal(name,'memory_core');count++;return {content:[{type:'text',text:JSON.stringify({items:fixture})}]}}};
 const scheduled=i===2;
 const binding=await createScopedDurableMcp({sdk,client,profile,owner,isCurrent:()=>true,currentJobs:()=>scheduled?[]:[job],authorizeJob:j=>j===job,...(scheduled?{automationRun:'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',authorizeAutomation:async()=>true}:{})});
 const model={...openaiProvider().getModels().find(x=>x.id==='gpt-4.1-mini'),id:profile.model,name:'Fixture',provider:profile.provider,cost:{input:0,output:0,cacheRead:0,cacheWrite:0}};
 const models=createModels();let seen=[];
 function stream(m,c){
  seen.push(c);const s=createAssistantMessageEventStream(),answer={role:'assistant',content:[{type:'text',text:'offline fixture only'}],api:m.api,provider:m.provider,model:m.id,timestamp:Date.now(),usage:{input:1,output:1,cacheRead:0,cacheWrite:0,totalTokens:2,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}},stopReason:'stop'};
  queueMicrotask(()=>{s.push({type:'start',partial:answer});s.push({type:'done',reason:'stop',message:answer})});return s
 }
 models.setProvider({id:profile.provider,name:'Fixture',auth:{apiKey:{name:'Fixture',resolve:async()=>({auth:{apiKey:'fixture'}})}},getModels:()=>[model],getDefaultModelId:()=>model.id,stream,streamSimple:stream,chatApis:[model.api]});
 const h=await sdk.Harness.open(new sdk.MemoryStorage(),{models,registry:binding.registry},ctx);
 try{
  const root=await h.root(ctx,{agent:{model:{provider:profile.provider,modelId:model.id},instructions:'Offline fixture'}});
  const agent=await root.agent(ctx);assert(agent.sections.some(s=>s.key==='project_rules'));assert(agent.sections.some(s=>s.key==='core_memory'));
  for(let j=0;j<2;j++){const sub=await root.submit({type:'input',content:'Offline synthetic fixture '+j,requestId:'fixture-'+i+'-'+j},ctx);const settled=await sub.wait(ctx);assert.equal(settled.status,'done');await root.commit(tx=>tx.entry(sdk.AssistantEntry,settled.answer),ctx)}
  assert.equal(seen.length,2);assert.equal(count,1);
  for(const context of seen){
   const sys=context.messages.filter(m=>m.role==='system');const r=sys.filter(m=>m.sections?.project_rules),c=sys.filter(m=>m.sections?.core_memory);
   assert.equal(r.length,1);assert.equal(c.length,1);
   assert.equal(r[0].sections.project_rules,'<project_rules>\n'+rules+'\n</project_rules>');
   assert(c[0].sections.core_memory.includes(JSON.stringify(fixture)));
   assert(!context.messages.filter(m=>m.role==='user').some(m=>JSON.stringify(m).includes('fixture-core')));
  }
 }finally{await h.close(ctx)}
 console.log('PASS',profile.provider,scheduled?'scheduled':'ordinary','one unchanged rules/core system section across two genuine SDK synthetic generations; no real model or contextual search');
}
console.log(JSON.stringify({verifiedRulesChars:rules.length,rulesSha:createHash('sha256').update(rules).digest('hex'),coreFixtureCount:fixture.length,allProfiles:'PASS'}))
