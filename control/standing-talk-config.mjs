import {execFileSync} from 'node:child_process'
import {win32} from 'node:path'

// The detached receiver can inherit a stale environment from an old desktop
// process. Only the same Windows user's explicitly persisted local preference
// governs standing Talk. An absent, false or unreadable value is not consent.
export function loadStandingTalkAtStartup({
 platform=process.platform,env=process.env,
 query=()=>execFileSync(win32.join(env.SystemRoot||'C:\\Windows','System32','reg.exe'),
   ['query','HKCU\\Environment','/v','TH_STANDING_TALK'],
   {encoding:'utf8',timeout:1500,maxBuffer:4096,windowsHide:true,stdio:['ignore','pipe','ignore']})
}={}){
 if(platform!=='win32')return env.TH_STANDING_TALK==='1'
 let allowed=false
 try{
   const result=query()
   allowed=typeof result==='string'&&/^\s*TH_STANDING_TALK\s+REG_SZ\s+1\s*$/im.test(result)
 }catch{}
 if(allowed)env.TH_STANDING_TALK='1'
 else delete env.TH_STANDING_TALK
 return allowed
}
