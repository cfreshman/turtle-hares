// Explicit owner CLI mode on the existing trusted local PC. The owner
// knowingly trusts all local processes on this Windows account; this is
// attribution and pairing validation, not a process isolation boundary.
const {createHash}=require('node:crypto');
const jobless=new Set([
 'talk','timer_create','alarm_create','timer_list','timer_cancel','timer_rename','timer_sound',
 'lights_status','lights_set','lights_spectrum','music_status','music_control',
 'spotify_now_playing','spotify_status','spotify_control','station_message','recall_chat',
 'kiosk_artwork_instructions'
]);
function ownerCliContext(requested,args,mobile){
 if(requested===undefined||requested===false)return null;
 if(requested!==true||args.caller||args.automationRun)throw Error('Choose either the local owner CLI or the assigned agent context.');
 const device=mobile?.currentDevice?.();
 const active=()=>!!(device&&mobile.currentDevice?.()===device&&mobile.owns?.(device));
 if(!active())throw Error('The local owner CLI requires an active phone pairing.');
 return Object.freeze({device,active,label:'PC owner CLI',actor:createHash('sha256').update('owner-cli/'+device).digest('base64url')});
}
function cliEnvironment(env,owner){
 return {...env,TH_LOCAL_OWNER_CLI:owner?'1':'',...(owner?{CODEX_THREAD_ID:'',TURTLE_HARES_AGENT_ID:'',TURTLE_HARES_AUTOMATION_RUN_ID:''}:{})};
}
module.exports={jobless,ownerCliContext,cliEnvironment};
