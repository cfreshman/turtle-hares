import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {machine as thMachineConfig} from '../../config/machines.mjs';
const run=promisify(execFile);
export function parseRainStorage(raw){
 const lines=String(raw).trim().split(/\r?\n/);
 const match=lines.at(-1)?.match(/^\s*(\d+)\s+(\d+)\s*$/);
 if(lines.length!==2||!match)throw Error('Rain disk telemetry unavailable');
 const [total,free]=match.slice(1).map(Number);
 if(!Number.isSafeInteger(total)||!Number.isSafeInteger(free)||total<=0||free<0||free>total)throw Error('Rain disk telemetry unavailable');
 return {total,free};
}
export async function readRainStorage({exec=run}={}){
 const args=['-T','-o','BatchMode=yes','-o','ConnectTimeout=5','-o','StrictHostKeyChecking=yes','-o','HostKeyAlias='+thMachineConfig.mediaPiPinnedHost,thMachineConfig.mediaPiSshTarget,'LC_ALL=C df -B1 --output=size,avail /'];
 const {stdout}=await exec('ssh',args,{timeout:8000,maxBuffer:4096,windowsHide:true});
 return parseRainStorage(stdout);
}
