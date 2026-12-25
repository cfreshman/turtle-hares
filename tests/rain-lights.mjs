import {machine as thMachineConfig} from "../config/machines.mjs"
import assert from 'node:assert/strict'
import {rainLights} from '../control/rain-lights.mjs'
const pins=[4,8,12,16,19,26],calls=[]
let brightness=[100,100,100,100,100,100]
const exec=async(program,args,options)=>{
 assert.equal(program,'ssh');assert(args.includes('StrictHostKeyChecking=yes'));assert.equal(args.at(-2),(thMachineConfig.mediaPiSshTarget))
 assert.equal(options.timeout,10000)
 const command=args.at(-1);calls.push(command)
 assert.match(command,/^python3 \/home\/cyrus\/pico-lights\/lights\.py (?:status|set (?:\d+ ){5}\d+)$/)
 if(command.includes(' set '))brightness=command.split(' ').slice(-6).map(Number)
 return {stdout:JSON.stringify({pins,brightness})}
}
assert.deepEqual(await rainLights(null,{exec}),{pins,brightness})
assert.deepEqual(await rainLights([0,20,40,60,80,100],{exec}),{pins,brightness:[0,20,40,60,80,100]})
const count=calls.length
for(const v of [[],[1,2,3,4,5,'6; echo'],[1,2,3,4,5,101],[1,2,3,4,5,true]])await assert.rejects(rainLights(v,{exec}))
assert.equal(calls.length,count)
await assert.rejects(rainLights(null,{exec:async()=>({stdout:JSON.stringify({pins:[1],brightness:[0]})})}),/invalid/)
console.log('PASS six fixed light channels, verified state and bounded commands')
