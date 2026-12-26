import assert from 'node:assert/strict'
import {Readable} from 'node:stream'
import {objectErrorProbability,makeStationObjects} from '../Station/experimental/station-object-read.mjs'
import {openKiosk3DArchive} from '../KioskArchive/kiosk3d-reader.mjs'
const values=[{ok:true,probability:.57},{ok:true,probability:.26,sameImageProbability:.99}]
const fixture={async read(){return {files:[{name:'primary-review.json'},{name:'opposite-review.json'}]}},async artifact(id,name){return {stream:()=>Readable.from([JSON.stringify(values[name==='primary-review.json'?0:1])])}}}
assert.equal(await objectErrorProbability(fixture,{id:'fixture'}),.57)
values[0].probability=0;values[1].probability=0
assert.equal(await objectErrorProbability(fixture,{id:'fixture'}),0)
values[1].probability=null
assert.equal(await objectErrorProbability(fixture,{id:'fixture'}),null)
const archive=openKiosk3DArchive(),station=makeStationObjects(archive,{search:async()=>null})
const {items}=await station.catalogue('')
for(const [id,expected] of [['run-e13421d7-630f-443d-88ba-b2dbb6a4c03d',.57],['run-e604efa5-4f55-4ae2-adc0-ba554864d73e',.14],['run-03c8842d-1817-4f38-a3fc-bbb56c2186f7',undefined]]){
 const item=items.find(x=>x.id===id);assert(item);assert.equal(item.errorProbability,expected)
}
console.log(JSON.stringify({items:items.map(x=>({id:x.id,name:x.name,errorProbability:x.errorProbability}))}))

