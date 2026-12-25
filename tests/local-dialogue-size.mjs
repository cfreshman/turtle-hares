import assert from 'node:assert/strict'
import {mkdtemp,readdir,stat,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {localDialogue} from '../messages/local-dialogue.mjs'
import {random} from '../messages/public/keys.mjs'

const folder=await mkdtemp(join(tmpdir(),'th-dialogue-size-'))
try{
 const connection={id:'fixture',token:random(32)}
 const target={provider:'llama.cpp',model:'fixture'}
 const link=randomUUID()
 const answer='界'.repeat(6500)
 const body='文'.repeat(3000)
 let last
 for(let i=0;i<12;i++){
   last={id:randomUUID(),body,channel:i%2?'desktop':'phone'}
   assert.equal(await localDialogue(folder,connection,link,target,last,async()=>answer),answer)
 }
 const [file]=await readdir(folder)
 assert((await stat(join(folder,file))).size>200000,'fixture should exceed the old reader limit')
 assert.equal(await localDialogue(folder,connection,link,target,last,async()=>assert.fail('Duplicate must not invoke again')),answer)
 const next={id:randomUUID(),body:'Continue',channel:'phone'}
 assert.equal(await localDialogue(folder,connection,link,target,next,async history=>{
   assert.equal(history.at(-1).content,answer)
   return 'ok'
 }),'ok')
 // Synthetic large result metadata must not make the next read fail either.
 const large={answer:'ok',toolCalls:[{name:'fixture',detail:'x'.repeat(420000)}]}
 const older={id:randomUUID(),body:'older',channel:'phone'}
 const newer={id:randomUUID(),body:'newer',channel:'phone'}
 await localDialogue(folder,connection,link,target,older,async()=>large)
 await localDialogue(folder,connection,link,target,newer,async()=>large)
 assert((await stat(join(folder,file))).size<=1024*1024)
 assert.deepEqual(await localDialogue(folder,connection,link,target,newer,async()=>assert.fail('Latest reply must be cached')),{...large,imageRequest:undefined})
 console.log('PASS multilingual dialogue, bounded encrypted envelopes and duplicate cached replies')
}finally{await rm(folder,{recursive:true,force:true})}
