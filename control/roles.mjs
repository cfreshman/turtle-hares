import {machine as thMachineConfig} from "../config/machines.mjs"
export function roleFor(setup,threadId){
  if(threadId===setup.threadId||threadId===setup.coordinatorProfile?.threadId)return 'orchestrator'
  if(setup.autoThreadIds?.includes(threadId)&&threadId!==setup.transportId)return 'worker'
  throw Error('Unregistered phone chat.')
}
export function roleMessage(role){
  if(role==='orchestrator')return ("You are the phone orchestrator. Read "+thMachineConfig.windowsRepository+"\\control\\orchestrator.md. Coordinate only. Use handoff_to_worker for implementation, research and other substantive work. It sends the same job to the selected native conversation and marks the original message. Do not send an extra pass-through message. ")
  if(role==='worker')return ("You are a worker. Read "+thMachineConfig.windowsRepository+"\\control\\worker.md. Acknowledge this handoff using accept_handoff with the original job ID, then do and verify the assigned work. If the tool is not loaded or the caller cannot be verified, pipe JSON with the id into node "+thMachineConfig.windowsRepository+"\\controller.cjs accept_handoff - from this worker chat. ")
  throw Error('Unknown phone role.')
}
