// Optional PC-lifecycle starter for the already enrolled dedicated archive service.
// No remote configuration, no shell, no model calls, no broad listener.
import {spawn} from 'node:child_process'
import {existsSync,openSync,closeSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
const here=fileURLToPath(new URL('.',import.meta.url))
export function startKioskArchive(){
 const server=join(here,'kiosk-archive-server.mjs')
 if(!existsSync(server)||!existsSync(join(here,'archive-tls','server.key')))return false
 let stdout,stderr
 try{
  stdout=openSync(join(here,'archive-service.log'),'a')
  stderr=openSync(join(here,'archive-service.err.log'),'a')
  const child=spawn(process.execPath,[server],{cwd:here,detached:true,windowsHide:true,stdio:['ignore',stdout,stderr]})
  child.on('error',()=>console.warn('Kiosk archive service start deferred.'))
  child.unref()
  return true
 }catch{return false}
 finally{if(stdout!==undefined)closeSync(stdout);if(stderr!==undefined)closeSync(stderr)}
}
