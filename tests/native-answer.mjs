import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {readNativeAnswer} from '../control/native-answer.mjs'

const id=randomUUID()
const owner={threadId:randomUUID(),turnId:randomUUID(),model:'gpt-6-luna',thinking:'low',slot:'low'}
const read={type:'mcpToolCall',server:'turtle_hares',tool:'read_local_task',arguments:{id},status:'completed'}
const message={type:'agentMessage',phase:'final_answer',text:'PHONE_REPLY '+id+'\nHey Cyrus.'}
const page={thread:{id:owner.threadId,kind:'codex',model:owner.model,hostId:'local'},turns:[{id:owner.turnId,status:'completed',items:[read,message]}]}
assert.deepEqual(readNativeAnswer(page,owner,id),{answer:'Hey Cyrus.',threadId:owner.threadId,turnId:owner.turnId})
for(const change of [
 p=>p.thread.id=randomUUID(),p=>p.thread.hostId='elsewhere',p=>p.thread.model='other',
 (p,t)=>t.id=randomUUID(),(p,t)=>t.status='inProgress',(p,t)=>t.items.shift(),
 (p,t)=>t.items[0].arguments.id=randomUUID(),(p,t)=>t.items[0].status='failed',
 (p,t)=>t.items.push(message),(p,t)=>t.items[1].phase='commentary',
 (p,t)=>t.items[1].text='PHONE_REPLY '+randomUUID()+'\nWrong job',
 (p,t)=>t.items[1].text+='\nPHONE_REPLY '+id+'\nSecond answer'
]){
 const value=structuredClone(page)
 change(value,value.turns[0])
 assert.equal(readNativeAnswer(value,owner,id),undefined)
}
assert.equal(readNativeAnswer(page,{...owner,slot:'other'},id),undefined)
console.log('PASS registered Luna Light final answer, wrong actor, task and turn, interrupted and duplicate results')
