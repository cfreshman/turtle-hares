// Probe actual app-server MCP registration. Isolated Codex home, fixture
// board key only. No model turn, user history or app config changes.
import {nativeBridge} from '../messages/peer-tools.mjs'
import {mkdtemp,writeFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {createInterface} from 'node:readline'
import {spawn} from 'node:child_process'
import assert from 'node:assert/strict'
const root=await mkdtemp(fileURLToPath(new URL('../work/native-peer-',import.meta.url)))
const entry=join(root,'worker.mjs')
const url=new URL('../messages/board-worker.mjs',import.meta.url)
await writeFile(entry,'import {run} from '+JSON.stringify(url.href)+'\nawait run(process.argv[2],'+JSON.stringify(root)+')\n')
await writeFile(join(root,'board.json'),JSON.stringify({id:randomUUID(),label:'Fixture',key:'test-only',token:'test-only'}),{mode:0o600})
const links=await nativeBridge(entry)
const app=spawn(process.argv[2]||'codex',['app-server','--listen','stdio://',...links.args],{cwd:root,env:{...process.env,CODEX_HOME:root},windowsHide:true,stdio:['pipe','pipe','pipe']})
let trace='',next=0
app.stderr.on('data',d=>{trace=(trace+d.toString()).slice(-512)})
const pending=new Map(),lines=createInterface({input:app.stdout})
const end=()=>{for(const r of pending.values())r({error:{message:'Closed early'}})}
app.on('error',end);app.on('close',end)
lines.on('line',l=>{try{const q=JSON.parse(l);pending.get(q.id)?.(q)}catch{}})
const send=p=>app.stdin.write(JSON.stringify(p)+'\n')
const call=(method,params)=>new Promise((resolve,reject)=>{
 const id=++next
 const timer=setTimeout(()=>reject(Error(method+' timed out')),20000)
 pending.set(id,r=>{clearTimeout(timer);pending.delete(id);if(r.error)return reject(Error(r.error.message));resolve(r.result)})
 send({id,method,params})
})
try{
 await call('initialize',{clientInfo:{name:'turtle_hares_worker',version:'1.0'},capabilities:{}})
 send({method:'initialized',params:{}})
 const meta=await call('mcpServerStatus/list',{limit:50,serverName:'turtle_hares_peer'})
 const server=meta.data.find(r=>r.name==='turtle_hares_peer')
 const names=Object.keys(server?.tools||{})
 console.log('Peer tools reported by Codex:',names.join(', '))
 assert(names.includes('phone_messages')&&names.includes('board_ready')&&names.includes('work_status'))
 console.log('PASS official app-server native discovery, isolated configuration and zero turns')
}catch(e){console.error('Discovery error',e.message,trace.replace(/(Bearer|token|key=).*/gi,'[omitted]').slice(-270));process.exitCode=1}
finally{app.stdin.end();app.kill();lines.close();await links.close()}
