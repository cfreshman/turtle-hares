import {readFileSync,mkdirSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {createNodeApp} from './node-app.mjs'
import {chat} from './site/chat-bundle.mjs'
const root=fileURLToPath(new URL('.',import.meta.url)),siteDir=resolve(root,'site')
const stateDir=process.env.TH_STATE
if(!stateDir||!stateDir.startsWith('/var/lib/turtle-hares/'))throw Error('Expected dedicated state directory')
mkdirSync(stateDir,{recursive:true,mode:0o700})
const {hash:desktopHash}=JSON.parse(readFileSync(resolve(siteDir,'worker/desktop.json'),'utf8'))
const deployment=JSON.parse(readFileSync(resolve(root,'deployment.local.json'),'utf8'))
const {origin,legacyOrigins=[]}=deployment
const app=createNodeApp({worker:chat,desktopHash,siteDir,stateDir,origin,legacyOrigins})
const port=Number(process.env.TH_PORT||3877)
app.server.listen(port,'127.0.0.1',()=>console.log('Turtle Hares local service listening'))
process.on('SIGTERM',()=>{app.close();process.exit(0)})
