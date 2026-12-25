import {machine as thMachineConfig} from "../config/machines.mjs"
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {filesAt} from '../messages/library-files.mjs'

const base=()=>(process.env.TURTLE_LIBRARY_HOME||(thMachineConfig.windowsDevDirectorySlash+"/101GB"))+'-operations'
const checked=(ok,reason)=>{if(!ok)throw Error(reason)}
const sha=x=>createHash('sha256').update(x).digest('hex')
const dim=100
let embedding
const memo=new Map()
export async function readMap(edition){
 checked(['1gb','100gb'].includes(edition),'Choose an edition.')
 // The working map belongs to the 1 GB library. Large-edition planning
 // stays outside its package until the whole first edition is verified.
 let data
 if(edition==='1gb'){
   const files=filesAt(process.env.TURTLE_LIBRARY_HOME||(thMachineConfig.windowsDevDirectorySlash+"/101GB"))
   const path='1gb/reference/map-01.json',meta=await files.stat(path)
   checked(meta.hash&&meta.bytes<=2000000,'The active topic map is unavailable.')
   const cache=memo.get(edition)
   if(cache?.id===meta.hash)return cache.map
   const chunks=[]
   for(let off=0;off<meta.bytes;){
     const part=await files.read(path,off)
     checked(part.length>0,'The map changed. Retry.');chunks.push(part);off+=part.length
   }
   data=Buffer.concat(chunks);checked(sha(data)===meta.hash,'The map changed. Retry.')
 }else data=await readFile(join(base(),edition,'reference-plan','map.json'))
 const id=sha(data),prev=memo.get(edition)
 if(prev?.id===id)return prev.map
 const map=JSON.parse(data)
 checked(map.format==='101/map/1'&&map.edition===edition&&map.nodes?.root,'No valid map for this edition.')
 const reached=new Set()
 function visit(path){
   const item=map.nodes[path]
   checked(item&&!reached.has(path)&&item.name&&Array.isArray(item.kids),'Invalid map node.')
   reached.add(path)
   for(const kid of item.kids){
     checked(kid.slice(0,kid.lastIndexOf('/'))===path,'Invalid branch.')
     visit(kid)
   }
   for(const ref of [...item.before||[],...item.next||[]])checked(Object.hasOwn(map.nodes,ref),'Invalid related topic.')
 }
 visit('root')
 checked(reached.size===Object.keys(map.nodes).length,'Unreachable map node.')
 memo.set(edition,{id,map})
 return map
}

export function localWordVectors(){return embedding??=load().catch(e=>{embedding=null;throw e})}
async function load(){
 const folder=join(base(),'semantics')
 const [words,binary,meta]=await Promise.all(['words.json','glove.100.f32','source.json'].map(f=>readFile(join(folder,f))))
 const ref=JSON.parse(meta)
 checked(sha(words)===ref.words&&sha(binary)===ref.vectors,'Invalid local word vectors.')
 const vocabulary=JSON.parse(words)
 checked(binary.length===vocabulary.length*4*dim,'Unexpected vector dimensions.')
 const ids=new Map(vocabulary.map((w,i)=>[w,i]))
 return {vocabulary,ids,table:new Float32Array(binary.buffer,binary.byteOffset,binary.length/4),index:new WeakMap()}
}
function normalize(v){
 const norm=Math.hypot(...v)
 if(norm<1e-9)return
 for(let i=0;i<v.length;i++)v[i]/=norm
 return v
}
function parse(model,query){
 const vector=new Float32Array(dim),matched=new Set(),missing=[]
 let sign=1
 for(const word of query.toLowerCase().replaceAll('−','-').match(/[a-z0-9']+|[+-]/g)||[]){
   if(word==='+'||word==='-'){sign=word==='-'?-1:1;continue}
   if(/^(?:of|the|to|is|for|what|a|an|on|by|and|or|in|how|with|from|do|does|we|you|when|why|at)$/.test(word))continue
   const j=model.ids.get(word)
   if(j===undefined){missing.push(word);sign=1;continue}
   matched.add(j)
   for(let i=0;i<dim;i++)vector[i]+=sign*model.table[j*dim+i]
   sign=1
 }
 return {vector:normalize(vector),matched,missing}
}
const dot=(a,b,offset=0)=>{let n=0;for(let i=0;i<dim;i++)n+=a[i]*b[offset+i];return n}
function closestWords(model,v,skip){
 const top=[]
 for(let i=0;i<model.vocabulary.length;i++){
   if(skip.has(i))continue
   const score=dot(v,model.table,i*dim)
   if(top.length===8&&score<=top[7].score)continue
   const word=model.vocabulary[i]
   if(!/^[a-z][a-z'-]+$/.test(word))continue
   top.push({word,score});top.sort((a,b)=>b.score-a.score)
   if(top.length>8)top.pop()
 }
 return top.map(x=>x.word)
}
const up=k=>k==='root'?null:k.slice(0,k.lastIndexOf('/'))
export async function navigate101({edition,node='root',query}){
 const map=await readMap(edition)
 checked(typeof node==='string'&&Object.hasOwn(map.nodes,node),'Choose an existing path in this edition.')
 const item=map.nodes[node],parent=up(node)
 const describe=k=>({node:k,name:map.nodes[k].name,children:map.nodes[k].kids.length,article:map.nodes[k].doc||null})
 const result={edition,...describe(node),parent:parent?describe(parent):null,
   siblings:parent?map.nodes[parent].kids.filter(k=>k!==node).map(describe):[],children:item.kids.map(describe),
   before:(item.before||[]).map(describe),next:(item.next||[]).map(describe)}
 if(query===undefined)return result
 checked(typeof query==='string'&&query.trim().length&&query.length<=140,'Use a word, short phrase or word arithmetic.')
 const model=await localWordVectors()
 const {vector,matched,missing}=parse(model,query)
 const word=query.trim().toLowerCase()
 if(map.dictionary&&Object.hasOwn(map.dictionary,word))result.word={word,meanings:map.dictionary[word]}
 result.model='GloVe 6B · 100d · local'
 result.unknown=missing
 if(!vector)return {...result,words:[],nearest:[]}
 let index=model.index.get(map)
 if(!index){
   index=Object.entries(map.nodes).filter(([k])=>k!=='root').map(([k,n])=>{
     // Normalize regular plural title words before comparing to dictionary headwords.
     const phrase=n.name.toLowerCase().replaceAll('-',' ').replace(/\b([a-z]{3,})s\b/g,(all,stem)=>
       !/(ss|is|us)$/.test(all)&&model.ids.has(stem)?stem:all)
     const v=parse(model,phrase).vector
     return {k,v}
   }).filter(x=>x.v)
   model.index.set(map,index)
 }
 result.nearest=index.filter(x=>x.k!==node).map(({k,v})=>({node:k,score:dot(vector,v)})).sort((a,b)=>b.score-a.score).slice(0,7)
   .map(({node:k,score})=>({...describe(k),similarity:+score.toFixed(4)}))
 result.entries=Object.keys(map.dictionary||{}).flatMap(word=>{
   const id=model.ids.get(word)
   if(id===undefined||matched.has(id))return []
   const similarity=dot(vector,model.table,id*dim)
   return similarity>=.28?[{word,similarity:+similarity.toFixed(4)}]:[]
 }).sort((a,b)=>b.similarity-a.similarity).slice(0,5)
 result.words=closestWords(model,vector,matched)
 return result
}
