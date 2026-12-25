const stage=document.getElementById('stage'),art=document.getElementById('art'),status=document.getElementById('status'),controls=document.getElementById('controls');
const piece=document.getElementById('piece'),seedInput=document.getElementById('seed'),apply=document.getElementById('apply'),randomButton=document.getElementById('random'),rotate=document.getElementById('rotate'),download=document.getElementById('download'),fullscreen=document.getElementById('fullscreen'),archiveState=document.getElementById('archive-state');
const params=new URLSearchParams(location.search);
let catalog=[],selected=null,currentBlob=null,currentUrl=null,currentFrame=null,worker=null,cancelDraw=null,sequence=0,hideTimer,rotationTimer;
const validSeed=n=>Number.isInteger(n)&&n>=0&&n<=0xffffffff;
const randomSeed=()=>crypto.getRandomValues(new Uint32Array(1))[0];
function showControls(){document.body.classList.add('interacting');controls.classList.add('visible');clearTimeout(hideTimer);hideTimer=setTimeout(()=>{if(!controls.matches(':focus-within')){controls.classList.remove('visible');document.body.classList.remove('interacting')}},4500)}
function setStatus(text){status.textContent=text||''}
function seedSeconds(){const sec=Number(params.get('rotate'));return Number.isFinite(sec)&&sec>0?sec:90}
async function readCatalog(){
 const r=await fetch('/api/catalog',{cache:'no-store'});if(!r.ok)throw Error('Catalogue unavailable');
 catalog=await r.json();const keep=selected?.sourceSha256;
 piece.replaceChildren(...catalog.map(item=>{const o=document.createElement('option');o.value=item.sourceSha256;o.textContent=item.title;return o}));
 selected=catalog.find(item=>item.sourceSha256===keep)||catalog[0]||null;if(selected)piece.value=selected.sourceSha256;
 return selected;
}
async function render(item,seed){
 if(!item||!validSeed(seed))return;
 const ticket=++sequence;selected=item;seedInput.value=String(seed);piece.value=item.sourceSha256;
 if(worker)worker.terminate();worker=null;cancelDraw?.();cancelDraw=null;download.disabled=true;archiveState.textContent='Rendering…';
 if(!currentFrame)setStatus('Rendering…');
 try{
  const response=await fetch('/api/source/'+item.sourceSha256,{cache:'no-store'});if(!response.ok)throw Error('Artwork source unavailable');
  const source=await response.text();if(ticket!==sequence)return;
  const w=worker=new Worker('/render-worker.js',{type:'module'});
  const blob=await new Promise((ok,fail)=>{cancelDraw=()=>fail(Error('Another seed selected.'));w.onmessage=e=>e.data?.ok&&e.data.blob instanceof Blob?ok(e.data.blob):fail(Error('Artwork did not render.'));w.onerror=()=>fail(Error('Artwork did not render.'));w.postMessage({source,seed})});
  w.terminate();if(ticket!==sequence)return;worker=null;cancelDraw=null;
  const url=URL.createObjectURL(blob);await new Promise((ok,fail)=>{const image=new Image();image.onload=ok;image.onerror=fail;image.src=url});
  if(ticket!==sequence){URL.revokeObjectURL(url);return}
  if(currentUrl)URL.revokeObjectURL(currentUrl);currentUrl=url;currentBlob=blob;currentFrame={item,seed};
  art.src=url;art.alt=item.title;setStatus('');download.disabled=false;
  // Archive the exact displayed PNG, never run an inference job.
  archiveState.textContent='Saving frame…';
  const written=await fetch('/api/archive?source='+encodeURIComponent(item.sourceSha256)+'&seed='+seed,{method:'POST',headers:{'Content-Type':'image/png'},body:blob});
  if(ticket===sequence)archiveState.textContent=written.ok?'Archived':'Archive unavailable';
 }catch(e){if(ticket===sequence){setStatus(currentFrame?'':e.message||'Artwork unavailable');archiveState.textContent=e.message||'Artwork unavailable';download.disabled=!currentBlob;worker?.terminate();worker=null;showControls()}}
}
async function nextSeed(){if(!selected)await readCatalog();if(selected)await render(selected,randomSeed())}
async function nextPiece(){const old=selected?.sourceSha256;await readCatalog();if(!catalog.length)return;const i=catalog.findIndex(x=>x.sourceSha256===old);selected=catalog[(i+1)%catalog.length];await render(selected,selected.defaultSeed)}
function rotation(on){clearInterval(rotationTimer);rotationTimer=null;rotate.setAttribute('aria-pressed',String(on));rotate.textContent=on?'Rotate on':'Rotate';if(on)rotationTimer=setInterval(nextSeed,seedSeconds()*1000)}
function save(){if(!currentBlob||!currentFrame)return;const a=document.createElement('a');a.href=currentUrl;a.download='kiosk2-'+currentFrame.item.sourceSha256.slice(0,10)+'-'+currentFrame.seed+'.png';a.click()}
async function toggleFullscreen(){try{if(document.fullscreenElement)await document.exitFullscreen();else await stage.parentElement.requestFullscreen()}catch{showControls()}}
piece.addEventListener('change',()=>{const x=catalog.find(item=>item.sourceSha256===piece.value);if(x)render(x,x.defaultSeed)});
apply.addEventListener('click',()=>{const v=Number(seedInput.value);if(validSeed(v))render(selected,v)});
randomButton.addEventListener('click',nextSeed);rotate.addEventListener('click',()=>rotation(!rotationTimer));
download.addEventListener('click',save);fullscreen.addEventListener('click',toggleFullscreen);
document.addEventListener('pointermove',showControls,{passive:true});document.addEventListener('pointerdown',showControls,{passive:true});
document.addEventListener('keydown',e=>{showControls();if(e.target.matches('input,select,button'))return;if(e.key===' '||e.key==='ArrowRight'){e.preventDefault();nextSeed()}else if(e.key==='ArrowDown'){e.preventDefault();nextPiece()}else if(e.key.toLowerCase()==='f')toggleFullscreen();else if(e.key.toLowerCase()==='s')save();else if(e.key.toLowerCase()==='r')rotation(!rotationTimer)});
window.addEventListener('beforeunload',()=>{worker?.terminate();clearInterval(rotationTimer);if(currentUrl)URL.revokeObjectURL(currentUrl)});
try{
 await readCatalog();if(!selected)throw Error('No artwork available');
 const requested=params.get('seed'),seed=requested!==null&&validSeed(Number(requested))?Number(requested):selected.defaultSeed;
 await render(selected,seed);
 if(params.has('rotate'))rotation(true);
}catch(e){setStatus(e.message||'Kiosk 2 unavailable');showControls()}
