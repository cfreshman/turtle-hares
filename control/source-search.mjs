// Literal, case-insensitive lookup with a separate set of related lines.
// The caller supplies only files in the current candidate's read scope.
const lower=s=>s.normalize('NFKC').toLowerCase()
const words=s=>lower(s.replace(/([a-z])([A-Z])/g,'$1 $2')).match(/[\p{L}\p{N}]+/gu)||[]
const root=s=>s.length>=5?s.replace(/(?:ing|ers?|ed|es|s)$/,'').replace(/e$/,''):s
const skip=new Set(['and','the','with','for','from','how','that','what','this','who','will','your','when','file','are','with','does','can','should','which','where'])
export function sourceSearch(text,files){
 const query=lower(text.trim())
 const keys=[...new Set(words(text).filter(t=>t.length>2&&!skip.has(t)).map(root))].slice(0,9)
 let exact=0
 const perFile=[]
 for(const {path,content} of files){
   const rows=[]
   let n=0
   for(const line of content.split('\n')){
     n++
     const normalized=lower(line)
     const index=normalized.indexOf(query)
     let pos=index,score=index>=0?1:0
     if(index<0&&keys.length){
       const tokens=new Set(words(line).map(root))
       const found=keys.filter(k=>tokens.has(k))
       score=found.length/keys.length
       if(!found.length||score<.4)continue
       pos=normalized.indexOf(found[0])
     }
     if(!score)continue
     if(index>=0)exact++
     const start=Math.max(0,pos-100)
     rows.push({path,line:n,excerpt:line.slice(start,start+270).trim(),exact:index>=0,score})
     if(rows.length>=32){
       rows.sort((a,b)=>Number(b.exact)-Number(a.exact)||b.score-a.score||a.line-b.line)
       rows.length=10
     }
   }
   if(rows.length)perFile.push(rows.sort((a,b)=>Number(b.exact)-Number(a.exact)||b.score-a.score||a.line-b.line))
 }
 const matches=[],related=[]
 for(let i=0;i<10&&matches.length+related.length<10;i++){
   const round=perFile.map(rows=>rows[i]).filter(Boolean).sort((a,b)=>Number(b.exact)-Number(a.exact)||b.score-a.score)
   for(const row of round){
     if(matches.length+related.length===10)break
     const entry={path:row.path,line:row.line,excerpt:row.excerpt}
     if(row.exact)matches.push(entry)
     else if(related.length<5)related.push(entry)
   }
 }
 return {matches,related,more:exact>matches.length,...(!matches.length?{hint:related.length?'No exact match. Related lines share words. Check the excerpt before drawing a conclusion.':'No matching lines. Try a shorter term or read the relevant file.'}:{})}
}
