import {strict as assert} from 'node:assert';
import {planContext} from '../memory.mjs';
const messages=[
 {role:'user',content:'The project is Laurel and the identifier is RX-4478-TA.'},
 {role:'assistant',content:'OK.'},
 {role:'user',content:'Change to 11 members. Leave the identifier unchanged.'}
];
for(const [reported,should,options] of [
  [399999,false,{}],[400000,true,{}],[400001,true,{}],[400001,false,{autoCompact:false}],
  [400001,false,{compactionAt:480000}],[480000,true,{compactionAt:480000}],
  [998000,false,{messages:[messages[2]]}],[4096,true,{forceCompact:true}],
  [900000,false,{messages:[messages[2]],autoCompact:false}]]){
  const events=[];
  let observed=false,summaryCalls=0;
  const result=await planContext({body:{messages,context:1048576,model:'qwen4',system:'Keep answers brief.',...options},
    measure:async seq=>{assert.equal(seq.at(-1).content,messages[2].content);assert.equal(seq[0].role,'system');
      if(observed)return 302;observed=true;return reported},
    count:async text=>text.length,generateNote:async()=>{summaryCalls++;return 'Laurel. ID RX-4478-TA.'},
    signal:new AbortController().signal,send:item=>events.push(item)});
  assert.equal(events.some(e=>e.memory),should);
  assert.equal(summaryCalls>0,should);
  assert.equal(result.messages.at(-1).content,messages[2].content);
  if(should)assert.ok(result.messages.some(m=>m.content.includes('RX-4478-TA')));
  console.log('pass',reported,should?'summarized':'kept',Object.keys(options).join(' '));
}

