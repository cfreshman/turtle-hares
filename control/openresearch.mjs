import {readFile} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {isAbsolute} from 'node:path';
const config=new URL('../config/local/openresearch.json',import.meta.url);
export async function openResearch(args,{signal}={}){
  if(!Array.isArray(args)||!args.every(arg=>typeof arg==='string'))throw Error('Provide native orx arguments as an array of strings.');
  let executable;
  try{({executable}=JSON.parse(await readFile(config,'utf8')))}catch(error){
    if(error.code==='ENOENT')throw Error('OpenResearch is not configured on this PC. Install the official orx distribution and configure its executable in config/local/openresearch.json.');
    throw error;
  }
  if(typeof executable!=='string'||!isAbsolute(executable))throw Error('Configure the installed absolute orx executable path.');
  return new Promise((resolve,reject)=>{
    const child=spawn(executable,args,{signal,windowsHide:true,stdio:['ignore','pipe','pipe']});
    const stdout=[],stderr=[];
    child.stdout.on('data',chunk=>stdout.push(chunk));
    child.stderr.on('data',chunk=>stderr.push(chunk));
    child.on('error',reject);
    child.on('close',(exitCode,signal)=>resolve({stdout:Buffer.concat(stdout).toString('utf8'),stderr:Buffer.concat(stderr).toString('utf8'),exitCode,signal}));
  });
}
