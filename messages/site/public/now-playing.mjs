import {deploymentProfile} from './deployment-profile.mjs'
// Normal direct browser image references; no proxy, retrieval, or credential URLs.
// The browser still enforces mixed content and the image-only CSP.
export function webcastMetadataVisible(metadataState,state){
 return metadataState==='aligned'||(metadataState==='broadcast-current'&&['paused','stopped'].includes(state))
}
export function mediaArtReference(source,metadataState,src,state){
 if(typeof src!=='string'||src.length>1200||/[\x00-\x20\x7f]/.test(src))return null
 if(source==='webcast'&&!webcastMetadataVisible(metadataState,state))return null
 try{
   const u=new URL(src)
   if(!['http:','https:'].includes(u.protocol)||!u.hostname||u.username||u.password)return null
   return src
 }catch{return null}
}
// Keep the last successfully loaded cover only for the same station's
// single three-second transition window; never extend it with status polls.
export function createCoverGrace(getCover,{makeImage=()=>new Image(),delay=setTimeout,cancelDelay=clearTimeout}={}){
 let source=null,wanted=undefined,shown=null,pending=null,timer=null;
 const stopTimer=()=>{if(timer!==null){cancelDelay(timer);timer=null}};
 const drop=()=>{const img=getCover();img.hidden=true;img.removeAttribute('src');shown=null};
 function cancelPending(){if(pending){pending.onload=null;pending.onerror=null;pending.removeAttribute('src');pending=null}}
 function reset(){stopTimer();cancelPending();drop();source=null;wanted=undefined}
 function update(key,url){
  if(key!==source){reset();source=key}
  if(url===wanted)return;
  wanted=url;cancelPending();
  if(url&&url===shown){stopTimer();return}
  if(shown&&timer===null)timer=delay(()=>{timer=null;drop()},3000);
  if(!url)return;
  const next=makeImage();pending=next;
  next.onload=()=>{
   if(pending!==next||wanted!==url||!(next.naturalWidth>0))return;
   pending=null;next.onload=null;next.onerror=null;stopTimer();
   const img=getCover();next.id=img.id;next.className=img.className;next.alt=img.alt;next.hidden=false;
   img.replaceWith(next);shown=url;
  };
  next.onerror=()=>{if(pending===next){pending=null;next.onload=null;next.onerror=null}};
  next.src=url;
 }
 return {update,reset}
}
// Only the paired receiver supplies metadata; controls require a direct tap.
export function nowPlayingPanel({keys,api,rainSend=()=>false,refresh,layout,notice}){
 const $=id=>document.getElementById(id),footer=$('nowPlayingFooter'),dialog=$('nowPlayingDetail')
 if(!footer||!dialog)return {start(){},stop(){},receive(){},receiveRain(){},rainConnection(){}}
 let state=null,pending=null,timer,timeout,ticker,enabled=false,lastAt=0,lastSampleAt=0,lastPacketSeq=0,seeking=false,transition=null,draftSource=null,pickerOpen=false,settingsMessage="",volumeIntent=null,volumeRevision=0,volumeTimer=null,volumeConfirmedAt=null
 let rainOnline=false,rainVersion=0
 const directActions=new Set(["play","pause","next","previous","seek","volume","repeat","shuffle","sourceSelect","stations"])
 const label=(id,value)=>{$(id).textContent=value||''}
 const covers=new Map()
 const art=(id,src,key,source,metadataState,state)=>{
   if(!covers.has(id))covers.set(id,createCoverGrace(()=>$(id)))
   covers.get(id).update(key,mediaArtReference(source,metadataState,src,state))
 }
 const clearArtwork=()=>{for(const cover of covers.values())cover.reset()}
 const place=()=>{
   const thread=$('thread'),tabs=$('tabs')
   if(!thread||!tabs)return
   const nav=tabs.getBoundingClientRect()
   if(!nav.height||nav.top<=0)return
   const top=Math.max(0,thread.getBoundingClientRect().top+(parseFloat(window.getComputedStyle(thread).paddingTop)||0))
   const bottom=Math.max(0,window.innerHeight-nav.top)
   if(top+bottom>=window.innerHeight-32)return
   dialog.style.setProperty('--nowTop',top+'px')
   dialog.style.setProperty('--nowBottom',bottom+'px')
 }
 const fill=id=>{const el=$(id),fraction=Math.min(1,Math.max(0,Number(el.value)/Math.max(1,Number(el.max))));el.style.setProperty('--progress',fraction*100+'%');if(id==='nowVolume')$('nowVolumeFill').setAttribute('width',String(fraction*96))}
 const clock=ms=>{const sec=Math.floor((ms||0)/1000);return Math.floor(sec/60)+':'+String(sec%60).padStart(2,'0')}
 // A volume gesture owns the slider until its latest coalesced write is
 // confirmed or fails. Other media fields remain authoritative.
 const volumeSource=s=>String(s?.source||'spotify')+':'+String(s?.generation??0)
 function clearVolume(){clearTimeout(volumeTimer);volumeTimer=null;volumeIntent=null}
 function scheduleVolume(delay=120){
   clearTimeout(volumeTimer)
   if(volumeIntent)volumeTimer=setTimeout(flushVolume,delay)
 }
 function flushVolume(){
   clearTimeout(volumeTimer);volumeTimer=null
   if(!volumeIntent)return
   if(volumeIntent.source!==volumeSource(state)){clearVolume();render();return}
   if(pending?.action)return
   void request('volume',volumeIntent.value,volumeIntent.revision)
 }
 function queueVolume(value,immediate=false){
   if(!state||state.volume===null||!Number.isInteger(value)||value<0||value>100||
     (pending?.action&&pending.action!=='volume'))return
   if(!volumeIntent&&value===state.volume){fill('nowVolume');return}
   if(!volumeIntent||volumeIntent.value!==value)volumeIntent={value,revision:++volumeRevision,source:volumeSource(state)}
   fill('nowVolume')
   if(immediate)flushVolume();else scheduleVolume()
 }
 function finishVolume(current,ok,sample){
   if(current?.action!=='volume')return
   if(ok&&Number.isSafeInteger(sample))volumeConfirmedAt={source:volumeSource(state),sample}
   if(volumeIntent?.revision===current.volumeRevision)clearVolume()
   if(volumeIntent)scheduleVolume(0)
 }
 function renderPosition(){
   if(!state||state.live||document.hidden||!dialog.open)return
   const seek=$('nowSeek'),s=state
   let position=Math.min(s.duration||0,(s.position||0)+(s.state==='playing'?Math.max(0,Date.now()-lastAt):0))
   if(!seeking&&pending?.action!=='seek'){seek.max=s.duration||0;seek.value=position}
   else position=Number(seek.value)
   label('nowElapsed',clock(position));label('nowDuration',clock(s.duration));fill('nowSeek')
 }
 const cleanHandle=value=>String(value||'').trim().toLowerCase().replace(/^@/,'')
 const validHandle=value=>/^[a-z0-9_]{1,15}$/.test(value)
 function chooseStation(handle){
   const id=cleanHandle(handle)
   if(!validHandle(id)||pending?.action)return
   draftSource='webcast';pickerOpen=true
   if(state?.webcastAvailable===false){settingsMessage='Webcast listener unavailable.';renderSettings();return}
   settingsMessage='Switching…';renderSettings();void request('sourceSelect',{source:'webcast',station:id})
 }
 function renderSettings(){
   const spotify=$('mediaSpotify'),webcast=$('mediaWebcast'),station=$('mediaStation'),status=$('mediaSourceStatus'),current=$('mediaCurrentStation')
   const input=$('mediaHandle'),me=$('mediaHandleMe'),submit=$('mediaHandleSubmit'),matches=$('mediaStationMatches')
   if(!spotify||!webcast||!station||!status||!current||!input||!submit)return
   const pair=$("mediaDirectPair"),revoke=$("mediaDirectRevoke"),code=$("mediaDirectCode");if(pair){pair.textContent=rainOnline?"Rain connected directly":"Connect Rain directly";pair.disabled=rainOnline}if(revoke)revoke.hidden=!rainOnline;if(code&&rainOnline){code.hidden=true;code.textContent=""}
   const active=state?.source==='webcast'?'webcast':state?'spotify':null
   const intended=draftSource||active
   spotify.setAttribute('aria-pressed',String(intended==='spotify'))
   webcast.setAttribute('aria-pressed',String(intended==='webcast'))
   webcast.setAttribute('aria-expanded',String(pickerOpen))
   // Draft selection and keyboard input never depend on a network request.
   const switching=pending?.action==='sourceSelect'
   spotify.disabled=webcast.disabled=!!switching
   current.hidden=active!=='webcast'||intended!=='webcast'||!state?.stationTitle||pickerOpen
   current.textContent=active==='webcast'?state.stationTitle||'':''
   station.hidden=!pickerOpen
   if(matches)matches.hidden=true
   input.disabled=!!switching
   if(me){me.hidden=!deploymentProfile.webcastHandle;me.dataset.handle=deploymentProfile.webcastHandle;me.disabled=!!switching||!deploymentProfile.webcastHandle;me.setAttribute('aria-label','Fill my Webcast handle')}
   submit.disabled=!validHandle(cleanHandle(input.value))||!!pending?.action||state?.webcastAvailable===false
   const message=settingsMessage||(pickerOpen&&state?.webcastAvailable===false?'Webcast listener unavailable.':'')
   status.hidden=!message;status.textContent=message
 }
 function render(){
   renderSettings()
   const visible=!!(state?.title||(state?.source==='webcast'&&state.stationId))&&(state.live||state.state!=='stopped')
   if(footer.hidden===visible){footer.hidden=!visible;$('shell').classList.toggle('spotify-active',visible);layout?.()}
   if(!visible){clearArtwork();return}
   const s=state,live=s.live===true,playing=s.state==='playing'||(live&&s.state==='loading')
   $('nowTimeline').hidden=live
   for(const id of ['nowNext','nowBigNext','nowPrevious'])$(id).hidden=live
   footer.setAttribute('aria-label',live?'Webcast on Rain':'Spotify on Rain')
   const webcast=s.source==='webcast',handle=cleanHandle(s.stationId)
   const fallback=webcast&&(!webcastMetadataVisible(s.metadataState,s.state)||!String(s.title||'').trim())
   const title=fallback?(validHandle(handle)?'@'+handle:'Webcast'):s.title
   const subtitle=fallback?'webcast.social':s.artist
   for(const id of ['nowTitle','nowBigTitle'])label(id,title)
   for(const id of ['nowArtist','nowBigArtist'])label(id,subtitle)
   const coverKey=webcast?'webcast:'+handle:'spotify'
   art('nowArt',fallback?null:s.art,coverKey,s.source,s.metadataState,s.state);art('nowBigArt',fallback?null:s.art,coverKey,s.source,s.metadataState,s.state)
   for(const id of ['nowPlay','nowBigPlay']){
     const button=$(id),use=button.querySelector('use'),href='/icons.svg#'+(playing?'pause':'play'),aria=playing?'Pause':'Play',disabled=!!pending?.action||!s.controls?.[playing?'pause':'play']
     if(use.getAttribute('href')!==href)use.setAttribute('href',href)
     if(button.getAttribute('aria-label')!==aria)button.setAttribute('aria-label',aria)
     if(button.disabled!==disabled)button.disabled=disabled
   }
   for(const id of ['nowNext','nowBigNext'])$(id).disabled=!!pending?.action||!s.controls?.next
   $('nowPrevious').disabled=!!pending?.action||!s.controls?.previous
   renderPosition()
   $('nowSeek').disabled=!s.controls?.seek||!s.duration||!!pending?.action
   if(volumeIntent&&volumeIntent.source===volumeSource(s))$('nowVolume').value=volumeIntent.value
   else if(s.volume!==null)$('nowVolume').value=s.volume
   fill('nowSeek');fill('nowVolume')
   $('nowVolume').disabled=(!!pending?.action&&pending.action!=='volume')||s.volume===null
   const repeated=['None','Playlist','Track'].includes(s.repeat)?s.repeat:null,repeat=$('nowRepeat')
   repeat.hidden=!s.controls?.repeat||!repeated
   repeat.disabled=!!pending?.action
   repeat.dataset.mode=repeated||'None'
   repeat.setAttribute('aria-label',{'None':'Repeat off','Playlist':'Repeat all','Track':'Repeat one'}[repeated]||'Repeat unavailable')
   repeat.title=repeat.getAttribute('aria-label')
   const shuffle=$('nowShuffle'),shuffleSupported=s.controls?.shuffle===true&&typeof s.shuffle==='boolean'
   if(shuffle){shuffle.hidden=!shuffleSupported;shuffle.disabled=!!pending?.action||!shuffleSupported;shuffle.setAttribute('aria-pressed',String(shuffleSupported&&s.shuffle));shuffle.setAttribute('aria-label',shuffleSupported&&s.shuffle?'Turn shuffle off':'Turn shuffle on');shuffle.title=shuffle.getAttribute('aria-label')}
   $('nowSpectrumLabel').textContent=s.spectrum?'Stop spectrum':'Spectrum'
   $('nowSpectrum').setAttribute('aria-pressed',String(!!s.spectrum))
   $('nowSpectrum').setAttribute('aria-label',s.spectrum?'Turn spectrum lights off':'Turn spectrum lights on')
   $('nowSpectrum').title=$('nowSpectrum').getAttribute('aria-label')
   $('nowSpectrum').disabled=!!pending?.action
 }
 function plan(delay=transition&&Date.now()<transition.until?300:dialog.open?1800:4500){clearTimeout(timer);if(enabled&&!document.hidden)timer=setTimeout(()=>void request(),delay)}
 async function request(action,value,volumeWriteRevision){
   const channel=keys()
   if(!channel||!enabled||document.hidden){if(action==='sourceSelect'){settingsMessage='Rain is unavailable. Try again.';renderSettings()}if(action==='volume'){finishVolume({action,volumeRevision:volumeWriteRevision},false);notice('Rain is unavailable.');render()}plan();return}
   if(pending&&(!action||pending.action))return
   if(rainOnline&&!action){plan();return}
   if(action){transition=['next','previous'].includes(action)?{before:state?.id,position:state?.position,until:Date.now()+8000}:null;clearTimeout(timer)}
   const current={id:null,action,value,volumeRevision:volumeWriteRevision,started:Date.now()};pending=current;clearTimeout(timeout);render()
   // The deadline covers sealing as well as transport; a hung seal cannot
   // permanently block the status poll or future user controls.
   timeout=setTimeout(()=>{if(pending===current){pending=null;finishVolume(current,false);if(volumeIntent)scheduleVolume(0);if(action==='sourceSelect'||action==='stations')settingsMessage='Rain did not respond. Try again.';if(action)notice('Rain did not confirm the control.');render();plan()}},10000)
   try{
     if(rainOnline&&directActions.has(action)){current.id=crypto.randomUUID();current.direct=true;current.tap=performance.now();if(rainSend({type:"rainMediaCommand",id:current.id,action,...(value===undefined?{}:{value})}))return;current.direct=false;current.id=null;rainOnline=false}
     const env=await channel.seal({kind:action?'nowPlayingControl':'nowPlayingStatusRequest',body:'Media on Rain',...(action?{action,value}:{})})
     if(pending!==current||channel!==keys())return
     current.id=env.id

     await api('live',{...env,mediaLane:true},AbortSignal.timeout(6500))
     refresh()
   }catch{if(pending===current){pending=null;clearTimeout(timeout);finishVolume(current,false);if(volumeIntent)scheduleVolume(0);if(action==='sourceSelect'||action==='stations')settingsMessage='Rain is unavailable. Try again.';if(action)notice('Rain is unavailable.');render();plan()}}
 }
 function receive(item,packetSeq,direct=false){
   if(!direct&&rainOnline&&item.snapshot===true)return
   const matched=!!pending?.id&&item.reply===pending.id
   const snapshot=item.snapshot===true&&!item.reply
   if(!matched&&!snapshot)return
   if(snapshot&&pending?.action)return
   const ordered=Number.isSafeInteger(packetSeq)&&packetSeq>0
   const current=matched?pending:null,action=current?.action,choice=current?.value
   if(matched){pending=null;clearTimeout(timeout)}
   // The paired live stream is ordered. Device clocks may disagree: a valid
   // newer packet must not be discarded based on the phone's wall-clock time.
   if(ordered&&packetSeq<=lastPacketSeq){if(matched){finishVolume(current,false);if(volumeIntent)scheduleVolume(0)}render();if(matched)plan();return}
   if(ordered)lastPacketSeq=packetSeq
   const now=Date.now(),sample=Number.isSafeInteger(item.sampleAt)?item.sampleAt:now
   if(item.failed&&action){if(action==='sourceSelect'||action==='stations')settingsMessage='Could not confirm source. Try again.';transition=null;notice(item.reason==='busy'?'Rain was busy. Try again.':'Rain could not confirm that control.')}
   if(item.state&&typeof item.state.title==='string'&&(direct||ordered||sample>=lastSampleAt)){
     if(state&&Number.isInteger(state.generation)&&Number.isInteger(item.state.generation)&&item.state.generation<state.generation){if(matched){finishVolume(current,false);if(volumeIntent)scheduleVolume(0)}render();if(matched)plan();return}
     const incomingSource=volumeSource(item.state)
     if(state&&incomingSource!==volumeSource(state)){clearVolume();volumeConfirmedAt=null}
     // Ignore stale volume observations sampled before the confirmed local
     // write, not title/art/transport fields or newer remote adjustments.
     const staleVolume=volumeConfirmedAt&&incomingSource===volumeConfirmedAt.source&&sample<volumeConfirmedAt.sample
     const previousVolume=state?.volume
     state=staleVolume?{...item.state,volume:previousVolume}:item.state
     lastSampleAt=sample;lastAt=Math.min(now,Math.max(now-20000,sample))
     if(matched&&action==='volume')finishVolume(current,!item.failed&&!staleVolume&&typeof state.volume==='number',sample)
     if(matched&&action==='sourceSelect'&&!item.failed){
       if(state.source===draftSource&&(!choice?.station||state.stationId===choice.station)){draftSource=null;pickerOpen=false;settingsMessage=''}
       else settingsMessage='Source not confirmed. Try again.'
     }
     if(transition&&(state.id!==transition.before||now>=transition.until||(transition.position>3000&&state.position<1500)))transition=null
   }
   if(matched&&action==='volume'&&(!item.state||item.failed))finishVolume(current,false)
   if(matched&&volumeIntent)scheduleVolume(0)
   render();if(matched)plan()
 }
 function rainConnection(connected){rainOnline=false;rainVersion=0;if(!connected&&pending?.direct){const old=pending;pending=null;clearTimeout(timeout);finishVolume(old,false);notice("Rain disconnected; control not confirmed.");render()}renderSettings()}
 function receiveRain(m){
   if(m.type==="rainMediaAvailability"){rainOnline=m.online===true;if(!rainOnline)rainVersion=0;renderSettings();if(!rainOnline)plan(0);return}
   if(m.type==="rainMediaEnrollment"){const code=$("mediaDirectCode");if(code&&typeof m.code==="string"&&/^[A-Za-z0-9_-]{22}$/.test(m.code)){code.hidden=false;code.textContent="Enter this one-time code on Rain: "+m.code}return}
   if(!rainOnline)return
   if(m.type==="rainMediaState"&&Number.isSafeInteger(m.version)&&m.version>rainVersion){rainVersion=m.version;receive({snapshot:true,state:m.state,sampleAt:Date.now()},undefined,true);return}
   if((m.type==="rainMediaReply"||m.type==="rainMediaUnavailable")&&pending?.direct&&m.id===pending.id){
     receive({reply:m.id,state:m.state,failed:m.failed===true||m.type==="rainMediaUnavailable",sampleAt:Date.now()},undefined,true)
   }
 }
 function start(){enabled=true;void request()}
 function stop(){enabled=false;pending=null;clearVolume();volumeConfirmedAt=null;transition=null;clearTimeout(timer);clearTimeout(timeout);clearInterval(ticker);ticker=null;seeking=false;state=null;draftSource=null;pickerOpen=false;settingsMessage="";lastSampleAt=0;lastPacketSeq=0;render();if(dialog.open)dialog.close()}
 const toggle=()=>state&&void request(state.state==='playing'||(state.live&&state.state==='loading')?'pause':'play')
 const open=()=>{if(!dialog.open){place();dialog.showModal();render();clearInterval(ticker);ticker=setInterval(renderPosition,250);void request()}}
 window.addEventListener('resize',()=>{if(dialog.open)place()})
 $('nowOpen').onclick=open
 footer.addEventListener('click',event=>{if(!event.target.closest('button'))open()})
 dialog.addEventListener('click',e=>{if(e.target!==dialog)return;const b=dialog.getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)dialog.close()})
 $('nowPlay').onclick=$('nowBigPlay').onclick=toggle
 $('nowNext').onclick=$('nowBigNext').onclick=()=>void request('next')
 $('nowPrevious').onclick=()=>void request('previous')
 $('nowSeek').onpointerdown=()=>{seeking=true}
 $('nowSeek').onpointerup=()=>{seeking=false}
 $('nowSeek').onpointercancel=()=>{seeking=false;renderPosition()}
 $('nowSeek').oninput=()=>{fill('nowSeek');label('nowElapsed',clock(Number($('nowSeek').value)))}
 $('nowVolume').oninput=()=>queueVolume(Number($('nowVolume').value))
 $('nowSeek').onchange=()=>{seeking=false;void request('seek',Number($('nowSeek').value))}
 $('nowVolume').onchange=()=>queueVolume(Number($('nowVolume').value),true)
 if($('nowShuffle'))$('nowShuffle').onclick=()=>{if(state?.controls?.shuffle===true&&typeof state.shuffle==='boolean')void request('shuffle',!state.shuffle)}
 $('nowRepeat').onclick=()=>{if(state?.controls?.repeat)void request('repeat',{'None':'Playlist','Playlist':'Track','Track':'None'}[state.repeat]||'None')}
 $('nowSpectrum').onclick=()=>state&&void request(state.spectrum?'spectrumStop':'spectrumStart')
 dialog.addEventListener('close',()=>{clearInterval(ticker);ticker=null;seeking=false;plan()})
 function onFocus(){
   if(!enabled||document.hidden)return
   if(pending&&!pending.action&&Date.now()-pending.started>800){pending=null;clearTimeout(timeout)}
   refresh();void request()
 }
 window.addEventListener('focus',onFocus)
 window.addEventListener('pageshow',onFocus)
 document.addEventListener('visibilitychange',()=>{if(document.hidden){clearTimeout(timer);if(pending&&!pending.action){pending=null;clearTimeout(timeout)}}else onFocus()})
 function openSettings(){pickerOpen=draftSource==='webcast';renderSettings();void request()}
 if($('mediaSpotify'))$('mediaSpotify').onclick=()=>{
   draftSource='spotify';pickerOpen=false;settingsMessage='';renderSettings()
   if(state?.source==='spotify'){draftSource=null;renderSettings();return}
   if(pending?.action){settingsMessage='Media control in progress. Try again.';renderSettings();return}
   settingsMessage='Switching…';renderSettings();void request('sourceSelect',{source:'spotify'})
 }
 if($('mediaWebcast'))$('mediaWebcast').onclick=()=>{
   draftSource='webcast';pickerOpen=true;settingsMessage='';renderSettings()
   // No network request is sent when revealing the handle field.
 }
 if($('mediaHandle')){$('mediaHandle').oninput=()=>{settingsMessage='';renderSettings()};$('mediaHandle').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();chooseStation(e.currentTarget.value)}}}
 if($('mediaHandleMe'))$('mediaHandleMe').onclick=()=>{
   const me=$('mediaHandleMe'),input=$('mediaHandle'),handle=cleanHandle(me.dataset.handle)
   if(me.disabled||!input||!validHandle(handle))return
   input.value='@'+handle;settingsMessage='';renderSettings()
 }
 if($('mediaHandleSubmit'))$('mediaHandleSubmit').onclick=()=>chooseStation($('mediaHandle').value)
 if($("mediaDirectPair"))$("mediaDirectPair").onclick=()=>{if(!rainSend({type:"rainMediaEnroll"}))notice("Connect to Turtle Hares first.")}
 if($("mediaDirectRevoke"))$("mediaDirectRevoke").onclick=()=>{if(confirm("Disconnect the direct Rain media device?"))rainSend({type:"rainMediaRevoke"})}
 return {start,stop,receive,openSettings,receiveRain,rainConnection}
}

