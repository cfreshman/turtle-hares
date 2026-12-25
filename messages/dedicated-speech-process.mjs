import {machine as thMachineConfig} from "../config/machines.mjs"
import {loadDesk} from './credentials.mjs'
import {channel} from './public/keys.mjs'
import {link} from './link.mjs'
import {realtimeClient} from './public/socket-client.mjs'
import {nemotron} from './pc-nemotron.mjs'
import {createSpeechRuntime} from './dedicated-speech-runtime.mjs'
const runtime=createSpeechRuntime({loadIdentity:loadDesk,createChannel:channel,makeTransport:link,makeSocket:realtimeClient,service:nemotron,home:(thMachineConfig.hubOrigin),emit:m=>{if(process.connected)process.send(m,()=>{})}})
process.on('message',m=>runtime.message(m))
process.on('disconnect',()=>{runtime.close();process.exit(0)})
