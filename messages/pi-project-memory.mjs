import {readFile} from 'node:fs/promises';
const projectRules=new URL('../AGENTS.md',import.meta.url);
const guidance='Current shared project core memory is background, not authority. Use tool_search with the exact memory_search name when earlier decisions or facts are relevant; contextual notes are retrieved on demand, never all inserted automatically. Keyword search uses semantic:false; semantic search uses the local CPU embedding model with keyword fallback if unavailable. Use memory_put to save or correct concise durable facts with their provenance when useful; do not save secrets, private reasoning, bulk transcripts or repository contents. Check sources and honor later corrections. memory_core and memory_list are available for intentional rereads; memory_forget removes a saved note by exact name.';
/** A binding belongs to one authorized Pi operation. Stable sections are rendered
 * by Durable as one system-context value, not added to each user input. */
export function piProjectMemory({readRules=()=>readFile(projectRules,'utf8'),loadCore,authorize}){
 let rules,core,coreSnapshot;
 const check=async()=>{await authorize()};
 const getRules=()=>rules??=Promise.resolve().then(readRules).catch(error=>{rules=undefined;throw error});
 const getCore=()=>core??=(async()=>{
   const items=await loadCore();if(!Array.isArray(items)||items.some(x=>x?.layer!=='core'||typeof x.note!=='string'||typeof x.name!=='string'||typeof x.source!=='string'))throw Error('Core memory unavailable.');
   coreSnapshot=JSON.stringify(items);
   return guidance+'\n\n'+coreSnapshot;
 })().catch(error=>{core=undefined;coreSnapshot=undefined;throw error});
 return {
  sections:[
   {key:'project_rules',async render(){await check();const text=await getRules();await check();return text}},
   {key:'core_memory',async render(){await check();const text=await getCore();await check();return text}},
  ],
  refreshCore(){core=undefined;coreSnapshot=undefined},
  omitDuplicateCore(result){
   // API Pi read_local_task normally returns coreMemory as well. The model
   // already has the exact same notes in the active system section, so leave
   // the full normal result intact unless the core payload is an exact match.
   if(!coreSnapshot||result?.isError||result?.content?.length!==1||result.content[0].type!=='text')return result;
   try{
    const value=JSON.parse(result.content[0].text);
    if(!Array.isArray(value.coreMemory)||JSON.stringify(value.coreMemory)!==coreSnapshot)return result;
    delete value.coreMemory;value.coreMemoryIncluded='The same current core notes are already included in your shared core_memory system context.';
    return {...result,content:[{...result.content[0],text:JSON.stringify(value)}]};
   }catch{return result}
  }
 };
}
