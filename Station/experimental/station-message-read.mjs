import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
/** Read one supported local display record only. No writes/deletes/actions. */
export async function readStationMessage(local){
 try{
  const raw=await readFile(join(local,'station-message.json'),'utf8');if(raw.length>6000)return null;
  const j=JSON.parse(raw);if(!j||typeof j.text!=='string'||typeof j.actor!=='string'||!Number.isSafeInteger(j.importance)||j.importance<0||j.importance>100||!Number.isSafeInteger(j.updatedAt)||j.updatedAt<=0)return null;
  const text=j.text.trim();if(!text||[...text].length>1200||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text)||text.split('\n').length>16||!/^[\p{L}\p{N}_ .:@+-]{1,64}$/u.test(j.actor))return null;
  return {text,actor:j.actor,importance:j.importance,updatedAt:j.updatedAt};
 }catch{return null}
}
