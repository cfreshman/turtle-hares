import assert from 'node:assert/strict'
import {piConversationTurn,createPiConversationSession,piDevelopmentTools} from '../messages/pi-conversation-turn.mjs'

const model={id:'~openai/gpt-sol-latest',provider:'openrouter',name:'Sol',api:'openai-completions',input:['text','image'],reasoning:true,contextWindow:1050000,maxTokens:128000}
const profile={id:'user-selected-1',name:'Dumbo',provider:model.provider,model:model.id,thinking:'high'}
const history=[{role:'user',content:'hello'},{role:'assistant',content:'hi'}]
let calls=0,created,seeded,loaderOptions,promptOptions,nativeEntries,emitReply=true,admission='started'
const listeners=new Set()
const manager={appendMessage(message){seeded.push(message)}}
const session={
 messages:[],thinkingLevel:'high',
 subscribe(fn){listeners.add(fn);return()=>listeners.delete(fn)},
 async prompt(text,options){
   calls++;promptOptions=options
   options.preflightResult?.(admission)
   if(admission!=='started')return
   this.messages.push({role:'user',content:text})
   const emit=event=>listeners.forEach(fn=>fn(event))
   if(emitReply)emit({type:'message_end',message:{role:'assistant',content:[{type:'thinking',thinking:'PRIVATE_FIXTURE'},{type:'text',text:'Checking the request against the workspace.'},{type:'toolCall',name:'read',arguments:{path:'fixture'}}],stopReason:'toolUse'}})
   emit({type:'tool_execution_start',toolName:'read'})
   emit({type:'tool_execution_end',toolName:'read',isError:false})
   if(emitReply){
     const message={role:'assistant',stopReason:'stop',content:[{type:'text',text:'answer'}],usage:{input:10,output:5,totalTokens:15,cost:{total:.00007}}}
     this.messages.push(message);emit({type:'message_end',message})
   }
 },
 getLastAssistantText(){return 'answer'},
 setThinkingLevel(level){this.thinkingLevel=level},
 async abort(){},
}
const pi={
 createMcpExtension:options=>()=>({options}),
 createToolSearchExtension:()=>()=>({}),
 SessionManager:{inMemory(cwd,_options,entries){assert.equal(cwd,'D:/workspace');nativeEntries=entries;return manager}},
 SettingsManager:{inMemory:()=>({})},
 DefaultResourceLoader:class{constructor(options){loaderOptions=options}async reload(){}},
 async createAgentSession(options){created=options;return{session}},
}
const runtime={getModel(provider,id){return provider===model.provider&&id===model.id?model:undefined}}
seeded=[]
const progress=[]
const reply=await piConversationTurn(runtime,profile,{pi,history,workspace:'D:/workspace',prompt:'what is this?',onProgress:(...args)=>progress.push(args),images:[{data:'fixture',mimeType:'image/png'}]})
assert.equal(calls,1)
assert.equal(created.model,model)
assert.equal(created.cwd,'D:/workspace')
assert.equal(created.thinkingLevel,'high')
assert.deepEqual(created.tools,[...piDevelopmentTools,'tool_search'])
assert(created.tools.includes('bash')&&created.tools.includes('edit'))
assert.equal(loaderOptions.noExtensions,true)
assert.equal(loaderOptions.extensionFactories.length,2)
const mcpConfig=loaderOptions.extensionFactories[0]().options.loadConfig().servers[0].config
assert.equal(mcpConfig.env.CODEX_THREAD_ID,'','Pi removes inherited native-thread identity')
assert.equal(mcpConfig.env.TURTLE_HARES_AGENT_ID,profile.id,'Pi retains its registered own identity')
assert.equal(seeded[0].content,'hello')
assert.equal(promptOptions.images[0].mimeType,'image/png')
assert.equal(promptOptions.expandPromptTemplates,false)
assert.equal(promptOptions.streamingBehavior,'steer')
assert.equal(reply.disposition,'started')
assert.equal(reply.answer,'answer')
assert.deepEqual(progress,[['Checking the request against the workspace.','working']],'only real public commentary, not hidden thinking, canned tool events or final answer')
assert.deepEqual(reply.tools,[{name:'read',ok:true}])
assert.equal(reply.usage.cost,.00007)
assert.equal(reply.session,session)
await assert.rejects(piConversationTurn(runtime,{...profile,model:'unknown'},{pi,workspace:'D:/workspace',prompt:'test'}),/unavailable/)
await assert.rejects(piConversationTurn(runtime,profile,{pi,workspace:'D:/workspace',prompt:'test',history:[{role:'system',content:'untrusted'}]}),/Invalid stored/)
await assert.rejects(piConversationTurn(runtime,profile,{pi,workspace:'D:/workspace',prompt:'test',images:[{data:'x',mimeType:'text/html'}]}),/Unsupported attached/)
await assert.rejects(piConversationTurn({...runtime,getModel:()=>({...model,input:['text']})},profile,{pi,workspace:'D:/workspace',prompt:'test',images:[{data:'x',mimeType:'image/png'}]}),/does not accept/)
assert.equal(calls,1)
assert.deepEqual(history,[{role:'user',content:'hello'},{role:'assistant',content:'hi'}])

