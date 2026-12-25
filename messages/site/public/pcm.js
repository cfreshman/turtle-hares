class PhoneInput extends AudioWorkletProcessor{
 constructor(){
  super();this.buffer=new Float32Array(2048);this.n=0;this.done=false
  this.port.onmessage=e=>{if(e.data==='finish'){this.done=true;this.flush();this.port.postMessage('finished')}}
 }
 flush(){if(!this.n)return;const out=this.buffer.slice(0,this.n);this.port.postMessage(out,[out.buffer]);this.n=0}
 process(inputs){
  if(this.done)return false
  const samples=inputs[0]?.[0]
  if(samples)for(let i=0;i<samples.length;i++){this.buffer[this.n++]=samples[i];if(this.n===this.buffer.length)this.flush()}
  return true
 }
}
registerProcessor('th-mic',PhoneInput)
