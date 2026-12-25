import {machine as thMachineConfig} from "../config/machines.mjs"
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'

const run=promisify(execFile)
const options=['-o','BatchMode=yes','-o','ConnectTimeout=5','-o','StrictHostKeyChecking=yes','-o',("HostKeyAlias="+thMachineConfig.mediaPiPinnedHost),(thMachineConfig.mediaPiSshTarget)]
const sink='@DEFAULT_AUDIO_SINK@'
// Only fixed, narrowly scoped, non-playback speaker operations.
export async function rainSpeaker(change=null,{exec=run}={}){
  if(change!==null){
    const {volume,muted}=change
    if(volume===undefined&&muted===undefined)throw Error('Provide volume or muted.')
    if(volume!==undefined&&(!Number.isInteger(volume)||volume<0||volume>100))throw Error('Volume must be an integer from 0 to 100.')
    if(muted!==undefined&&typeof muted!=='boolean')throw Error('Muted must be true or false.')
  }
  const call=async command=>{
    try{
      const {stdout}=await exec('ssh',[...options,command],{timeout:8000,maxBuffer:8192,windowsHide:true})
      return stdout.trim()
    }catch{throw Error('Rain is unreachable or the local speaker operation failed.')}
  }
  if(change!==null){
    if(change.volume!==undefined)await call('wpctl set-volume '+sink+' '+change.volume+'%')
    if(change.muted!==undefined)await call('wpctl set-mute '+sink+' '+(change.muted?1:0))
  }
  const output=await call('wpctl get-volume '+sink)
  const match=output.match(/^Volume: (\d+(?:\.\d+)?)(?: \[MUTED\])?$/)
  if(!match)throw Error('Rain returned an unknown volume status.')
  const volume=Math.round(Number(match[1])*100),muted=output.endsWith('[MUTED]')
  const service=async name=>{
    try{return (await call('systemctl --user is-active '+name))==='active'}catch{return null}
  }
  const [spotifyConnect,bluetoothReconnect]=await Promise.all([service('spotify-connect'),service('bt-speaker-reconnect')])
  return {device:'Rain',volume,muted,spotifyConnect,bluetoothReconnect}
}
