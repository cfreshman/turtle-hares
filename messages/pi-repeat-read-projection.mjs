// Lossless projection for repeated successful reads in the currently visible
// model context. Durable entries, tool calls, results, and authorization stay
// untouched. The first matching full result always remains visible.
const readOps=new Set(['table-list','table-read','table-survey']);
const plain=x=>x!==null&&typeof x==='object'&&(Object.getPrototypeOf(x)===Object.prototype||Object.getPrototypeOf(x)===null);
const own=(x,k)=>Object.hasOwn(x,k);
function canonical(x,seen=new Set()){
 if(x===null||typeof x==='string'||typeof x==='boolean'||typeof x==='number'&&Number.isFinite(x))return JSON.stringify(x);
 if(!Array.isArray(x)&&!plain(x)||seen.has(x))throw Error('Not JSON');
 seen.add(x);
 try{
   if(Array.isArray(x))return '['+x.map(v=>canonical(v,seen)).join(',')+']';
   return '{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k],seen)).join(',')+'}';
 }finally{seen.delete(x)}
}
function readIdentity(call){
 const a=call?.arguments;
 if(!plain(a))return null;
 if(call.name==='work_status'){
   if(Object.keys(a).length!==0)return null;
 }else if(call.name==='workspace_table'){
   const c=a.command;
   if(Object.keys(a).length!==1||!plain(c)||!readOps.has(c.op))return null;
   // An explicit request for a full individual table item is never compacted.
   if(c.op==='table-read'&&own(c,'id'))return null;
 }else return null;
 try{return {key:call.name+'\0'+canonical(a),name:call.name,op:a.command?.op}}catch{return null}
}
function successfulText(msg,read){
 if(msg?.role!=='toolResult'||msg.toolName!==read.name||msg.isError!==false||!Array.isArray(msg.content)||msg.content.length!==1||msg.content[0]?.type!=='text'||typeof msg.content[0].text!=='string')return null;
 const data=msg.content[0].text;let value;
 try{value=JSON.parse(data)}catch{return null}
 if(!plain(value)||value.ok===false||value.verified===false||own(value,'error'))return null;
 if(read.name==='work_status'){
   if(typeof value.enabled!=='boolean'||!plain(value.counts)||!Array.isArray(value.active)||!Array.isArray(value.attention))return null;
 }else if(read.op==='table-read'){
   if(typeof value.table!=='string'||!Array.isArray(value.items)||!Number.isSafeInteger(value.total))return null;
 }else if(read.op==='table-list'){
   if(!Array.isArray(value.tables)||!Number.isSafeInteger(value.total))return null;
 }else if(read.op==='table-survey'){
   if(!plain(value.metadata))return null;
 }else return null;
 return data;
}
// A fixed owner-configured epoch in milliseconds. Missing or invalid cutoff
// leaves every result intact. Existing full results (even pre-cutoff) remain
// usable reference anchors for exact new repeats.
export const validRepeatReadCutoff=value=>Number.isSafeInteger(value)&&value>0&&value<=8640000000000000;
export function projectRepeatedNeutrinoReads(context,cutoff){
 if(!validRepeatReadCutoff(cutoff)||!Array.isArray(context?.messages))return context;
 const calls=new Map(),ambiguous=new Set(),results=new Set(),full=new Map();
 let changed=false;
 const messages=context.messages.map(msg=>{
   if(msg?.role==='assistant'&&Array.isArray(msg.content)){
     for(const c of msg.content){
       if(c?.type!=='toolCall'||typeof c.id!=='string'||!c.id)continue;
       if(calls.has(c.id)||ambiguous.has(c.id)){calls.delete(c.id);ambiguous.add(c.id);continue;}
       calls.set(c.id,readIdentity(c));
     }
     return msg;
   }
   if(msg?.role!=='toolResult'||typeof msg.toolCallId!=='string'||!msg.toolCallId)return msg;
   const id=msg.toolCallId;
   if(ambiguous.has(id)||results.has(id)){ambiguous.add(id);return msg;}
   results.add(id);
   const read=calls.get(id);
   if(!read)return msg;
   const text=successfulText(msg,read);
   if(text===null)return msg;
   let byResult=full.get(read.key);if(!byResult){byResult=new Map();full.set(read.key,byResult);}
   const prior=byResult.get(text);
   if(prior===undefined||ambiguous.has(prior)){byResult.set(text,id);return msg;}
   // Tool-result timestamps are immutable native journal fields. Do not
   // rewrite the already rendered warm history or unrecognizable dates.
   if(!validRepeatReadCutoff(msg.timestamp)||msg.timestamp<=cutoff)return msg;
   // Only replace this exact duplicate when a full earlier response is in
   // THIS outgoing context. The journal still contains the original bytes.
   const pointer={result_unchanged:true,identical_to_visible_full_result:{tool:read.name,tool_call_id:prior},note:'Fresh read succeeded and returned byte-identical JSON to the earlier full result for the same arguments, visible above. That full result is the current state. No values changed.'};
   if(read.name==='workspace_table')pointer.full_item_lookup='Use the existing table-read with an item id to open its full current body.';
   changed=true;
   return {...msg,content:[{...msg.content[0],text:JSON.stringify(pointer)}]};
 });
 return changed?{...context,messages}:context;
}
