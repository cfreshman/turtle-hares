"""Local CPU speech rendering from the recording selected by the paired owner."""
import os,sys,json,contextlib,io,time
from pathlib import Path
root=Path(__file__).resolve().parents[1]/'work'/'lux-tts'
os.environ.update(HF_HUB_OFFLINE='1',TRANSFORMERS_OFFLINE='1',HF_HUB_DISABLE_TELEMETRY='1',HF_HOME=str(root/'hf'))
sys.path.insert(0,str(root/'source'))
def part_speed(engine,prompt,text,speed):
 # The CPU encoder divides the combined reference and new text duration
 # by speed, then trims the full unscaled reference. Scale just the new
 # portion so that a long sample cannot consume the start of a short line.
 ref=len(prompt['prompt_tokens'][0])
 words=len(engine.tokenizer.texts_to_token_ids([text])[0])
 if not ref or not words:raise ValueError('Missing speech tokens')
 return (ref+words)/(ref+words/(1.3*speed))/1.3

def render(ref,parts,output):
 import torch,numpy as np,soundfile as sf
 torch.set_num_threads(4)
 import zipvoice.modeling_utils as runtime
 from zipvoice.luxvoice import LuxTTS
 # All weights have been installed locally. The upstream CPU loader otherwise
 # resolves two hub names, even when a local model directory is supplied.
 real=runtime.pipeline
 runtime.snapshot_download=lambda *args,**kwargs:str(root/'models'/'lux')
 runtime.pipeline=lambda task,**kwargs:real(task,model=str(root/'models'/'whisper'),device='cpu')
 engine=LuxTTS(device='cpu',threads=4)
 with torch.inference_mode():
  prompt=engine.encode_prompt(str(ref),duration=30)
  track=[];position=0;cues=[]
  for part in parts:
   a=engine.generate_speech(part['text'],prompt,num_steps=4,speed=part_speed(engine,prompt,part['text'],part.get('speed',1.0)))
   a=a.detach().cpu().numpy().astype(np.float32).reshape(-1)
   if not np.isfinite(a).all() or a.size<2000:raise ValueError('Invalid speech')
   cues.append({'text':part['text'],'start':position/48000,'end':(position+a.size)/48000})
   pause=int(48*part.get('pauseMs',220))
   position+=a.size+pause;track.extend((a,np.zeros(pause,dtype=np.float32)))
  sf.write(str(output),np.concatenate(track),48000,subtype='PCM_16')
  return cues
if __name__=='__main__':
 parts=json.loads(sys.stdin.buffer.read())
 with contextlib.redirect_stdout(io.StringIO()):
  cues=render(Path(sys.argv[1]),parts,sys.argv[2])
 sys.stdout.buffer.write(json.dumps(cues).encode('utf-8'))
