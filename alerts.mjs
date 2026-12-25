// Sends fixed status phrases only. The task, its title, chat text and file names stay out of the payload.
import {createRequire} from 'node:module';
import {randomBytes} from 'node:crypto';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
const root=join(process.env.LOCALAPPDATA,'OrbitLocal');
const require=createRequire(join(root,'bridge','package.json'));
const qr=require('qrcode');
const db=new DatabaseSync(join(root,'alerts.sqlite'));
db.exec('CREATE TABLE IF NOT EXISTS phone(id INTEGER PRIMARY KEY, topic TEXT, enabled INTEGER, result TEXT)');
const get=()=>db.prepare('SELECT * FROM phone WHERE id=1').get();
function reset(){
  db.prepare('INSERT OR REPLACE INTO phone VALUES(1,?,0,?)').run('th-'+randomBytes(24).toString('hex'),'No alerts sent.');
}
if(!get())reset();
const phrases={
 test:'Phone alerts are connected.',
 completed:'A local task is ready to review. Open the turtle-hares queue in Codex.',
 failed:'A local task needs attention. Check the turtle-hares queue in Codex.',
 needs_input:'A local task needs your input. Check the turtle-hares queue in Codex.',
 answered:'Research is ready to review. Open the turtle-hares queue in Codex.'
};
export function formatted(status){
  if(!Object.hasOwn(phrases,status))return null;
  return {title:'turtle-hares',message:phrases[status]};
}
let last=0;
export async function alertPhone(status){
  const config=get(),payload=formatted(status);
  if(!payload||(!config.enabled&&status!=='test'))return;
  if(status!=='test'&&Date.now()-last<15000)return;
  last=Date.now();
  const setResult=db.prepare('UPDATE phone SET result=? WHERE topic=?');
  try{
    const response=await fetch('https://ntfy.sh/'+config.topic,{method:'POST',
      body:payload.message,headers:{Title:payload.title},redirect:'error',signal:AbortSignal.timeout(10000)});
    if(!response.ok)throw Error('Delivery failed.');
    await response.text();
    setResult.run('Accepted by ntfy · '+new Date().toLocaleString(),config.topic);
  }catch{
    setResult.run('Could not publish. Check your connection and try again.',config.topic);
    if(status==='test')throw Error('Could not send a test to ntfy.');
  }
}
export async function phoneOp(op){
  if(op==='rotate')reset();
  if(op==='enable'||op==='disable')db.prepare('UPDATE phone SET enabled=? WHERE id=1').run(op==='enable'?1:0);
  if(op==='test')await alertPhone('test');
  const cfg=get();
  const matrix=qr.create('ntfy://ntfy.sh/'+cfg.topic+'?display=turtle-hares',{errorCorrectionLevel:'M'}).modules;
  return {topic:cfg.topic,enabled:!!cfg.enabled,result:cfg.result,size:matrix.size,modules:Array.from(matrix.data)};
}

