import {strict as assert} from 'node:assert'
import {phoneContext} from '../bridge.mjs'
import {conversationInput,unsupportedAction} from '../control/route.mjs'
import {probeContext} from '../control/context-probe.mjs'
const rows=[{id:'a',author:'you',body:'Plan A'},{id:'b',reply:'a',author:'astra',body:'Plan B'}]
for(let i=0;i<41;i++)rows.push({id:String(i),author:i%2?'you':'sol',body:'x'.repeat(2000)})
rows.push({id:'d',author:'you',body:'New choice '+'.'.repeat(3500)+'denim'})
const recent=phoneContext(rows,{id:'e',reply:'b'})
const p=JSON.parse(conversationInput({query:'Did it?',recent,reply:'b'}))
assert.equal(p.previous.at(-1).speaker,'Cyrus')
assert(p.previous.at(-1).text.endsWith('denim'))
assert.deepEqual(p.replyChain.map(i=>p.previous[i-1].text),['Plan A','Plan B'])
assert(recent.reduce((n,m)=>n+m.text.length,0)<=18000)
assert(unsupportedAction("I'm removing the board-save approval gate and any other unnecessary safeguards."))
assert(unsupportedAction('We’ve updated your files.'))
assert(!unsupportedAction('Astra reported the task was saved. I have no evidence of a permission change.'))
const sample=await probeContext({models:()=>[{id:'qwen4',name:'Qwen4',installed:true}],route:async data=>({wake:false,answer:data.recent[2].text})})
assert.equal(sample.actor,'qwen4');assert.match(sample.answer,/Blue Heron/)
console.log('PASS older quoted chain, cross-agent correction, bounded input, unsupported action and Auto context path')
