import {generateKeyPairSync,createPrivateKey,createPublicKey,sign,createHash} from 'node:crypto'
import {readFileSync,existsSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {dpapi} from './credentials.mjs'
import {canonical} from './receiver-updates.mjs'

// The signing key stays with the Windows account, outside both repositories.
export function signingKey(){
 const path=join(process.env.LOCALAPPDATA,'OrbitLocal','receiver-signing.bin')
 if(!existsSync(path)){
   const {privateKey}=generateKeyPairSync('ed25519')
   const raw=privateKey.export({type:'pkcs8',format:'der'})
   try{writeFileSync(path,dpapi(raw,true),{flag:'wx',mode:0o600})}finally{raw.fill(0)}
 }
 const raw=dpapi(readFileSync(path),false)
 try{
   const key=createPrivateKey({key:raw,type:'pkcs8',format:'der'})
   const publicKey=createPublicKey(key).export({type:'spki',format:'der'}).toString('base64url')
   return {publicKey,manifest(version,bytes){
     const m={product:'turtle-hares-receiver',version,size:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')}
     return {...m,signature:sign(null,canonical(m),key).toString('base64url')}
   }}
 }finally{raw.fill(0)}
}
