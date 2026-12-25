import assert from 'node:assert/strict'
import {piPublicCatalog,selectPiProfile,piInputBudget,savePiProfile,piConversationIdentity} from '../messages/pi-model-profiles.mjs'

const sol={provider:'openrouter',id:'~openai/gpt-sol-latest',name:'Sol Latest',input:['text','image'],
 reasoning:true,contextWindow:1050000,maxTokens:128000,cost:{input:2,output:10,cacheRead:.2,cacheWrite:2},
 thinkingLevelMap:{medium:'medium',high:'high',max:null},
 headers:{Authorization:'private fixture'},baseUrl:'https://private.example',apiKey:'private fixture'}
const deepseek={provider:'openrouter',id:'deepseek/deepseek-v4',name:'DeepSeek',input:['text'],reasoning:true,contextWindow:256000,maxTokens:32000}
const luna={...sol,id:'openai/gpt-6-luna',name:'Luna',thinkingLevelMap:undefined}
const mock={async getAvailable(provider){
 assert.equal(provider,'openrouter')
 return [sol,deepseek,luna,{...luna,provider:'openai'}, {...sol,id:'non-chat',type:'image'}, {...sol,id:'no-text',input:['image']}]
}}
const catalog=await piPublicCatalog(mock,'openrouter')
assert.deepEqual(catalog.map(m=>m.model),[sol.id,deepseek.id,luna.id])
assert.deepEqual(catalog[0].inputs,['text','image'])
assert.deepEqual(catalog[0].unsupportedThinking,['max'])
assert(!JSON.stringify(catalog).includes('private fixture'))
assert(!JSON.stringify(catalog).includes('private.example'))
assert.equal(selectPiProfile(catalog,{id:'a',name:'Sol',provider:'openrouter',model:sol.id,thinking:'high'}).id,'a')
assert.equal(selectPiProfile(catalog,{id:'b',name:'Sol',provider:'openrouter',model:sol.id}).id,'b')
assert.throws(()=>selectPiProfile(catalog,{id:'a',name:'Sol',provider:'openai',model:sol.id}))
assert.throws(()=>selectPiProfile(catalog,{id:'a',name:'Sol',provider:'openrouter',model:sol.id,thinking:'max'}))
assert.equal(piInputBudget(catalog[0],{reservedOutputTokens:128000,usedInputTokens:100000}),822000)
assert.throws(()=>piInputBudget(catalog[0],{reservedOutputTokens:128001}))
assert.throws(()=>piInputBudget({...catalog[0],contextWindow:null},{reservedOutputTokens:1000}))
assert.throws(()=>piInputBudget(catalog[0],{reservedOutputTokens:128000,usedInputTokens:1000000}))
await assert.rejects(piPublicCatalog({async getAvailable(){throw Error('secret fixture')}},'openrouter'),/catalog is unavailable/)
const first=savePiProfile([],catalog,{id:'first',name:'Sol',provider:'openrouter',model:sol.id})
const both=savePiProfile(first,catalog,{id:'second',name:'Sol',provider:'openrouter',model:sol.id})
assert.equal(both.length,2)
assert.notEqual(piConversationIdentity(both[0]),piConversationIdentity(both[1]))
const edited=savePiProfile(both,catalog,{id:'first',name:'DeepSeek',provider:'openrouter',model:deepseek.id}).find(p=>p.id==='first')
assert.equal(edited.model,deepseek.id)
assert.notEqual(piConversationIdentity(edited),piConversationIdentity(both[0]))
assert.equal(piConversationIdentity({...both[0],workspace:'D:/new-workspace'}),piConversationIdentity(both[0]),'workspace configuration must not orphan the existing encrypted history')
console.log('PASS exact provider-model selection, model-native budget, isolated identities, credential-free metadata')
