import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {readFileSync} from 'node:fs'
const require=createRequire(new URL('../work/pwa-test/package.json',import.meta.url))
const {JSDOM}=require('jsdom')
const dom=new JSDOM(readFileSync(new URL('../messages/site/shell.html',import.meta.url),'utf8'),{pretendToBeVisual:true})
const {window}=dom;globalThis.document=window.document;globalThis.window=window
const csp=readFileSync(new URL('../messages/site/worker/index.ts',import.meta.url),'utf8')
assert(csp.includes('https://i.scdn.co/image/'))
window.HTMLDialogElement.prototype.showModal=function(){this.open=true}
window.HTMLDialogElement.prototype.close=function(){this.open=false}
const {nowPlayingPanel}=await import('../messages/site/public/now-playing.mjs')
const calls=[],channel={async seal(msg){return {...msg,id:'id-'+(calls.length+1)}}}
const p=nowPlayingPanel({keys:()=>channel,api:async(_,m)=>{calls.push(m)},refresh:()=>{},layout:()=>{},notice:()=>{}})
const $=id=>document.getElementById(id),wait=()=>new Promise(r=>setTimeout(r,1))
try{
 p.start();await wait()
 assert.equal(calls[0].kind,'nowPlayingStatusRequest')
 p.receive({reply:calls[0].id,state:{title:'Example title',artist:'Example artist',album:'Example album',duration:180000,position:1000,volume:75,art:'https://i.scdn.co/image/abcdef0123456789abcdef01',state:'playing',spectrum:false,repeat:'None',controls:{pause:true,next:true,previous:true,seek:true,repeat:true}}})
 assert.equal($('nowPlayingFooter').hidden,false)
 assert.equal($('nowTitle').textContent,'Example title');assert.equal($('nowArtist').textContent,'Example artist')
 assert.equal($('nowPlayingFooter').previousElementSibling.id,'tabs')
 assert.equal($('nowPlay').querySelector('use').getAttribute('href'),'/icons.svg#pause')
 assert.equal($('nowVolumeFill').getAttribute('width'),'72')
 assert.equal($('nowArt').hidden,false);assert.equal($('nowBigArt').hidden,false)
 $('nowArt').dispatchEvent(new window.Event('error'));$('nowBigArt').dispatchEvent(new window.Event('error'))
 assert.equal($('nowArt').hidden,true);assert.equal($('nowBigArt').hidden,true)
 $('thread').getBoundingClientRect=()=>({top:54});$('tabs').getBoundingClientRect=()=>({height:52,top:610})
 $('nowPlayingFooter').click();await wait();assert.equal($('nowPlayingDetail').open,true)
 assert.equal($('nowPlayingDetail').style.getPropertyValue('--nowBottom'),(window.innerHeight-610)+'px')
 const savedClock=Date.now,base=Date.now();try{Date.now=()=>base+1300;await new Promise(r=>setTimeout(r,300));assert.equal($('nowElapsed').textContent,'0:02')}finally{Date.now=savedClock}
 assert.equal($('nowArt').hidden,true)
 $('nowPlayingDetail').dispatchEvent(new window.MouseEvent('click',{clientX:-1,clientY:-1,bubbles:true}));assert.equal($('nowPlayingDetail').open,false)
 $('nowOpen').click();await wait();assert.equal($('nowPlayingDetail').open,true)
 $('nowNext').click();await wait()
 assert(calls.some(m=>m.kind==='nowPlayingControl'&&m.action==='next'))
 const next=calls.find(m=>m.action==='next');p.receive({reply:next.id,state:{title:'Example',artist:'Artist',state:'playing',duration:180000,position:1000,volume:75,repeat:'None',controls:{repeat:true,pause:true}}})
 $('nowRepeat').click();await wait();assert(calls.some(m=>m.action==='repeat'&&m.value==='Playlist'))
 console.log('PASS now-playing footer below nav, expands and sends explicit signed action')
}finally{p.stop();window.close()}
