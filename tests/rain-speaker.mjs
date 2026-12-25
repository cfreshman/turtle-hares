import {machine as thMachineConfig} from "../config/machines.mjs"
import assert from 'node:assert/strict'
import {rainSpeaker} from '../control/rain-speaker.mjs'
const calls=[]
let volume=100,muted=false
const exec=async (program,args,opts)=>{
  assert.equal(program,'ssh')
  assert.ok(args.includes('StrictHostKeyChecking=yes'))
  assert.equal(args.at(-2),(thMachineConfig.mediaPiSshTarget))
  assert.equal(opts.timeout,8000)
  const command=args.at(-1);calls.push(command)
  if(command.startsWith('wpctl set-volume'))volume=Number(command.match(/ (\d+)%$/)[1])
  if(command.startsWith('wpctl set-mute'))muted=command.endsWith('1')
  return {stdout:command.startsWith('wpctl get-volume')?'Volume: '+(volume/100).toFixed(2)+(muted?' [MUTED]':''):'active'}
}
assert.deepEqual(await rainSpeaker(null,{exec}),{device:'Rain',volume:100,muted:false,spotifyConnect:true,bluetoothReconnect:true})
assert.deepEqual(await rainSpeaker({volume:40,muted:true},{exec}),{device:'Rain',volume:40,muted:true,spotifyConnect:true,bluetoothReconnect:true})
const count=calls.length
for(const change of [{volume:'40; echo bad'},{volume:101},{muted:'false'},{}])await assert.rejects(rainSpeaker(change,{exec}))
assert.equal(calls.length,count)
await assert.rejects(rainSpeaker(null,{exec:async()=>{throw Error('not connected')}}),/unreachable/)
console.log('Rain speaker tests passed')
