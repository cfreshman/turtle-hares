import {readFile,writeFile,rename,unlink} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
const actorLabel=v=>typeof v==='string'&&/^[\p{L}\p{N}_ .:@+-]{1,64}$/u.test(v)&&!/(?:sk-|gh[pousr]_|github_pat_|bearer |[a-z0-9_-]{36,})/i.test(v)?v:null;
const cleanText=v=>typeof v==='string'?v.replace(/\r\n/g,'\n').trim():'';
function validate(record){
 const text=cleanText(record?.text),actor=actorLabel(record?.actor);
 if(!text||[...text].length>1200||text.split('\n').length>16||/[\u0000-\u0008\u000b\u000c\u000d\u000e-\u001f\u007f]/.test(text)||!actor||!Number.isSafeInteger(record.importance)||record.importance<0||record.importance>100||!Number.isSafeInteger(record.updatedAt)||record.updatedAt<=0)return null;
 return {text,actor,importance:record.importance,updatedAt:record.updatedAt};
}
/** Fixed file in existing PC state root; only already-authorized paired-job
 * tool handling. Identity is derived by trusted bridge code. */
export function stationMessageStore(root){
 const target=join(root,'station-message.json');let pending=Promise.resolve();
 async function read(){
  try{const raw=await readFile(target,'utf8');if(raw.length>6000)return null;return validate(JSON.parse(raw))}catch{return null}
 }
 async function write(next,active){
  if(!active())throw Error('Original paired job is no longer active.');
  const temp=join(root,'station-message-'+randomUUID()+'.tmp');
  try{await writeFile(temp,JSON.stringify(next)+'\n',{flag:'wx',mode:0o600});if(!active())throw Error('Original paired job closed before display update.');await rename(temp,target)}
  finally{await unlink(temp).catch(()=>{})}
  return {message:next};
 }
 return async function apply(args,{actor,active}){
  if(typeof active!=='function'||!active())throw Error('Station message requires an active authorized paired job.');
  if(!actorLabel(actor))throw Error('Current agent identity unavailable.');
  if(!args||!['read','set','clear'].includes(args.action))throw Error('Choose read, set, or clear.');
  if(args.action!=='set'&&(args.text!==undefined||args.importance!==undefined))throw Error('Only set accepts text and importance.');
  if(args.action==='read')return {message:await read()};
  let next=null;
  if(args.action==='set'){
    next=validate({text:args.text,actor,importance:args.importance,updatedAt:Date.now()});
    if(!next)throw Error('Use plain text up to 1200 characters and at most 16 lines, and integer importance 0-100.');
  }
  const result=pending.then(()=>write(next,active));pending=result.catch(()=>{});return result;
 }
}
