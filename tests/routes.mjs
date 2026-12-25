import {selectLocal,desktopLabel} from '../control/models.mjs';
import {teamRun} from '../team.mjs';
import assert from 'node:assert/strict';
const roster=[{id:'qwen4',ctx:1048576,name:'Qwen4',think:true},{id:'bonsai',ctx:8192,name:'Bonsai',think:true},{id:'llama',worker:true,ctx:8192,name:'Llama',think:false}];
const item=(model,title='work')=>({title,model,brief:'Complete '+title});
const decide=(action,assignments=[])=>({action,note:'Decision '+action,assignments});
const solve=()=>decide('solve');
async function scenario(label,inputs,options={}){
  const transitions=[],events=[];
  let calls=0,running=0,peak=0;
  const cfg={roster,model:roster[0],state:{id:'qwen4',slots:1,ctx:1048576},
    body:{think:false,workers:3,temperature:.1,...options},messages:[{role:'user',content:'Deliver the garden plan.'}],signal:new AbortController().signal,
    send:x=>events.push(structuredClone(x)),switchTo:async(id,slots,ctx)=>{assert.equal(running,0);transitions.push([id,slots]);return {id,slots,ctx}},
    remaining:async()=>6800,infer:async({model,state,send,schema,messages})=>{
      assert.equal(model.id,state.id);
      const result=schema?JSON.stringify(inputs[calls++]):'work completed by '+model.name;
      assert.ok(result);
      ++running;peak=Math.max(running,peak);
      await new Promise(r=>setTimeout(r,3));
      send({text:result});send({done:true,rate:25});--running;
    }};
  await teamRun(cfg);
  console.log(label,'decisions',calls,'peak',peak,'switches',JSON.stringify(transitions));
  return {calls,peak,events,transitions,final:events.at(-1)};
}
const direct=await scenario('direct',[solve()]);
assert.equal(direct.final.done,true);assert.equal(direct.transitions.length,0);
const parallel=await scenario('three delegates',[decide('delegate',[item('llama','A'),item('llama','B'),item('llama','C')]),solve(),solve(),solve(),solve()]);
assert.deepEqual(parallel.transitions,[['llama',3],['qwen4',1]]);assert.equal(parallel.peak,3);
const trans=await scenario('pass ownership',[decide('handoff',[item('bonsai')]),solve()]);
assert.equal(trans.final.steps,2);assert.equal(trans.transitions.length,1);
const nested=await scenario('worker escalates for review',[decide('delegate',[item('llama')]),decide('review',[item('qwen4')]),solve(),solve(),solve()]);
assert.equal(nested.final.steps,5);assert.equal(nested.transitions.length,4);
const returns=await scenario('worker transfers back',[decide('delegate',[item('llama')]),decide('handoff',[item('qwen4')]),solve(),solve()]);
assert.equal(returns.final.steps,4);assert.deepEqual(returns.transitions,[['llama',1],['qwen4',1]]);
const web=await scenario('awaiting public research',[decide('research')],{allowResearch:true});
assert.ok(web.final.research);
const snapshot=web.events.filter(e=>e.checkpoint).at(-1).checkpoint;
const resumed=await scenario('research resumed',[solve()],{allowResearch:true,resume:snapshot,direction:'The sourced answer is 17.'});
assert.ok(resumed.final.done);assert.equal(resumed.final.steps,2);
const blocked=await scenario('missing input',[decide('blocked')]);
assert.ok(blocked.final.blocked);
const invalid=await scenario('invalid transfer rejected',[decide('handoff',[item('other')])]);
assert.equal(invalid.transitions.length,0);


const retained=await scenario('automatic project lead retains review',[decide('handoff',[item('llama')])],{retainLead:true})
assert.equal(retained.transitions.length,0)
const assisted=await scenario('light worker returns to project lead',[decide('delegate',[item('llama')]),solve(),solve()],{retainLead:true})
assert.deepEqual(assisted.transitions,[['llama',1],['qwen4',1]])

const modelPool=[
 {id:'micro',worker:true,installed:true,preferred:true},
 {id:'previous',retired:true,installed:true,preferred:true},
 {id:'old',installed:true,preferred:true,quality:4,tokensPerSecond:6,size:40},
 {id:'current',installed:true,quality:6,tokensPerSecond:7,size:39}
]
assert.equal(selectLocal(modelPool).id,'current')
assert.equal(selectLocal(modelPool,{worker:true}).id,'micro')
assert.equal(selectLocal(modelPool,{requested:'old'}).id,'old')
assert.equal(selectLocal(modelPool.slice(0,2)),undefined)
assert.equal(selectLocal(modelPool,{worker:true,requested:'current'}),undefined)
assert.equal(desktopLabel('gpt-7-newcomer'),'Newcomer')
console.log('PASS role-specific frontier, retired exclusion, explicit override, future model labels')
