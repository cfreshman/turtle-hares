// Independent remote model lease. Existing PC Glimmer scheduler is untouched.
import{readFile}from'node:fs/promises';
import{setTimeout as delay}from'node:timers/promises';
const p=new URL('../work/dot-kiosk-archive/archive-tls/neutrino-loopback.key',import.meta.url),base='http://127.0.0.1:18770';let leased=false;
async function probe(){try{const key=(await readFile(p,'utf8')).trim();if(!/^[A-Za-z0-9_-]{64}$/.test(key))throw Error();const r=await fetch(base+'/health',{headers:{Authorization:'Bearer '+key},signal:AbortSignal.timeout(2500),redirect:'error'});if(!r.ok)throw Error();const s=await r.json();return {available:s.available===true&&Number.isSafeInteger(s.context)&&s.context>=8192&&s.context<=131072,busy:s.busy===true,context:s.context,key}}catch{return {available:false,busy:false}}}
export async function neutrinoStatus(){const p=await probe();return {available:p.available,busy:leased||p.busy,context:p.context}}
export async function leaseNeutrino({signal,progress=()=>{},rejectIfBusy=false}){
 if(rejectIfBusy&&leased)throw Error('Local engine busy.');while(leased){signal.throwIfAborted();await delay(300,undefined,{signal})}
 signal.throwIfAborted();leased=true;let closed=false;const close=()=>{if(!closed){closed=true;leased=false}};try{const p=await probe();signal.throwIfAborted();if(!p.available)throw Error('Mac Neutrino provider unavailable.');if(p.busy)throw Error('Local engine busy.');progress('Mac Neutrino ready.');return {model:'neutrino-2',baseUrl:base+'/v1',apiKey:p.key,contextWindow:p.context,close}}catch(e){close();throw e}
}
