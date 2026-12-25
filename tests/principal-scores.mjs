import {principalScores} from '../messages/site/public/pca.mjs'
import assert from 'node:assert/strict'
const close=(a,b)=>assert(Math.abs(a-b)<1e-7,JSON.stringify([a,b]))
const dot=(a,b)=>a.reduce((n,x,i)=>n+x*b[i],0)
const linear=[0,1,2,3].map(x=>[x,2*x,50,50,50,50,50,50])
const line=principalScores(linear)
assert.equal(line.axes.length,1)
close(line.axes[0].weight[1],2/Math.sqrt(5));close(line.axes[0].share,1)
for(const x of [[],linear.slice(0,1),[linear[0],linear[0]]])assert.equal(principalScores(x).axes.length,0)
const x=Array.from({length:53},(_,i)=>Array.from({length:8},(_,j)=>Math.round(50+30*Math.sin(i*(j+1)/3)+2*j)))
const {axes,points,mean,total}=principalScores(x)
assert.equal(axes.length,8)
close(axes.reduce((s,e)=>s+e.share,0),1)
close(total,x.reduce((n,r)=>n+r.reduce((a,v,i)=>a+(v-mean[i])**2,0),0)/(x.length-1))
axes.forEach((a,i)=>{
 if(i)assert(a.variance<=axes[i-1].variance)
 axes.forEach((b,j)=>{
   close(dot(a.weight,b.weight),+(i===j))
   close(points.reduce((n,p)=>n+p[i]*p[j],0)/(points.length-1),i===j?a.variance:0)
 })
})
for(const [n,row] of x.entries())row.forEach((v,i)=>close(mean[i]+dot(points[n],axes.map(a=>a.weight[i])),v))
assert.throws(()=>principalScores([[0]]))
console.log('PASS PCA mean, variance, orthogonality, reconstruction, rank-one and degenerate cases')
