// Raw model recommendations are provisional. Conserve the full byte budget
// with deterministic apportionment and expose every adjustment for review.
export function proposedCoverage(candidate){
 const raw=candidate?.percent
 if(!Array.isArray(raw)||![12,13].includes(raw.length)||raw.some(x=>!Number.isInteger(x)||x<=0||x>100)||
    !candidate.uncertainty?.trim()||!candidate.check?.trim())throw Error('Missing coverage inputs.')
 const sum=raw.reduce((a,b)=>a+b,0)
 const weights=[...raw]
 let adjustment=''
 if(weights.length===12){
   if(sum>=100||sum<90)throw Error('No usable reserve for the index.')
   weights.push(100-sum)
   adjustment='Turtle listed 12 areas totaling '+sum+'%. The remaining '+(100-sum)+'% is shown provisionally for indexes and references. Measure it before accepting.'
 }else if(sum!==100){
   if(sum<90||sum>110)throw Error('Request a new allocation.')
   adjustment='Turtle’s weights totaled '+sum+'. Scaled proportionally to 100% for review.'
 }
 const total=weights.reduce((a,b)=>a+b,0)
 const points=weights.map(n=>Math.floor(10000*n/total))
 const order=weights.map((n,i)=>({i,remainder:10000*n%total})).sort((a,b)=>b.remainder-a.remainder||a.i-b.i)
 const missing=10000-points.reduce((a,b)=>a+b,0)
 for(let j=0;j<missing;j++)points[order[j].i]++
 return {percent:points.map(x=>x/100),basisPoints:points,raw,adjustment,uncertainty:candidate.uncertainty,check:candidate.check}
}
