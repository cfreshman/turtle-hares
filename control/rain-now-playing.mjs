import {machine as thMachineConfig} from "../config/machines.mjs"
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {rainSpectrum} from './rain-lights.mjs'
const run=promisify(execFile)
const options=['-o','BatchMode=yes','-o','ConnectTimeout=5','-o','StrictHostKeyChecking=yes','-o',("HostKeyAlias="+thMachineConfig.mediaPiPinnedHost),(thMachineConfig.mediaPiSshTarget)]
const actions=['status','play','pause','next','previous','seek','volume','spectrumStart','spectrumStop','repeat','shuffle','sourceSelect','stations']
const text=(v,n=300)=>typeof v==='string'?v.slice(0,n):''
const number=(v,max)=>Number.isInteger(v)&&v>=0&&v<=max?v:null
// A display reference only. The browser loads HTTP(S) images normally and enforces its own mixed-content rules.
export function webcastMetadataState(metadataState,state){
 return metadataState==='aligned'?'aligned':metadataState==='broadcast-current'&&['paused','stopped'].includes(state)?'broadcast-current':'station-only'
}
export function mediaArtReference(source,metadataState,art,state){
 if(typeof art!=='string'||art.length>1200||/[\x00-\x20\x7f]/.test(art))return null
 if(source==='webcast'&&webcastMetadataState(metadataState,state)==='station-only')return null
 try{const u=new URL(art);return (u.protocol==='http:'||u.protocol==='https:')&&u.hostname&&!u.username&&!u.password?art:null}catch{return null}
}
export async function rainNowPlaying(action='status',value,{exec=run,spectrum=rainSpectrum,stream}={}){
 if(!actions.includes(action))throw Error('Unsupported Spotify control.')
 if(action==='sourceSelect'){if(!stream||!value||typeof value!=='object')throw Error('Use the paired media connection.')}
 else if(action==='spectrumStart'&&value===undefined){/* App toggle: persistent until stopped. */}
 else if(['volume','seek','spectrumStart'].includes(action)){
   const max=action==='volume'?100:action==='seek'?86400000:600
   if(!Number.isInteger(value)||value<(action==='spectrumStart'?1:0)||value>max)throw Error('Invalid control value.')
 }else if(action==='repeat'){if(!['None','Playlist','Track'].includes(value))throw Error('Invalid repeat mode.')}else if(action==='shuffle'){if(typeof value!=='boolean')throw Error('Invalid shuffle state.')}else if(value!==undefined)throw Error('Unexpected value.')
 if(action==='spectrumStart'||action==='spectrumStop'){
   await spectrum(action==='spectrumStart'?'start':'stop',action==='spectrumStart'?(value??'persistent'):undefined,{exec})
   action='status';value=undefined
 }
 if(!stream&&action!=='status')throw Error('Use the paired media connection.')
 const command=("python3 "+thMachineConfig.unixOwnerHome+"/rain-media/media_daemon.py status")
 const s=stream?await stream.request(action,value):JSON.parse((await exec('ssh',[...options,command],{timeout:10000,maxBuffer:12000,windowsHide:true})).stdout)

 const controls=Object.fromEntries(['play','pause','next','previous','seek','repeat','shuffle'].map(k=>[k,s.controls?.[k]===true]))
 if(typeof s.shuffle!=='boolean')controls.shuffle=false
 const source=s.source==='webcast'?'webcast':'spotify',live=source==='webcast',metadataState=webcastMetadataState(s.metadataState,s.state),fallback=live&&metadataState==='station-only'
 const stations=Array.isArray(s.stations)?s.stations.slice(0,100).filter(x=>x&&typeof x.id==='string'&&/^[a-z0-9_]{1,40}$/.test(x.id)).map(x=>({id:x.id,title:text(x.title,100),available:x.available===true})):undefined
 if(live)for(const k of ['next','previous','seek','repeat','shuffle'])controls[k]=false
 return {source,live,...(typeof s.lastWebcastStation==='string'&&/^[a-z0-9_]{1,15}$/.test(s.lastWebcastStation)?{lastWebcastStation:s.lastWebcastStation}:{}),generation:number(s.generation,Number.MAX_SAFE_INTEGER)??0,webcastAvailable:s.webcastAvailable===true,...(stations?{stations}:{}),...(live?{stationId:text(s.stationId,40),stationTitle:text(s.stationTitle,100),metadataState}:{}),id:text(s.id,80),title:fallback?(text(s.stationId,40)?'@'+text(s.stationId,40):'Webcast'):text(s.title),artist:fallback?'webcast.social':text(s.artist),album:text(s.album),art:mediaArtReference(source,metadataState,s.art,s.state),
  state:['loading','playing','paused','stopped'].includes(s.state)?s.state:'stopped',position:live?null:number(s.position,86400000),duration:live?null:number(s.duration,86400000),volume:number(s.volume,100),spectrum:s.spectrum===true,repeat:['None','Playlist','Track'].includes(s.repeat)?s.repeat:null,shuffle:controls.shuffle?s.shuffle:null,controls}
}

