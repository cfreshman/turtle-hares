import {existsSync,readFileSync,writeFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'
import {join,resolve} from 'node:path'
import {createHash} from 'node:crypto'
import {needsPhoneRelease,receiverVersion,releaseGit} from './release-parts.mjs'
import {signingKey} from './release-signing.mjs'
import {readDeployment,writeBrowserDeployment} from './site/deployment.mjs'

const here=fileURLToPath(new URL('.',import.meta.url))
const site=join(here,'site'),root=resolve(here,'..')
const read=file=>readFileSync(join(site,file),'utf8')
const write=(file,body)=>writeFileSync(join(site,file),body)
const releaseArgs=process.argv.slice(3),forceNext=releaseArgs.includes('--next'),buildScript=releaseArgs.find(x=>x!=='--next')
if(process.argv[2]==='receiver'&&forceNext)throw Error('Use prepare --next for a phone release.')
const version=JSON.parse(read('public/release.json')).version
const deployment=readDeployment(site)
if(!/^\d{4}\.\d\d\.\d\d\.\d+$/.test(version))throw Error('Invalid release version.')
const run=(cwd,cmd,args)=>execFileSync(cmd,args,{cwd,windowsHide:true,stdio:'inherit'})
const node=(cwd,...args)=>run(cwd,process.execPath,args)
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
function setVersion(){
 const base=JSON.parse(releaseGit(site).show('public/release.json')).version
 const n=Number(version.split('.').at(-1))
 const source=read('public/app.mjs'),worker=read('worker/push-entry.js')
 if(!source.includes("const release='"+version+"'")||!worker.includes("const cache='th-shell-"+n+"'"))throw Error('Release files disagree.')
 if(base!==version){
   if(n!==Number(base.split('.').at(-1))+1)throw Error('Check the pending release number.')
   return version
 }
 if(!forceNext&&!needsPhoneRelease(site))return version
 const d=new Date()
 const next=[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0'),n+1].join('.')
 write('public/app.mjs',source.replaceAll(version,next))
 write('shell.html',read('shell.html').replaceAll(version,next))
 write('worker/push-entry.js',worker.replace("const cache='th-shell-"+n+"'","const cache='th-shell-"+(n+1)+"'"))
 write('public/release.json',JSON.stringify({version:next})+'\n')
 return next
}
async function prepare(){
 writeBrowserDeployment(site,deployment)
 node(here,'assets.cjs')
 write('public/character.mjs',readFileSync(join(root,'control/character.mjs'),'utf8'))
 const release=setVersion()
 const use=createRequire(join(site,'package.json'))
 use('esbuild').buildSync({absWorkingDir:site,entryPoints:['worker/push-entry.js'],bundle:true,platform:'browser',target:'safari16',format:'iife',outfile:'public/worker.js'})
 const desktopPublicKey=JSON.parse(read('worker/desktop.json')).pk
 if(!/^B[\w-]{86}$/.test(desktopPublicKey))throw Error('Invalid public pairing key.')
 const signer=signingKey()
 // Signed installed receiver manifest is private/generated, not a Git object.
 const previous=JSON.parse(read('public/receiver.json'))
 const buildReceiver=version=>use('esbuild').buildSync({absWorkingDir:site,entryPoints:['../board-worker.mjs'],bundle:true,platform:'node',target:'node22',format:'esm',write:false,define:{TURTLE_DESKTOP_KEY:JSON.stringify(desktopPublicKey),TURTLE_UPDATE_KEY:JSON.stringify(signer.publicKey),TURTLE_VERSION:JSON.stringify(version),TURTLE_HUB_ORIGIN:JSON.stringify(deployment.origin)}}).outputFiles[0].contents
 const probe=buildReceiver(previous.version)
 const receiverRelease=receiverVersion(previous.version,release,hash(probe)===previous.sha256)
 const bytes=receiverRelease===previous.version?probe:buildReceiver(receiverRelease)
 write('public/turtle-hares-worker.mjs',bytes)
 const manifest=receiverRelease===previous.version?previous:signer.manifest(receiverRelease,bytes)
 write('public/receiver.json',JSON.stringify(manifest)+'\n')
 write('public/connector.sha256',hash(bytes)+'\n')
 console.log('Phone',release,'Mac receiver',receiverRelease)
 node(root,'tests/release-parts.mjs')
 node(root,'tests/companion.mjs')
 node(root,'tests/companion-desktop.mjs')
 node(root,'tests/medium-workers.mjs')
 node(root,'tests/dream-library.mjs')
 for(const f of ['public/app.mjs','public/panels.mjs','public/documents.mjs','worker/documents.js','public/pictures.mjs','worker/renders.js','public/render-codec.mjs','../local-picture.mjs','public/turtle-hares-worker.mjs','public/board.mjs','public/connect.mjs','worker/board.js','worker/stations.js','../public/board-data.mjs','public/worker.js','worker/chat.js','../desktop.mjs','../station.mjs','../../control/fleet.mjs'])node(site,'--check',f)
 node(root,'tests/stations.mjs')
 node(root,'tests/workspace-proof.mjs')
 node(root,'tests/stations.mjs','--d1')
 node(root,'tests/receiver-updates.mjs','--d1')
 node(root,'tests/remote-models.mjs','--d1')
 node(root,'tests/mac-dream.mjs','--d1')
 node(root,'tests/mac-dream-recovery.mjs','--d1')
 node(root,'tests/task-notes.mjs','--d1')
 node(root,'tests/direct-images.mjs')
 node(root,'tests/direct-images.mjs','--d1')
 if(process.argv[2]==='receiver'){
   const changes=releaseGit(site).changes('.')
   if(release!==version||needsPhoneRelease(site)||!changes.every(f=>['public/receiver.json','public/connector.sha256','public/turtle-hares-worker.mjs'].includes(f)))throw Error('Use prepare for changes outside the signed receiver.')
   for(const suite of ['native-tools','peer-calls','library-relay','voice','worker-chat','receiver-updates','board'])node(root,'tests/'+suite+'.mjs')
   const build=buildScript
   if(!build||!existsSync(build)||!/[\\/]scripts[\\/]build-site\.mjs$/.test(build))throw Error('Pass the Sites build helper path.')
   node(site,resolve(build))
   console.log('Prepared independent signed receiver',receiverRelease,'with unchanged phone version',version)
   return
 }
 node(root,'tests/handler.mjs')
 node(root,'tests/native-answer.mjs')
 node(root,'tests/cloud-recovery.mjs')
 node(root,'tests/worker-usage.mjs')
 node(root,'tests/linked-progress.mjs')
 node(root,'tests/agent-profiles.mjs')
 node(root,'tests/agent-messages.mjs')
 node(root,'tests/library-relay.mjs')
 node(root,'tests/library-relay.mjs','--d1')
 node(root,'tests/phone-grounding.mjs')
 node(root,'tests/turn-activity.mjs')
 node(root,'tests/recording-archive.mjs')
 node(root,'tests/voice-framing.mjs')
 node(root,'tests/speech-endings.mjs')
 node(root,'tests/recording-receiver.mjs')
 node(root,'tests/agent-local.mjs')
 node(root,'tests/agent-roundtrip.mjs')
 node(root,'tests/agent-roundtrip.mjs','--d1')
 node(root,'tests/jev-photos.mjs')
 node(root,'tests/delegate.mjs')
 node(root,'tests/source-search.mjs')
 node(root,'tests/local-reader.mjs')
 node(root,'tests/peer-calls.mjs')
 node(root,'tests/peer-calls.mjs','--d1')
 node(root,'tests/voice.mjs')
 node(root,'tests/voice.mjs','--d1')
 node(root,'tests/mac-transcription.mjs')
 node(root,'tests/mac-transcription.mjs','--d1')
 node(root,'tests/meters.mjs')
 node(root,'tests/meters.mjs','--d1')
 node(root,'tests/principal-scores.mjs')
 node(root,'tests/history.mjs','--d1')
 node(root,'tests/document-relay.mjs','--d1')
 node(root,'tests/app-approvals.mjs')
 node(root,'tests/app-approvals.mjs','--d1')
 node(root,'tests/worker-chat.mjs')
 node(root,'tests/worker-chat.mjs','--d1')
 for(const test of ['board','board-claims','handoffs','dictation','frame-conversion','controller-workspace','dispatch','composer'])node(root,'tests/'+test+'.mjs')
 node(root,'tests/board-claims.mjs','--d1')
 // Full browser and screenshot fixtures run separately in nightly-functional.mjs.
 // Keep release, pairing, worker and database integrity checks above as mandatory gates.
 const script=buildScript
 node(root,'tests/resources.mjs')
 node(root,'tests/network-summary.mjs')
 node(root,'tests/tool-discovery.mjs')
 node(root,'tests/rain-lights.mjs')
 node(root,'tests/dictation-fast-path.mjs')
 node(root,'tests/share-recording.mjs')
 node(root,'tests/recording-outbox.mjs')
 node(root,'tests/rain-spectrum.mjs')
 node(root,'tests/rain-now-playing.mjs')
 node(root,'tests/pi-auto-route.mjs')
 node(root,'tests/now-playing-panel.mjs')
 node(root,'tests/outbound.mjs')
 if(script){
   if(!existsSync(script)||!/[\\/]scripts[\\/]build-site\.mjs$/.test(script))throw Error('Pass the Sites build helper path.')
   node(site,resolve(script))
 }
 console.log('Prepared',release,script?'with optional legacy Sites build':'(use hub/build.mjs for current deployment package)')
}
async function verify(){
 const files=['release.json','app.mjs','app.css','worker.js','automations.mjs','settings-health.mjs','deployment-profile.mjs','deployment-profile.local.js','keys.mjs','socket-client.mjs','turtle-hares-worker.mjs','receiver.json','connector.sha256','connect.mjs']
 for(const file of files){
   const url=new URL('/'+file,deployment.origin);url.searchParams.set('verify',version)
   const r=await fetch(url,{redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(12000)})
   if(r.status!==200)throw Error(file+' returned HTTP '+r.status)
   const bytes=Buffer.from(await r.arrayBuffer())
   if(hash(bytes)!==hash(readFileSync(join(site,'public',file))))throw Error(file+' does not match the prepared checkout')
 }
 console.log('Verified configured deployment',version,files.length,'assets')
}
if(['prepare','receiver'].includes(process.argv[2]))await prepare()
else if(process.argv[2]==='verify')await verify()
else throw Error('Use prepare [--next] [optional legacy Sites build-site.mjs] or verify.')
