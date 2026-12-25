import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {assessPhoto} from '../messages/jev-image.mjs'
import {judgeState} from '../control/jev.mjs'
import {axes} from '../control/character.mjs'
import {phoneMeters} from '../messages/meters.mjs'
import {meterFixture} from './meter-fixture.mjs'
const sharp=createRequire(new URL('../messages/package.json',import.meta.url))('sharp')
const src=await sharp({create:{width:34,height:400,channels:3,background:'red'}}).withMetadata().jpeg().toBuffer()
let count=0
const judge=async (payload,signal)=>judgeState(payload,signal,{getKey:()=>'fixture',request:async(_,req)=>{
 ++count
 assert.equal(req.headers['TypeSafe-Danger-Zone-Images'],'true')
 const body=JSON.parse(req.body)
 assert.equal(body.model,'jev-1.16.0')
 assert.equal(body.state.message,'A picture')
 assert.equal(body.state.photos.length,2)
 assert.deepEqual(Object.keys(body.assets),body.state.photos)
 assert.notEqual(body.assets[body.state.photos[0]].data_base64,body.assets[body.state.photos[1]].data_base64)
 const img=body.assets[body.state.photos[0]]
 const attributes=await sharp(Buffer.from(img.data_base64,'base64')).metadata()
 assert.equal(attributes.width,280);assert.equal(attributes.exif,undefined)
 const answers={}
 for(const key of axes){
   answers[key]={type:'score',score:2,confidence:.72}
   answers['show_'+key]={type:'noul',noul:.74}
 }
 return Response.json({model:body.model,answers})
}})
const second=await sharp({create:{width:400,height:460,channels:3,background:'blue'}}).jpeg().toBuffer()
const env=await meterFixture(true)
try{
 const {device,desk,mobile,user,sender,db}=env
 const captions=[]
 const meters=phoneMeters({db,device:()=>device,owner:d=>d===device,keys:()=>sender,api:desk,readPhotos:async()=>[src,second],
   review:async(question,answer)=>{captions.push([question,answer]);return {ok:true,ratings:axes.map(()=>[34,55]),model:'fixture'}},
   assessImage:(text,images,signal)=>assessPhoto(text,images,signal,judge)})
 const input={body:'A picture',author:'you',to:'cloud',photo:{count:2},jev:true}
 const packet=await user.seal(input)
 await mobile('send',packet)
 db.prepare("INSERT INTO received VALUES (?,?,?)").run(packet.id,device,JSON.stringify(packet))
 const msg={...input,id:packet.id}
 const pref=async enabled=>mobile('meter-preference',{packet:await user.seal({kind:'ratingSetting',body:'Settings',enabled,images:false})})
 await pref(false);await meters.ratePhotos(msg,device)
 await pref(true);await meters.ratePhotos({...msg,to:'local'},device)
 await meters.ratePhotos({...msg,photo:{count:3}},device)
 await meters.ratePhotos({...msg,body:'Keep this confidential'},device)
 assert.equal(count,0)
 const reply={author:'astra',reply:packet.id,body:'The control is visible in your screenshot.'}
 const answer=await sender.seal(reply)
 await desk('send',answer)
 const posted=await meters.response({...reply,id:answer.id},device)
 assert(posted.stored)
 assert.deepEqual(captions,[[undefined,reply.body]])
 assert.equal(count,0)
 console.log('PASS assistant response to an image gets independent scoring without passing the original photo or caption')
 await meters.ratePhotos(msg,device)
 assert.equal(count,1)
 const row=(await meters.status()).rows.find(x=>x.ref===msg.id)
 assert.equal(row.photos,2);assert.equal(row.model,'jev-1.16.0')
 const output={author:'astra',body:'A picture',photo:{count:2}}
 const card=await sender.seal(output)
 await desk('send',card)
 await meters.response({...output,id:card.id},device)
 assert.equal(count,2)
 assert.equal(captions.length,1)
 assert.equal((await meters.status()).rows.find(x=>x.ref===card.id).photos,2)
 console.log('PASS caption with two images in one call on both sides, no photo toggle, no silent partial album and no Local or disabled scoring')
}finally{await env.close()}
