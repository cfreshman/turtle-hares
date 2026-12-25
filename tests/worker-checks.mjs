import {teamRun,contextFor} from '../team.mjs';
import assert from 'node:assert/strict';
const m={id:'qwen4',think:true,ctx:1048576,name:'Qwen4'};
const w={id:'spark4',worker:true,workerCtx:65536,ctx:65536,think:true,name:'Spark'};
const sub={id:1,parent:0,title:'inspect',brief:'Find the record.',handoffs:[],results:[]};
const board={steering:[],tasks:[]};
const pages='alpha '+('test case '.repeat(14000))+' FINAL-992';
const base=[{role:'system',content:'Never edit.'},{role:'user',content:pages}];
const fake=(_,seq)=>65536-Math.ceil(JSON.stringify(seq).length/4);
const state={id:w.id,ctx:w.ctx,slots:3};
const ctx=await contextFor(sub,board,w,m,base,'Never edit.','Give the record.',state,fake,false);
assert(ctx.messages.at(-1).content.includes(pages));
assert(ctx.messages.at(-1).content.includes('Find the record.'));
assert.equal(ctx.messages[0].content,'Never edit.');
const huge=[base[0],{role:'user',content:'x'.repeat(500000)},{role:'assistant',content:'ok'},base[1]];
const reduced=await contextFor(sub,board,w,m,huge,'Never edit.','Give the record.',state,fake,false);
assert(reduced.shortened&&reduced.messages.at(-1).content.includes(pages));
await assert.rejects(contextFor(sub,board,w,m,[{role:'user',content:'m'.repeat(500000)}],'','Check',state,fake,false),/larger worker/);
let stages=[],decisions=0,events=[];
let rejectedWorkerMarkup=false;
await teamRun({roster:[m,w],model:m,state:{id:'qwen4',ctx:m.ctx,slots:1},body:{workers:3,think:true,workerContext:65536,workerModel:w.id},
 messages:base,signal:new AbortController().signal,send:x=>events.push(structuredClone(x)),remaining:(engine,seq)=>engine.ctx-Math.ceil(JSON.stringify(seq).length/4),
 switchTo:async(id,slots,ctx)=>{stages.push([id,slots,ctx]);return {id,slots,ctx}},
 infer:async({state,model,messages,send,schema})=>{
   if(schema){
     const assign=decisions++===0;
     send({text:JSON.stringify({action:assign?'delegate':'solve',note:'test',assignments:assign?[1,2,3].map(i=>({title:'test '+i,model:w.id,brief:'Read source.'})):[]})});
   } else{
     assert(messages.at(-1).content.includes('FINAL-992'));
     if(state.id===m.id)assert(messages.at(-1).content.includes('DONE-END'));
     if(state.id===w.id&&!rejectedWorkerMarkup){
       rejectedWorkerMarkup=true
       send({text:'<tool_call>Bash</tool_call>'})
     }else send({text:state.id===w.id?'a'.repeat(16000)+' DONE-END':'ok'});
   }
   send({done:true});
 }});
assert.deepEqual(stages,[['spark4',3,65536],['qwen4',1,1048576]]);
assert.equal(events.at(-1).workersDone,3);
assert.equal(events.at(-1).workersUsable,3);
assert(!JSON.stringify(events).includes('<tool_call>'));
console.log('Passed: long source, older turns, oversize rejection, complete returned evidence, 3x64K scheduling and 1M restoration.');

const status=[],seen=[];
await teamRun({roster:[m],model:m,state:{id:m.id,ctx:m.ctx,slots:1},
 body:{workers:1,think:false,retainLead:true,routingBrief:'Review every assigned file. Files: source.js'},
 messages:base,signal:new AbortController().signal,send:e=>status.push(structuredClone(e)),
 remaining:async(engine,seq)=>engine.ctx-Math.ceil(JSON.stringify(seq).length/4)-64,
 infer:async({schema,messages,send})=>{
   const phase=schema?'plan':'solve';
   seen.push(phase);
   assert.equal(messages.at(-1).content.includes('FINAL-992'),!schema);
   if(schema)assert(messages.at(-1).content.includes('Files: source.js'));
   send({stage:'Reading tokens',progress:{processed:12,total:40,raw:'do not forward'}});
   send({text:schema?JSON.stringify({action:'solve',note:'Plan',assignments:[]}):'Report'});
   send({done:true,rate:20});
 }});
assert.deepEqual(seen,['plan','solve']);
assert.deepEqual(status.filter(e=>e.progress).map(e=>e.progress),[{processed:12,total:40},{processed:12,total:40}]);
assert.match(status.find(e=>e.progress).stage,/Planning/);
assert(!status.some(e=>e.text?.includes('assignments')));
console.log('PASS bounded planning, full source for work, progress from the first pass, no planner output exposed');