seeded=[]
const nativeFixture=[{type:'session',version:3,id:'fixture',timestamp:new Date(0).toISOString(),cwd:'D:/workspace'},{type:'message',id:'tool',parentId:null,timestamp:new Date(0).toISOString(),message:{role:'toolResult',toolCallId:'call',toolName:'read',content:[{type:'text',text:'fixture'}],isError:false,timestamp:0}}]
await createPiConversationSession(pi,runtime,profile,{workspace:'D:/workspace',transcript:{entries:nativeFixture}})
assert.equal(nativeEntries,nativeFixture)
assert.equal(seeded.length,0,'native transcripts replace legacy text seeding, including tool results')
await createPiConversationSession(pi,runtime,profile,{workspace:'D:/workspace',transcript:{entries:nativeFixture,throughRow:25},history:[{role:'user',content:'newer completed turn'},{role:'assistant',content:'its preserved answer'}]})
assert.equal(nativeEntries,nativeFixture)
assert.deepEqual(seeded.map(row=>row.role),['user','assistant'])
assert.equal(seeded[0].content,'newer completed turn')
const control=new AbortController();control.abort()
await assert.rejects(createPiConversationSession(pi,runtime,profile,{workspace:'D:/workspace'}).then(session=>piConversationTurn(runtime,profile,{pi,workspace:'D:/workspace',prompt:'stop',session,signal:control.signal})),error=>error.name==='AbortError')
// A completed reply from the previous turn must never masquerade as today's.
emitReply=false
await assert.rejects(piConversationTurn(runtime,profile,{pi,workspace:'D:/workspace',prompt:'new request',session}),/did not complete a reply/)
const toolOnly=await piConversationTurn(runtime,profile,{pi,workspace:'D:/workspace',prompt:'new paired request',session,allowToolReply:true})
assert.equal(toolOnly.answer,undefined,'paired callers must verify the actual recorded reply')
assert.equal(listeners.size,0,'turn subscriptions are removed even without final text')
admission='queued'
const queued=await piConversationTurn(runtime,profile,{pi,workspace:'D:/workspace',prompt:'correction',session})
assert.equal(queued.disposition,'queued')
assert.equal(queued.answer,undefined,'steering admission must not manufacture a reply')
assert.equal(listeners.size,0)
admission='handled'
const handled=await piConversationTurn(runtime,profile,{pi,workspace:'D:/workspace',prompt:'local input',session})
assert.equal(handled.disposition,'handled')
assert.equal(handled.answer,undefined)
assert.equal(listeners.size,0)
console.log('PASS native Pi session, steering admission, history, images, cancellation and current-turn reply isolation')

admission='started'
const failing={...session,async prompt(_text,options){options.preflightResult?.('started');listeners.forEach(fn=>fn({type:'message_end',message:{role:'assistant',stopReason:'error',content:[],errorMessage:'HTTP 401: PRIVATE_FIXTURE_TOKEN'}}))}}
await assert.rejects(piConversationTurn(runtime,profile,{pi,workspace:'D:/workspace',prompt:'fixture',session:failing}),error=>{
 assert.equal(error.piDiagnostic.category,'provider');assert.equal(error.piDiagnostic.code,'authentication');assert.equal(error.piDiagnostic.status,401)
 assert.ok(!JSON.stringify(error).includes('PRIVATE_FIXTURE_TOKEN'));return true
})
assert.equal(listeners.size,0)
console.log('PASS Pi stopReason error retains only safe classified diagnostics.')