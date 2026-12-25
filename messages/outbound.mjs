import {lstat,readFile} from 'node:fs/promises'
import sharp from 'sharp'

// Only the desktop MCP client can read a path. Never let a relay or HTTP request
// select a local file. Decode raster input and strip metadata before encryption.
export async function prepareImage(path){
  if(!/^[a-z]:[\\/][^:]*\.(?:png|jpe?g|webp)$/i.test(path))throw Error('Use an absolute local PNG, JPEG or WebP path.')
  const stat=await lstat(path)
  if(!stat.isFile()||stat.nlink!==1||stat.size>40*1024*1024)throw Error('Choose a regular image up to 40 MB.')
  const bytes=await readFile(path)
  if(!(bytes.subarray(0,3).equals(Buffer.from([255,216,255]))||bytes.subarray(0,8).toString('hex')==='89504e470d0a1a0a'||bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP'))throw Error('Unsupported raster image.')
  for(const size of [2304,1560,1200]){
    const {data,info}=await sharp(bytes,{limitInputPixels:65000000}).rotate().resize(size,size,{fit:'inside',withoutEnlargement:true})
      .flatten({background:'white'}).jpeg({quality:88}).toBuffer({resolveWithObject:true})
    if(data.length<=3100000)return {jpeg:data.toString('base64'),width:info.width,height:info.height}
  }
  throw Error('The prepared image is too large.')
}

export async function uploadImage(address,token,env,bytes,kind='photo'){
  const response=await fetch(address+'/v1/upload',{method:'POST',redirect:'error',credentials:'omit',signal:AbortSignal.timeout(45000),
    headers:{'content-type':'application/octet-stream','x-th-key':token,'x-th-id':env.id,'x-th-device':env.device,'x-th-kind':kind},body:bytes})
  if(!response.ok||!(await response.json()).ok)throw Error('Desktop image upload failed.')
}
