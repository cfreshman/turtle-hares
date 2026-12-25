import {projectTerms} from '../control/wordbase-map.mjs'
import assert from 'node:assert/strict'
const ids=new Map(),table=new Float32Array(100*8)
function add(name,x,y){
 const i=ids.size
 ids.set(name,i)
 table[100*i]=x
 table[100*i+1]=y
}
add('a',1,0);add('b',-1,0);add('c',1,0);add('d',-1,0);add('e',0,1);add('f',0,-1)
const map=await projectTerms([...ids.keys(),'missing'],{ids,table})
assert.equal(map.points.length,6)
assert(Math.abs(map.shares[0]-2/3)<1e-6)
assert(Math.abs(map.shares[1]-1/3)<1e-6)
assert(Math.abs(map.directions[0][0]-1)<1e-5&&Math.abs(map.directions[1][1]-1)<1e-5)
assert(map.points.every(([w,x,y])=>Number.isFinite(x)&&Number.isFinite(y)&&Math.max(Math.abs(x),Math.abs(y))===30000))
add('g',1,0);add('h',-1,0)
const next=await projectTerms([...ids.keys()].reverse(),{ids,table},map)
assert(Math.abs(next.shares[0]-.75)<1e-5)
for(const [axis,v] of next.directions.entries()){
 const dot=v.reduce((sum,n,i)=>sum+n*map.directions[axis][i],0)
 assert(dot>.99999)
}
console.log('PASS centered vocabulary PCA, known variance shares, missing words and stable orientation after growth')
