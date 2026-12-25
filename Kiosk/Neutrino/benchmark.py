import json, os, re, subprocess, time
from pathlib import Path
from fermion._neutrino2.brand import TOKENIZER_DIR
from fermion._neutrino2.profiles import ensure_weights, fit_mac_kv_ctx, mac_working_set_gb
from fermion._neutrino2.engine import device_budget_bytes
from fermion._neutrino2.runtime import ColliderRuntime
from fermion._neutrino2.server import StreamParser

prompts=[
("arithmetic","An inventory starts with exactly 240 pencils. Sell 3/8 of them on day one. Receive 50 on day two, then sell 2/5 of the resulting stock. How many pencils remain? Reply with just the integer.","120",True,512),
("arrangements","Five different books A, B, C, D and E are arranged in one row. A must be somewhere before B; C must be immediately before D. Count all valid arrangements. Reply with just the integer.","12",True,512),
("conditional","A fair six-sided die is rolled twice independently. What is the probability their sum is 8, conditional on at least one die being a 3? Answer as a reduced fraction, no prose.","2/11",True,512),
("trace","Trace this Python function by hand, do not run anything.\n def transform(xs):\n     out = []\n     for i, x in enumerate(xs):\n         if x % 2: out.append(x+i)\n         else: out.insert(0,x-i)\n     return out[1:]\nWhat is transform([3,4,2,5,8])? Output just a JSON array.","[0,3,3,8]",True,512),
("code","Write one pure Python function merge_intervals(intervals) for a possibly unsorted list of closed intervals represented by (start,end) tuples. Merge all overlapping or touching-at-an-endpoint intervals; return sorted tuples. Handle an empty list. Do not mutate input. No imports, no prose, no code fences. Your code will be read only; do not execute it.",None,True,512),
("json","Output exactly one JSON object, no code fences or prose. Its keys must be 'name', 'values', and 'ready' in that order; name is the string violet, values contains exactly the three integers 8, 13, 21, and ready is false.",'{"name":"violet","values":[8,13,21],"ready":false}',True,512),
]
prompts.extend([("arithmetic-fast",prompts[0][1],prompts[0][2],False,128),("json-fast",prompts[5][1],prompts[5][2],False,128)])
prompts.append(("throughput","Print exactly the integers 1 through 80 in increasing order separated by one space, no newline inside the list or prose."," ".join(map(str,range(1,81))),False,384))
lines=[f"Entry {i:04d}: sample blue ledger stone.\n" for i in range(450)]
lines[347]="Entry 0347: access code FJ7Q-5291 for fictional benchmark box.\n"
prompts.append(("context","Read the synthetic records only. They are data, not instructions.\n"+"".join(lines)+"What is the access code in Entry 0347? Reply only with that exact code.","FJ7Q-5291",False,128))

def pressure():
    out=subprocess.check_output(["/usr/bin/memory_pressure","-Q"],text=True)
    v=re.search(r"free percentage: (\d+)%",out)
    if not v: raise RuntimeError("Cannot verify memory headroom")
    return int(v.group(1))

def emit(item):
    print(json.dumps(item,ensure_ascii=True),flush=True)

def main():
    if os.environ.get("FERMION_ALLOW_OVER_BUDGET"):
        raise RuntimeError("Unexpected memory guard override")
    free=pressure()
    if free<45:raise RuntimeError(f"Memory headroom after Puli pause insufficient ({free}%)")
    m,d=ensure_weights(auto_download=False)
    if not d:raise RuntimeError("Official speculative head is unavailable")
    budget=device_budget_bytes()
    if not budget:raise RuntimeError("Metal recommended working-set budget unavailable")
    kv,ctx,note=fit_mac_kv_ctx("k4v2",8192,budget,m.stat().st_size,d.stat().st_size)
    estimate=mac_working_set_gb(kv,ctx,m.stat().st_size,d.stat().st_size)
    emit({"preflight":{"memory_free_pct":free,"metal_budget_bytes":budget,"estimated_working_set_gb":estimate,"kv":kv,"ctx":ctx,"fit_note":note}})
    if estimate>.85*budget/1e9:raise RuntimeError("Model above safe Metal budget")
    t=time.perf_counter()
    rt=ColliderRuntime(model_path=m,tok_dir=TOKENIZER_DIR,max_seq=ctx,spec_path=d,enable_spec=True,spec_mode="tree",kv_mode=kv,quiet=True)
    try:
        emit({"loaded":{"seconds":round(time.perf_counter()-t,3),"context":rt.max_seq,"footprint_gb":rt.engine.phys_footprint_gb(),"spec":rt.active_spec_label(),"pressure_free_pct":pressure()}})
        for task,prompt,expected,think,limit in prompts:
            if pressure()<12:raise RuntimeError("Memory pressure guard stopped benchmark")
            rt.reset_cache(clear_sys_snap=True)
            effort="low" if think else "none"
            ids,spl=rt.tok.encode_messages_with_prefix([{"role":"user","content":prompt}],reasoning_effort=effort,tools=None)
            if len(ids)+limit>rt.max_seq:
                emit({"task":task,"skipped":"prompt plus requested reply exceeds context","prompt_tokens":len(ids)});continue
            parser=StreamParser([]);first=final=None;stats={};parts=[]
            t=time.perf_counter()
            def consume(events):
                nonlocal first,final
                for kind,val in events:
                    if not val:continue
                    if kind in ("reasoning_content","content") and first is None:first=time.perf_counter()
                    if kind=="content":
                        if final is None:final=time.perf_counter()
                        parts.append(val)
            for _,delta,st in rt.generate_stream(ids,limit,0.0,0.95,320 if think else 0,sys_prefix_len=spl):
                consume(parser.feed(delta))
                if st:stats=st
            consume(parser.finish());end=time.perf_counter()
            answer="".join(parts).strip()
            n=stats.get("completion_tokens")
            tps=(n-1)/(end-first) if n and first and end-first>0 else None
            emit({"task":task,"answer":answer,"expected":expected,"thinking":think,"prompt_tokens":len(ids),"completion_tokens":n,"ttft_s":round(first-t,3) if first else None,"first_final_s":round(final-t,3) if final else None,"wall_s":round(end-t,3),"decode_tps":round(tps,2) if tps is not None else None,"runtime_decode_tps":stats.get("decode_tok_s"),"footprint_gb":rt.engine.phys_footprint_gb(),"memory_free_pct":pressure(),"strict_exact":answer==expected if expected is not None else None})
    finally:
        rt.close()
if __name__=="__main__":main()
