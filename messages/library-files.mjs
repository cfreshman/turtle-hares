// The only portable objects accepted by a replica are 101GB data files.
import {createHash,randomUUID} from 'node:crypto'
import {mkdir,lstat,readFile,writeFile,rename,open,unlink,readdir} from 'node:fs/promises'
import {createReadStream} from 'node:fs'
import {join,resolve,dirname} from 'node:path'

export const sha=data=>createHash('sha256').update(data).digest('hex')
export const hashOK=h=>typeof h==='string'&&/^[0-9a-f]{64}$/.test(h)
export const chunkSize=12288
const absent=err=>{if(err.code!=='ENOENT')throw err}
export function fileName(edition,path){
 if(!['1gb','100gb'].includes(edition)||typeof path!=='string'||path.length>240||
   !/\.(?:md|txt|json|jsonl|csv|tsv|png|jpg|jpeg|webp|avif|svg|pdf)$/i.test(path)||
   !path.split('/').every(p=>/^[\p{L}\p{N}][\p{L}\p{N}._ -]{0,94}[\p{L}\p{N}]$/u.test(p)||/^[a-z0-9]$/i.test(p))||
   path.split('/').some(p=>/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(p)))throw Error('Choose a data file within 1gb or 100gb.')
 return edition+'/'+path
}
export function filesAt(root){
 root=resolve(root)
 async function folder(dir){
   const st=await lstat(dir).catch(absent)
   if(!st)await mkdir(dir)
   else if(!st.isDirectory()||st.isSymbolicLink())throw Error('Use an ordinary project directory.')
 }
 async function location(key){
   const [edition,...parts]=key.split('/')
   fileName(edition,parts.join('/'))
   let dir=root
   await folder(dir)
   for(const part of [edition,...parts.slice(0,-1)]){dir=join(dir,part);await folder(dir)}
   return join(dir,parts.at(-1))
 }
 async function stat(key){
   const path=await location(key)
   const st=await lstat(path).catch(absent)
   if(!st)return {hash:null,bytes:0}
   if(!st.isFile()||st.isSymbolicLink()||st.nlink!==1)throw Error('Unsupported file type.')
   const h=createHash('sha256')
   for await(const piece of createReadStream(path))h.update(piece)
   return {hash:h.digest('hex'),bytes:st.size}
 }
 async function read(key,offset=0,count=chunkSize){
   if(!Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(count)||count<1||count>chunkSize)throw Error('Invalid range.')
   const file=await location(key)
   const st=await lstat(file)
   if(!st.isFile()||st.isSymbolicLink()||st.nlink!==1)throw Error('Unsupported file type.')
   const fd=await open(file,'r')
   try{
     const bytes=Buffer.alloc(count)
     const r=await fd.read(bytes,0,count,offset)
     return bytes.subarray(0,r.bytesRead)
   }finally{await fd.close()}
 }
 async function put(key,expected,bytes){
   if(expected!==null&&!hashOK(expected))throw Error('Read the current hash before editing.')
   const file=await location(key),next=sha(bytes)
   const prior=await stat(key)
   if(prior.hash===next)return prior
   if(prior.hash!==expected)throw Error('The file changed. Read it again before editing.')
   const temp=join(dirname(file),'.'+randomUUID()+'.tmp')
   await writeFile(temp,bytes,{flag:'wx',mode:0o600,flush:true})
   try{
     if((await stat(key)).hash!==expected)throw Error('Concurrent edit.')
     await rename(temp,file)
   }finally{await unlink(temp).catch(absent)}
   return {hash:next,bytes:bytes.length}
 }
 async function list(edition){
   fileName(edition,'index.md')
   const result=[]
   async function visit(dir,rel){
     const files=await readdir(dir,{withFileTypes:true})
     for(const f of files){
       if(f.isSymbolicLink()||f.name.startsWith('.'))continue
       const path=rel+f.name
       if(f.isDirectory())await visit(join(dir,f.name),path+'/')
       else if(f.isFile()){
         try{fileName(edition,path)}catch{continue}
         const st=await lstat(join(dir,f.name))
         if(st.nlink===1)result.push({path,bytes:st.size})
       }
     }
   }
   await folder(root);await folder(join(root,edition))
   await visit(join(root,edition),'')
   return result.sort((a,b)=>a.path.localeCompare(b.path))
 }
 async function apply(cmd){
   const {op,edition,path,expected,hash,offset=0}=cmd
   const key=fileName(edition,path)
   if(op==='stat')return stat(key)
   if(op==='read')return {data:(await read(key,offset,cmd.count)).toString('base64')}
   if(op!=='put'||!hashOK(hash)||typeof cmd.data!=='string'||cmd.data.length>chunkSize*4/3||!Number.isInteger(offset)||offset<0||offset%chunkSize)throw Error('Invalid file operation.')
   const bytes=Buffer.from(cmd.data,'base64')
   if(bytes.toString('base64')!==cmd.data||!Number.isSafeInteger(cmd.bytes)||cmd.bytes<0||cmd.bytes>268435456||
     bytes.length!==Math.min(chunkSize,cmd.bytes-offset))throw Error('Invalid chunk.')
   if(cmd.bytes<=chunkSize){
     if(sha(bytes)!==hash)throw Error('Content hash mismatch.')
     return put(key,expected,bytes)
   }
   const file=await location(key),tmp=join(dirname(file),'.'+sha(key+hash)+'.part')
   const old=await lstat(tmp).catch(absent)
   if(old&&(!old.isFile()||old.isSymbolicLink()||old.nlink!==1))throw Error('Invalid staging file.')
   if(offset>(old?.size||0))return {next:old?.size||0}
   const handle=await open(tmp,old?'r+':'wx',0o600)
   try{
     await handle.write(bytes,0,bytes.length,offset)
     await handle.truncate(offset+bytes.length)
     await handle.sync()
   }finally{await handle.close()}
   if(offset+bytes.length<cmd.bytes)return {next:offset+bytes.length}
   const sum=createHash('sha256')
   for await(const chunk of createReadStream(tmp))sum.update(chunk)
   if(sum.digest('hex')!==hash)throw Error('Assembly failed.')
   if((await stat(key)).hash!==expected)throw Error('Concurrent edit.')
   await rename(tmp,file)
   return {hash,bytes:cmd.bytes}
 }
 return {list,read,put,stat,apply}
}
