import assert from 'node:assert/strict'
// This pure presentation check needs no actual browser, relay, or paired account.
globalThis.indexedDB={open:()=>({})}
const {agentSections,toolLabel}=await import('../messages/site/public/agents.mjs')
const roster=[
 {key:'coordinator',name:'Sol'},
 {key:'worker/horse',name:'Horse'},
 {key:'local/turtle',name:'Turtle'},
 {key:'pi/leaf',name:'Leaf'},
 {key:'mac/old',name:'Mac'},
 {key:'image/one',name:'Ming',disabled:true},
 {key:'speech/one',name:'Supertonic'},
 {key:'speech/owner',name:'My Voice'}]
const groups=agentSections(roster)
assert.deepEqual(groups.map(([name])=>name),['Desktop','Local models','API agents','Other computers','Tools'])
const tools=groups.at(-1)[1]
assert.deepEqual(tools,roster.slice(5))
assert.equal(tools[0].disabled,true,'offline tools remain visible without changing availability')
assert.equal(toolLabel(tools[0]),'Local image generation')
assert.equal(toolLabel(tools[1]),'Local text-to-speech')
assert.equal(toolLabel(roster[3]),null,'API agents are not tools')
assert.deepEqual(agentSections([]),[])
console.log('PASS tools grouped separately with unchanged roster identities and availability')
