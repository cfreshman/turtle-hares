import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {mkdtemp, realpath, rm, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'
import {runPuliPi} from '../messages/puli-pi.mjs'

const root=await realpath(await mkdtemp(join(tmpdir(),'puli-pi-test-')))
const request='Find and explain the content of fixture.txt.'
await writeFile(join(root,'fixture.txt'),'a unique local file marker')
const received=[]
const replies=[
 {delta:{tool_calls:[{index:0,id:'call_fixture',type:'function',function:{name:'read',arguments:'{"path":"fixture.txt"}'}}]},finish:'tool_calls'},
 {delta:{content:'The file contains a unique local file marker.'},finish:'stop'},
]
const server=createServer(async(req,res)=>{
 let body=''
 for await(const chunk of req)body+=chunk
 const turn=JSON.parse(body)
 received.push(turn)
 const response=replies[received.length-1]
 if(!response){res.writeHead(500).end();return}
 const chunk=(delta,finish_reason=null)=>({id:'fixture',object:'chat.completion.chunk',model:'loyal-puli-30b',created:1,choices:[{index:0,delta,finish_reason}]})
 res.writeHead(200,{'Content-Type':'text/event-stream'})
 for(const event of [chunk({role:'assistant',...response.delta}),chunk({},response.finish)])res.write('data: '+JSON.stringify(event)+'\n\n')
 res.end('data: [DONE]\n\n')
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
try{
 const result=await runPuliPi(request,[{role:'user',content:'Hello.'},{role:'assistant',content:'Hi.'}],root,AbortSignal.timeout(50000),{
   module:resolve(process.argv[2]||'work/puli-pi-sdk-check/node_modules/@earendil-works/pi-coding-agent/dist/index.js'),
   baseUrl:'http://127.0.0.1:'+server.address().port+'/v1',debug:true,
 })
 const text=content=>typeof content==='string'?content:content?.filter(part=>part.type==='text').map(part=>part.text).join('')
 assert.equal(result.answer,'The file contains a unique local file marker.')
 assert.equal(received.length,2)
 assert.equal(text(received[0].messages.at(-1).content),request)
 assert(received[0].messages.some(msg=>text(msg.content)==='Hello.'))
 assert(received[0].tools.some(tool=>tool.function.name==='bash'))
 assert.equal(text(received[1].messages.at(-1).content),'a unique local file marker')
 assert.deepEqual(result.toolCalls,[{name:'read',ok:true}])
 console.log('PASS actual Pi SDK: original prompt, preserved history, native Bash schema, real filesystem tool, and tool result returned to Puli')
}finally{
 await new Promise(resolve=>server.close(resolve))
 await rm(root,{recursive:true,force:true})
}
