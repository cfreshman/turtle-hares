// The search station receives quantized vectors and keyed term identifiers,
// never the source messages. A result points to the matching source passage.
export function vectorBytes(text){
 const bytes=Buffer.from(text,'base64')
 if(!bytes.length||bytes.length>4096)throw Error('Vector size')
 return new Int8Array(bytes.buffer,bytes.byteOffset,bytes.length)
}
export function addRows(index,batch){
 for(const r of batch){
   if(!Number.isSafeInteger(r.n)||r.n<1||!Number.isSafeInteger(r.s)||r.s<1||!Number.isInteger(r.i)||r.i<0||
      !Array.isArray(r.t)||r.t.some(t=>!Number.isSafeInteger(t)))throw Error('Invalid index row')
   const v=vectorBytes(r.v)
   index.set(r.n,{...r,v})
 }
 return index
}
export function rank(index,{q,offset=0,count=12}){
 const vec=vectorBytes(q.v),query=new Set(q.t)
 const n=index.size,df=new Map()
 for(const r of index.values())for(const token of r.t)if(query.has(token))df.set(token,1+(df.get(token)||0))
 const weights=new Map([...query].map(k=>[k,Math.log(1+(n+.5)/((df.get(k)||0)+.5))]))
 const sum=[...weights.values()].reduce((a,b)=>a+b,0)||1,top=new Map()
 for(const r of index.values()){
   if(r.v.length!==vec.length)continue
   let dot=0,terms=0
   for(let j=0;j<vec.length;j++)dot+=r.v[j]*vec[j]
   for(const token of r.t)terms+=weights.get(token)||0
   const semantic=dot/16129
   if(semantic<.18&&!terms)continue
   const score=.76*semantic+.24*terms/sum
   if(!top.has(r.s)||top.get(r.s).score<score)top.set(r.s,{s:r.s,n:r.n,i:r.i,score})
 }
 const matches=[...top.values()].sort((a,b)=>b.score-a.score||b.s-a.s)
 return {total:matches.length,rows:matches.slice(offset,offset+count)}
}
