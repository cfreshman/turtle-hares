import {execFileSync} from 'node:child_process'
import {relative,resolve,sep} from 'node:path'
export function phoneChanged(files){
 const connectorFiles=new Set(['public/turtle-hares-worker.mjs','public/receiver.json','public/connector.sha256'])
 return files.some(path=>!connectorFiles.has(path)&&(path.startsWith('public/')||path==='shell.html'||path==='worker/push-entry.js'||path==='deployment.mjs'))
}
// The root-based monorepo owns the Site; support a nested historical checkout
// for comparison fixtures without ever treating unrelated root files as UI changes.
export function releaseGit(site){
 const git=(cwd,args)=>execFileSync('git',args,{cwd,windowsHide:true,encoding:'utf8'})
 const root=resolve(git(site,['rev-parse','--show-toplevel']).trim())
 const rel=relative(root,resolve(site)).split(sep).join('/')
 if(rel==='..'||rel.startsWith('../'))throw Error('Site must belong to the source repository.')
 const prefix=rel?rel+'/':''
 const path=file=>prefix+file
 const show=file=>git(root,['show','HEAD:'+path(file)])
 const changes=(...paths)=>{
  const args=paths.map(path)
  const rows=[git(root,['diff','--no-renames','--name-only','-z','HEAD','--',...args]),git(root,['ls-files','--others','--exclude-standard','-z','--',...args])]
  return [...new Set(rows.join('\0').split('\0').filter(Boolean).filter(x=>!prefix||x.startsWith(prefix)).map(x=>x.slice(prefix.length)))]
 }
 return {root,prefix,path,show,changes}
}
export function needsPhoneRelease(site){
 const git=releaseGit(site)
 return phoneChanged(git.changes('public','shell.html','worker/push-entry.js','deployment.mjs'))
}
export function receiverVersion(base,release,unchanged){
 if(unchanged)return base
 const parts=release.split('.')
 parts[3]=String(Math.max(Number(parts[3]),Number(base.split('.').at(-1))+1))
 return parts.join('.')
}
