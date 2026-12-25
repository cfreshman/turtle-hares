'use strict';
// Keep the recognizer loaded between short dictations, with a fresh stream per recording.
const {join}=require('node:path')
const {OnlineRecognizer}=require('sherpa-onnx-node')
const modelPaths=require('../config/model-paths.cjs')
const root=join(modelPaths().speech,'sherpa-onnx-nemo-streaming-fast-conformer-transducer-en-80ms-int8')
const file=n=>join(root,n)
const model=new OnlineRecognizer({
  featConfig:{sampleRate:16000,featureDim:80},
  modelConfig:{transducer:{encoder:file('encoder.int8.onnx'),decoder:file('decoder.int8.onnx'),joiner:file('joiner.int8.onnx')},
    tokens:file('tokens.txt'),provider:'cpu',numThreads:3,debug:0},
  enableEndpoint:false,decodingMethod:'greedy_search'
})
let stream,session,previous='',part=-1
process.on('message',m=>{
 if(!m||typeof m.session!=='string')return
 if(m.reset){stream=null;session=null;return}
 if(m.finish){
   if(!stream||session!==m.session)return
   stream.acceptWaveform({sampleRate:16000,samples:new Float32Array(9600)})
   stream.inputFinished()
   while(model.isReady(stream))model.decode(stream)
   const body=model.getResult(stream).text.trim()
   if(body)process.send?.({session,part:part+1,kind:'preview',body:body.slice(0,5200),final:true})
   stream=null;session=null;return
 }
 if(m.session!==session){session=m.session;stream=model.createStream();previous='';part=-1}
 if(!m.samples||m.part<=part)return
 part=m.part
 const raw=Buffer.from(m.samples,'base64url')
 if(raw.length>16800||raw.length%2||!raw.length)return
 const data=new Float32Array(raw.length/2)
 for(let i=0;i<data.length;i++)data[i]=raw.readInt16LE(2*i)/32768
 stream.acceptWaveform({sampleRate:16000,samples:data})
 while(model.isReady(stream))model.decode(stream)
 const body=model.getResult(stream).text.trim()
 if(body&&body!==previous){previous=body;process.send?.({session,part,kind:'preview',body:body.slice(0,5200)})}
})
process.on('disconnect',()=>process.exit(0))
