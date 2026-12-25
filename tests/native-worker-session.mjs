// Exercise the installed Codex App Server against a loopback, deterministic
// Responses fixture. The fixture has its own CODEX_HOME and never reads a
// real conversation, uses a ChatGPT account or contacts a model provider.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {spawn} from 'node:child_process'
import {mkdtempSync,readFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {randomUUID} from 'node:crypto'
import {localChats,conversation,pickConversation} from '../messages/mac-conversation.mjs'
const home=mkdtempSync(resolve('work/worker-session-'))
const binary=process.argv[2]||process.env.CODEX_APP_RUNTIME_CLI_PATH||process.env.CODEX_CLI_PATH||'codex'
const env={CODEX_HOME:home,HOME:home,USERPROFILE:home,APPDATA:home,LOCALAPPDATA:home,SYSTEMROOT:process.env.SYSTEMROOT,PATH:process.env.PATH,TEMP:home,TMP:home,NO_COLOR:'1',TERM:'dumb'}
const requests=[],replies=['My role is checking fixtures.','The check code is amber.','The saved check code is amber.']
const provider=createServer(async(req,res)=>{
 if(req.method!=='POST'||!req.url.startsWith('/v1/responses')){res.writeHead(404);res.end();return}
 let raw=''
 for await(const piece of req)raw+=piece
 const input=JSON.parse(raw)
 requests.push(input)
 const answer=replies[requests.length-1]||'Unexpected turn'
 const id='resp_'+randomUUID(),m='msg_'+randomUUID()
 res.writeHead(200,{'Content-Type':'text/event-stream','cache-control':'no-cache'})
 const send=(type,data)=>res.write('event: '+type+'\ndata: '+JSON.stringify({type,...data})+'\n\n')
 const item={type:'message',role:'assistant',id:m,status:'completed',content:[{type:'output_text',text:answer,annotations:[]}]}
 send('response.created',{response:{id,object:'response',status:'in_progress',output:[]}})
 send('response.output_item.added',{output_index:0,item:{...item,status:'in_progress',content:[]}})
 send('response.output_text.delta',{output_index:0,content_index:0,item_id:m,delta:answer})
 send('response.output_item.done',{output_index:0,item})
 send('response.completed',{response:{id,object:'response',status:'completed',output:[item],usage:{input_tokens:30,output_tokens:10,total_tokens:40}}})
 res.end()
})
await new Promise(done=>provider.listen(0,'127.0.0.1',done))
const extra=[...(process.platform==='win32'?['windows.sandbox="unelevated"']:[]),'model_provider="fixture"','model="gpt-6.3-astra"','model_providers.fixture.name="Local fixture"',
 'model_providers.fixture.base_url="http://127.0.0.1:'+provider.address().port+'/v1"','model_providers.fixture.wire_api="responses"','model_providers.fixture.supports_websockets=false',
 'model_providers.fixture.request_max_retries=0','model_providers.fixture.stream_max_retries=0','analytics.enabled=false','check_for_update_on_startup=false'].flatMap(v=>['-c',v])
let launches=0
const create=()=>localChats(binary,{additional:extra,workspace:home,launch:(exe,args,o)=>{
 launches++
 assert(!args.includes('--disable'))
 return spawn(exe,args,{...o,cwd:home,env,windowsHide:true})
}})
const connection={id:randomUUID()}
let receiver
try{
 const choice=await pickConversation({page:async()=>({items:[{id:connection.id,title:'Test worker',date:'today'}]})},async()=>'1',()=>{})
 assert.equal(choice,connection.id)
 receiver=create()
 const saved=await conversation(home,connection,receiver,{select:async()=>null})
 await receiver.attach(saved)
 assert(!saved.thread)
 const ask=t=>receiver.ask(t,AbortSignal.timeout(32000))
 assert.equal(await ask('Role assignment from user. Your role is checking fixtures.'),replies[0])
 assert(saved.thread)
 const selected=saved.thread
 assert.equal(await ask('Store the check code amber.'),replies[1])
 assert.equal(launches,1)
 assert.equal(requests.length,2)
 assert(JSON.stringify(requests[1].input).includes('Role assignment from user'))
 receiver.close();await new Promise(r=>setTimeout(r,1200))
 receiver=create()
 const list=await receiver.page()
 assert(list.items.some(t=>t.id===selected))
 const resumed=await conversation(home,connection,receiver)
 assert.equal(resumed.thread,selected)
 assert(await receiver.verify(selected))
 await receiver.attach(resumed)
 assert.equal(await ask('What was the check code and assigned role?'),replies[2])
 assert.equal(launches,2)
 assert.equal(requests.length,3)
 assert(JSON.stringify(requests[2].input).includes('Role assignment from user'))
 assert(JSON.stringify(requests[2].input).includes('Store the check code amber'))
 const newLink=await conversation(home,{id:randomUUID()},receiver,{select:async()=>selected})
 assert(newLink.attached)
 assert.equal(newLink.thread,selected)
 console.log('PASS installed Codex App Server with test-only loopback responses, one live thread, two turns, saved role and context after restart, local picker')
}finally{receiver?.close();provider.closeAllConnections();provider.close()}
