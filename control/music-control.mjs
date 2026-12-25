import {machine} from '../config/machines.mjs'
const handle=v=>typeof v==='string'&&/^[a-z0-9_]{1,15}$/.test(v)
const int=(v,max)=>Number.isInteger(v)&&v>=0&&v<=max
const src=v=>v==='spotify'||v==='webcast'
export async function selectMusicSource(control,source,station,{active=()=>true,defaultStation=machine.defaultWebcastStation}={}){
 if(!src(source)||station!==undefined&&(source!=='webcast'||!handle(station)))throw Error('Use Spotify or a registered Webcast handle.')
 if(!active())throw Error('The original music request has closed.')
 const current=await control('status')
 if(!active())throw Error('The original music request has closed.')
 if(source==='spotify'&&current.source==='spotify')return current
 if(source==='webcast'){
   const requested=station||(current.source==='webcast'&&current.stationId)||current.lastWebcastStation||defaultStation
   if(!handle(requested))throw Error('Which Webcast station? Give its @handle.')
   if(current.source==='webcast'&&current.stationId===requested)return current
   const result=await control('sourceSelect',{source,station:requested})
   if(result?.source!==source||result.stationId!==requested)throw Error('Source switch not confirmed.')
   return result
 }
 const result=await control('sourceSelect',{source})
 if(result?.source!==source)throw Error('Source switch not confirmed.')
 return result
}
export async function playMusicSource(control,source,station,options={}){
 const s=await selectMusicSource(control,source,station,options)
 if(['playing','loading'].includes(s.state))return s
 if(options.active&&!options.active())throw Error('The original music request has closed.')
 const result=await control('play')
 if(result?.source!==source||!['playing','loading'].includes(result.state))throw Error('Playback not confirmed.')
 return result
}
export const isMusicTool=v=>['music_status','music_control'].includes(v)
const actionFields={play:['source','station'],pause:[],next:[],previous:[],seek:['positionMs'],volume:['volume'],repeat:['repeat'],shuffle:['shuffle'],sourceSelect:['source','station']}
export async function musicAction(op,args,control,options={}){
 const active=options.active||(()=>true)
 if(!active())throw Error('The original music request has closed.')
 if(!args||typeof args!=='object'||Array.isArray(args))throw Error('Invalid music arguments.')
 if(op==='music_status'){
   if(Object.keys(args).some(k=>k!=='stations')||args.stations!==undefined&&typeof args.stations!=='boolean')throw Error('Invalid status arguments.')
   return control(args.stations?'stations':'status')
 }
 const action=args.action
 if(op!=='music_control'||!Object.hasOwn(actionFields,action)||Object.keys(args).some(k=>k!=='action'&&!actionFields[action].includes(k)))throw Error('Invalid music operation.')
 if(action==='sourceSelect'||action==='play'&&args.source!==undefined){
   return action==='play'?playMusicSource(control,args.source,args.station,options):selectMusicSource(control,args.source,args.station,options)
 }
 if(args.station!==undefined)throw Error('Give a Webcast source for a station.')
 const value=action==='seek'?args.positionMs:action==='volume'?args.volume:action==='repeat'?args.repeat:action==='shuffle'?args.shuffle:undefined
 if(action==='seek'&&!int(value,86400000)||action==='volume'&&!int(value,100)||action==='repeat'&&!['None','Playlist','Track'].includes(value)||action==='shuffle'&&typeof value!=='boolean')throw Error('Invalid control value.')
 const result=await control(action,value)
 if(!result||typeof result!=='object')throw Error('No confirmed result.')
 return result
}
const prop={source:{type:'string',enum:['spotify','webcast']},station:{type:'string',description:'Registered Webcast handle without @',pattern:'^[a-z0-9_]{1,15}$'},volume:{type:'integer',minimum:0,maximum:100},positionMs:{type:'integer',minimum:0,maximum:86400000},repeat:{type:'string',enum:['None','Playlist','Track']},shuffle:{type:'boolean'}}
export const musicStatusDescription='Read current Rain music source, track/station metadata, logical volume and supported controls. stations:true lists available Webcast stations. No playback change.'
export const musicControlDescription='On an explicit current owner request only, control Rain music. Play/pause/volume on both sources; Spotify may also support next, previous, seek, repeat, shuffle. SourceSelect switches Spotify/Webcast, using station handle or remembered/default station. Play with source selects that source and starts/resumes it. No arbitrary URLs or named song search. Do not repeat an unconfirmed action.'
export const musicTools=[{type:'function',function:{name:'music_status',description:musicStatusDescription,parameters:{type:'object',properties:{stations:{type:'boolean'}},additionalProperties:false}}},{type:'function',function:{name:'music_control',description:musicControlDescription,parameters:{type:'object',properties:{action:{type:'string',enum:Object.keys(actionFields)},...prop},required:['action'],additionalProperties:false}}}]
