import os,sys
from pathlib import Path
base=Path(os.environ['TH_NEUTRINO_HOME']).expanduser().resolve()
os.environ['FERMION_HOME']=str(base/'fermion-home')
os.environ['HF_HOME']=str(base/'hf-cache')
os.environ['HF_HUB_OFFLINE']='1'
os.environ['TRANSFORMERS_OFFLINE']='1'
from fermion.cli import main
key=(base/'pi-server-auth').read_text().strip()
sys.argv=['fermion','serve','neutrino-2','--host','127.0.0.1','--port',os.environ.get('TH_NEUTRINO_PORT','18769'),'--ctx',os.environ.get('TH_NEUTRINO_CONTEXT','131072'),'--kv','compact','--effort','high','--api-key',key]
main()