const hareStages=[],hareEvents=[],helpers=[]
let plans=0,activeHelpers=0,peakHelpers=0,helperRetried=false,leadRetried=false
await teamRun({roster:[w],model:w,state:{id:w.id,ctx:w.ctx,slots:1},
 body:{workers:2,think:false,retainLead:true,haresTeam:true},
 messages:[{role:'user',content:JSON.stringify({previous:[{speaker:'you',text:'A past message asked for two helper Rabbits.'}],
   request:'All right, Rabbits, can you run a test? So ideate a test that requires your two sub-rabbits and tell me how it performed.'})}],
 signal:new AbortController().signal,send:e=>hareEvents.push(structuredClone(e)),
 remaining:async state=>state.ctx-1024,
 switchTo:async(id,slots,ctx)=>{hareStages.push([id,slots,ctx]);return {id,slots,ctx}},
 infer:async({body,messages,schema,send})=>{
   const prompt=messages.at(-1).content
   if(schema){
     assert(!body.workerTurn)
     assert.match(prompt,/The two helpers are not Turtle/)
     const firstPlan=plans++===0
     if(firstPlan)assert.match(prompt,/The user requested real helpers/)
     const action=firstPlan?'delegate':'solve'
     send({text:JSON.stringify({action,note:'Plan',assignments:action==='delegate'?
       ['Left','Right','Unassigned third helper'].map(title=>({title,model:w.id,brief:'Contribute one idea.'})):[]})})
   }else if(body.workerTurn){
     activeHelpers++;peakHelpers=Math.max(peakHelpers,activeHelpers)
     await new Promise(resolve=>setImmediate(resolve))
     const name=prompt.includes('Assigned task: Left')?'Left':'Right'
     if(name==='Left'&&!helperRetried){helperRetried=true;activeHelpers--;send({text:'<tool_call>solve</tool_call>'});send({done:true});return}
     helpers.push(name);send({text:name+' evidence'})
     activeHelpers--
   }else{
     assert.match(prompt,/Left evidence/)
     assert.match(prompt,/Right evidence/)
     assert.doesNotMatch(prompt,/Unassigned third helper/)
     if(!leadRetried){leadRetried=true;send({text:'<tool_call>solve</tool_call>'});send({done:true});return}
     send({text:'Integrated response'})
   }
   send({done:true})
 }})
assert.equal(peakHelpers,2)
assert.deepEqual(helpers.sort(),['Left','Right'])
assert(hareStages.some(([id,slots])=>id===w.id&&slots===2))
assert.equal(hareEvents.at(-1).workersDone,2)
assert.deepEqual(hareEvents.filter(e=>e.text).map(e=>e.text),['Integrated response'])
assert(!JSON.stringify(hareEvents).includes('<tool_call>'))
console.log('PASS dictated request requiring two helper Rabbits, two same-model slots, no recursive delegation and one integrated response')

const historyOnly=[]
let historyPlans=0,historyHelpers=0
await teamRun({roster:[w],model:w,state:{id:w.id,ctx:w.ctx,slots:1},
 body:{workers:2,think:false,retainLead:true,haresTeam:true},
 messages:[{role:'user',content:JSON.stringify({previous:[{speaker:'you',text:'Use two helper Rabbits when the work needs them.'}],request:'What is your name?'})}],
 signal:new AbortController().signal,send:e=>historyOnly.push(structuredClone(e)),remaining:async state=>state.ctx-1024,
 switchTo:async(id,slots,ctx)=>({id,slots,ctx}),
 infer:async({schema,send})=>{
   if(schema){historyPlans++;send({text:JSON.stringify({action:'solve',note:'Answer the identity question.',assignments:[]})})}
   else{historyHelpers++;send({text:'I am Hares, the Spark4 lead.'})}
   send({done:true})
 }});
assert.equal(historyPlans,1)
assert.equal(historyHelpers,1)
assert.equal(historyOnly.at(-1).workersDone,0)
console.log('PASS a historical helper request does not start workers for a simple current question')

const honestEvents=[]
let dishonestPasses=0
await teamRun({roster:[w],model:w,state:{id:w.id,ctx:w.ctx,slots:1},
 body:{workers:2,think:false,retainLead:true,haresTeam:true},
 messages:[{role:'user',content:'What is the difference between Hares and Turtle?'}],
 signal:new AbortController().signal,send:e=>honestEvents.push(structuredClone(e)),remaining:async state=>state.ctx-1024,
 switchTo:async(id,slots,ctx)=>({id,slots,ctx}),
 infer:async({schema,send})=>{
   if(schema)send({text:JSON.stringify({action:'solve',note:'Answer directly.',assignments:[]})})
   else{dishonestPasses++;send({text:dishonestPasses===1?
     'Both sub-rabbits were actually used: Hares handled the answer and Turtle verified it.':
     'No helpers were used for this simple explanation.'})}
   send({done:true})
 }});
assert.equal(dishonestPasses,2,'unsupported helper claims must trigger one correction pass')
assert.deepEqual(honestEvents.filter(e=>e.text).map(e=>e.text),['No helpers were used for this simple explanation.'])
console.log('PASS direct Hares replies cannot claim unreturned helper work')

const scoped=[]
let leadPlans=0
await teamRun({roster:[m,w],model:m,state:{id:m.id,ctx:8192,slots:1},
 body:{workers:3,think:false,workerBriefOnly:true,retainLead:true},
 messages:[{role:'user',content:'LEAD-ONLY marker. Have three helpers check their individual receipts.'}],
 signal:new AbortController().signal,send:x=>scoped.push(structuredClone(x)),remaining:()=>4000,
 switchTo:async(id,slots,ctx)=>({id,slots,ctx}),
 infer:async({body,messages,schema,send})=>{
   const prompt=messages.at(-1).content
   if(body.workerTurn){
     assert(!prompt.includes('LEAD-ONLY'))
     assert(schema.properties.finding)
     const n=prompt.match(/Receipt (\d)/)[1]
     send({text:JSON.stringify({finding:'Distinct check '+n})})
   }else if(schema){
     const delegate=leadPlans++===0
     send({text:JSON.stringify({action:delegate?'delegate':'solve',note:'Plan',assignments:delegate?
       [1,2,3].map(n=>({model:w.id,title:'Receipt '+n,brief:'Explain the next check for receipt '+n+'.'})):[]})})
   }else{
     for(const n of [1,2,3])assert(prompt.includes('Distinct check '+n))
     send({text:'Combined findings'})
   }
   send({done:true})
 }})
assert.equal(scoped.at(-1).workersUsable,3)
console.log('PASS self-contained briefs omit the lead prompt and integrate three structured findings')
