export async function preparePhoto(file){
 if(!file||!file.type.startsWith('image/')||file.type.includes('svg')||file.size>40*1024*1024)throw Error('Choose a photo or screenshot up to 40 MB.')
 const source=URL.createObjectURL(file)
 const img=new Image()
 try{
  await new Promise((yes,no)=>{img.onload=yes;img.onerror=()=>no(Error('That image did not open. Try a screenshot or JPEG.'));img.src=source})
  if(!img.naturalWidth||img.naturalWidth*img.naturalHeight>65000000)throw Error('Try a smaller photo.')
  const canvas=document.createElement('canvas')
  try{
   for(const [size,quality] of [[2304,.9],[1900,.84],[1560,.8],[1200,.74]]){
     const scale=Math.min(1,size/Math.max(img.naturalWidth,img.naturalHeight))
     canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));canvas.height=Math.max(1,Math.round(img.naturalHeight*scale))
     const ctx=canvas.getContext('2d',{alpha:false});ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height)
     const blob=await new Promise(done=>canvas.toBlob(done,'image/jpeg',quality))
     if(blob?.size&&blob.size<=3100000&&blob.type==='image/jpeg'){
       return {blob,width:canvas.width,height:canvas.height,url:URL.createObjectURL(blob)}
     }
   }
   throw Error('Try a smaller photo.')
  }finally{canvas.width=canvas.height=1}
 }finally{URL.revokeObjectURL(source)}
}
export async function upload(device,item){
 const r=await fetch('/v1/upload',{method:'POST',credentials:'omit',redirect:'error',cache:'no-store',
   headers:{'content-type':'application/octet-stream','x-th-key':device.token,'x-th-device':device.code,'x-th-id':item.envelope.id,'x-th-kind':item.kind||'photo'},
   body:item.photo,signal:AbortSignal.timeout(item.kind==='voice'?180000:60000)})
 if(!r.ok)throw Object.assign(Error('Unable to upload the photo.'),{status:r.status})
}
import {mediaCache,rememberMedia} from './store.mjs'
export async function download(device,keys,id,count=1,from='phone',kind=count>1?'album':'photo'){
 const key=(kind==='note'?'note/':'photo/')+id,read=box=>keys.photoOpen(box,id,from,kind)
 const cached=await mediaCache(device.code,key).catch(()=>null)
 if(cached)try{return await read(cached)}catch{}
 const r=await fetch('/v1/photo',{method:'POST',credentials:'omit',redirect:'error',cache:'no-store',
   headers:{'content-type':'application/json','x-th-key':device.token},body:JSON.stringify({id,from,device:device.code})})
 if(!r.ok)throw Error('Photo unavailable.')
 const box=await r.arrayBuffer(),plain=await read(box)
 void rememberMedia(device.code,key,box).catch(()=>{})
 return plain
}
