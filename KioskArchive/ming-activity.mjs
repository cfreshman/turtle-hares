// Minimal display-only activity receipt from the existing pinned Macbroke relay.
import {randomUUID} from 'node:crypto';
import {readFileSync,writeFileSync,renameSync,mkdirSync,unlinkSync} from 'node:fs';
import {join} from 'node:path';
export const MING_ACTIVITY_MAX_AGE_MS=15000;
const states=new Set(['rendering','idle','unknown']);
const valid=value=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===1&&states.has(value.state);
const defaultRoot=()=>process.env.LOCALAPPDATA&&join(process.env.LOCALAPPDATA,'OrbitLocal');
export function mingActivityFiles(root=defaultRoot(),clock=Date.now){
 if(!root)return {read:()=>({state:'unknown'}),record:()=>{}};
 const file=join(root,'macbroke-ming-activity.json');
 function record(value){
  // Invalid optional status never interferes with Neutrino lifecycle.
  const next={state:valid(value)?value.state:'unknown',at:clock()};
  const temp=file+'.'+randomUUID()+'.tmp';
  mkdirSync(root,{recursive:true});
  try{writeFileSync(temp,JSON.stringify(next)+'\n',{flag:'wx',mode:0o600,flush:true});renameSync(temp,file)}
  finally{try{unlinkSync(temp)}catch(e){if(e?.code!=='ENOENT')throw e}}
 }
 function read(){
  try{const v=JSON.parse(readFileSync(file,'utf8')),age=clock()-v.at;
   if(!states.has(v.state)||!Number.isSafeInteger(v.at)||age<0||age>=MING_ACTIVITY_MAX_AGE_MS)return {state:'unknown'};
   return {state:v.state};
  }catch{return {state:'unknown'}}
 }
 return {record,read};
}
export const readMacbrokeMingActivity=()=>mingActivityFiles().read();
