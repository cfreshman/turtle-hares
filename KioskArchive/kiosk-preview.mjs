// Latest actual gallery preview only. Same authenticated kiosk receiver, no history mutation.
import {mkdir,lstat,open,rename,unlink,readFile} from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';
import {join} from 'node:path';
const root='E:\\turtle-hares\\kiosk-archive\\live-preview',target=join(root,'current.json');
const keys=['id','generator','displayedAt','observedAt','producerOnline','sourceSha256','imageSha256','imageBase64'];
export async function acceptPreview(p){
 if(!p||typeof p!=='object'||Array.isArray(p)||Object.keys(p).length!==keys.length||keys.some(k=>!Object.hasOwn(p,k)))throw Error('Invalid preview schema');
 if(typeof p.id!=='string'||! /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(p.id))throw Error('Invalid preview id');
 if(!['loyal-puli-30b','neutrino-2','IntroSVG-Qwen2.5-VL-7B.Q6_K','gemma4:latest','agent-authored-svg'].includes(p.generator)||typeof p.producerOnline!=='boolean')throw Error('Invalid preview provenance');
 const now=Date.now(),at=Date.parse(p.observedAt),shown=Date.parse(p.displayedAt);
 if(typeof p.observedAt!=='string'||typeof p.displayedAt!=='string'||!Number.isFinite(at)||!Number.isFinite(shown)||Math.abs(now-at)>120000||shown>at+5000||shown<0)throw Error('Invalid preview timestamp');
 if(!/^[a-f0-9]{64}$/.test(p.sourceSha256)||!/^[a-f0-9]{64}$/.test(p.imageSha256)||typeof p.imageBase64!=='string'||p.imageBase64.length>8*1024*1024)throw Error('Invalid preview checksum');
 const bytes=Buffer.from(p.imageBase64,'base64');
 if(bytes.length<24||bytes.length>6*1024*1024||bytes.toString('base64')!==p.imageBase64||createHash('sha256').update(bytes).digest('hex')!==p.imageSha256||bytes.subarray(0,8).toString('hex')!=='89504e470d0a1a0a'||bytes.toString('ascii',12,16)!=='IHDR'||bytes.readUInt32BE(16)!==1280||bytes.readUInt32BE(20)!==720)throw Error('Invalid preview PNG');
 await mkdir(root,{recursive:true});const st=await lstat(root);if(!st.isDirectory()||st.isSymbolicLink())throw Error('Unsafe preview dir');
 try{const prior=JSON.parse(await readFile(target,'utf8'));if(Date.parse(prior.observedAt)>at)throw Error('Stale preview')}catch(e){if(e.code!=='ENOENT')throw e}
 const tmp=join(root,randomUUID()+'.partial');
 try{const fd=await open(tmp,'wx',0o600);try{await fd.writeFile(JSON.stringify(p));await fd.sync()}finally{await fd.close()}await rename(tmp,target)}finally{await unlink(tmp).catch(()=>{})}
 return {id:p.id,imageSha256:p.imageSha256,observedAt:p.observedAt}
}

