"""Offline 384-dimensional Sentence Transformers embeddings. Reads stdin only."""
import json, pathlib, sys
import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer

ROOT=pathlib.Path(__file__).resolve().parent/'model'
MODEL='sentence-transformers/all-MiniLM-L6-v2@826711e54e001c83835913827a843d8dd0a1def9:onnx-mean-l2-v1'
def embed(texts):
    tokenizer=Tokenizer.from_file(str(ROOT/'tokenizer.json'))
    tokenizer.enable_truncation(max_length=256)
    tokenizer.enable_padding()
    inputs=tokenizer.encode_batch(texts)
    values={'input_ids':np.array([x.ids for x in inputs],dtype=np.int64),
            'attention_mask':np.array([x.attention_mask for x in inputs],dtype=np.int64),
            'token_type_ids':np.array([x.type_ids for x in inputs],dtype=np.int64)}
    opts=ort.SessionOptions(); opts.intra_op_num_threads=2; opts.inter_op_num_threads=1
    session=ort.InferenceSession(str(ROOT/'model.onnx'),sess_options=opts,providers=['CPUExecutionProvider'])
    outputs=session.run(None,{i.name:values[i.name] for i in session.get_inputs()})
    sequence=next((x for x in outputs if x.ndim==3 and x.shape[-1]==384),None)
    if sequence is None:
        raise RuntimeError('Expected token embeddings from pinned ONNX model')
    mask=values['attention_mask'][...,None]
    vector=(sequence*mask).sum(axis=1)/mask.sum(axis=1)
    vector=vector/np.linalg.norm(vector,axis=-1,keepdims=True)
    if not np.isfinite(vector).all():raise RuntimeError('Embedding not finite')
    return [dict(model=MODEL,values=v.tolist()) for v in vector]
if __name__=='__main__':
    raw=sys.stdin.buffer.read(50000)
    texts=json.loads(raw)
    if not isinstance(texts,list) or not 1<=len(texts)<=16 or any(not isinstance(t,str) or not 1<=len(t)<=3000 for t in texts):
        raise ValueError('Invalid embedding batch')
    print(json.dumps(embed(texts),separators=(',',':')))
