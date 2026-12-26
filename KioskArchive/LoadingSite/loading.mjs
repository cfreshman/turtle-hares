import {createKiosk3dViewer,loadKiosk3dModel,disposeKiosk3dObject} from '/kiosk3d-viewer.mjs?v=4'
const stage=document.querySelector('#stage'),caption=document.querySelector('#caption'),name=document.querySelector('#name'),status=document.querySelector('#loading-status')
// Lightweight procedural Kiosk fog: generate two tiny textures once.
// Motion is compositor-only; no WebGL context, no continuously running CPU loop.
const root=document.createElement('div')
root.id='kiosk-smoke';root.setAttribute('aria-hidden','true')
;document.querySelector('main').prepend(root)
const smooth=(a,b,x)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t)}
const mix=(a,b,t)=>a+(b-a)*t
function hash(x,y,seed){
 let n=Math.imul(x+seed,374761393)^Math.imul(y+seed*3,668265263)
 n=Math.imul(n^(n>>>13),1274126177);return ((n^(n>>>16))>>>0)/4294967295
}
function noise(x,y,seed){
 const i=Math.floor(x),j=Math.floor(y),u=x-i,v=y-j
 const a=u*u*(3-2*u),b=v*v*(3-2*v)
 return mix(mix(hash(i,j,seed),hash(i+1,j,seed),a),mix(hash(i,j+1,seed),hash(i+1,j+1,seed),a),b)
}
function fbm(x,y,seed){
 let n=0,w=.55
 for(let octave=0;octave<4;octave++){n+=w*noise(x,y,seed+octave*13);x=x*2.03+7.27;y=y*1.94-4.61;w*=.49}
 return n
}
function texture(seed,detail){
 const canvas=document.createElement('canvas'),w=512,h=224
 canvas.className='kiosk-smoke-layer '+(detail?'smoke-near':'smoke-far')
 canvas.width=w;canvas.height=h
 const ctx=canvas.getContext('2d');if(!ctx)return
 const pixels=ctx.createImageData(w,h)
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const u=x/(w-1),v=y/(h-1)
  const warp=fbm(u*3.5,v*3,seed+21)-.5
  const swirl=fbm(u*4+2*warp,v*5+warp*2.6,seed)
  const wave=.66+.2*(fbm(u*3.2+5,v*1.3,seed+8)-.5)
  const broad=Math.exp(-Math.pow((v-wave)/(detail?.19:.32),2))
  const edge=Math.pow(Math.sin(Math.PI*u),.65)*smooth(0,.19,v)*(1-smooth(.88,1,v))
  const filaments=smooth(detail?.36:.24,detail?.72:.62,swirl)
  const alpha=Math.round(255*edge*broad*filaments*(detail?.58:.61))
  const i=(y*w+x)*4;pixels.data[i]=pixels.data[i+1]=pixels.data[i+2]=156;pixels.data[i+3]=alpha
 }
 ctx.putImageData(pixels,0,0);root.append(canvas)
}
texture(27,false);texture(113,true)

let displayed=null,viewer=null,canvas=null,busy=false
function showStatus(text){status.textContent=text;status.hidden=!text}
function renderError(error){
 console.error('Loading render failed:',error)
 document.documentElement.dataset.loadingState='render-error'
 showStatus('Unable to render the 3D object. Retrying…')
}
async function refresh(){
 if(busy||document.hidden)return
 busy=true
 try{
  if(!viewer){showStatus('Loading object…');document.documentElement.dataset.loadingState='loading'}
  const response=await fetch('/current.json',{cache:'no-store'})
  if(!response.ok)throw Error('Current object request failed ('+response.status+')')
  const next=await response.json()
  if(!next){if(!viewer)showStatus('Waiting for an object…');return}
  if(next.sha256===displayed&&viewer){
   viewer.start({immediate:true})
   document.documentElement.dataset.loadingState='ready'
   showStatus('')
   return
  }
  if(typeof next.caption!=='string'||!next.sha256)throw Error('Invalid current object manifest')
  const model=await fetch('/model/'+next.sha256+'.glb')
  if(!model.ok)throw Error('Model download failed ('+model.status+')')
  const bytes=await model.arrayBuffer()
  if(bytes.byteLength!==next.bytes)throw Error('Incomplete model download')
  const pivot=await loadKiosk3dModel(bytes,{retryImageTexture:true})
  if(document.hidden){disposeKiosk3dObject(pivot);return}
  if(viewer){
   viewer.replaceModel(pivot)
  }else{
   canvas=document.createElement('canvas')
   canvas.setAttribute('aria-hidden','true');stage.append(canvas)
   try{
    viewer=createKiosk3dViewer({canvas,host:stage,pivot,fps:Infinity,pixelRatio:2,powerPreference:'high-performance',transparent:true,onError:renderError})
    // A real synchronous render submits the complete first frame. No
    // artificial first-frame timeout, and no second WebGL context on updates.
    viewer.start({immediate:true})
    canvas.addEventListener('webglcontextrestored',()=>{try{viewer?.start({immediate:true});showStatus('');document.documentElement.dataset.loadingState='ready'}catch(error){renderError(error)}})
   }catch(error){viewer?.dispose();viewer=null;canvas?.remove();canvas=null;throw error}
  }
  displayed=next.sha256
  caption.textContent=next.caption
  name.textContent=next.name??''
  document.documentElement.dataset.modelSha=displayed
  document.documentElement.dataset.loadingState='ready'
  showStatus('')
 }catch(error){
  console.error('Loading object failed:',error)
  if(!viewer){document.documentElement.dataset.loadingState='error';showStatus('Unable to load the 3D object. Retrying…')}
 }finally{busy=false}
}
void refresh()
setInterval(refresh,30000)
document.addEventListener('visibilitychange',()=>{
 if(document.hidden)viewer?.stop()
 else {try{viewer?.start({immediate:true})}catch(error){renderError(error)}void refresh()}
})
