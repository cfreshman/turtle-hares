// PC-local native transcript persistence. Reuse authenticated pairing envelopes
// without changing the phone transport's 24 KB cap or exposing plaintext.
import {randomUUID} from 'node:crypto'
const chunkBytes=12000, maxBytes=64*1024*1024, maxChunks=Math.ceil(maxBytes/chunkBytes)
export async function sealPiTranscript(keys,value,conversation){
 const raw=Buffer.from(JSON.stringify(value),'utf8')
 if(raw.length>maxBytes)throw Error('Native Pi snapshot exceeds the local storage size limit.')
 if(raw.length<24000)return keys.seal(value)
 const snapshot=randomUUID(),total=Math.ceil(raw.length/chunkBytes),chunks=[]
 for(let index=0;index<total;index++){
   const body=raw.subarray(index*chunkBytes,(index+1)*chunkBytes).toString('base64')
   chunks.push(await keys.seal({kind:'piSessionChunk',body,snapshot,index,total,conversation}))
 }
 return {kind:'piSessionChunks',version:1,chunks}
}
export async function openPiTranscript(keys,packet,conversation){
 if(packet?.kind!=='piSessionChunks')return keys.open(packet)
 if(packet.version!==1||!Array.isArray(packet.chunks)||!packet.chunks.length||packet.chunks.length>maxChunks)throw Error('Invalid native Pi snapshot manifest.')
 const parts=[]
 let snapshot,size=0
 for(let index=0;index<packet.chunks.length;index++){
   const row=await keys.open(packet.chunks[index])
   if(row.kind!=='piSessionChunk'||typeof row.snapshot!=='string'||row.index!==index||row.total!==packet.chunks.length||row.conversation!==conversation||index&&row.snapshot!==snapshot)throw Error('Native Pi snapshot chunks do not match.')
   if(index===0)snapshot=row.snapshot
   if(typeof row.body!=='string'||row.body.length>Math.ceil(chunkBytes/3)*4)throw Error('Invalid native Pi snapshot chunk.')
   const bytes=Buffer.from(row.body,'base64')
   if(bytes.toString('base64')!==row.body||bytes.length===0||bytes.length>chunkBytes||index<packet.chunks.length-1&&bytes.length!==chunkBytes)throw Error('Invalid native Pi snapshot chunk.')
   size+=bytes.length
   if(size>maxBytes)throw Error('Native Pi snapshot exceeds the local storage size limit.')
   parts.push(bytes)
 }
 return JSON.parse(Buffer.concat(parts,size).toString('utf8'))
}
