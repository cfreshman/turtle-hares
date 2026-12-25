import {machine as thMachineConfig} from "../config/machines.mjs"
import assert from 'node:assert/strict'
import {rainSpectrum} from '../control/rain-lights.mjs'
let state='inactive',calls=[]
const exec=async (program,args,opts)=>{
 assert.equal(program,'ssh');assert(args.includes('StrictHostKeyChecking=yes'));assert.equal(args.at(-2),(thMachineConfig.mediaPiSshTarget))
 const command=args.at(-1);calls.push(command)
 if(command.startsWith('systemctl --user show '))return {stdout:state}
 if(command.startsWith('systemd-run ')){assert.match(command,/spectrum\.py 600$/);state='active';return {stdout:''}}
 assert.equal(command,'systemctl --user stop pico-lights-spectrum.service');state='inactive';return {stdout:''}
}
assert.equal((await rainSpectrum('status',undefined,{exec})).active,false)
assert.equal((await rainSpectrum('start',600,{exec})).active,true)
await assert.rejects(rainSpectrum('start',600,{exec}))
assert.equal((await rainSpectrum('stop',undefined,{exec})).active,false)
const n=calls.length
for(const [a,b] of [['start',601],['status',5],['stop','; echo'],['run',1]])await assert.rejects(rainSpectrum(a,b,{exec}))
assert.equal(calls.length,n)
console.log('PASS fixed spectrum service, bounded duration and start/stop/status')
