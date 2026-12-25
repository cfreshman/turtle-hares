import assert from 'node:assert/strict'
import vm from 'node:vm'
import {readFileSync,mkdtempSync,rmSync} from 'node:fs'
import {readFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {createLocalPiRuntime} from '../messages/pi-local-provider.mjs'
import {observePublicPiRuntime,publicPiActivity} from '../messages/pi-public-activity.mjs'
import {stationLocalStream} from '../control/station-local-stream.mjs'
import {createScopedDurableMcp} from '../messages/pi-durable-mcp.mjs'

const providerModel={provider:'th-local-llama',id:'glimmer'}
async function providerEvents(create){
 const observed=[]
 const stream={async *[Symbol.asyncIterator](){
  yield {type:'start'}
  yield {type:'thinking_start'}
  yield {type:'thinking_delta',delta:'PRIVATE_REASONING'}
  yield {type:'text_delta',delta:'Public answer.'}
 },result:async()=>({})}
 const base={getModel:()=>providerModel,streamSimple:()=>stream,registerProvider(){},async dispose(){}}
 let runtime
 if(create){
  runtime=await createLocalPiRuntime({ModelRuntime:{create:async()=>base}},{InMemoryCredentialStore:class{},InMemoryModelsStore:class{}},{baseUrl:'http://127.0.0.1:18790/v1',apiKey:'fixture',contextWindow:32768},event=>observed.push(event))
 }else{
  runtime=observePublicPiRuntime(base,{provider:providerModel.provider,model:providerModel.id},event=>observed.push(event))
 }
 for await(const event of runtime.streamSimple(providerModel,{},{}))assert.notEqual(event.type,'never')
 assert.deepEqual(observed,[{stage:'Reading prompt.'},{text:'Public answer.',stage:'Writing.'}])
 assert(!JSON.stringify(observed).includes('Thinking'))
 assert(!JSON.stringify(observed).includes('PRIVATE_REASONING'))
 await runtime.dispose?.()
}
await providerEvents(false)
await providerEvents(true)
console.log('PASS provider observers omit generic thinking and private reasoning while preserving public text')

const temp=mkdtempSync(join(tmpdir(),'th-public-progress-'))
try{
 let now=Date.now()
 const emitted=[]
 const stream=stationLocalStream({path:join(temp,'station.json'),clock:()=>now,onPublicEvent:event=>emitted.push(event)})
 assert(stream.begin({type:'local',model:'glimmer'}))
 stream.observe({stationTool:{name:'read',state:'running'}})
 stream.observe({stationTool:{name:'read',state:'complete',ok:true}})
 stream.observe({stationTool:{name:'phone_activity',state:'complete',ok:true},publicProgress:'Inspecting the event flow.'})
 stream.observe({stationTool:{name:'phone_activity',state:'complete',ok:true},publicProgress:'Running the focused checks.'})
 stream.observe({stationTool:{name:'bash',state:'running'}})
 stream.observe({text:'Visible answer.',stage:'Writing.'})
 await stream.end('completed')
 const projection=JSON.parse(await readFile(join(temp,'station.json'),'utf8'))
 assert.deepEqual(projection.events.filter(event=>event.kind==='tool').map(event=>event.text),['read · running','read · complete','phone_activity · complete','phone_activity · complete','bash · running'])
 assert.deepEqual(projection.events.filter(event=>event.kind==='progress').map(event=>event.text),['Running the focused checks.'])
 assert.equal(projection.events.filter(event=>event.kind==='output').map(event=>event.text).join(''),'Visible answer.')
 assert(emitted.some(event=>event.kind==='progress'&&event.text==='Inspecting the event flow.'))
 assert(emitted.some(event=>event.kind==='progress'&&event.text==='Running the focused checks.'))

 const db=new DatabaseSync(':memory:')
 const keys={seal:async value=>({value:structuredClone(value)}),open:async box=>structuredClone(box.value)}
 const owner={device:'paired-phone',keys},agent=randomUUID()
 const activity=publicPiActivity({db,clock:()=>now})
 const run=activity.begin(owner,agent,()=>true)
 for(const event of emitted)run.append(event)
 await run.finish('completed')
 const page=await activity.read(owner,agent,{},()=>true)
 assert(page.events.some(event=>event.kind==='progress'&&event.text==='Running the focused checks.'))
 assert.deepEqual(page.events.map(event=>event.seq),Array.from({length:page.events.length},(_,index)=>index+1))
 db.close()
 console.log('PASS existing Station/public-activity streams carry replacing progress without losing tool history')

 const source=readFileSync(new URL('../Station/experimental/station.js',import.meta.url),'utf8')
 const start=source.indexOf('const glimmerInitialPhases')
 const end=source.indexOf('async function pollGlimmer')
 assert(start>=0&&end>start)
 class Element{
  constructor(){this.dataset={};this.style={};this.children=[];this.textContent='';this.parent=null;this.hidden=false}
  append(...nodes){for(const node of nodes){node.remove();node.parent=this;this.children.push(node)}}
  remove(){if(this.parent){const index=this.parent.children.indexOf(this);if(index>=0)this.parent.children.splice(index,1)}this.parent=null}
 }
 const context={glimmerRun:'run',glimmerProgress:null,glimmerLines:new Element(),document:{createElement:()=>new Element()}}
 vm.runInNewContext(source.slice(start,end)+'\nthis.project=(events,at)=>glimmerLogicalEvents({events},at);this.show=showGlimmerProgress;this.current=()=>glimmerProgress;',context)
 const event=(id,kind,text,at=now)=>({id:String(id),kind,text,at})
 const feed=[event(1,'progress','Inspecting the event flow.')]
 let view=context.project(feed,now)
 assert.equal(view.progress,'Inspecting the event flow.')
 context.show(view.progress)
 const first=context.current()
 assert.equal(first.textContent,'Inspecting the event flow.')
 assert.equal(first.style.opacity,'.68')
 assert.equal(first.style.fontStyle,'italic')
 assert.equal(first.style.whiteSpace,'pre-wrap')
 feed.push(event(2,'progress','Running the focused checks.'))
 view=context.project(feed,now)
 context.show(view.progress)
 assert.equal(context.glimmerLines.children.length,1)
 assert.equal(context.current(),first)
 assert.equal(first.textContent,'Running the focused checks.')
 feed.push(event(3,'tool','bash · running'))
 view=context.project(feed,now)
 context.show(view.progress)
 assert.equal(view.progress,null)
 assert.equal(context.current(),null)
 assert.deepEqual(Array.from(view.groups,event=>event.text),['bash · running'])
 feed.push(event(4,'progress','Verifying the rendered result.'))
 view=context.project(feed,now)
 context.show(view.progress)
 assert.equal(view.progress,'Verifying the rendered result.')
 assert.deepEqual(Array.from(view.groups,event=>event.text),['bash · running'])
 feed.push(event(5,'output','Substantive answer.'))
 view=context.project(feed,now)
 assert.equal(view.progress,null)
 assert.deepEqual(Array.from(view.groups,event=>event.text),['bash · running','Substantive answer.'])
 view=context.project([event(6,'progress','Stale progress.',now-1800000),event(7,'tool','recent · complete',now-1799999)],now)
 assert.equal(view.progress,null)
 assert.deepEqual(Array.from(view.groups,event=>event.text),['recent · complete'])
 view=context.project([event(8,'status','Thinking.'),event(9,'progress','Actual public progress.')],now)
 assert.equal(view.progress,'Actual public progress.')
 assert.equal(view.groups.length,0)
 console.log('PASS Station renders one dim italic progress block, replaces/clears it, keeps tools and enforces 30 minutes')

 const observations=[],calls=[]
 const profile={id:randomUUID(),name:'Glimmer',provider:'th-local-llama',model:'glimmer',runtime:'durable',workspace:temp}
 const job={id:randomUUID(),phone:{device:owner.device},desktop:{worker:{kind:'pi',threadId:profile.id,model:profile.model}}}
 const definitions=['phone_activity','read_local_task'].map(name=>({name,description:name,inputSchema:{type:'object',properties:{}},annotations:{}}))
 const client={async listTools(){return{tools:definitions}},async callTool(request){calls.push(request);return{content:[{type:'text',text:'{}'}],isError:request.arguments.summary==='fail'}}}
 const nativeNames=['read','bash','edit','write','grep','find','ls']
 const nativeTool=name=>({name,description:name,parameters:{type:'object'},async execute(){return{content:[]}}})
 const extensions=[]
 const sdk={defineTool:value=>value,defineExtension:value=>value,createRegistry:()=>({install:value=>extensions.push(value)})}
 const pi={createCodingTools:async()=>nativeNames.map(nativeTool),createGrepTool:()=>nativeTool('grep2'),createFindTool:()=>nativeTool('find2'),createLsTool:()=>nativeTool('ls2')}
 const binding=await createScopedDurableMcp({sdk,pi,client,profile,owner,isCurrent:()=>true,currentJobs:()=>[job],authorizeJob:async()=>true,observe:event=>observations.push(event)})
 assert(binding.verifiedExistingPipeline)
 const shared=extensions.find(extension=>extension.name==='turtle-hares-shared')
 const activityTool=shared.tools.find(tool=>tool.name.endsWith('__phone_activity'))
 await activityTool.execute({summary:'Checking the public projection.',phase:'working'},undefined,{})
 assert.equal(observations.at(-1).stationTool.name,'phone_activity')
 assert.equal(observations.at(-1).stationTool.ok,true)
 assert.equal(observations.at(-1).publicProgress,'Checking the public projection.')
 assert(!JSON.stringify(observations.at(-1)).includes('working'),'non-progress tool arguments stay private')
 await activityTool.execute({summary:'fail',phase:'working'},undefined,{})
 assert.equal(observations.at(-1).stationTool.ok,false)
 assert(!Object.hasOwn(observations.at(-1),'publicProgress'),'failed public updates are not presented as delivered progress')
 const readTool=shared.tools.find(tool=>tool.name.endsWith('__read_local_task'))
 await readTool.execute({id:'private-tool-argument'},undefined,{})
 assert(!Object.hasOwn(observations.at(-1),'publicProgress'))
 assert(!JSON.stringify(observations).includes('private-tool-argument'))
 console.log('PASS only successful phone_activity summaries become public progress; other MCP arguments remain private')
}finally{
 rmSync(temp,{recursive:true,force:true})
}
