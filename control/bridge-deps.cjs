// A packaged desktop shell can redirect LOCALAPPDATA into its own Packages
// folder. Resolve the SDK from the same user's installed bridge in that case.
const {createRequire}=require('node:module')
const {join}=require('node:path')
const {homedir}=require('node:os')
const {existsSync}=require('node:fs')
const installed=join(homedir(),'AppData','Local')
const local=process.env.LOCALAPPDATA
const roots=[local,installed].filter(Boolean)
const root=roots.find(path=>existsSync(join(path,'OrbitLocal','bridge','node_modules','@modelcontextprotocol','sdk','package.json')))
if(!root)throw Error('The local controller bridge is not installed for this Windows user.')
if(root===installed&&local!==installed)process.env.LOCALAPPDATA=installed
module.exports=createRequire(join(root,'OrbitLocal','bridge','package.json'))
