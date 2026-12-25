// MIT upstream: ZiZIGY/GLSLAudioVisualizer, commit 2c4004c3994cf7b03494011e9e7b7bb0f0ec3cd1.
// Renderer adapted to numeric features only. No AudioContext, media element, network music or mic.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
const [VERT,FRAG]=await Promise.all(['particle.vert','particle.frag'].map(p=>fetch('/'+p).then(r=>{if(!r.ok)throw Error('shader');return r.text()})));
const canvas=document.querySelector('#ambient-canvas'),gallery=document.querySelector('#ambient-art'),tile=document.querySelector('#art-frame');
const preview=false;
const clamp=n=>Math.max(0,Math.min(1,n));
const renderer=new THREE.WebGLRenderer({canvas,alpha:false,antialias:false,powerPreference:'low-power'});
renderer.setClearColor(0x000000,1);
renderer.setPixelRatio(Math.min(window.devicePixelRatio,1.25));
const scene=new THREE.Scene();scene.background=new THREE.Color(0x000000);
const camera=new THREE.OrthographicCamera(-1,1,1,-1,-100,100);camera.position.z=5;
const GRID=512,N=GRID*GRID,geo=new THREE.BufferGeometry(),grid=new Float32Array(N*2),dummy=new Float32Array(N*3);
for(let i=0;i<GRID;i++)for(let j=0;j<GRID;j++){let k=(i*GRID+j)*2;grid[k]=(j/(GRID-1)-.5)*2;grid[k+1]=(i/(GRID-1)-.5)*2}
geo.setAttribute('aGrid',new THREE.BufferAttribute(grid,2));geo.setAttribute('position',new THREE.BufferAttribute(dummy,3));
const palette=['#fa0000','#0066ff'];
const uniforms={
uTime:{value:0},uEnergy:{value:0},uBass:{value:0},uNoiseScale:{value:2.2},uFlowSpeed:{value:.15},
uDisplacement:{value:.95},uBaseRadius:{value:1.4},uBassScale:{value:.90},uPointSize:{value:2.6},uSparkle:{value:1.5},uFeather:{value:.45},
uOpacity:{value:.12},uColorVariance:{value:.25},uSoftness:{value:.12},uColorMode:{value:2},uColorCount:{value:palette.length},
uColors:{value:Array.from({length:16},(_,i)=>new THREE.Color(palette[i]||'#000000'))},uHueSpeed:{value:.05}};
const material=new THREE.ShaderMaterial({vertexShader:VERT,fragmentShader:FRAG,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,uniforms});
scene.add(new THREE.Points(geo,material));
const composer=new EffectComposer(renderer);
composer.addPass(new RenderPass(scene,camera));composer.addPass(new UnrealBloomPass(new THREE.Vector2(1,1),.065,.22,.03));composer.addPass(new OutputPass());
function resize(){const w=tile.clientWidth,h=tile.clientHeight,a=w/Math.max(1,h),cs=(1.4+.90)*1.12;camera.left=-a*cs;camera.right=a*cs;camera.top=cs;camera.bottom=-cs;camera.updateProjectionMatrix();renderer.setSize(w,h,false);composer.setSize(w,h)}
resize();new ResizeObserver(resize).observe(tile);
let frame={playing:false,bands:[0,0,0,0,0,0]},sBass=0,sEnergy=0,active=false,frameCount=0,lastFeature=0,lastPlaying=0,peakRef=.06,meanRef=.03,lowRef=.03,visualRef=.001,visualSource=null,lastTick=0;
// Each distinct actual numeric frame is held until the next. The single
// display envelope below smooths transitions without hiding brief attacks.
function accept(v){
 if(typeof v.playing!=='boolean'||!Array.isArray(v.bands)||v.bands.length!==6||v.bands.some(x=>typeof x!=='number'||!Number.isFinite(x)))return;
 const now=performance.now(),next=v.playing?v.bands.map(clamp):[0,0,0,0,0,0];
 const raw=v.visual,visual=v.playing&&raw&&Number.isFinite(raw.rms)&&raw.rms>=0&&raw.rms<=1?{rms:raw.rms,...(Number.isFinite(raw.centroid)&&raw.centroid>=0&&raw.centroid<=5?{centroid:raw.centroid}:{})}:null;
 frame={playing:v.playing,bands:next,visual};lastFeature=now;if(v.playing)lastPlaying=lastFeature;
}
function driveTargets(bands,refs,dt){
 const peak=Math.max(...bands),mean=bands.reduce((a,x)=>a+x,0)/6,low=(bands[0]+bands[1])/2;
 const decay=Math.exp(-dt/5);
 refs.peak=Math.max(.040,peak,refs.peak*decay);
 refs.mean=Math.max(.020,mean,refs.mean*decay);
 refs.low=Math.max(.020,low,refs.low*decay);
 // Max-band levels may clip at 1 continuously. The six-band mean and
 // low-band mean retain actual variation even in that case.
 if(peak<=.006)return {peak,bass:0,energy:0};
 const peakDrive=clamp((peak/refs.peak-.20)/.80);
 const meanDrive=clamp((mean/refs.mean-.30)/.70);
 const lowDrive=clamp((low/refs.low-.24)/.76);
 return {peak,bass:clamp(.65*meanDrive+.35*lowDrive),energy:clamp(.86*meanDrive+.14*peakDrive)};
}
// RMS is the existing pre-gain numeric magnitude, not PWM brightness.
// Slow peak memory with 12% headroom makes even loud tracks unsaturated.
function visualTargets(visual,reference,dt){
 const rms=visual.rms,ref=Math.max(.0005,rms*1.12,reference*Math.exp(-dt/5));
 const relative=rms<=.00005?0:clamp((rms/ref-.08)/.92);
 const lows=Number.isFinite(visual.centroid)?1-visual.centroid/5:.5;
 return {ref,peak:rms,bass:relative*(.78+.22*lows),energy:relative};
}
function envelope(current,target,dt){return current+(target-current)*(1-Math.exp(-dt/(target>current?.014:.075)))}
const displaySleeping=()=>document.documentElement.dataset.crtSuspended==='true';
let stream=null,polling=false,generation=0,pollTimer=0,featureTimer=0,frameRequest=0;
async function poll(epoch){if(displaySleeping()||epoch!==generation)return;const t=performance.now();try{const r=await fetch('/api/features',{cache:'no-store',signal:AbortSignal.timeout(2000)});if(r.ok){const data=await r.json();if(epoch===generation&&!displaySleeping())accept(data)}}catch(e){}if(polling&&epoch===generation&&!displaySleeping())pollTimer=setTimeout(()=>poll(epoch),Math.max(0,40-(performance.now()-t)))}
function fallback(epoch){if(displaySleeping()||epoch!==generation)return;stream?.close();stream=null;if(!polling){polling=true;void poll(epoch)}}
function connectFeatures(){
 if(displaySleeping())return;const epoch=++generation;polling=false;
 try{stream=new EventSource('/api/features');
  stream.onmessage=e=>{if(epoch!==generation||displaySleeping())return;try{accept(JSON.parse(e.data))}catch{}};
  stream.addEventListener('media',e=>{if(epoch!==generation||displaySleeping())return;try{const sample=JSON.parse(e.data),source=sample.value?.source;if(source&&source!==visualSource){visualSource=source;visualRef=.001}document.dispatchEvent(new CustomEvent('station-media-state',{detail:sample}))}catch{}});
  stream.onerror=()=>fallback(epoch);
  featureTimer=setTimeout(()=>{if(!lastFeature||performance.now()-lastFeature>2500)fallback(epoch)},2500);
 }catch{fallback(epoch)}
}
function stopFeatures(){generation++;polling=false;stream?.close();stream=null;clearTimeout(pollTimer);clearTimeout(featureTimer);lastFeature=0;lastPlaying=0;frame.playing=false;}
if(!preview&&!displaySleeping())connectFeatures();
function setMode(on){if(active===on)return;active=on;canvas.style.display=on?'block':'none';gallery.style.visibility=on?'hidden':'visible';document.documentElement.dataset.mode=on?'music':'gallery';tile.dataset.music=on?'true':'false';if(!on)document.dispatchEvent(new Event('station-art-mode'))}
const start=performance.now();
function tick(now){
  frameRequest=0;if(displaySleeping())return;
  if(preview){const t=(now-start)/1000,mode=new URLSearchParams(location.search).get('level');const a=mode==='low'?.04:mode==='high'?.06:.05+.01*Math.sin(t*5);accept({playing:true,bands:[a,a*.85,a*.75,a*.55,a*.25,a*.2]})}
  const live=frame.playing && now-lastFeature<2200;const on=live||(lastPlaying>0&&now-lastPlaying<3000);
  setMode(on);
  if(on){
    const dt=Math.min(.10,Math.max(.001,(now-(lastTick||now-16))/1000));lastTick=now;
    const refs={peak:peakRef,mean:meanRef,low:lowRef};
    const targets=frame.visual?visualTargets(frame.visual,visualRef,dt):driveTargets(frame.bands,refs,dt);
    if(frame.visual)visualRef=targets.ref;
    const {peak,bass,energy}=targets;
    peakRef=refs.peak;meanRef=refs.mean;lowRef=refs.low;
    sBass=envelope(sBass,bass,dt);sEnergy=envelope(sEnergy,energy,dt);
    uniforms.uBass.value=sBass;uniforms.uEnergy.value=sEnergy;uniforms.uTime.value=(now-start)/1000;
    document.documentElement.dataset.rawPeak=peak.toFixed(3);document.documentElement.dataset.drive=sBass.toFixed(3);
    composer.render();frameCount++;document.documentElement.dataset.frames=String(frameCount);
  }else{sBass=0;sEnergy=0;peakRef=.06;meanRef=.03;lowRef=.03;visualRef=.001;lastTick=0}
  frameRequest=requestAnimationFrame(tick)
}
canvas.style.display='none';if(!displaySleeping())frameRequest=requestAnimationFrame(tick);
document.addEventListener('station-display-power',()=>{if(displaySleeping()){cancelAnimationFrame(frameRequest);frameRequest=0;stopFeatures()}else{if(!preview&&!stream&&!polling)connectFeatures();if(!frameRequest)frameRequest=requestAnimationFrame(tick)}});

