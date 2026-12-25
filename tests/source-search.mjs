import {sourceSearch} from '../control/source-search.mjs'
import {runWorker} from '../control/local-worker.mjs'
import assert from 'node:assert/strict'
const files=[{path:'guide.md',content:'A different word.\nThe ROUTE includes a follow-up.'},{path:'router.mjs',content:'export function route(x){ return x }'}]
assert.equal(sourceSearch('Route',files).matches.length,2)
const nearby=sourceSearch('routing instructions',files)
assert.equal(nearby.matches.length,0)
assert.deepEqual(nearby.related.map(x=>x.line),[2,1])
assert.equal(sourceSearch('quokka',files).related.length,0)
const results=[]
let calls=0,reads=0
const project={scope:()=>({files:files.map(x=>x.path),edit:[],checks:[]}),chat:()=>({messages:[]}),find:text=>{calls++;return sourceSearch(text,files)},
 file:path=>{reads++;return {path,firstLine:1,offset:0,content:files[0].content,more:false}}}
const actions=[['read_chat',{}],['find_text',{text:'quokka'}],['find_text',{text:'Quokka'}],['read_file',{path:'guide.md'}],['finish',{answer:'Checked.'}]]
let i=0
await runWorker({project,body:{messages:[{role:'user',content:'Original goal'},{role:'assistant',content:'Paused'},{role:'user',content:'New direction'}]},send:event=>results.push(event),signal:new AbortController().signal,
 complete:async({messages,tools})=>{
   const available=tools.map(t=>t.function.name)
   assert.match(messages[1].content,/Original goal[\s\S]+New direction/)
   assert(!available.includes('write_candidate'))
   if(i===3){assert(!available.includes('find_text'));assert.match(messages.at(-1).content,/already ran/)}
   const [name,args]=actions[i++]
   return {choices:[{message:{tool_calls:[{function:{name,arguments:JSON.stringify(args)}}]}}]}
 }})
assert.equal(calls,1);assert.equal(reads,1)
assert.equal(results.find(e=>e.done).blocked,false)
console.log('PASS case-insensitive results, separate keyword excerpts, repeated empty searches stopped and objective retained')
