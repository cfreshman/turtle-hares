// Center unit-length GloVe vectors. Fixed seeds, reorthogonalization and a
// sign convention make repeated projections comparable. Reuse a point-in-time
// map during paging, even if the dictionary commits more words underneath it.
import {gzipSync} from 'node:zlib'
import {setImmediate as tick} from 'node:timers/promises'
import {localWordVectors} from './navigate101.mjs'
export async function projectTerms(words,model,previous){
 const {table,ids}=model,d=100,mean=new Float64Array(d),cov=new Float64Array(d*d)
 const terms=words.filter(w=>ids.has(w))
 if(terms.length<3)throw Error('Not enough mapped words.')
 for(const word of terms){
   const off=ids.get(word)*d
   for(let j=0;j<d;j++)mean[j]+=table[off+j]/terms.length
 }
 const row=new Float64Array(d)
 for(let i=0;i<terms.length;i++){
   const off=ids.get(terms[i])*d
   for(let j=0;j<d;j++)row[j]=table[off+j]-mean[j]
   for(let j=0;j<d;j++)for(let k=0;k<=j;k++)cov[j*d+k]+=row[j]*row[k]
   if(i%2048===2047)await tick()
 }
 let total=0
 for(let j=0;j<d;j++){
   total+=cov[j*d+j]
   for(let k=0;k<j;k++)cov[k*d+j]=cov[j*d+k]
 }
 const mult=v=>{
   const next=new Float64Array(d)
   for(let j=0;j<d;j++)for(let k=0;k<d;k++)next[j]+=cov[j*d+k]*v[k]
   return next
 }
 const dot=(v,w)=>v.reduce((sum,x,i)=>sum+x*w[i],0)
 function orthogonal(v,other){
   if(other){
     const component=dot(v,other)
     for(let k=0;k<d;k++)v[k]-=component*other[k]
   }
   const norm=Math.hypot(...v)
   if(norm<1e-10)return v.fill(0)
   for(let i=0;i<d;i++)v[i]/=norm
   return v
 }
 const directions=[],shares=[],residuals=[]
 for(let axis=0;axis<2;axis++){
   const old=previous?.directions[axis]
   let v=orthogonal(Float64Array.from({length:d},(_,i)=>Math.sin((i+1)*(axis+1)*1.7)),directions[0])
   for(let i=0;i<1024;i++){
     const next=orthogonal(mult(v),directions[0])
     const match=dot(next,v)
     v=next
     if(match>=1-1e-14||match===0)break
   }
   const major=v.reduce((a,x)=>Math.abs(x)>Math.abs(a)?x:a,0)
   if((old?dot(v,old):major)<0)v=v.map(x=>-x)
   const av=mult(v),eigen=dot(v,av)
   const residual=Math.hypot(...av.map((x,i)=>x-v[i]*eigen))/total
   if(!Number.isFinite(residual)||residual>.0001)throw Error('Projection did not converge.')
   residuals.push(residual);directions.push(v);shares.push(eigen/total)
 }
 let radius=0
 const points=terms.map(word=>{
   const base=ids.get(word)*d
   const xy=directions.map(v=>{
     let n=0
     for(let j=0;j<d;j++)n+=(table[base+j]-mean[j])*v[j]
     radius=Math.max(radius,Math.abs(n))
     return n
   })
   return [word,...xy]
 })
 for(const p of points)for(let i=1;i<3;i++)p[i]=Math.round(p[i]*30000/(radius||1))
 // Distribute alphabetic/frequency neighbors through the download, preserving
 // exact coordinates and returning all points by the last page.
 let seed=101
 for(let n=points.length-1;n>0;n--){
   seed=(1664525*seed+1013904223)>>>0
   const j=seed%(n+1),v=points[j];points[j]=points[n];points[n]=v
 }
 return {points,directions,shares,residuals}
}
let map,older,building
async function build(index){
 const meta=index.refresh()
 const words=index.db.prepare('SELECT word FROM entries WHERE readable=1 ORDER BY seq').all().map(r=>r.word)
 const result=await projectTerms(words,await localWordVectors(),map)
 older=map
 map={...result,readable:words.length,seq:meta.processed,at:Date.now()}
}
export async function wordMap(index,{cursor=0,revision}={}){
 if(!Number.isSafeInteger(cursor)||cursor<0)throw Error('Invalid map page')
 if(!cursor&&!revision){
   const diff=index.refresh().processed-(map?.seq||0)
   if(!map||diff>0&&(diff>=500||Date.now()-map.at>300000)){
     if(!building)building=build(index).finally(()=>{building=null})
     await building
   }
 }
 const data=revision&&revision===older?.at?older:map
 if(!data||revision&&data.at!==revision)return {expired:true}
 if(cursor>=data.points.length)throw Error('Page outside map')
 let size=1200,chunk
 do{
   chunk=gzipSync(JSON.stringify(data.points.slice(cursor,cursor+size))).toString('base64url')
   if(chunk.length<21000)break
   size=Math.floor(size*.8)
 }while(size>1)
 return {revision:data.at,cursor,count:data.points.length,readable:data.readable,shares:data.shares,chunk}
}
