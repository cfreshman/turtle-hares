import {createRequire} from 'node:module'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import modelPaths from '../config/model-paths.cjs'

export const recallDimensions=384
const chunkSize=126, overlap=24
export function recallChunks(ids,cls,sep){
  const chunks=[]
  for(let start=0;start<ids.length||!chunks.length;start+=chunkSize-overlap){
    chunks.push([cls,...ids.slice(start,start+chunkSize),sep])
    if(start+chunkSize>=ids.length)break
  }
  return chunks
}

// Cache identity covers exact installed model + tokenizer bytes and the pooling/chunk policy.
export async function loadRecallEmbedding({localAppData=process.env.LOCALAPPDATA,weights=join(modelPaths({localAppData}).dream,'semantics')}={}){
  const use=createRequire(join(localAppData,'OrbitLocal','dream','semantics','package.json'))
  const ort=use('onnxruntime-node')
  const {Tokenizer}=use('@huggingface/tokenizers')
  const filenames=['model_quantized.onnx','tokenizer.json','tokenizer_config.json']
  const hash=createHash('sha256')
  for(const name of filenames)hash.update(name).update(readFileSync(join(weights,name)))
  const tag='all-MiniLM-L6-v2:onnx-quantized:384:mean-l2:chunks126-overlap24:max-v1:'+hash.digest('hex')
  const tokenizer=new Tokenizer(use(join(weights,filenames[1])),use(join(weights,filenames[2])))
  const cls=tokenizer.token_to_id('[CLS]'),sep=tokenizer.token_to_id('[SEP]')
  if(!Number.isInteger(cls)||!Number.isInteger(sep))throw Error('Invalid local tokenizer')
  const model=await ort.InferenceSession.create(join(weights,filenames[0]),{intraOpNumThreads:2,interOpNumThreads:1,executionProviders:['cpu']})
  async function encode(text,signal){
    const ids=tokenizer.encode(text,{add_special_tokens:false}).ids
    const vectors=[]
    for(const chunk of recallChunks(ids,cls,sep)){
      signal.throwIfAborted()
      const n=chunk.length
      const tensor=a=>new ort.Tensor('int64',BigInt64Array.from(a,BigInt),[1,n])
      const inputs={input_ids:tensor(chunk),attention_mask:tensor(chunk.map(()=>1)),token_type_ids:tensor(chunk.map(()=>0))}
      let outputs
      try{
        outputs=await model.run(inputs)
        signal.throwIfAborted()
        const hidden=outputs.last_hidden_state
        if(!hidden||hidden.dims.length!==3||hidden.dims[0]!==1||hidden.dims[1]!==n||hidden.dims[2]!==recallDimensions)throw Error('Unexpected local embedding shape')
        const vec=Array(recallDimensions).fill(0)
        for(let i=0;i<hidden.data.length;i++)vec[i%recallDimensions]+=hidden.data[i]
        const norm=Math.hypot(...vec)
        if(!norm||!Number.isFinite(norm))throw Error('Invalid local embedding')
        vectors.push(vec.map(x=>x/norm))
      }finally{
        for(const t of Object.values(inputs))t.dispose()
        for(const t of Object.values(outputs??{}))t.dispose()
      }
    }
    return vectors
  }
  return {tag,encode}
}
let loaded
export function localRecallEmbedding(){
  return loaded??=(loadRecallEmbedding().catch(error=>{loaded=undefined;throw error}))
}
