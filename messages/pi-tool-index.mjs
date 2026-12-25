const directNames=new Set(['date_to_timestamp','timestamp_to_date','duration','workspace_table','recall_chat','work_status','library_101']);
export const directThTool=name=>directNames.has(name);
export const directThToolExposure=Object.freeze(Object.fromEntries([...directNames].map(name=>[name,'direct'])));
export const thModelToolName=name=>directThTool(name)?name:'mcp__turtle_hares__'+name;

// Match the native Pi schema eligibility rule for discoverable model tools.
export function toolSchemaDeclarable(schema){
 if(Array.isArray(schema))return schema.every(toolSchemaDeclarable);
 if(!schema||typeof schema!=='object')return true;
 return Object.entries(schema).every(([key,value])=>{
   if(key==='properties'&&value&&typeof value==='object'&&!Array.isArray(value))return Object.entries(value).every(([name,property])=>/^[A-Za-z0-9_.-]{1,64}$/.test(name)&&toolSchemaDeclarable(property));
   return ['const','enum','default','examples'].includes(key)||toolSchemaDeclarable(value);
 });
}
const sentences=new Intl.Segmenter('en',{granularity:'sentence'});
export function compactToolDescription(description){
 const clean=String(description??'').replace(/\s+/g,' ').trim();
 if(!clean)return 'See the current tool definition.';
 let first=[...sentences.segment(clean)][0]?.segment.trim()||clean;
 // One concise line, derived only from the actual tool's own description.
 if(first.length>160){
   const at=first.lastIndexOf(' ',157);
   first=first.slice(0,at>70?at:157).replace(/[,:;.]$/,'')+'...';
 }
 return first;
}
export function formatToolIndex(tools){
 const byName=new Map();
 for(const tool of tools??[]){
   if(typeof tool?.name!=='string'||!tool.name||byName.has(tool.name))continue;
   byName.set(tool.name,compactToolDescription(tool.description));
 }
 if(!byName.size)return '';
 const entries=[...byName].sort(([a],[b])=>a<b?-1:a>b?1:0);
 return 'Available tool index ('+entries.length+' actual tools; one-line descriptions, not full schemas). Use the tools already declared directly. For any other name, use tool_search with that exact name to load its current schema before calling it. This index does not change tool authorization.\n'+entries.map(([name,description])=>name+' — '+description).join('\n');
}
export function nativeToolIndexExtension(pi){
 pi.on('before_agent_start',event=>{
   const all=pi.getAllTools(),active=new Set(pi.getActiveTools());
   const visible=all.filter(tool=>active.has(tool.name)||(['deferred','codemode'].includes(tool.exposure)&&toolSchemaDeclarable(tool.parameters)));
   const index=formatToolIndex(visible);
   if(!index)return;
   const previous=event.systemPrompt.replace(/\n\n<tool_index>\n[\s\S]*?\n<\/tool_index>/g,'');
   return {systemPrompt:previous+'\n\n<tool_index>\n'+index+'\n</tool_index>'};
 });
}
