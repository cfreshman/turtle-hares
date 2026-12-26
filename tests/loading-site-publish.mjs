import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {publishLoadingPublication} from '../KioskArchive/LoadingSite/publish.mjs'
let body=Buffer.from('verified mock model'),record
function update(){record={sha256:createHash('sha256').update(body).digest('hex'),bytes:body.length,name:'Object',caption:'Factual caption',body,prompt:'PRIVATE'}}
update()
let sent=[],state=null,error=false
const remote={async put(name,value){if(error&&name==='current.json')throw Error('simulated network failure');sent.push(name);if(name==='current.json'){state=JSON.parse(value);assert(!('prompt' in state))}}}
const current=async()=>record
let prev=await publishLoadingPublication({current,remote})
assert.equal(prev,record.sha256);assert.deepEqual(sent,['model/'+prev+'.glb','current.json']);assert.equal(state.name,'Object')
sent=[];assert.equal(await publishLoadingPublication({current,remote,previous:prev}),prev);assert.deepEqual(sent,[])
body=Buffer.from('another verified model');update();error=true
await assert.rejects(publishLoadingPublication({current,remote,previous:prev}));assert.equal(state.sha256,prev)
error=false;sent=[];const next=await publishLoadingPublication({current,remote,previous:prev});assert.equal(state.sha256,next);assert.deepEqual(sent,['model/'+next+'.glb','current.json'])
console.log('Loading static publish ordering, duplicate suppression, and failure preservation PASS')
