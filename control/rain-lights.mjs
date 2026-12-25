import {machine as thMachineConfig} from "../config/machines.mjs"
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
const run=promisify(execFile)
const options=['-o','BatchMode=yes','-o','ConnectTimeout=5','-o','StrictHostKeyChecking=yes','-o',("HostKeyAlias="+thMachineConfig.mediaPiPinnedHost),(thMachineConfig.mediaPiSshTarget)]
const pins=[4,8,12,16,19,26]
const valid=values=>Array.isArray(values)&&values.length===6&&values.every(v=>Number.isInteger(v)&&v>=0&&v<=100)
export async function rainLights(change=null,{exec=run}={}){
 if(change!==null&&!valid(change))throw Error('Provide exactly six brightness integers, in GPIO order 4, 8, 12, 16, 19, 26.')
 const fixed=("python3 "+thMachineConfig.unixOwnerHome+"/pico-lights/lights.py ")+(change===null?'status':'set '+change.join(' '))
 let result
 try{
   const {stdout}=await exec('ssh',[...options,fixed],{timeout:10000,maxBuffer:4096,windowsHide:true})
   result=JSON.parse(stdout)
 }catch{throw Error('Rain or the Pico lights did not respond.')}
 if(JSON.stringify(result.pins)!==JSON.stringify(pins)||!valid(result.brightness))throw Error('Rain returned an invalid lights status.')
 if(change&&JSON.stringify(change)!==JSON.stringify(result.brightness))throw Error('Lights returned an unexpected brightness.')
 return {pins,brightness:result.brightness}
}

// Fixed user-service operations, never arbitrary remote commands.
export async function rainSpectrum(action,seconds,{exec=run}={}){
 if(!['start','stop','status'].includes(action))throw Error('Use start, stop, or status.')
 if(action!=='start'&&seconds!==undefined)throw Error('Duration is for start only.')
 const persistent=seconds==='persistent',duration=seconds??60
 if(!persistent&&(!Number.isInteger(duration)||duration<1||duration>600))throw Error('Choose 1â€“600 seconds.')
 const unit='pico-lights-spectrum.service'
 const call=async command=>(await exec('ssh',[...options,command],{timeout:10000,maxBuffer:4096,windowsHide:true})).stdout.trim()
 const status=async()=>{const v=await call('systemctl --user show '+unit+' --property=ActiveState --value');return {active:['active','activating','reloading'].includes(v),state:v||'inactive'}}
 try{
   if(action==='start'){
     if((await status()).active)throw Error('A spectrum visualization is already running.')
     const service='systemd-run --user --collect --unit=pico-lights-spectrum '
     const opts=persistent?'--property=Restart=on-failure --property=RestartSec=3s --property=StartLimitIntervalSec=30s --property=StartLimitBurst=3 ':'--property=RuntimeMaxSec='+(duration+5)+'s '
     await call(service+opts+("/usr/bin/python3 -u "+thMachineConfig.unixOwnerHome+"/pico-lights/spectrum.py ")+(persistent?'--persistent':duration))
   }
   if(action==='stop'&&(await status()).active)await call('systemctl --user stop '+unit)
   return await status()
 }catch(err){throw Error('Could not change or read the Rain spectrum visualizer.',{cause:err})}
}
