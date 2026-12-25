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
let frame={playing:false,bands:[0,0,0,0,0,0]},sBass=0,sEnergy=0,active=false,frameCount=0,lastFeature=0,lastPlaying=0,peakRef=.06,meanRef=.03,lastTick=0;
function accept(v){
  if(typeof v.playing!=='boolean'||!Array.isArray(v.bands)||v.bands.length!==6||v.bands.some(x=>typeof x!=='number'||!Number.isFinite(x)))return;
  frame={playing:v.playing,bands:v.bands.map(clamp)};lastFeature=performance.now();if(v.playing)lastPlaying=lastFeature;
}
async function poll(){try{const r=await fetch('/api/features',{cache:'no-store'});if(r.ok)accept(await r.json())}catch(e){}setTimeout(poll,100)}
if(!preview)poll();
function setMode(on){if(active===on)return;active=on;canvas.style.display=on?'block':'none';gallery.style.visibility=on?'hidden':'visible';document.documentElement.dataset.mode=on?'music':'gallery';tile.dataset.music=on?'true':'false';if(!on)document.dispatchEvent(new Event('station-art-mode'))}
const start=performance.now();
function tick(now){
  if(preview){const t=(now-start)/1000,mode=new URLSearchParams(location.search).get('level');const a=mode==='low'?.04:mode==='high'?.06:.05+.01*Math.sin(t*5);accept({playing:true,bands:[a,a*.85,a*.75,a*.55,a*.25,a*.2]})}
  const live=frame.playing && now-lastFeature<2200;const on=live||(lastPlaying>0&&now-lastPlaying<3000);
  setMode(on);
  if(on){
    // LED values are intentionally low-amplitude, not a normalized FFT. Use a slowly decaying
    // peak reference and a noise gate, so realistic 2–6% values visibly drive the sphere.
    const dt=Math.min(.10,Math.max(.001,(now-(lastTick||now-16))/1000));lastTick=now;
    const bands=live?frame.bands:[0,0,0,0,0,0];const peak=Math.max(...bands),mean=bands.reduce((a,x)=>a+x,0)/6;
    peakRef=Math.max(.040,peak,peakRef*Math.exp(-dt/5));meanRef=Math.max(.020,mean,meanRef*Math.exp(-dt/5));
    const amplitude=peak<=.006?0:clamp((peak/peakRef-.20)/.80);
    const low=(bands[0]+bands[1])/2;
    const lowEmphasis=mean>.001?clamp(low/(mean*1.8)):0;
    const b=amplitude*(.78+.22*lowEmphasis),e=peak<=.006?0:clamp(.65*amplitude+.35*clamp((mean/meanRef-.20)/.80));
    sBass+=(b-sBass)*(b>sBass?.48:.16);sEnergy+=(e-sEnergy)*(e>sEnergy?.48:.16);
    uniforms.uBass.value=sBass;uniforms.uEnergy.value=sEnergy;uniforms.uTime.value=(now-start)/1000;
    document.documentElement.dataset.rawPeak=peak.toFixed(3);document.documentElement.dataset.drive=sBass.toFixed(3);
    composer.render();frameCount++;document.documentElement.dataset.frames=String(frameCount);
  }else{sBass=0;sEnergy=0;peakRef=.06;meanRef=.03;lastTick=0}
  requestAnimationFrame(tick)
}
canvas.style.display='none';requestAnimationFrame(tick);

