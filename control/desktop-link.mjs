// A registered desktop MCP process can refresh the PC's live transport after
// an app update. Only the app's local pipe name crosses the loopback boundary.
// No command, app identity, target conversation or executable comes from it.
import {execFile} from 'node:child_process'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
const valid=s=>typeof s==='string'&&/^\\\\\.\\pipe\\[a-zA-Z0-9_.-]{1,160}$/.test(s)
const stamp=(key,pipe)=>createHash('sha256').update('turtle-hares/desktop-link/v1\0'+key+'\0'+pipe).digest('hex')
const url='http://127.0.0.1:3210/api/'
const purpose='turtle-hares desktop link 1'
let live=process.env.CODEX_APP_TOOLS_PIPE_PATH,epoch=0
export const desktopAddress=()=>live
function protect(value,seal){
  const cmd='$ErrorActionPreference="Stop";Add-Type -AssemblyName System.Security;'+
   '$b=[Convert]::FromBase64String([Console]::In.ReadToEnd());'+
   '$e=[Text.Encoding]::UTF8.GetBytes("turtle-hares.desktop-link.v1");'+
   '$v=[Security.Cryptography.ProtectedData]::'+(seal?'Protect':'Unprotect')+'($b,$e,[Security.Cryptography.DataProtectionScope]::CurrentUser);'+
   '[Console]::Write([Convert]::ToBase64String($v))'
  return new Promise((ok,no)=>{
    const child=execFile(join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe'),
      ['-NoProfile','-NoLogo','-NonInteractive','-Command',cmd],{windowsHide:true,timeout:12000,maxBuffer:16384},
      (error,out)=>error?no(Error('Windows could not verify the desktop connection.')):ok(Buffer.from(out,'base64')))
    child.stdin.on('error',()=>{})
    child.stdin.end(value.toString('base64'))
  })
}
export function linkTag(key){
  return valid(live)?stamp(key,live):null
}
export async function registerLink(packet,key,verify,now=Date.now){
  if(typeof packet!=='string'||packet.length>4096||!packet.length)throw Error('Invalid desktop registration.')
  const bytes=await protect(Buffer.from(packet,'base64'),false)
  let entry
  try{entry=JSON.parse(bytes.toString('utf8'))}finally{bytes.fill(0)}
  if(entry.purpose!==purpose||entry.key!==key||!valid(entry.pipe)||!Number.isSafeInteger(entry.at)||
     Math.abs(now()-entry.at)>60000||entry.at<epoch)throw Error('Stale or invalid desktop registration.')
  if(entry.pipe===live)return {changed:false}
  // Registration can overlap app startup. Retry just the read-only probe.
  // Never repeat a wake or accept a superseded registration.
  const started=now()
  let result=await verify(entry.pipe)
  if(!result?.live&&entry.at>=epoch&&now()-started<5000){
    await new Promise(resolve=>setTimeout(resolve,450))
    if(entry.at>=epoch)result=await verify(entry.pipe)
  }
  if(!result?.live||entry.at<epoch||Math.abs(now()-entry.at)>60000)throw Error('The new desktop session is unavailable.')
  epoch=entry.at;live=entry.pipe
  return {changed:true}
}
export async function announceLink({pipe=process.env.CODEX_APP_TOOLS_PIPE_PATH,request=fetch}={}){
  if(!valid(pipe))return {available:false}
  const response=await request(url+'ping',{redirect:'error',signal:AbortSignal.timeout(2500)})
  const {app,key,desktopTag}=await response.json()
  if(app!=='orbit-local-v1'||!key||desktopTag===undefined)return {available:false}
  if(desktopTag===stamp(key,pipe))return {available:true,changed:false}
  const msg=Buffer.from(JSON.stringify({purpose,pipe,at:Date.now(),key}))
  try{
    const data=await protect(msg,true)
    const accepted=await request(url+'desktop-link',{method:'POST',headers:{'Content-Type':'application/json','X-Orbit-Key':key},
      redirect:'error',body:JSON.stringify({packet:data.toString('base64')}),signal:AbortSignal.timeout(29000)})
    if(!accepted.ok)throw Error('The PC did not accept the new connection.')
    return {available:true,...await accepted.json()}
  }finally{msg.fill(0)}
}
