import assert from 'node:assert/strict'
import {fork} from 'node:child_process'
import {once} from 'node:events'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {fileURLToPath} from 'node:url'
import {withVoiceLayerTurn} from '../voice-notes/layered-queue.mjs'

const childPath=process.argv[2]
if(childPath){
  let open=true
  process.on('message',message=>{
    if(message==='withdraw')open=false
  })
  let queued=false
  try{
    await withVoiceLayerTurn({path:childPath,active:()=>{
      if(!queued)process.send('queued')
      queued=true
      return open
    }},async()=>{
      process.send('started')
      await once(process,'message')
    })
    process.send('finished')
  }catch(error){
    if(error.message!=='The paired request closed while waiting for voice layering.')throw error
    process.send('withdrawn')
  }finally{process.disconnect()}
}else{
  const dir=await mkdtemp(join(tmpdir(),'th-layered-queue-test-'))
  const children=[]
  function start(){
    const child=fork(fileURLToPath(import.meta.url),[join(dir,'queue.sqlite')],{execArgv:[]})
    children.push(child)
    const messages=[]
    child.on('message',message=>messages.push(message))
    return {child,messages,async next(expected){
      const deadline=Date.now()+7000
      while(!messages.length&&Date.now()<deadline)await delay(20)
      assert.equal(messages.shift(),expected)
    }}
  }
  try{
    const owner=start()
    await owner.next('queued')
    await owner.next('started')
    const second=start()
    await second.next('queued')
    const withdrawn=start()
    await withdrawn.next('queued')
    const last=start()
    await last.next('queued')
    withdrawn.child.send('withdraw')
    await withdrawn.next('withdrawn')
    assert.deepEqual(second.messages,[])
    assert.deepEqual(last.messages,[])
    const ownerExit=once(owner.child,'exit')
    owner.child.kill()
    await ownerExit
    await second.next('started')
    assert.deepEqual(last.messages,[])
    second.child.send('finish')
    await second.next('finished')
    await last.next('started')
    last.child.send('finish')
    await last.next('finished')
    await Promise.all(children.filter(child=>child.exitCode===null&&child.signalCode===null).map(child=>once(child,'exit')))
    console.log('PASS cross-process FIFO, queued withdrawal, and recovery after the active process exits')
  }finally{
    for(const child of children){
      if(child.exitCode!==null||child.signalCode!==null)continue
      const exited=once(child,'exit')
      child.kill()
      await exited
    }
    await rm(dir,{recursive:true,force:true,maxRetries:3})
  }
}
