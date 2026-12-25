import test from 'node:test';
import assert from 'node:assert/strict';
import {formatToolIndex,compactToolDescription,thModelToolName,directThToolExposure,toolSchemaDeclarable,nativeToolIndexExtension} from '../messages/pi-tool-index.mjs';

test('canonical direct names and deferred names do not duplicate',()=>{
 for(const name of ['date_to_timestamp','timestamp_to_date','duration','workspace_table','recall_chat','work_status','library_101']){
  assert.equal(thModelToolName(name),name);
  assert.equal(directThToolExposure[name],'direct');
 }
 assert.equal(thModelToolName('openresearch'),'mcp__turtle_hares__openresearch');
 assert.equal(directThToolExposure.openresearch,undefined);
});
test('complete one-line index is stable across tool loading and duplicates',()=>{
 const a={name:'date_to_timestamp',description:'Convert a date. Long guidance follows.'},b={name:'mcp__turtle_hares__openresearch',description:'Use the native upstream CLI. Read its documentation.'};
 const index=formatToolIndex([a,b]);
 assert.equal(index,formatToolIndex([b,a,b]));
 assert.match(index,/Available tool index \(2 actual tools/);
 assert.match(index,/date_to_timestamp — Convert a date\./);
 assert.match(index,/mcp__turtle_hares__openresearch — Use the native upstream CLI\./);
 assert(!index.includes('Long guidance'));
 assert(compactToolDescription('One '+('long '.repeat(80))+'sentence.').length<=160);
});
test('native fallback shows active and declarable deferred tools only, without repeating index',()=>{
 let hook;
 nativeToolIndexExtension({
  on:(event,callback)=>{assert.equal(event,'before_agent_start');hook=callback},
  getActiveTools:()=>['clock'],
  getAllTools:()=>[
   {name:'clock',description:'Clock.',exposure:'direct'},
   {name:'find',description:'Search.',exposure:'deferred',parameters:{type:'object'}},
   {name:'secret',description:'Hidden.',exposure:'hidden'},
   {name:'invalid',description:'Not declarable.',exposure:'deferred',parameters:{properties:{'invalid key':{type:'string'}}}}
  ]
 });
 const result=hook({systemPrompt:'Base'});
 assert(result.systemPrompt.includes('clock — Clock.'));
 assert(result.systemPrompt.includes('find — Search.'));
 assert(!result.systemPrompt.includes('secret —')&&!result.systemPrompt.includes('invalid —'));
 assert.equal(hook({systemPrompt:result.systemPrompt}).systemPrompt,result.systemPrompt);
 assert.equal(toolSchemaDeclarable({type:'object',properties:{ok:{type:'string'}}}),true);
});
