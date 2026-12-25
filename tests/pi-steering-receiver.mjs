import assert from 'node:assert/strict'
import {mkdtemp} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {createBridge} from '../bridge.mjs'
import {piAgentChat} from '../messages/pi-agent-chat.mjs'

const root=await mkdtemp(join(tmpdir(),'th-pi-steering-receiver-'))
const device='phone-a',keys={seal:async value=>({data:structuredClone(value)}),open:async value=>structuredClone(value.data)}
const model={id:'fixture',provider:'openrouter',name:'Fixture',api:'openai-completions',input:['text'],reasoning:false,contextWindow:8192,maxTokens:1024}
const profile={id:randomUUID(),name:'Dumbo',provider:'openrouter',model:model.id,workspace:process.cwd(),inputs:['text']}
let receive,release,startCount=0,steerCount=0,started
const sent=[],activities=[]
const runtime={refresh:async()=>{},getAvailable:async()=>[model],getModel:()=>model,dispose:async()=>{}}
const pi={
 createMcpExtension:()=>()=>{},createToolSearchExtension:()=>()=>{},SettingsManager:{inMemory:()=>({})},DefaultResourceLoader:class{async reload(){}},
 SessionManager:{inMemory:()=>({messages:[],appendMessage(message){this.messages.push(message)},getHeader:()=>null,getEntries(){return[]}})},
 async createAgentSession(){
  const listeners=new Set()
  const session={messages:[],isStreaming:false,sessionManager:{getHeader:()=>null,getEntries:()=>[]},thinkingLevel:'off',
   subscribe(fn){listeners.add(fn);return()=>listeners.delete(fn)},async bindExtensions(){},dispose(){},
   async prompt(text,options){
    if(this.isStreaming){steerCount++;options.preflightResult?.('queued');return}
    startCount++;this.isStreaming=true;options.preflightResult?.('started');started?.()
    this.messages.push({role:'user',content:text})
    await new Promise(resolve=>{release=resolve})
    const message={role:'assistant',content:[{type:'text',text:'Steered answer'}],stopReason:'stop',usage:{}}
    this.messages.push(message);for(const fn of listeners)fn({type:'message_end',message});this.isStreaming=false
   },
   getLastAssistantText(){return'Steered answer'},setThinkingLevel(){},async abort(){release?.()},
  }
  return{session}
 },
}
const mobile={owns:d=>d===device,currentDevice:()=>device,connected:()=>true,dreams:{enabled:()=>false},
 setReceiver(fn){receive=fn},conversationMemory:async()=>null,agentAliases:async()=>({}),
 activity:async(...args)=>activities.push(args),send:async(message,key)=>{sent.push({message,key});return{id:randomUUID(),stored:true}},
 piAgent:async key=>key==='pi/'+profile.id?profile:null,runPi:async id=>agent.run(id),piRows:async()=>[]}
const desk={pool:{profiles:()=>[],primary:()=>randomUUID()},pending:job=>job.status==='needs_controller',restore:async()=>{},acknowledge:()=>{},finish:()=>{},
 handoffs:{context:()=>({}),accept:async(id,caller)=>{const job=await bridge({op:'read',id});job.desktop.worker.state='acknowledged';return{id,status:'acknowledged'}},
 workerWrite(job,caller){if(job.desktop.worker.threadId!==caller||job.desktop.worker.state!=='acknowledged')throw Error('Wrong worker')}}}
const bridge=await createBridge({execute:{ready:()=>true},models:()=>[],root,mobile,makeDesk:()=>{
 const db=new DatabaseSync(join(root,'coordination.sqlite'));db.exec('CREATE TABLE IF NOT EXISTS cloud_tickets(job TEXT PRIMARY KEY, source TEXT UNIQUE, device TEXT, target TEXT, created INTEGER, phase TEXT, log TEXT)');db.close();return desk
}})
const agent=piAgentChat({db:new DatabaseSync(':memory:'),identity:()=>({device,keys}),work:args=>bridge(args),loadRuntime:async()=>({runtime,pi}),loadProfiles:async()=>[profile],
 activity:mobile.activity,send:mobile.send,readImages:async()=>[]})
const phone=(body)=>({id:randomUUID(),author:'you',body,to:'agent',agentKey:'pi/'+profile.id,agentModel:profile.model,agentProvider:profile.provider})
const first=phone('Start a long task'),second=phone('Use this correction'),third=phone('Also include this latest detail')
const firstStarted=new Promise(resolve=>{started=resolve})
await receive({message:first,prior:[],device})
await firstStarted
await receive({message:second,prior:[],device})
await receive({message:third,prior:[],device})
for(let i=0;i<100&&steerCount<2;i++)await new Promise(resolve=>setTimeout(resolve,10))
assert.equal(steerCount,2,'both later phone messages reach the active Pi session')
assert.equal(sent.length,0,'admission does not manufacture a final answer')
release()
for(let i=0;i<100&&sent.length===0;i++)await new Promise(resolve=>setTimeout(resolve,10))
assert.equal(startCount,1)
assert.equal(sent.length,1)
assert.equal(sent[0].message.reply,third.id)
assert.equal(sent[0].message.body,'Steered answer')
const jobs=await bridge({op:'work_status'})
assert(jobs.counts.running===0)
await agent.stop()
console.log('PASS three paired phone messages steer one Pi run and deliver one grouped response to the newest message')
