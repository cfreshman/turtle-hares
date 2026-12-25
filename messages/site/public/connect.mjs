const $=id=>document.getElementById(id)
const modes={
 codex:'Uses the signed-in Codex conversation with shell, file editing and tests enabled in ~/dev/turtle-hares. Check Terminal for permission requests. Idle time uses no model calls.',
 'codex-local':'Runs Codex with workspace tools and an installed Ollama model. Use a model that supports Codex tools. Open Ollama first.',
 local:'Uses a model already running in llama.cpp on port 8080 or installed in Ollama on port 11434. Tasks run on this computer with no cloud fallback.'
}
let hash
function setup(first){
 $('pairing').hidden=!first;$('reuse').hidden=first
 $('new').setAttribute('aria-pressed',String(first))
 $('returning').setAttribute('aria-pressed',String(!first))
}
$('new').onclick=()=>setup(true)
$('returning').onclick=()=>setup(false)
setup(location.hash==='#new')
$('pick').checked=location.hash==='#chat'
$('full').checked=location.hash==='#full'
const mode=$('runtime')
function draw(){
 const choice=mode.value
 if(!Object.hasOwn(modes,choice))return
 $('description').textContent=modes[choice]
 $('chatHint').hidden=$('pickRow').hidden=choice!=='codex'
 $('access').hidden=choice!=='codex'
 const full=choice==='codex'&&$('full').checked
 $('accessNote').textContent=full?'Full access lets assigned Codex work read and change files across this Mac account, run commands, and use the network. Only use it with a trusted desktop.':'Codex can edit the project folder and run tests. Check Terminal for requests that need permission.'
 $('access').classList.toggle('full',full)
 document.querySelector('[data-copy="startCommand"]').lastChild.textContent=full?'Copy full access command':'Copy start command'
 if(!hash)return
 const get=[
   '(set -eu',
   'command -v node >/dev/null || { echo "Install Node.js 22 or later"; exit 1; }',
   'node -e \'if (Number(process.versions.node.split(".")[0])<22) process.exit(1)\' || { echo "Update Node.js to 22 or later"; exit 1; }',
   'd=$(mktemp -d)',
   'f="$d/turtle-hares-worker.mjs"',
   'curl -fsS --proto "=https" '+JSON.stringify(new URL('/turtle-hares-worker.mjs',location.origin).href)+' -o "$f"',
   'echo "'+hash+'  $f" | shasum -a 256 -c -'
 ]
 const command=steps=>[...get,...steps,')'].join('\n')
 $('startCommand').textContent=command(['node "$f" work '+choice+(choice==='codex'&&$('pick').checked?' --choose':'')+(full?' --full-access':'')])
 $('pair').textContent=command(['node "$f" pair'])
 $('inspect').textContent=command(['node "$f" inspect'])
 $('mcp').textContent=command(['dir="$HOME/.config/turtle-hares"','mkdir -p -m 700 "$dir"','cp "$f" "$dir/turtle-hares-worker.mjs"','codex mcp add turtle-hares-board -- node "$dir/turtle-hares-worker.mjs" mcp'])
}
mode.onchange=()=>{draw();$('feedback').textContent=''}
$('pick').onchange=mode.onchange
$('access').onchange=mode.onchange
window.addEventListener('hashchange',()=>{
 setup(location.hash==='#new')
 $('pick').checked=location.hash==='#chat'
 if(location.hash==='#full')$('full').checked=true
 else document.querySelector('input[value="workspace"]').checked=true
 draw()
})
draw()
for(const b of document.querySelectorAll('[data-copy]')){
 b.disabled=true
 b.onclick=async()=>{
   const value=$(b.dataset.copy)
   try{
     await navigator.clipboard.writeText(value.textContent)
     $('feedback').textContent='Copied. Paste it into Terminal on this Mac.'
     if(b.dataset.copy!=='startCommand'){
       const text=b.lastChild,old=text.textContent
       text.textContent='Copied'
       setTimeout(()=>{text.textContent=old},1800)
     }
   }catch{
     const details=value.closest('details')
     if(details)details.open=true
     const range=document.createRange();range.selectNodeContents(value)
     const selection=getSelection()
     selection.removeAllRanges();selection.addRange(range)
     $('feedback').textContent='Select the command and copy it.'
   }
 }
}
try{
 const r=await fetch('/connector.sha256',{cache:'no-store',redirect:'error'})
 const digest=(await r.text()).trim()
 if(!r.ok||!/^[a-f0-9]{64}$/.test(digest))throw Error()
 hash=digest;draw()
 for(const b of document.querySelectorAll('[data-copy]'))b.disabled=false
}catch{$('feedback').textContent='Could not verify the current download. Reload the page to try again.'}
