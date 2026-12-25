// Existing engine lease only. No model URLs or credentials are persisted.
export const LOCAL_PI_PROVIDER='th-local-llama';
export const isLocalPiProfile=p=>p?.provider===LOCAL_PI_PROVIDER&&p.model==='glimmer'&&p.runtime==='durable';
export const validPiProvider=p=>p?.provider==='openrouter'||isLocalPiProfile(p);
export function localCompaction(contextWindow){
 if(!Number.isSafeInteger(contextWindow)||contextWindow<2048)throw Error('Invalid local context window.');
 return {reserveTokens:Math.floor(contextWindow/4),keepRecentTokens:Math.floor(contextWindow/3),backgroundTokens:Math.floor(contextWindow/4)};
}
export async function createLocalPiRuntime(pi,ai,lease,observe){
 const endpoint=new URL(lease?.baseUrl);
 if(endpoint.protocol!=='http:'||endpoint.hostname!=='127.0.0.1'||!endpoint.port||endpoint.pathname!=='/v1'||endpoint.username||endpoint.password||endpoint.hash||endpoint.search||typeof lease.apiKey!=='string'||!lease.apiKey||!Number.isSafeInteger(lease.contextWindow))throw Error('Invalid local engine lease.');
 const runtime=await pi.ModelRuntime.create({allowModelNetwork:false,refreshOnCreate:false,modelsPath:null,credentials:new ai.InMemoryCredentialStore(),modelsStore:new ai.InMemoryModelsStore()});
 try{runtime.registerProvider(LOCAL_PI_PROVIDER,{name:'Turtle Hares local llama.cpp',baseUrl:endpoint.href,api:'openai-completions',apiKey:lease.apiKey,models:[{id:'glimmer',name:'Muse Glimmer 1.5 30B',input:['text'],reasoning:true,contextWindow:lease.contextWindow,maxTokens:lease.contextWindow,cost:{input:0,output:0,cacheRead:0,cacheWrite:0},thinkingLevelMap:{off:'low',minimal:'low',low:'low',medium:'medium',high:'high',xhigh:'xhigh',max:'xhigh'},compat:{supportsStore:false,supportsDeveloperRole:false,supportsReasoningEffort:true,supportsUsageInStreaming:true,maxTokensField:'max_tokens',thinkingFormat:'openai',supportsThinkingTokenBudget:false}}]});
 if(!runtime.getModel(LOCAL_PI_PROVIDER,'glimmer'))throw Error('Local model registration unavailable.');
 if(observe){const original=runtime.streamSimple.bind(runtime);runtime.streamSimple=(model,context,options)=>{const stream=original(model,context,options);if(model.provider!==LOCAL_PI_PROVIDER||model.id!=='glimmer')return stream;return {[Symbol.asyncIterator]:async function*(){for await(const event of stream){try{if(event.type==='text_delta')observe({text:event.delta,stage:'Writing.'});else if(event.type==='thinking_start')observe({stage:'Thinking.'});else if(event.type==='start')observe({stage:'Reading prompt.'})}catch{}yield event}},result:()=>stream.result()}}}
 return runtime;}catch(error){await runtime.dispose();throw error;}
}
