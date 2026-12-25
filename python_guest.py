"""Trusted Wasmtime host. The project is read by WASI CPython, never by native Python's import path."""
import os, sys
from pathlib import Path
root = Path(os.environ['LOCALAPPDATA'])/'OrbitLocal'
sys.path.insert(0,str(root/'wasm-lib'))
import wasmtime as w
runtime=root/'python-wasi'
os.environ['RAYON_NUM_THREADS']='3'
cfg=w.Config()
cfg.cache=True
engine=w.Engine(cfg)
module=w.Module.from_file(engine,str(runtime/'python.wasm'))
store=w.Store(engine)
store.set_limits(memory_size=192*1024*1024,tables=8,instances=4)
wasi=w.WasiConfig()
wasi.argv=['python','-B','-S','-u',sys.argv[2]]
wasi.env=[('PYTHONHOME','/'),('PYTHONPATH','.'),('PYTHONIOENCODING','utf-8')]
wasi.preopen_dir(str(runtime/'lib'),'/lib',fs_mutable=False)
wasi.preopen_dir(sys.argv[1],'.',fs_mutable=False)
wasi.inherit_stdout()
wasi.inherit_stderr()
store.set_wasi(wasi)
link=w.Linker(engine)
link.define_wasi()
try:
    link.instantiate(store,module).exports(store)['_start'](store)
except w.ExitTrap as e:
    sys.exit(e.code)
except w.Trap:
    print('Python execution trapped in WebAssembly.',file=sys.stderr)
    sys.exit(1)
