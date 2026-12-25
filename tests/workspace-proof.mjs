import {strict as assert} from 'node:assert'
import {execFileSync} from 'node:child_process'
import {mkdtemp,readFile,writeFile,readdir} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {proveWorkspace} from '../messages/workspace-proof.mjs'
import {workspaceDirectory} from '../messages/mac-conversation.mjs'
const workspace=await mkdtemp(resolve('work/mac-test-'))
const root=await workspaceDirectory(workspace)
const signal=AbortSignal.timeout(30000)
let count=0
const doTask=async prompt=>{
 const name=prompt.match(/\.turtle-hares-check-[a-z0-9]{6}/i)[0],dir=join(root,name)
 const raw=await readFile(join(dir,'seed.txt'),'utf8')
 assert(!prompt.includes(raw))
 await writeFile(join(dir,'answer.txt'),raw,{flag:'wx'})
 const run=()=>execFileSync(process.execPath,['check.mjs'],{cwd:dir,windowsHide:true,encoding:'utf8'})
 assert.match(run(),/First check passed/);count++
 await writeFile(join(dir,'answer.txt'),raw.toUpperCase())
 assert.match(run(),/Second check passed/);count++
 return 'Done'
}
const check=await proveWorkspace(root,doTask,()=>({commands:count}),signal,{outside:true})
assert(check.ok);assert.match(check.body,/outside the project folder/)
assert.equal(count,2)
assert.deepEqual(await readdir(root),[])
assert(!(await proveWorkspace(root,async()=> 'I promise I edited it.',()=>({commands:3}),signal)).ok)
assert(!(await proveWorkspace(root,doTask,()=>({commands:0}),signal)).ok)
assert.deepEqual(await readdir(root),[])
console.log('PASS independent seed, two real Node executions, read/create/edit, cleanup, and rejection of unsupported self-reports')
