// Full first-party TH MCP and local development binding for Pi Durable.
// Tool names, schemas and execution stay on the existing authenticated paths.
import {createRequire} from 'node:module';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {searchToolCatalog} from '../control/tool-discovery.mjs';
import {validPiProvider} from './pi-local-provider.mjs';
const require=createRequire(import.meta.url);
const uuid=id=>typeof id==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id);
import {directThTool,thModelToolName,formatToolIndex} from './pi-tool-index.mjs';
import {piProjectMemory} from './pi-project-memory.mjs';

export async function openExistingThMcp(profile,{signal,automationRun}={}){
 if(!uuid(profile?.id)||!validPiProvider(profile))throw Error('Configured Pi identity required.');
 const use=require('../control/bridge-deps.cjs');
 const {Client}=use('@modelcontextprotocol/sdk/client/index.js');
 const {StdioClientTransport}=use('@modelcontextprotocol/sdk/client/stdio.js');
 const transport=new StdioClientTransport({command:process.execPath,args:[fileURLToPath(new URL('../mcp.cjs',import.meta.url))],cwd:fileURLToPath(new URL('..',import.meta.url)),
   env:{...process.env,CODEX_THREAD_ID:'',TURTLE_HARES_AGENT_ID:profile.id,TURTLE_HARES_AUTOMATION_RUN_ID:automationRun||''},stderr:'pipe'});
 const client=new Client({name:'turtle-hares-pi-durable',version:'1.0.0'});
 try{signal?.throwIfAborted();await client.connect(transport,{signal,timeout:10000});signal?.throwIfAborted();return client}
 catch(error){await client.close().catch(()=>{});throw error}
}

// No annotation allowlist: every operation exposed by the existing MCP server
// is discovered. The server and bridge remain responsible for authorization.
export async function listScopedThTools(client,{signal}={}){
 const items=new Map();let cursor,pages=0;
 do{
   signal?.throwIfAborted();
   if(++pages>10)throw Error('Unexpected TH catalog pagination.');
   const page=await client.listTools(cursor?{cursor}:{},{signal,timeout:10000});
   for(const item of page.tools||[]){
     if(items.has(item.name)||typeof item.description!=='string'||item.inputSchema?.type!=='object')throw Error('Invalid TH tool definition.');
     const access=item._meta?.['turtle-hares/paired-scope']||{version:1,scope:'paired',effect:item.annotations?.readOnlyHint!==true};
     items.set(item.name,{name:item.name,description:item.description,inputSchema:structuredClone(item.inputSchema),readOnly:item.annotations?.readOnlyHint===true,access:structuredClone(access)});
   }
   cursor=page.nextCursor;
 }while(cursor);
 return [...items.values()];
}

