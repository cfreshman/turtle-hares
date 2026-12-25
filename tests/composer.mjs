import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {readFileSync} from 'node:fs'
import {setTimeout as delay} from 'node:timers/promises'
import {identity,channel,hash,fingerprint} from '../messages/site/public/keys.mjs'
const require=createRequire(new URL('../work/pwa-test/package.json',import.meta.url))
const {JSDOM}=require('jsdom'),{indexedDB}=require('fake-indexeddb')
const dom=new JSDOM(readFileSync(new URL('../messages/site/shell.html',import.meta.url),'utf8'),{url:'https://example.test/',pretendToBeVisual:true})
const {window}=dom
const $=id=>window.document.getElementById(id)
Object.assign(globalThis,{window,document:window.document,matchMedia:()=>({matches:false}),indexedDB,sessionStorage:window.sessionStorage,Image:window.Image})
Object.defineProperty(globalThis,'navigator',{configurable:true,value:window.navigator})
// jsdom has no native scrolling. Capture the requested behavior as well as the final position.
let lastScroll
window.HTMLElement.prototype.scrollTo=function(options){lastScroll=options;this.scrollTop=options.top}
window.HTMLDialogElement.prototype.close=function(){this.open=false}
window.HTMLDialogElement.prototype.showModal=function(){this.open=true}
const pc=await identity(),phone=await identity(),code=await fingerprint(pc.pk,phone.pk,await hash(phone.token))
const decode=await channel(pc,phone.pk,'pc',code)
const {put}=await import('../messages/site/public/store.mjs')
await put('device',{...phone,code,desk:pc.pk,paired:true,archive:null})
let recognizer,delayReady=false
class FakeRecognition{
 constructor(){recognizer=this}
 start(){if(!delayReady)this.text('The last')}
 stop(){this.onend();setTimeout(()=>this.text('The last word',true),120)}
 abort(){}
 text(s,isFinal=false){this.onresult?.({results:[Object.assign([{transcript:s}],{isFinal})]})}
}
window.SpeechRecognition=FakeRecognition
const messages=[]
globalThis.fetch=async(url,init={})=>{
 const data=JSON.parse(init.body||'{}')
 let output={}
 if(url.includes('messages'))output={items:[]}
 if(url.includes('release'))output={version:JSON.parse(readFileSync(new URL('../messages/site/public/release.json',import.meta.url))).version}
 if(url.includes('send')){messages.push(await decode.open(data));output={seq:messages.length,at:Date.now()}}
 return Response.json(output)
}
try{
 await import('../messages/site/public/app.mjs')
 await delay(145)
 assert(!$('thread').hidden);assert($('send').hidden);assert(!$('mic').hidden)
 const input=$('text')
 function checkTextOnly(change,why){
   const observer=new window.MutationObserver(()=>{})
   observer.observe($('composer').querySelector('.tools'),{subtree:true,childList:true,attributes:true,characterData:true})
   change()
   const touched=observer.takeRecords().map(e=>(e.target.id||e.target.tagName)+'.'+(e.attributeName||e.type))
   observer.disconnect()
   assert.deepEqual(touched,[],why+' touched controls '+touched.join(', '))
 }
 {
   const control=$('mic')
   assert.equal(control.hidden,false)
   input.focus();input.value='I am typing';input.dispatchEvent(new window.Event('input'))
   assert(!$('shell').classList.contains('typing'),'desktop focus does not hide navigation')
   assert(!$('composer').classList.contains('keyboardOpen'),'desktop does not enter mobile keyboard mode')
   assert($('mic').hidden)
   assert.equal($('send').hidden,false)
   checkTextOnly(()=>{
     for(const word of ['I am typing a','I am typing a line','I am typing a line of text']){
       input.value=word;input.dispatchEvent(new window.Event('input'))
     }
   },'Typing after the first character')
   input.blur();assert.equal(control.hidden,false)
   input.value='';input.dispatchEvent(new window.Event('input'))
 }
 console.log('PASS typing hides the mic, preserves Send and restores the selected mic on blur.')
 const list=$('conversation')
 Object.defineProperty(window.HTMLElement.prototype,'scrollHeight',{configurable:true,get(){return this.id==='conversation'?800:0}})
 list.scrollTop=175;list.onscroll();assert.equal($('latest').hidden,false)
 $('latest').click()
 assert.equal(lastScroll.behavior,'instant');assert.equal($('conversation').scrollTop,800);assert.equal($('latest').hidden,true)
 assert.notEqual(list,$('conversation'))
 list.scrollTop=30;assert.equal($('conversation').scrollTop,800)
 delete window.HTMLElement.prototype.scrollHeight;$('conversation').scrollTop=0
 assert.equal($('route').parentNode.className,'tools')
 assert.equal($('to').textContent,'Auto')
 const storage=await import('../messages/site/public/store.mjs')
 for(const target of ['cloud','local','auto']){
   window.document.querySelector('[data-to="'+target+'"]').click()
   assert.equal(await storage.get('preferredRoute'),target)
 }
 $('mic').click();assert.equal($('text').value,'The last')
 assert.equal($('recording').hidden,false)
 assert.equal($('micState').hidden,false);assert.equal($('listening').textContent,'Recording')
 assert.equal($('composer').dataset.voice,'recording')
 checkTextOnly(()=>{recognizer.text('The next');recognizer.text('The last')},'Interim dictation')
 assert.equal($('text').value,'The last')
 await delay(1100);assert.equal($('elapsed').textContent,'0:01')
 $('mic').click();await delay(310)
 assert.equal($('composer').dataset.voice,'finishing')
 assert.equal($('listening').textContent,'Finalizing…')
 assert.equal(messages.length,0)
 await delay(620)
 assert.equal(messages.length,1)
 assert.equal(messages[0].body,'The last word')
 assert.equal(messages[0].to,'auto')
 assert.equal(messages[0].dictated,true);assert(!messages[0].dictations)
 assert.equal($('micState').hidden,true)
 assert.equal($('text').value,'')
 $('text').value='typed draft';$('text').dispatchEvent(new window.Event('input'))
 assert(!$('send').hidden)
 $('mic').click();$('mic').click();$('cancelMic').click();await delay(460)
 assert.equal(messages.length,1);assert.equal($('text').value,'typed draft')
 $('mic').click();recognizer.onend();await delay(1640)
 assert.equal(messages.length,1);assert.equal($('text').value,'typed draft The last')
 $('text').value='';$('text').dispatchEvent(new window.Event('input'))
 for(let i=0;i<3;i++){
   $('mic').click();assert.equal($('listening').textContent,'Recording')
   $('mic').click();await delay(850)
   assert.equal(messages.length,2+i);assert.equal($('mic').disabled,false)
 }
 assert.equal(window.document.querySelectorAll('#conversation .meta').length,1)
 assert.equal(window.document.querySelectorAll('article.you').length,4)
 window.HTMLElement.prototype.scrollIntoView=function(){this.dataset.scrolled='ok'}
 $('openSearch').click();$('find').value='last word';$('find').dispatchEvent(new window.Event('input'))
 assert.equal($('matches').textContent,'1/4')
 $('prevHit').click();assert.equal($('matches').textContent,'2/4')
 $('closeSearch').click();assert(!$('tabs').hidden)
 const more=()=>window.document.querySelector('#conversation .bubble').dispatchEvent(new window.KeyboardEvent('keydown',{key:'ContextMenu',bubbles:true,cancelable:true}))
 more();$('pinMessage').click();assert(!$('pinBar').hidden)
 $('unpin').click();assert($('pinBar').hidden)
 more();$('laterMessage').click();$('attention').click();assert.equal(window.document.querySelectorAll('#conversation article').length,0)
 assert.equal($('count').textContent,'')
 $('all').click();$('openSearch').click();$('savedFilter').click();assert.equal($('matches').textContent,'1/1');$('closeSearch').click()
 window.document.querySelector('#conversation .savedTag').click();$('all').click()
 $('text').value='unsent idea';$('text').dispatchEvent(new window.Event('input'))
 await delay(55)
 const {get}=await import('../messages/site/public/store.mjs')
 const saved=await get('localDraft')
 assert.equal((await decode.open(saved)).draft,'unsent idea');assert(!JSON.stringify(saved).includes('unsent idea'))
 assert.equal($('decodeProgress'),null)
 console.log('PASS local search, navigating matches, pin, saved messages, and encrypted draft.')
 delayReady=true
 $('mic').click()
 assert($('recorder').open);assert.equal($('composer').dataset.voice,'opening')
 assert(!$('mic').disabled);$('expandRecorder').click();assert($('recorder').open)
 assert($('endFull').hidden)
 const cancelled=recognizer
 $('mic').click();cancelled.onaudiostart()
 assert(!$('recorder').open)
 $('mic').click();recognizer.onaudiostart()
 assert($('recorder').open)
 assert.equal($('recorder').dataset.phase,'recording')
 assert(!$('endFull').hidden)
 checkTextOnly(()=>{recognizer.text('The first');recognizer.text('The last')},'Full screen dictation')
 assert.equal($('recordWords').textContent,'unsent idea The last')
 $('collapseRecorder').click();assert(!$('recorder').open)
 $('expandRecorder').click();assert($('recorder').open)
 $('endFull').click()
 assert.equal($('recorder').dataset.phase,'finishing')
 for(let i=0;i<100&&$('recorder').open;i++)await delay(25)
 assert.equal(messages.length,5);assert.equal(messages[4].body,'unsent idea The last word');assert.equal(messages[4].dictated,true)
 assert(!$('recorder').open)
 $('useSwitch').checked=true;$('useSwitch').dispatchEvent(new window.Event('change'))
 $('micSwitch').click()
 assert.equal($('composer').dataset.voice,'opening')
 assert(!$('micSwitch').disabled&&$('endSwitch').hidden)
 recognizer.onaudiostart();recognizer.text('Actual switch test')
 assert(!$('endSwitch').hidden);assert(!$('stopSwitch').disabled)
 $('stopSwitch').click();for(let i=0;i<100&&$('recorder').open;i++)await delay(25)
 assert.equal(messages.length,6)
 assert.notEqual($('toast').textContent,'Sent')
 assert(!$('micSwitch').checked)
 $('text').value='Saved draft';$('text').dispatchEvent(new window.Event('input'))
 $('micSwitch').click();recognizer.onaudiostart()
 recognizer.stop=function(){this.onend()}
 $('stopSwitch').click();await delay(1900)
 assert.equal(messages.length,6)
 assert.equal($('text').value,'Saved draft')
 assert.equal($('toast').textContent,'No words detected.')
 $('text').value='';$('text').dispatchEvent(new window.Event('input'))
 $('micSwitch').click();recognizer.onaudiostart()
 recognizer.stop=function(){this.onend();this.text('?',true)}
 $('stopSwitch').click()
 for(let i=0;i<100&&$('recorder').open;i++)await delay(25)
 assert.equal(messages.at(-1).body,'?')
 assert.equal(messages.at(-1).dictated,true)
 input.value='Only typed';input.dispatchEvent(new window.Event('input'))
 $('composer').dispatchEvent(new window.Event('submit',{cancelable:true}))
 await delay(180)
 assert.equal(messages.at(-1).body,'Only typed')
 assert(!('dictated' in messages.at(-1)))
 assert(!('spokenRanges' in messages.at(-1)))
 console.log('PASS pure and mixed speech without audio, then typed text with no marker')
 console.log('PASS empty dictation preserves the draft and punctuation is allowed')
 console.log('PASS full recorder, cancel during opening, collapse, reopen and final send')
 console.log('PASS repeated voice messages, recording timer and one timestamp per consecutive group.')
 console.log('PASS compositor: one deliberate stop delivers final speech exactly once, cancel preserves an existing draft, natural interruption never auto-sends.')
 process.exit(0)
}catch(e){console.error(e.message,e.stack?.split('\n').filter(l=>l.includes('composer.mjs')).slice(0,3));process.exit(1)}
