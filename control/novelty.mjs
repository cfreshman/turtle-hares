import modelPaths from '../config/model-paths.cjs'
// Local comparison. Recall may also send sealed, quantized search vectors to the paired indexing station.
import {createRequire} from 'node:module'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
const dir=join(process.env.LOCALAPPDATA,'OrbitLocal','dream','semantics')
const use=createRequire(join(dir,'package.json'))
const weights=join(modelPaths().dream,'semantics')
const cache=new Map()
let loaded
async function load(){
 const ort=use('onnxruntime-node')
 const {Tokenizer}=use('@huggingface/tokenizers')
 const tokenizer=new Tokenizer(use(join(weights,'tokenizer.json')),use(join(weights,'tokenizer_config.json')))
 const model=await ort.InferenceSession.create(join(weights,'model_quantized.onnx'),{intraOpNumThreads:2,interOpNumThreads:1,executionProviders:['cpu']})
 return {model,tokenizer,ort}
}
export async function embed(text,signal){
 const id=createHash('sha256').update(text).digest('hex')
 if(cache.has(id))return cache.get(id)
 const {model,tokenizer,ort}=await (loaded??=load())
 signal.throwIfAborted()
 const ids=tokenizer.encode(text.slice(0,500)).ids.slice(0,126)
 const n=ids.length
 const tensor=a=>new ort.Tensor('int64',BigInt64Array.from(a,BigInt),[1,n])
 const result=await model.run({input_ids:tensor(ids),attention_mask:tensor(ids.map(()=>1)),token_type_ids:tensor(ids.map(()=>0))})
 const hidden=result.last_hidden_state
 const vec=new Float32Array(hidden.dims[2]),values=hidden.data
 for(let i=0;i<values.length;i++)vec[i%vec.length]+=values[i]
 hidden.dispose()
 const norm=Math.hypot(...vec)
 for(let i=0;i<vec.length;i++)vec[i]/=norm
 if(cache.size>=120)cache.delete(cache.keys().next().value)
 cache.set(id,vec)
 return vec
}
export async function similarity(idea,history,signal){
 const phrase=idea.replace(/^What if we /i,'')
 const vectors=[await embed(phrase,signal)]
 if(phrase.includes('?'))vectors.push(await embed(phrase.split('?')[0],signal))
 let best=0
 for(const text of history){
   signal.throwIfAborted()
   const old=await embed(text.replace(/^What if we /i,''),signal)
   for(const v of vectors)best=Math.max(best,v.reduce((sum,x,i)=>sum+x*old[i],0))
 }
 return best
}
