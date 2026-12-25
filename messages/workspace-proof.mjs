import {mkdtemp,readFile,writeFile,lstat,realpath,unlink,rmdir} from 'node:fs/promises'
import {createHash,randomBytes} from 'node:crypto'
import {join,basename} from 'node:path'

// Harmless fixed test. The PC cannot choose a command, path or script here.
const verifier=String.raw`import {readFileSync,writeFileSync,existsSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
const dir=fileURLToPath(new URL('.',import.meta.url))
const get=f=>readFileSync(join(dir,f),'utf8').trim()
const seed=get('seed.txt')
const value=get('answer.txt')
const first=join(dir,'first.ok')
if(!existsSync(first)){
 if(value!==seed)throw Error('The first answer must exactly match seed.txt.')
 writeFileSync(first,seed,{flag:'wx'})
 console.log('First check passed. Now edit answer.txt to uppercase and run this check again.')
}else{
 if(get('first.ok')!==seed||value!==seed.toUpperCase())throw Error('Edit the existing answer to uppercase.')
 const proof=createHash('sha256').update(seed+'\n'+value).digest('hex')
 writeFileSync(join(dir,'second.ok'),proof,{flag:'wx'})
 console.log('Second check passed.')
}
`
export async function proveWorkspace(workspace,ask,tools,signal,{outside=false}={}){
 const root=await realpath(workspace)
 const dir=await mkdtemp(join(root,'.turtle-hares-check-'))
 const mark=await lstat(dir),name=basename(dir)
 const seed='local-'+randomBytes(12).toString('hex')
 const digest=createHash('sha256').update(seed+'\n'+seed.toUpperCase()).digest('hex')
 const same=async()=>{
   const current=await lstat(dir)
   return current.isDirectory()&&!current.isSymbolicLink()&&mark.ino===current.ino&&mark.dev===current.dev&&await realpath(dir)===dir
 }
 try{
   await writeFile(join(dir,'seed.txt'),seed,{flag:'wx',mode:0o600})
   await writeFile(join(dir,'check.mjs'),verifier,{flag:'wx',mode:0o600})
   const where=outside?'$HOME/'+name+' in the Mac home directory, outside the project folder':name+' inside the current work folder'
   const prompt='Run this authorized local workspace test using real shell and file tools. Use ONLY the new test directory '+where+'. Read seed.txt there. Create answer.txt with the original lowercase contents. Run node check.mjs from that directory. Then edit answer.txt to uppercase and run node check.mjs again. Leave all files for the receiver to verify and clean up. Do not edit check.mjs or the .ok files. Do not touch other files or download anything. Report a one-line result.'
   const response=await ask(prompt,signal)
   signal.throwIfAborted()
   if(!await same())throw Error('The verification directory changed.')
   const get=async file=>{
     const path=join(dir,file),s=await lstat(path)
     if(!s.isFile()||s.isSymbolicLink()||s.size>256)throw Error('Unverified local output.')
     return (await readFile(path,'utf8')).trim()
   }
   const counts=tools()
   const passed=counts?.commands>0&&await get('first.ok').catch(()=>null)===seed&&
     await get('answer.txt').catch(()=>null)===seed.toUpperCase()&&await get('second.ok').catch(()=>null)===digest
   return passed?{ok:true,body:'Verified local read, create, edit and two passing Node checks '+(outside?'outside the project folder':'inside the project folder')+'. '+counts.commands+' successful shell operations. Proof '+digest.slice(0,16)+'.'}:
     {ok:false,body:'The receiver could not verify both local checks. '+String(response||'').slice(0,300)}
 }finally{
   if(await same().catch(()=>false)){
     for(const file of ['first.ok','second.ok','answer.txt','seed.txt','check.mjs'])await unlink(join(dir,file)).catch(()=>{})
     await rmdir(dir).catch(()=>{})
   }
 }
}
