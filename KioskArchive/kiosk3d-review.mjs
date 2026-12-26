/** Fixed Kiosk-3D input-only visual judgment, reachable solely behind existing pinned mTLS. */
import {randomUUID} from 'node:crypto'
import {createRequire} from 'node:module'
const maximumBody=9*1024*1024 // match existing archive listener payload envelope
const model='jev-1.16.0'
const field={primary:'front_view',opposite:'rear_view'}
const criterionTrue='At least one conspicuous major part is duplicated, fused, disconnected impossibly, or deformed enough to make the object physically implausible.'
const criterionFalse='The major parts form one plausible physical object; minor distortion or stylization is acceptable.'
const require=createRequire(new URL('../messages/package.json',import.meta.url))
export async function normalizeKiosk3DImage(png,sharp=require('sharp')){
 const input=sharp(png,{limitInputPixels:24e6})
 if((await input.metadata()).format!=='png')throw Error('Expected PNG')
 // Exactly the approved benchmark preprocessing. JPEG output has no metadata.
 return input.rotate().resize(1024,1024,{fit:'inside',withoutEnlargement:true}).jpeg({quality:88}).toBuffer()
}
async function actualJudge(payload,signal){
 const {judgeState,jevModel}=await import('../control/jev.mjs')
 if(jevModel!==model)throw Error('Unexpected configured judgment model')
 return judgeState(payload,signal,{timeout:45000})
}
const sameQuestion={type:'noul',instructions:'Are these basically the same image?',criteria:{true:'The two images are effectively the same view or a near-duplicate; minor lighting, color or detail edits do not make a new viewpoint.',false:'The images show genuinely different, opposing visible surfaces of the same subject, even if the object is nearly symmetric.'}}
async function decodedImage(image,normalize){
 if(typeof image!=='string'||!/^iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(image))throw Error()
 const png=Buffer.from(image,'base64')
 if(png.toString('base64')!==image||!png.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||!png.subarray(-12).equals(Buffer.from([0,0,0,0,73,69,78,68,174,66,96,130])))throw Error()
 const jpeg=await normalize(png)
 if(!Buffer.isBuffer(jpeg)||jpeg[0]!==0xff||jpeg[1]!==0xd8)throw Error()
 return jpeg
}
export function makeKiosk3DReview({normalize=normalizeKiosk3DImage,judge=actualJudge}={}){
 return async function review(req,reply,signal=new AbortController().signal){
  if(req.url!=='/kiosk3d_review')return false
  if(req.method!=='POST'||req.headers['content-type']!=='application/json'){reply(404,{error:'Not found'});return true}
  const size=Number(req.headers['content-length'])
  if(!Number.isSafeInteger(size)||size<1||size>maximumBody){reply(413,{error:'Invalid size'});return true}
  let payload,jpeg,primaryJpeg
  try{
   let count=0;const chunks=[]
   for await(const chunk of req){count+=chunk.length;if(count>size||count>maximumBody)throw Error();chunks.push(chunk)}
   if(count!==size)throw Error()
   payload=JSON.parse(Buffer.concat(chunks).toString('utf8'))
   if(!payload||typeof payload!=='object'||Array.isArray(payload)||!Object.hasOwn(payload,'name')||!Object.hasOwn(payload,'stage')||!Object.hasOwn(payload,'image'))throw Error()
   if(typeof payload.name!=='string'||!payload.name.trim()||payload.name!==payload.name.trim()||/[\x00-\x1f]/.test(payload.name)||!Object.hasOwn(field,payload.stage))throw Error()
   const keys=payload.stage==='opposite'?['name','stage','image','primaryImage']:['name','stage','image']
   if(Object.keys(payload).length!==keys.length||!keys.every(k=>Object.hasOwn(payload,k)))throw Error()
   jpeg=await decodedImage(payload.image,normalize)
   if(payload.stage==='opposite')primaryJpeg=await decodedImage(payload.primaryImage,normalize)
  }catch{reply(422,{error:'Invalid generated source image'});return true}
  const key=field[payload.stage],id=randomUUID()
  const state=primaryJpeg?{}:{[key]:id}
  const assets={[id]:{type:'image',format:'jpg',data_base64:jpeg.toString('base64')}}
  const questions={malformed:{type:'noul',instructions:'Does the '+payload.name+' in `'+key+'` have any grossly malformed or fused major part?',criteria:{true:criterionTrue,false:criterionFalse}}}
  if(primaryJpeg){
   const frontId=randomUUID()
   state.front_view=frontId
   state.rear_view=id
   assets[frontId]={type:'image',format:'jpg',data_base64:primaryJpeg.toString('base64')}
   questions.sameImage=sameQuestion
  }
  try{
   const result=await judge({model,state,assets,questions},signal)
   const probability=result?.answers?.malformed?.noul
   if(!result?.ok||result.model!==model||result.answers?.malformed?.type!=='noul'||!Number.isFinite(probability)||probability<0||probability>1)throw Error()
   const sameImageProbability=result?.answers?.sameImage?.noul
   if(primaryJpeg&&(result.answers?.sameImage?.type!=='noul'||!Number.isFinite(sameImageProbability)||sameImageProbability<0||sameImageProbability>1))throw Error()
   reply(200,{ok:true,probability,...(primaryJpeg?{sameImageProbability}:{}),model:result.model,...(Number.isFinite(result.ms)?{ms:result.ms}:{}),...(Number.isSafeInteger(result.inputTokens)?{inputTokens:result.inputTokens}:{})})
  }catch{reply(503,{error:'Visual review unavailable'})}
  return true
 }
}
export const handleKiosk3DReview=makeKiosk3DReview()
