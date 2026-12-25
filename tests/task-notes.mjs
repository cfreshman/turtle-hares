import assert from 'node:assert/strict'
import {randomUUID as id} from 'node:crypto'
import {relay} from './board-relay.mjs'
import {packRow,unpackRows,issueInvite,taskNotes,claimChange} from '../messages/public/board-data.mjs'
import {pair,connector} from '../messages/board-worker.mjs'
const env=await relay({d1:process.argv.includes('--d1')})
try{
 const {desk,mobile,secret,client}=env
 const task={id:id(),kind:'card',title:'First card',notes:'Shared task description',state:'doing',version:0}
 const job={id:id(),kind:'card',title:'A linked task',notes:'Original job status',linked:true,plan:'desk',state:'doing'}
 await desk('board-write',await packRow(secret,task))
 await desk('board-write',await packRow(secret,{id:'jobs',version:0,rows:[job]}))
 const invite=await issueInvite(secret,'Test Mac')
 await mobile('board-invite',invite.request)
 const login=await pair(invite.code,client)
 const api=connector(login,client)
 const notes=async args=>{
   const {result}=await api.rpc({jsonrpc:'2.0',id:9,method:'tools/call',params:{name:'board_notes',arguments:args}})
   if(result.isError)throw Error(result.content[0].text)
   return JSON.parse(result.content[0].text)
 }
 const read=async()=>unpackRows(secret,(await desk('board-read')).rows)
 const attach=async(args,actor='Astra')=>taskNotes(secret,desk,args,await read(),actor)
 const list=async id=>taskNotes(secret,mobile,{id,action:'list'},await read())
 const first={action:'add',key:id(),id:task.id,text:'Unique private project observation.'}
 const second={...first,key:id(),text:'An independent observation.'}
 const link={...first,id:job.id,key:id()}
 await desk('board-hold',await claimChange(secret,{id:task.id,version:1,epoch:0},'claim','Other worker'))
 const [a,b]=await Promise.all([notes(first),attach(second)])
 assert.deepEqual(await notes(first),a)
 assert.equal(a.noteId,first.key)
 await assert.rejects(notes({...first,text:'changed'}))
 await assert.rejects(notes({...first,key:id(),id:id()}))
 await assert.rejects(attach({...first,text:'   '}))
 const both=await list(task.id)
 assert.equal(both.notes.length,2)
 assert.deepEqual(both.notes.map(n=>n.author).sort(),['Astra','Test Mac'])
 assert(!JSON.stringify(await desk('board-notes',{id:task.id,action:'list'})).includes('observation'))
 assert.deepEqual((await list(job.id)).notes,[])
 await notes(link)
 const updated={...job,notes:'New job status'}
 await desk('board-write',await packRow(secret,{id:'jobs',version:1,rows:[updated]}))
 assert.equal((await notes({id:job.id,action:'list'})).notes[0].text,link.text)
 const same=(await read()).cards.find(c=>c.id===task.id)
 assert.deepEqual([same.notes,same.version,same.epoch,same.claimedBy],[task.notes,1,1,'Other worker'])
 const remove={id:task.id,action:'delete',noteId:a.noteId}
 await assert.rejects(notes({...remove,id:job.id}))
 await assert.rejects(mobile('board-notes',remove),e=>e.status===403)
 assert((await notes(remove)).deleted)
 assert((await notes(remove)).deleted)
 assert((await notes(first)).deleted)
 assert.deepEqual((await list(task.id)).notes.map(n=>n.id),[b.noteId])
 assert((await attach({id:job.id,action:'delete',noteId:link.key})).deleted)
 assert.equal((await list(job.id)).notes.length,0)
 const board=await read()
 for(let n=0;n<26;n++)await taskNotes(secret,desk,{...first,key:id(),text:'Part '+n},board,'Tester')
 const page=await list(task.id)
 assert.equal(page.notes.length,25)
 const older=await notes({id:task.id,action:'list',before:page.before})
 assert.equal(older.notes.length,2)
 assert.equal(older.notes[1].id,b.noteId)
 const raw=await desk('board-notes',{id:task.id,action:'list'})
 await assert.rejects(taskNotes(secret,async()=>raw,{id:job.id,action:'list'},board))
 await mobile('board-revoke',{id:login.id})
 await assert.rejects(notes({id:job.id,action:'list'}))
 console.log('PASS encrypted agent notes, concurrent adds, claim preservation, linked task refresh, duplicate and late retries, individual delete, isolation, paging, revocation')
}finally{await env.close()}
