import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdtemp,mkdir,writeFile,readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {library} from '../control/library101.mjs'
import {filesAt,sha} from '../messages/library-files.mjs'
const dir=await mkdtemp(resolve('work/library-test-'))
const sites=['pc','macbroke','macold']
await Promise.all(sites.map(n=>mkdir(join(dir,n))))
const remote=Object.fromEntries(sites.map(n=>[n,filesAt(join(dir,n))]))
let offline=true
const open=()=>library({root:join(dir,'pc'),dbPath:join(dir,'state.sqlite'),background:false,lookup:async id=>({task:{id,kind:'card',plan:'90cbc92b-b263-496e-b7e5-45baa5ad0767',state:'todo'}}),transport:async(host,request)=>{
 if(offline&&host==='macold')throw Error('offline')
 return remote[host].apply(request)
}})
let lib=open()
const data={edition:'1gb',path:'drafts/case.md'}
const write={...data,op:'write',expected:null,text:'A draft with 3 units.',key:randomUUID()}
await assert.rejects(lib.call({...write,edition:'100gb',key:randomUUID()}),/complete verified/)
await assert.rejects(lib.call({...write,op:'replace',edition:'100gb',find:'a',key:randomUUID()}),/complete verified/)
const original=await lib.call(write)
await lib.flush()
assert.equal((await lib.call({...data,op:'status'})).copies.find(x=>x.machine==='macbroke').hash,original.hash)
lib.close();offline=false;lib=open()
await lib.flush()
const path=join('1gb',data.path)
for(const name of sites)assert.equal(await readFile(join(dir,name,path),'utf8'),write.text)
const edit={...data,op:'replace',expected:original.hash,find:'3 units',text:'4 units',key:randomUUID()}
const race=await Promise.allSettled([lib.call(edit),lib.call({...edit,key:randomUUID(),text:'5 units'})])
assert.deepEqual(race.map(x=>x.status),['fulfilled','rejected'])
assert((await lib.call(edit)).replay)
await assert.rejects(lib.call({...edit,text:'6 units'}))
await writeFile(join(dir,'macold',path),'Independent change')
await lib.flush()
const result=await lib.call({...data,op:'status'})
assert.equal(result.copies.find(x=>x.machine==='macold').state,'conflict')
assert.equal((await lib.call({...data,op:'read',computer:'macold'})).text,'Independent change')
assert.equal((await lib.call({...data,op:'read',computer:'macbroke'})).text,'A draft with 4 units.')
assert.equal((await lib.call({...data,op:'read',edition:'100gb'})).hash,null)
await assert.rejects(lib.call({...write,path:'../../data.md',key:randomUUID()}))
lib.close()
console.log('PASS replicated write, reconnect after restart, one winning edit, stable replay, independent change preserved and two separate editions')
