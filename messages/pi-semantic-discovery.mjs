import {searchToolCatalog} from '../control/tool-discovery.mjs'
import {toolSchemaDeclarable} from './pi-tool-index.mjs';
export function createSemanticToolSearchExtension(nativeFactory,{search=searchToolCatalog}={}){
 return pi=>{
   // Retain the SDK's validated parameters, exposure and native tool identity.
   nativeFactory()({registerTool:definition=>pi.registerTool({
     ...definition,
     description:'Find tools by semantic capability and keyword search. Only the best result is loaded for the next model call; other results list names and descriptions. Search an exact returned name to fetch and activate that definition. Describe capabilities, not private data.',
     promptSnippet:'Find actual tool capabilities by meaning; retrieve another result by exact tool name.',
     async execute(_id,{query,limit},signal){
       const active=pi.getActiveTools()
       const candidates=pi.getAllTools().filter(t=>['codemode','deferred'].includes(t.exposure)&&!active.includes(t.name)&&toolSchemaDeclarable(t.parameters))
       const catalog=candidates.map(t=>({name:t.name,description:t.description||'',inputSchema:t.parameters}))
       const result=await search(catalog,{query,limit},{signal})
       const name=result.definition?.name
       if(name&&candidates.some(t=>t.name===name)&&!pi.getActiveTools().includes(name))pi.setActiveTools([...pi.getActiveTools(),name])
       return {content:[{type:'text',text:JSON.stringify(result)}],details:{loaded:name?[name]:[],mode:result.mode}}
     }
   })})
 }
}
