#!/usr/bin/env node
'use strict'
const fs=require('node:fs'),{join}=require('node:path'),{randomUUID}=require('node:crypto')
if(process.platform!=='win32'||!process.env.LOCALAPPDATA)throw Error('Jarvis is a Windows PC feature.')
const root=join(process.env.LOCALAPPDATA,'OrbitLocal'),file=join(root,'jarvis-enabled.json')
const command=process.argv[2]||'status'
if(command==='on'){
 // No web endpoint or agent tool enables a continuously listening microphone.
 if(!process.stdin.isTTY)throw Error('Run Jarvis on in your own interactive Windows terminal.')
 fs.mkdirSync(root,{recursive:true})
 fs.writeFileSync(file,JSON.stringify({enabled:true,lease:randomUUID()})+'\n',{encoding:'utf8',mode:0o600})
 console.log('Jarvis enabled. Say Hey Jarvis, then your request. The PC receiver must be connected to your existing phone Chat.')
 console.log('To stop the microphone: node jarvis.cjs off')
}else if(command==='off'){
 fs.mkdirSync(root,{recursive:true})
 fs.writeFileSync(file,JSON.stringify({enabled:false})+'\n',{encoding:'utf8',mode:0o600})
 console.log('Jarvis disabled.')
}else if(command==='status'){
 try{
  const p=JSON.parse(fs.readFileSync(file,'utf8'))
  if(!p.enabled){console.log('Jarvis is off.');process.exit(0)}
  const s=JSON.parse(fs.readFileSync(join(root,'jarvis-status.json'),'utf8'))
  console.log('Jarvis is enabled; receiver: '+(Date.now()-s.at<15000?s.phase:'not responding'))
 }catch{console.log('Jarvis is off or the receiver has not reported a status.')}
}else{console.log('Usage: node jarvis.cjs on | off | status');process.exitCode=1}
