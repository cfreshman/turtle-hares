'use strict';
// Weight location is owner-local. Runtime executables, databases, archives,
// configuration, and caches keep their existing installation paths.
const {join,isAbsolute}=require('node:path')
const {homedir}=require('node:os')
const machine=require('./machines.cjs')
module.exports=function modelPaths({root=machine.modelWeightsRoot,localAppData=process.env.LOCALAPPDATA,home=homedir(),ollamaRoot=process.env.OLLAMA_MODELS}={}){
 const legacy=join(localAppData||home,'OrbitLocal')
 if(root!==undefined&&root!==null&&root!==''){
  if(typeof root!=='string'||!isAbsolute(root))throw Error('modelWeightsRoot must be an absolute local directory.')
  return Object.freeze({llm:join(root,'llm'),speech:join(root,'speech'),dream:join(root,'dream'),tts:join(root,'tts'),ollama:join(root,'ollama')})
 }
 return Object.freeze({llm:legacy,speech:join(legacy,'speech'),dream:join(legacy,'dream'),tts:join(legacy,'backup','speech','model'),ollama:ollamaRoot||join(home,'.ollama','models')})
}
