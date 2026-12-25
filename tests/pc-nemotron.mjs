import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {PassThrough} from 'node:stream'
import {createInterface} from 'node:readline'
import {pcNemotron,transcribeNemotron} from '../messages/pc-nemotron.mjs'
let starts=0,child
const launch=()=>{
 starts++;child=new EventEmitter();child.stdin=new PassThrough();child.stdout=new PassThrough()
 child.kill=()=>{child.killed=true;child.emit('exit',0)}
 const streams=new Map(),reply=value=>child.stdout.write(JSON.stringify(value)+'\n')
 createInterface({input:child.stdin}).on('line',line=>{
   const m=JSON.parse(line),k=m.session
   if(m.action==='start'){streams.set(k,{part:0,bytes:0});reply({session:k,started:true});return}
   if(m.action==='cancel'){streams.delete(k);reply({session:k,cancelled:true});return}
   const s=streams.get(k)
   assert(s)
   if(m.action==='chunk'){
     assert.equal(s.part++,m.part);s.bytes+=Buffer.from(m.samples,'base64').length
     reply({session:k,part:m.part,bytes:s.bytes,text:'I think I think'})
   }else{
     assert.equal(m.part,s.part);assert.equal(m.bytes,s.bytes)
     streams.delete(k);reply({session:k,bytes:s.bytes,final:true,text:'I think I think'})
   }
 })
 queueMicrotask(()=>reply({ready:true}))
 return child
}
const service=pcNemotron({launch,idleMs:10000})
try{
 const first=service.open(),second=service.open(),raw=Buffer.alloc(8000)
 await Promise.all([first.push(raw),second.push(raw)])
 assert.equal(await first.finish(raw.length),'I think I think')
 assert.equal(await second.finish(raw.length),'I think I think')
 assert.equal(starts,1)
 const broken=service.open();await broken.push(raw)
 await assert.rejects(broken.finish(raw.length+2),/Incomplete/)
 assert.equal(await transcribeNemotron(raw,{service}),'I think I think')
 assert.equal(starts,1)
 console.log('Persistent Nemotron process, two streams, replay and incomplete recording fixtures pass')
}finally{service.close()}
