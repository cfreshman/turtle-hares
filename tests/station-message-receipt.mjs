import assert from 'node:assert/strict'
import vm from 'node:vm'
import {mkdtemp,readFile,rm,realpath} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve,sep} from 'node:path'
import {stationLocalStream} from '../control/station-local-stream.mjs'
const directory=await mkdtemp(join(tmpdir(),'th-station-receipts-')),parent=await realpath(tmpdir()),file=join(directory,'events.json')
let now=Date.now(),persisted=[]
try{
 const projector=stationLocalStream({modelId:'glimmer',path:file,clock:()=>++now,onPublicEvent:e=>persisted.push(e)})
 assert(projector.begin({type:'local',model:'glimmer'}))
 projector.observe({runMetadata:{model:'Muse Glimmer 1.5 30B',effort:'xhigh'}})
 projector.observe({messageReceived:true})
 projector.observe({stage:'Reading prompt.'})
 projector.observe({text:'Public response. '})
 projector.observe({messageReceived:true})
 projector.observe({messageReceived:true})
 projector.observe({text:'Second public response. '})
 await projector.end('completed')
 const snapshot=JSON.parse(await readFile(file,'utf8'))
 assert.equal(snapshot.events[0].text,'Starting (Muse Glimmer 1.5 30B · xhigh)')
 assert.equal(snapshot.events.filter(e=>e.text==='Message received.').length,3)
 assert.equal(persisted.filter(e=>e.text==='Message received.').length,3)
 assert(snapshot.events.findIndex(e=>e.text==='Message received.')<snapshot.events.findIndex(e=>e.kind==='output'))
 assert.notEqual(snapshot.events[1].id,snapshot.events[4]?.id)
 const source=await readFile(new URL('../Station/experimental/station.js',import.meta.url),'utf8')
 const start=source.indexOf('const glimmerInitialPhases=new Map();'),end=source.indexOf('function showGlimmerProgress',start)
 assert(start>=0&&end>start)
 const context=vm.createContext({glimmerRun:'fixture',now})
 vm.runInContext(source.slice(start,end)+';globalThis.render=(value,stamp)=>glimmerLogicalEvents(value,stamp)',context)
 const view=context.render(snapshot,now+1)
 assert.equal(view.groups[0].text,'Starting (Muse Glimmer 1.5 30B · xhigh)')
 assert.deepEqual(Array.from(view.groups.filter(e=>e.text==='Message received.'),e=>e.kind),['status','status','status'])
 assert.equal(view.groups.find(e=>e.text==='Reading prompt.').kind,'status')
 assert(view.groups[1].text==='Message received.')
 console.log('PASS actual Station projection and renderer: metadata replaces Starting, receipt is distinct for each accepted user, chronological order, no message body')
 const automatic=stationLocalStream({modelId:'glimmer',path:file,clock:()=>++now})
 assert(automatic.begin({type:'pi-automation',model:'glimmer',automation:{id:'test',agent:'pi/test',owner:'fixture'}}))
 automatic.observe({stage:'Reading prompt.'});automatic.observe({stage:'Wrap-up requested.'});await automatic.end('completed')
 const automaticEvents=JSON.parse(await readFile(file,'utf8')).events
 assert(automaticEvents.every(e=>e.text!=='Message received.'))
 console.log('PASS scheduled start/operator wrap-up do not invent user arrivals')
}finally{const actual=await realpath(directory);if(resolve(actual).startsWith(resolve(parent)+sep)&&actual.includes('th-station-receipts-'))await rm(actual,{recursive:true,force:true})}
