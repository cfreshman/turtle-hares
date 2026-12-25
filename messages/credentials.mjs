import {spawnSync} from 'node:child_process';
import {existsSync,readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {hash,identity} from './public/keys.mjs';
const powershell=join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
export function dpapi(bytes,seal){
  const script="$ErrorActionPreference='Stop';Add-Type -AssemblyName System.Security;"+
    "$b=[Convert]::FromBase64String([Console]::In.ReadToEnd());"+
    "$v=[Security.Cryptography.ProtectedData]::"+(seal?'Protect':'Unprotect')+"($b,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser);"+
    "[Console]::Write([Convert]::ToBase64String($v))";
  const p=spawnSync(powershell,['-NoLogo','-NoProfile','-NonInteractive','-Command',script],{input:Buffer.from(bytes).toString('base64'),windowsHide:true,encoding:'utf8',timeout:12000});
  if(p.status!==0||!p.stdout)throw Error('Unable to access the Windows-protected phone identity.');
  return Buffer.from(p.stdout,'base64');
}
export async function loadDesk(root,create=false){
  const path=join(root,'phone-identity.bin');
  if(!existsSync(path)){
    if(!create)return null;
    mkdirSync(root,{recursive:true});
    const {pk,token,privateKey}=await identity(true);
    const raw=Buffer.from(JSON.stringify({pk,token,jwk:await crypto.subtle.exportKey('jwk',privateKey)}));
    try{writeFileSync(path,dpapi(raw,true),{flag:'wx',mode:0o600})}finally{raw.fill(0)}
  }
  const raw=dpapi(readFileSync(path),false);
  try{
    const {pk,token,jwk}=JSON.parse(raw);
    const privateKey=await crypto.subtle.importKey('jwk',jwk,{name:'ECDH',namedCurve:'P-256'},false,['deriveBits']);
    return {pk,privateKey,token,hash:await hash(token)};
  }finally{raw.fill(0)}
}
export async function loadPushKeys(root,create=false){
  const path=join(root,'phone-vapid.bin');
  if(!existsSync(path)){
    if(!create)return null;
    const webpush=await import('web-push');
    const bytes=Buffer.from(JSON.stringify(webpush.generateVAPIDKeys()));
    try{writeFileSync(path,dpapi(bytes,true),{flag:'wx',mode:0o600})}finally{bytes.fill(0)}
  }
  const bytes=dpapi(readFileSync(path),false);
  try{return JSON.parse(bytes)}finally{bytes.fill(0)}
}
