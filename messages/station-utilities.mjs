import {createCipheriv,createDecipheriv,hkdfSync,randomBytes} from 'node:crypto'
import {mkdir,writeFile,readFile,rename,readdir,mkdtemp,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {promisify} from 'node:util'
import {execFile} from 'node:child_process'
import {addRows,rank} from './utility-rank.mjs'
import {payload,receiveBytes,transfer,sha} from './utility-transfer.mjs'
import {compactOnMac} from './local-compaction.mjs'
const exec=promisify(execFile)
const valid=name=>/^[a-z0-9-]{1,64}$/.test(name)
const swift=`import Foundation
import Vision
let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
request.usesLanguageCorrection = true
let handler = VNImageRequestHandler(url: URL(fileURLWithPath: CommandLine.arguments[1]),options: [:])
try handler.perform([request])
let lines = (request.results ?? []).compactMap { $0.topCandidates(1).first?.string }
let bytes = try JSONSerialization.data(withJSONObject: lines)
FileHandle.standardOutput.write(bytes)`
export async function readImage(bytes,signal){
 if(bytes[0]!==255||bytes[1]!==216||bytes.length>3100000)throw Error('image')
 const dir=await mkdtemp(join(tmpdir(),'th-image-read-'))
 try{
   const path=join(dir,'input.jpg'),program=join(dir,'reader.swift')
   await writeFile(path,bytes,{flag:'wx',mode:0o600})
   await writeFile(program,swift,{flag:'wx',mode:0o600})
   const result=await exec('/usr/bin/swift',[program,path],{timeout:80000,signal,maxBuffer:5000000})
   return JSON.parse(result.stdout).join('\n')
 }finally{await rm(dir,{recursive:true,force:true,maxRetries:2})}
}
// Static text extraction only. No script execution, external loads or URLs.
export function documentText(bytes){
 const html=Buffer.from(bytes).toString('utf8')
 const text=html.replace(/<!--[\s\S]*?-->/g,' ').replace(/<(script|style|template|noscript|svg)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,' ')
   .replace(/<\/(?:h[1-6]|p|tr|section|li|div|article)>|<br\s*\/?>/gi,'\n').replace(/<[^>]{0,16384}>/g,' ')
 return text.replace(/&(#(?:x[0-9a-f]+|\d+)|amp|lt|gt|apos|quot|nbsp);/gi,(m,key)=>{
   const n=key[0]==='#'?Number(key[1]==='x'?'0'+key.slice(1):key.slice(1)):NaN
   return n>=0&&n<=0x10ffff?String.fromCodePoint(n):({amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' '})[key.toLowerCase()]||m
 }).split('\n').map(t=>t.replace(/\s+/g,' ').trim()).filter(Boolean).join('\n')
}
export function stationUtilities({connection,root,ocr=readImage,compaction=compactOnMac}){
 let memory
 async function load(device,group){
   if(typeof group!=='string'||!valid(group))throw Error('index')
   const binding=sha(device+'|'+group)
   if(memory?.binding===binding)return memory
   const folder=join(root,binding)
   await mkdir(folder,{recursive:true,mode:0o700})
   const key=hkdfSync('sha256',Buffer.from(connection.token),Buffer.from(binding),Buffer.from('chat recall v1'),32)
   const index=new Map()
   for(const filename of (await readdir(folder)).filter(x=>/^\d+\.bin$/.test(x)).sort((a,b)=>parseInt(a)-parseInt(b))){
     const box=await readFile(join(folder,filename))
     const dec=createDecipheriv('aes-256-gcm',key,box.subarray(0,12))
     dec.setAAD(Buffer.from(filename));dec.setAuthTag(box.subarray(12,28))
     addRows(index,JSON.parse(Buffer.concat([dec.update(box.subarray(28)),dec.final()]).toString()))
   }
   memory={binding,folder,key,index}
   return memory
 }
 return async function run({device,action,bytes,signal}){
   signal.throwIfAborted()
   if(connection.label==='macbroke'&&action==='conversation-compaction'){
     return compaction({...JSON.parse(bytes.toString('utf8')),signal})
   }
   if(connection.label==='macbroke'&&['ocr','document'].includes(action)){
     const text=action==='ocr'?await ocr(bytes,signal):documentText(bytes)
     return {text,sha:sha(bytes)}
   }
   if(connection.label!=='macold'||!['index','query','stats'].includes(action))throw Error('route')
   const input=JSON.parse(bytes.toString()),{index,key,folder}=await load(device,input.group)
   if(action==='index'){
     const rows=input.rows
     if(!rows.length||rows.some((r,i)=>r.n!==rows[0].n+i))throw Error('sequence')
     const last=rows.at(-1).n
     if(rows[0].n>index.size+1)return {size:index.size,missing:true}
     if(last>index.size){
       addRows(new Map(),rows)
       const name=last+'.bin',iv=randomBytes(12),enc=createCipheriv('aes-256-gcm',key,iv)
       enc.setAAD(Buffer.from(name))
       const part=Buffer.concat([enc.update(JSON.stringify(rows)),enc.final()])
       const file=join(folder,name)
       await writeFile(file+'.pending',Buffer.concat([iv,enc.getAuthTag(),part]),{mode:0o600})
       await rename(file+'.pending',file)
       addRows(index,rows)
     }
   }
   return {size:index.size,...(action==='query'?rank(index,input):{})}
 }
}
export async function handleUtility({order,agent,keys,session,connection,client,signal,reliable,id,task,message,run}){
 const context={id:order,agent,session,client,token:connection.token,signal}
 const action=message.utility,device=message.device
 let meta,state='failed',reason='input'
 try{
   const bytes=await receiveBytes(context,keys,message.meta,'pc')
   reason='process'
   const result=await run({action,bytes,device,signal})
   signal?.throwIfAborted()
   const output=Buffer.from(JSON.stringify(result))
   meta=payload(output)
   reason='output'
   if(!meta.inline)await transfer(context,'put',await keys.photoSeal(output,order,'note'))
   state='answered';reason=undefined
 }catch(e){
   if(signal?.aborted)state='cancelled'
   const compactReason=action==='conversation-compaction'&&['source-page','output-limit','not-installed','incomplete'].includes(e.code)?e.code:undefined
   reason=[reason,compactReason||(e.code==='ENOENT'?'missing-runtime':e.status||'error')].join('-')
 }
 const result=await keys.seal({kind:'utilityResult',action,deviceId:device,task,meta,reason,state,body:'Local utility'},order)
 await reliable('station-reply',{id:order,op:id(),result,status:state})
 return {id:order,state}
}
