// Shared Kiosk-3D rendering recipe, taken from the native TV viewer.
// Same model normalization, lighting, FOV and 35-second sway. The host owns
// viewport size and rendering cadence; no new service or model generation.
import * as THREE from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'

export function disposeKiosk3dObject(root){
 const geometries=new Set(),materials=new Set(),textures=new Set()
 root?.traverse(node=>{if(node.geometry)geometries.add(node.geometry);for(const mat of Array.isArray(node.material)?node.material:[node.material])if(mat){materials.add(mat);for(const value of Object.values(mat))if(value?.isTexture)textures.add(value)}})
 const bitmaps=new Set()
 for(const texture of textures){const image=texture.source?.data;if(typeof image?.close==='function')bitmaps.add(image);texture.dispose()}
 for(const bitmap of bitmaps)bitmap.close()
 for(const material of materials)material.dispose()
 for(const geometry of geometries)geometry.dispose()
}

// Parse from the exact verified GLB, not an arbitrary URL or generated scene.
export async function loadKiosk3dModel(bytes){
 const {scene:model}=await new GLTFLoader().parseAsync(bytes,'')
 try{
  const box=new THREE.Box3().setFromObject(model)
  if(box.isEmpty())throw Error('Empty Kiosk 3D model')
  const center=box.getCenter(new THREE.Vector3()),sphere=box.getBoundingSphere(new THREE.Sphere())
  if(!Number.isFinite(sphere.radius)||sphere.radius<=0)throw Error('Invalid Kiosk 3D geometry')
  model.position.sub(center)
  const pivot=new THREE.Group()
  pivot.add(model);pivot.scale.setScalar(1/sphere.radius)
  return pivot
 }catch(error){disposeKiosk3dObject(model);throw error}
}

export function createKiosk3dViewer({canvas,host,pivot,fps=12,pixelRatio=1,createControls}){
 let renderer
 try{renderer=new THREE.WebGLRenderer({canvas,antialias:true,alpha:false,powerPreference:'low-power'})}
 catch(error){disposeKiosk3dObject(pivot);throw error}
 renderer.setClearColor(0x000000)
 renderer.setPixelRatio(Math.min(devicePixelRatio,pixelRatio))
 renderer.outputColorSpace=THREE.SRGBColorSpace
 renderer.toneMapping=THREE.ACESFilmicToneMapping
 renderer.toneMappingExposure=1.15
 const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(32,1,.01,100)
 const controls=createControls?.(camera,canvas)
 scene.add(new THREE.HemisphereLight(0xffffff,0x777777,2.5))
 for(const [color,intensity,x,y,z] of [[0xfff6e7,2.1,3,4,5],[0xe8efff,1.25,-4,2,-3],[0xffffff,.6,0,-2,3]]){
  const light=new THREE.DirectionalLight(color,intensity);light.position.set(x,y,z);scene.add(light)
 }
 scene.add(pivot)
 let raf=0,elapsed=0,previous=0,last=0,active=false,disposed=false,frames=0
 function size(){
  const w=Math.max(1,host.clientWidth),h=Math.max(1,host.clientHeight)
  renderer.setSize(w,h,false);camera.aspect=w/h
  const vertical=THREE.MathUtils.degToRad(camera.fov/2),horizontal=Math.atan(Math.tan(vertical)*camera.aspect)
  const distance=1/Math.sin(Math.min(vertical,horizontal))*1.06
  camera.position.set(0,.16*distance,distance);camera.lookAt(0,0,0);camera.updateProjectionMatrix();controls?.update()
 }
 const observer=new ResizeObserver(()=>{if(active){size();renderer.render(scene,camera);frames++}})
 observer.observe(host)
 function tick(now){
  raf=0;if(!active||disposed)return
  if(!last||now-last>=1000/fps){
   elapsed+=Math.min((now-(previous||now))/1000,.1);previous=now;last=now
   if(controls)controls.update()
   else pivot.rotation.y=Math.sin(elapsed*Math.PI*2/35)*THREE.MathUtils.degToRad(42)
   renderer.render(scene,camera);frames++
  }
  raf=requestAnimationFrame(tick)
 }
 function start(){if(active||disposed)return;active=true;size();last=0;previous=0;raf=requestAnimationFrame(tick)}
 function stop(){active=false;if(raf)cancelAnimationFrame(raf);raf=0}
 function dispose(){if(disposed)return;disposed=true;stop();controls?.dispose();observer.disconnect();scene.remove(pivot);disposeKiosk3dObject(pivot);renderer.dispose();renderer.forceContextLoss()}
 return {start,stop,dispose,frames:()=>frames,rotation:()=>pivot.rotation.y}
}
