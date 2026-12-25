// Existing engine lease only. No model URLs or credentials are persisted.
import {projectRepeatedNeutrinoReads} from './pi-repeat-read-projection.mjs';
export const LOCAL_PI_PROVIDER='th-local-llama';
export const MAC_PI_PROVIDER='th-mac-neutrino';
export const isMacPiProfile=p=>p?.provider===MAC_PI_PROVIDER&&p.model==='neutrino-2'&&p.runtime==='durable';
export const isLocalPiProfile=p=>p?.runtime==='durable'&&(p.provider===LOCAL_PI_PROVIDER&&p.model==='glimmer'||isMacPiProfile(p));
export const validPiProvider=p=>p?.provider==='openrouter'||isLocalPiProfile(p);
export function localCompaction(contextWindow){
 if(!Number.isSafeInteger(contextWindow)||contextWindow<2048)throw Error('Invalid local context window.');
 // Both local model engines serve one request at a time. Native blocking
 // compaction preserves the full context capacity without competing inference.
 return {reserveTokens:Math.floor(contextWindow/4),keepRecentTokens:Math.floor(contextWindow/3),backgroundTokens:0};
}
export async function createLocalPiRuntime(pi,ai,lease,observe){
 const model=lease?.model||'glimmer',remote=model==='neutrino-2',provider=remote?MAC_PI_PROVIDER:LOCAL_PI_PROVIDER;
 if(!['glimmer','neutrino-2'].includes(model))throw Error('Unsupported local model lease');
 const endpoint=new URL(lease?.baseUrl);
 if(endpoint.protocol!=='http:'||endpoint.hostname!=='127.0.0.1'||!endpoint.port||endpoint.pathname!=='/v1'||endpoint.username||endpoint.password||endpoint.hash||endpoint.search||typeof lease.apiKey!=='string'||!lease.apiKey||!Number.isSafeInteger(lease.contextWindow))throw Error('Invalid local engine lease.');
 const runtime=await pi.ModelRuntime.create({allowModelNetwork:false,refreshOnCreate:false,modelsPath:null,credentials:new ai.InMemoryCredentialStore(),modelsStore:new ai.InMemoryModelsStore()});
 try{runtime.registerProvider(provider,{name:remote?'Turtle Hares Mac Neutrino':'Turtle Hares local llama.cpp',baseUrl:endpoint.href,api:'openai-completions',apiKey:lease.apiKey,models:[{id:model,name:remote?'Neutrino-2':'Muse Glimmer 1.5 30B',input:['text'],reasoning:true,contextWindow:lease.contextWindow,maxTokens:lease.contextWindow,cost:{input:0,output:0,cacheRead:0,cacheWrite:0},thinkingLevelMap:{off:remote?'none':'low',minimal:'low',low:'low',medium:'medium',high:'high',xhigh:'xhigh',max:'xhigh'},compat:{supportsStore:false,supportsDeveloperRole:false,supportsReasoningEffort:true,supportsUsageInStreaming:true,maxTokensField:'max_tokens',thinkingFormat:'openai',supportsThinkingTokenBudget:false}}]});
 if(!runtime.getModel(provider,model))throw Error('Local model registration unavailable.');
 if(observe||remote){const original=runtime.streamSimple.bind(runtime);runtime.streamSimple=(requestModel,context,options)=>{const own=requestModel.provider===provider&&requestModel.id===model;const projected=remote&&own?projectRepeatedNeutrinoReads(context,lease.repeatReadProjectionSince):context;const stream=original(requestModel,projected,options);if(!observe||!own)return stream;return {[Symbol.asyncIterator]:async function*(){for await(const event of stream){try{if(event.type==='text_delta')observe({text:event.delta,stage:'Writing.'});else if(event.type==='start')observe({stage:'Reading prompt.'})}catch{}yield event}},result:()=>stream.result()}}}
 return runtime;}catch(error){await runtime.dispose();throw error;}
}
