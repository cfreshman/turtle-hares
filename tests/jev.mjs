import assert from 'node:assert/strict'
import {deflateSync,crc32} from 'node:zlib'
import {decide,jevEnabled,copiesContext} from '../control/jev.mjs'
import {chatTools,withTools} from '../capabilities.mjs'

const signal=new AbortController().signal
const predicate={type:'predicate',state:'The gate is locked shut.',question:'Is the gate open?'}
const choice={type:'choice',state:'The mug is chipped on arrival.',question:'What problem is described?',options:['Damaged goods','Delivery delay','Duplicate charge']}
const score={type:'score',state:'The site is unreachable for all users.',question:'How severe is the outage?',options:['No impact','Some slowdown','Complete outage']}
const fake={getKey:()=>'synthetic-only',request:async()=>{throw Error('not available')}}
const mock=answer=>({...fake,request:async()=>Response.json({answers:{decision:answer}})})
assert.equal((await decide(predicate,signal,mock({type:'noul',noul:.5}))).value,null)
assert.equal((await decide(choice,signal,mock({type:'choice',choice:'option4',confidence:.97}))).ok,false)
assert.equal((await decide(score,signal,mock({type:'score',score:3,confidence:.97}))).ok,false)
assert.equal((await decide(score,signal,mock({type:'score',score:1.4,confidence:2}))).ok,false)
assert.equal((await decide(predicate,signal,{getKey:()=>null})).ok,false)
for(const args of [{history:[]},{state:'Bearer abcd'},{state:'user: a transcript'},{state:'a'.repeat(901)},{options:['A','a']},{url:'https://example.org'}, {image:'anything'}]){
  let calls=0
  const r=await decide({...choice,...args},signal,{...fake,request:()=>calls++})
  assert.equal(calls,0);assert.equal(r.ok,false)
}
assert.equal((await decide(choice,signal,{...fake,request:async()=>new Response('private response',{status:403})})).error,'Jev unavailable')
await assert.rejects(decide(predicate,AbortSignal.abort(),fake),{name:'AbortError'})
const timed=await decide(predicate,signal,{...fake,timeout:5,request:(_,o)=>new Promise((resolve,reject)=>{
  const h=setTimeout(resolve,1000)
  o.signal.addEventListener('abort',()=>{clearTimeout(h);reject(o.signal.reason)})
})})
assert.match(timed.error,/timed out/)
for(const override of [{files:true},{trial:{}},{comparing:true},{preview:true},{allowJev:false},{messages:[{content:'local only'}]}]){
  assert(!jevEnabled({interactive:true,...override}))
}
assert(!chatTools({}))
assert(!jevEnabled({interactive:true,messages:[{content:"Don't use Jev"}]}))
assert(!jevEnabled({interactive:true,messages:[{content:'offline conversation'}]}))
assert(copiesContext({state:'A very private prior detail in the question'},{coreMemory:[{note:'A very private prior detail in the notes'}]}))
assert(copiesContext({question:'Repeat the old draft'},{messages:[{content:'the old draft'},{content:'latest'}]}))
console.log('PASS Jev validation, privacy, opt-outs, uncertain answers, cancellation and timeout')

function square(){
  // Synthetic PNG fixture with a large red square on white. No files or metadata.
  const word=n=>{const b=Buffer.alloc(4);b.writeUInt32BE(n);return b}
  const chunk=(name,bytes)=>{const b=Buffer.concat([Buffer.from(name),bytes]);return Buffer.concat([word(bytes.length),b,word(crc32(b))])}
  const raw=Buffer.alloc(961*320,255)
  for(let y=0;y<320;y++){
    raw[y*961]=0
    if(y>=60&&y<260)for(let x=60;x<260;x++)raw[y*961+2+3*x]=raw[y*961+3+3*x]=0
  }
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',Buffer.concat([word(320),word(320),Buffer.from([8,2,0,0,0])])),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]).toString('base64')
}
if(process.argv.includes('--live')){
  const cases=[predicate,choice,score,{type:'predicate',question:'Is there a red square in the photo?',state:'Use the photo.'}]
  for(const [i,c] of cases.entries()){
    const r=await decide(c,signal,i===3?{image:square()}:{})
    console.log(i,r)
    assert(r.ok)
    assert([r.value===false,r.index===0,r.score>1.5,r.value===true][i])
  }
  const request=globalThis.fetch
  let count=0
  try{
    globalThis.fetch=async (url,opts)=>{
      count++;assert.equal(url,'https://api.typesafe.ai/v1/systemone')
      assert.equal(opts.redirect,'error')
      assert(!opts.body.includes('hidden fixture'))
      return Response.json({answers:{decision:{type:'choice',choice:'option0',confidence:.92}}})
    }
    const body={allowJev:true,workerTurn:true,coreMemory:[{note:'hidden fixture'}]}
    const seq=[{role:'user',content:'hidden fixture'}]
    let passes=0
    await withTools({model:{},body,free:2000,state:{ctx:4096},signal,messages:seq,send:()=>{},measureTools:async()=>100},
      async ({tools,messages,send})=>{
        assert.deepEqual(tools.map(t=>t.function.name),['jev_decide'])
        if(passes++===0)send({calls:[{name:'jev_decide',args:JSON.stringify(choice)}]})
        else{
          assert.equal(JSON.parse(messages.at(-1).content).choice,'Damaged goods')
          send({text:'Done'})
        }
        send({done:true})
      })
    assert.equal(count,1);assert.equal(passes,2);assert.equal(seq.length,1)
  }finally{globalThis.fetch=request}
  console.log('PASS local worker tool round trip without history, stored notes or extra capabilities')
}
