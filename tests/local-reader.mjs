import assert from 'node:assert/strict'
import {runWorker} from '../control/local-worker.mjs'
const path='chapter.md',chunks=['first page','second page','third page'],events=[]
const requests=[
 ['finish',{answer:'Unchecked'}],
 ['read_chat',{}],
 ['finish',{answer:'Still unchecked'}],
 ['read_file',{path}],
 ['read_file',{path,line:1}],
 ['read_file',{path,offset:40}],
 ['read_file',{path}],
 ['read_file',{path}],
 ['read_file',{path}],
 ['finish',{answer:'All pages inspected.'}]
]
const project={
 scope:()=>({id:'test',files:[path],checks:[],edit:[],revision:0}),
 chat:()=>({messages:[{id:'a',text:'Check each page'}]}),
 file:(name,offset,line)=>{
   assert.equal(name,path)
   const i=line?line-1:[0,10,21].indexOf(offset)
   assert(i>=0)
   return {path,offset:line?0:offset,firstLine:i+1,lastLine:i+1,content:chunks[i],more:i<2}
 }
}
let attempt=0
const body={messages:[{role:'user',content:'Check the document.'}],direction:'Use search when needed.'}
await runWorker({body,project,model:'fixture',send:e=>events.push(e),signal:new AbortController().signal,
 complete:async({messages,tools})=>{
   assert.match(messages[1].content,/Use search/)
   const schema=tools.find(t=>t.function.name==='read_file').function.parameters
   assert(!Object.hasOwn(schema.properties,'offset'))
   const prev=attempt?JSON.parse(messages.at(-1).content):undefined
   if([1,3,5,6,9].includes(attempt))assert.equal(prev.ok,false)
   if(attempt===4)assert.equal(prev.content,chunks[0])
   if(attempt===7)assert.equal(prev.content,chunks[1])
   if(attempt===8)assert.equal(prev.content,chunks[2])
   const [name,args]=requests[attempt++]
   return {choices:[{message:{tool_calls:[{id:'call'+attempt,function:{name,arguments:JSON.stringify(args)}}]}}]}
 }})
assert.equal(events.find(e=>e.done)?.blocked,false)
assert.equal(events.find(e=>e.text)?.text,'All pages inspected.')
const pages=events.map(e=>e.workerEvent).filter(e=>e?.name==='read_file'&&e.ok)
assert.deepEqual(pages.map(e=>e.offset),[0,10,21])
console.log('PASS read-only evidence gate, resume instructions, automatic non-overlapping pages, rejected stale cursor and end-of-file handling')
