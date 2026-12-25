import {machine as thMachineConfig} from "../config/machines.mjs"
import assert from 'node:assert/strict'
import {rainNowPlaying} from '../control/rain-now-playing.mjs'
let calls=[]
const exec=async(program,args,opts)=>{
 assert.equal(program,'ssh');assert(args.includes('StrictHostKeyChecking=yes'));assert.equal(args.at(-2),(thMachineConfig.mediaPiSshTarget))
 calls.push(args.at(-1))
 return {stdout:JSON.stringify({id:'fixture',title:'Song',artist:'Artist',album:'Album',art:'https://i.scdn.co/image/'+'a'.repeat(40),state:'playing',position:1000,duration:180000,volume:75,repeat:"None",controls:{play:true,next:true,repeat:true}})}
}
assert.equal((await rainNowPlaying('status',undefined,{exec})).title,'Song')
assert.equal((await rainNowPlaying('pause',undefined,{exec})).state,'playing')
assert.equal(calls.at(-1),("python3 "+thMachineConfig.unixOwnerHome+"/rain-spotify/control.py pause"))
await rainNowPlaying('volume',75,{exec});assert.equal(calls.at(-1),("python3 "+thMachineConfig.unixOwnerHome+"/rain-spotify/control.py volume 75"))
await rainNowPlaying('repeat','Track',{exec});assert.equal(calls.at(-1),("python3 "+thMachineConfig.unixOwnerHome+"/rain-spotify/control.py repeat Track"))
const before=calls.length
for(const [a,v] of [['seek','100;bad'],['volume',101],['next',0],['run',undefined],['repeat','Track;bad']])await assert.rejects(rainNowPlaying(a,v,{exec}))
assert.equal(calls.length,before)
const spectrum=async (action,seconds)=>{assert.equal(action,'start');assert.equal(seconds,600);return {active:true}}
await rainNowPlaying('spectrumStart',600,{exec,spectrum})
console.log('PASS local Spotify metadata and fixed direct control command validation; no playback')
