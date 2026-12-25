import assert from 'node:assert/strict'
import {searchToolCatalog,searchText} from '../control/tool-discovery.mjs'
import {createSemanticToolSearchExtension} from '../messages/pi-semantic-discovery.mjs'
const schema={type:'object',properties:{model:{type:'string',description:'Exact model identifier'},effort:{enum:['medium','max']},computer:{type:'string'}}}
const catalog=[
 {name:'send_to_computer',description:'Offer task to configured default worker',inputSchema:{type:'object'},readOnly:false},
 {name:'message_model',description:'Start or reuse persistent named model conversation with chosen reasoning effort',inputSchema:schema,readOnly:false},
 {name:'workspace_table',description:'Inspect and arrange spatial memory',inputSchema:{type:'object'},readOnly:false}
]
assert(searchText(catalog[1]).includes('Input.effort: medium, max'))
const queries=new Map(),cache=new Map();let calls=0
const embed=async texts=>{calls++;return texts.map(t=>/persistent|Luna Max/i.test(t)?[1,0,0]:/spatial/i.test(t)?[0,0,1]:[0,1,0])}
const opts={embed,cache,queryCache:queries}
const query='create persistent Luna Max chat on Macold'
const result=await searchToolCatalog(catalog,{query},opts)
assert.equal(result.mode,'hybrid')
assert.equal(result.matches[0].name,'message_model')
assert.deepEqual(result.definition,catalog[1])
assert(result.matches.every(t=>!('inputSchema' in t)))
const prior=calls;await searchToolCatalog(catalog,{query},opts);assert.equal(calls,prior)
assert.equal((await searchToolCatalog(catalog,{query:'workspace_table'},opts)).definition.name,'workspace_table')
assert.equal(calls,prior,'exact lookup does not embed')
assert.equal((await searchToolCatalog(catalog,{query:'spatial memory'},{embed:async()=>{throw Error('offline')},cache,queryCache:new Map()})).mode,'keyword')
assert.equal((await searchToolCatalog(catalog,{query:'password: fixtureSecret'},{embed:()=>assert.fail('secret sent'),cache})).mode,'keyword')
let definition;const active=['tool_search'];const pi={getActiveTools:()=>active.slice(),setActiveTools:values=>{active.splice(0,active.length,...values)},getAllTools:()=>[...catalog.map(t=>({...t,exposure:'deferred',parameters:t.inputSchema})),{name:'hidden',description:'unreachable',exposure:'hidden',parameters:schema}],registerTool:t=>definition=t}
createSemanticToolSearchExtension(()=>p=>p.registerTool({name:'tool_search',parameters:{type:'object'}}),{search:(items,args)=>searchToolCatalog(items,args,opts)})(pi)
const response=await definition.execute('fixture',{query,limit:3})
assert.deepEqual(response.details.loaded,['message_model'])
assert.deepEqual(active,['tool_search','message_model'])
assert(!response.content[0].text.includes('"name":"hidden"'))
const exact=await definition.execute('fixture2',{query:'workspace_table',limit:1})
assert.deepEqual(exact.details.loaded,['workspace_table'])
console.log('PASS generated search text, hybrid ranking, one definition, exact lookup, cache, fallback and bounded Pi activation')
