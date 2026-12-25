import {freemem} from 'node:os'

// Available physical RAM, independent of the GPU. Do not interrupt a turn.
export const low=1536*1024*1024
export const ready=2048*1024*1024
export function deferBatch(waiting,free=freemem()){
 return free<(waiting?ready:low)
}
export function idleDeadline(model,context,free=freemem()){
 if(model==='qwen4'&&free<low)return 1000
 return context===1048576?3600000:300000
}
