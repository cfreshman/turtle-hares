import {readFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
const here=fileURLToPath(new URL('.',import.meta.url))
const mime='text/javascript; charset=utf-8'
const threeFiles=['build/three.module.js','build/three.core.js','examples/jsm/loaders/GLTFLoader.js','examples/jsm/utils/BufferGeometryUtils.js','examples/jsm/utils/SkeletonUtils.js']
export async function loadingAssets(threeRoot=resolve(here,'../../work/station/node_modules/three')){
 const staticFiles=new Map([
  ['/',[resolve(here,'index.html'),'text/html; charset=utf-8']],
  ['/loading.css',[resolve(here,'loading.css'),'text/css; charset=utf-8']],
  ['/preview.png',[resolve(here,'preview.png'),'image/png']],
  ['/loading.mjs',[resolve(here,'loading.mjs'),mime]],
  ['/kiosk3d-viewer.mjs',[resolve(here,'../kiosk3d-viewer.mjs'),mime]],
  ...threeFiles.map(name=>['/three/'+name,[resolve(threeRoot,name),mime]])])
 const assets=new Map()
 for(const [url,[file,type]] of staticFiles){const body=await readFile(file);assets.set(url,{body,type})}

 return assets
}