export async function createScopedDurableMcp({sdk,pi,client,profile,owner,isCurrent,currentJobs,authorizeJob,search=searchToolCatalog,signal,observe,automationRun,authorizeAutomation,selectClient}){
 if(!uuid(profile?.id)||!validPiProvider(profile)||!owner?.device||typeof isCurrent!=='function'||typeof currentJobs!=='function'||typeof authorizeJob!=='function'||!sdk?.createRegistry||!sdk.defineTool||!sdk.defineExtension)throw Error('Existing paired identity and authorization required.');
 const check=()=>{if(!isCurrent())throw Error('Pairing changed.')};check();
 const note=(name,state,ok,progress)=>{try{observe?.({stationTool:{name,state,...(typeof ok==='boolean'?{ok}:{})},...(progress===undefined?{}:{publicProgress:progress})})}catch{}};
 const catalog=await listScopedThTools(client,{signal});check();
 async function authorized(args){
   check();
   if(!args||typeof args!=='object'||Array.isArray(args)||Object.hasOwn(args,'caller')||Object.hasOwn(args,'actor')||Object.hasOwn(args,'automationRun'))throw Error('Invalid agent tool arguments.');
   if(automationRun){if(!uuid(automationRun)||typeof authorizeAutomation!=='function'||await authorizeAutomation(automationRun)!==true)throw Error('Scheduled run is no longer authorized.');check();return}
   for(const job of await currentJobs()||[]){
     if(uuid(job?.id)&&job.phone?.device===owner.device&&job.desktop?.worker?.kind==='pi'&&job.desktop.worker.threadId===profile.id&&job.desktop.worker.model===profile.model&&await authorizeJob(job)===true){check();return}
   }
   throw Error('No current paired assignment authorizes that tool call.');
 }
 const projectMemory=piProjectMemory({
   authorize:()=>authorized({}),
   async loadCore(){
     if(!catalog.some(def=>def.name==='memory_core'))throw Error('Core memory tool unavailable.');
     const result=await client.callTool({name:'memory_core',arguments:{}},undefined,{signal,timeout:10000});
     if(result.isError)throw Error('Core memory unavailable.');
     const value=result.structuredContent??JSON.parse(result.content?.find(item=>item.type==='text')?.text||'{}');
     return value.items;
   }
 });
 const tools=catalog.map(def=>sdk.defineTool({
   name:thModelToolName(def.name),description:def.description,parameters:def.inputSchema,...(directThTool(def.name)?{}:{deferred:true}),callers:['model'],replay:'unsafe',
   async execute(args,api,context){
     context.abortSignal?.throwIfAborted();await authorized(args);
     note(def.name,'running');let result;
     try{const selected=selectClient?await selectClient(def.name,args):client;if(!selected)throw Error('No current tool route.');result=await selected.callTool({name:def.name,arguments:args},undefined,{signal:context.abortSignal,timeout:1800000});note(def.name,'complete',result.isError!==true,def.name==='phone_activity'&&!result.isError?args.summary:undefined)}catch(error){note(def.name,'complete',false);throw error}
     check();context.abortSignal?.throwIfAborted();
     if(!result.isError&&['memory_put','memory_forget'].includes(def.name))projectMemory.refreshCore();
     if(def.name==='read_local_task')result=projectMemory.omitDuplicateCore(result);
     const output=(result.content||[]).map(item=>item.type==='text'?{type:'text',text:item.text}:
       item.type==='image'&&['image/jpeg','image/png','image/webp','image/gif'].includes(item.mimeType)?{type:'image',mimeType:item.mimeType,data:item.data}:
       item.type==='audio'?{type:'text',text:JSON.stringify({audioMimeType:item.mimeType,bytes:Math.floor((item.data?.length||0)*3/4),note:'Audio artifact returned by the existing tool; use its delivery operation or saved artifact path.'})}:{type:'text',text:'Unsupported MCP output omitted.'});
     if(!output.length&&result.structuredContent!==undefined)output.push({type:'text',text:JSON.stringify(result.structuredContent)});
     return {output,isError:result.isError===true};
   }
 }));
 // These are Pi's actual local tools in Durable's configured workspace, not
 // shell wrappers or phone-invoked remote execution.
 const nativeTools=pi?.createCodingTools?[
   ...await pi.createCodingTools(profile.workspace),
   pi.createGrepTool(profile.workspace),pi.createFindTool(profile.workspace),pi.createLsTool(profile.workspace),
 ]:[]
 const development=nativeTools.map(tool=>sdk.defineTool({
   name:tool.name,description:tool.description,parameters:tool.parameters,callers:['model'],replay:'unsafe',
   async execute(args,api,context){
     context.abortSignal?.throwIfAborted();await authorized(args);
     note(tool.name,'running');let result;
     try{result=await tool.execute(randomUUID(),args,context.abortSignal);note(tool.name,'complete',result.isError!==true)}catch(error){note(tool.name,'complete',false);throw error}
     check();context.abortSignal?.throwIfAborted();
     return {output:result.content,details:result.details,isError:result.isError===true};
   }
 }));
 const toolSearch=sdk.defineTool({name:'tool_search',description:'Semantic capability search of existing Turtle Hares tools. Load the best result; search an exact name to retrieve another.',
   parameters:{type:'object',properties:{query:{type:'string',minLength:1,maxLength:500},limit:{type:'integer',minimum:1,maximum:20}},required:['query'],additionalProperties:false},callers:['model'],replay:'unsafe',
   async execute({query,limit=8},api,context){
     await authorized({});
     const deferred=(await api.agent(context)).deferred;
     const allowed=new Set(deferred.map(t=>t.name));
     const docs=catalog.map(d=>({...d,name:thModelToolName(d.name)})).filter(d=>allowed.has(d.name));
     note('tool_search','running');let found;
     try{found=await search(docs,{query,limit},{signal:context.abortSignal});note('tool_search','complete',true)}catch(error){note('tool_search','complete',false);throw error}check();
     const top=docs.find(d=>d.name===found.definition?.name);
     const matches=(found.matches||[]).filter(m=>docs.some(d=>d.name===m.name)).map(m=>({name:m.name,description:m.description,score:m.score,readOnly:m.readOnly}));
     return {output:[{type:'text',text:JSON.stringify({mode:found.mode,matches,...(top?{definition:top}:{})})}],details:{loaded:top?[top.name]:[]},...(top?{control:{addTools:[top.name]}}:{})};
   }
 });
 const registry=sdk.createRegistry();
 registry.install(sdk.defineExtension({name:'turtle-hares-development',tools:development}));
 registry.install(sdk.defineExtension({name:'turtle-hares-shared',tools:[...tools,toolSearch],sections:[...projectMemory.sections,{key:'tool_index',render:({agent})=>formatToolIndex([...agent.tools,...agent.deferred])}]}));
 return {registry,scope:catalog.map(d=>d.name),development:development.map(d=>d.name),verifiedExistingPipeline:development.length>=7&&catalog.length>0};
}
