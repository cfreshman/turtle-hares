import assert from 'node:assert/strict'
import {paint} from '../voice-notes/paint.mjs'
import {createRequire} from 'node:module'
const {createCanvas}=createRequire(new URL('../voice-notes/export.mjs',import.meta.url))('@napi-rs/canvas')
{
 const src=createCanvas(512,512),stage=createCanvas(400,400)
 const art=src.getContext('2d'),ctx=stage.getContext('2d')
 art.fillStyle='black';art.fillRect(0,0,512,512)
 art.fillStyle='#ae47c2';art.fillRect(0,0,512,512)
 paint(ctx,{title:'',seconds:1,cues:[],wave:Array(720).fill(50)},.2,src)
 for(const [x,y] of [[0,0],[399,0],[4,364],[399,399],[202,399]]){
   const sample=ctx.getImageData(x,y,1,1).data
   assert.deepEqual(Array.from(sample),[174,71,194,255])
 }
}
console.log('PASS edge-to-edge preview, unshaded image at all edges behind the waveform')
