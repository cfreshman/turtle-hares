import {readFileSync,writeFileSync,existsSync} from 'node:fs'
import {join} from 'node:path'
export function readDeployment(site){
 const file=join(site,'deployment.local.json')
 if(!existsSync(file))throw Error('Copy deployment.example.json to deployment.local.json and configure your installation.')
 const raw=JSON.parse(readFileSync(file,'utf8'))
 function origin(value){
  const u=new URL(value)
  if(u.origin!==value||!['https:','http:'].includes(u.protocol)||u.protocol==='http:'&&!['localhost','127.0.0.1'].includes(u.hostname))throw Error('Use an exact HTTPS origin or loopback development origin.')
  return u.origin
 }
 const main=origin(raw.origin),legacyOrigins=(raw.legacyOrigins??[]).map(origin)
 const ownerName=typeof raw.ownerName==='string'&&raw.ownerName.trim()?raw.ownerName.trim():'Owner'
 const webcastHandle=raw.webcastHandle??''
 if(webcastHandle&&!/^[a-z0-9_]{1,15}$/.test(webcastHandle))throw Error('Invalid Webcast handle.')
 const libraryPlan=raw.libraryPlan??null
 if(libraryPlan!==null&&!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(libraryPlan))throw Error('Invalid library plan identifier.')
 const dotAvatar=raw.dotAvatar??'/icon-192.png'
 if(!/^\/[a-zA-Z0-9_.-]+$/.test(dotAvatar))throw Error('Use a local public image filename for Dot.')
 return {origin:main,legacyOrigins:[...new Set(legacyOrigins)],ownerName,webcastHandle,dotAvatar,libraryPlan}
}
export function writeBrowserDeployment(site,profile=readDeployment(site)){
 const publicProfile={ownerName:profile.ownerName,webcastHandle:profile.webcastHandle,dotAvatar:profile.dotAvatar,libraryPlan:profile.libraryPlan}
 // External same-origin JS, generated locally; never inject credentials into HTML.
 const serialized=JSON.stringify(publicProfile).replace(/</g,'\\u003c')
 writeFileSync(join(site,'public/deployment-profile.local.js'),'globalThis.TH_DEPLOYMENT_PROFILE=Object.freeze('+serialized+');\n')
}
