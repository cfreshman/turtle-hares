// Public metadata for explicitly selected Pi chat models.
// No auth material, endpoints, request headers or provider configuration leave this module.
const nonempty=v=>typeof v==='string'&&v.trim().length>0
const tokenCount=v=>Number.isSafeInteger(v)&&v>0?v:null
const rate=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0?v:null
const identity=(provider,model)=>JSON.stringify([provider,model])

export function publicPiModel(model){
 if(!model||!nonempty(model.id)||!nonempty(model.provider)||model.type&&model.type!=='chat')return null
 const inputs=Array.isArray(model.input)?[...new Set(model.input.filter(nonempty))]:[]
 if(!inputs.includes('text'))return null
 const contextWindow=tokenCount(model.contextWindow),maxTokens=tokenCount(model.maxTokens)
 const cost=Object.fromEntries(['input','output','cacheRead','cacheWrite'].map(k=>[k,rate(model.cost?.[k])]))
 const thinkingMap=model.thinkingLevelMap
 const unsupportedThinking=Object.entries(thinkingMap||{}).filter(([,v])=>v===null).map(([k])=>k)
 return {
   provider:model.provider,model:model.id,label:nonempty(model.name)?model.name:model.id,
   inputs,reasoning:model.reasoning===true,contextWindow,maxTokens,cost,
   ...(unsupportedThinking.length?{unsupportedThinking}:{}),
 }
}

// Use Pi's key-specific available model catalog, not a hardcoded alias list.
// An unavailable catalog is an error, not permission to guess a model or substitute a provider.
export async function piPublicCatalog(runtime,provider){
 if(!nonempty(provider))throw Error('Select a configured provider.')
 let available
 try{available=await runtime.getAvailable(provider)}catch{throw Error('The selected provider model catalog is unavailable.')}
 if(!Array.isArray(available))throw Error('The selected provider returned an invalid catalog.')
 const seen=new Map()
 for(const model of available){
   const profile=publicPiModel(model)
   if(profile&&profile.provider===provider)seen.set(identity(profile.provider,profile.model),profile)
 }
 return [...seen.values()]
}

// Pin the exact model selected by the user. Refresh/choose again if an ID disappears.
// Named profiles use stable identity independent of display names and model families.
export function selectPiProfile(catalog,{id,name,provider,model,thinking}={}){
 if(!nonempty(id)||!nonempty(name)||!nonempty(provider)||!nonempty(model))throw Error('Specify an agent name and an exact available model.')
 const entry=catalog.find(p=>p.provider===provider&&p.model===model)
 if(!entry)throw Error('The selected model is no longer available. Refresh the catalog.')
 if(thinking&&thinking!=='off'&&(!entry.reasoning||entry.unsupportedThinking?.includes(thinking)))
   throw Error('That reasoning level is unavailable for the selected model.')
 return {id,name,provider,model,...(thinking?{thinking}:{})}
}

// Do not substitute an arbitrary context size if the provider does not advertise one.
// The caller decides output reserve; this validates the actual token budget.
export function piInputBudget(model,{reservedOutputTokens,usedInputTokens=0}={}){
 const context=tokenCount(model?.contextWindow),maxOutput=tokenCount(model?.maxTokens)
 if(!context||!maxOutput)throw Error('The model did not advertise its context and output limits.')
 if(!Number.isSafeInteger(reservedOutputTokens)||reservedOutputTokens<1||reservedOutputTokens>maxOutput)
   throw Error('The output reserve exceeds this model’s advertised capacity.')
 if(!Number.isSafeInteger(usedInputTokens)||usedInputTokens<0)
   throw Error('Invalid input token count.')
 const remaining=context-reservedOutputTokens-usedInputTokens
 if(remaining<0)throw Error('The requested input and output exceed the model context.')
 return remaining
}

// Named profiles are user configuration, not authorization or a running process.
// A model change must be explicit; agent IDs remain stable and distinct.
export function savePiProfile(profiles,catalog,requested){
 if(!Array.isArray(profiles))throw Error('Invalid profile collection.')
 const profile=selectPiProfile(catalog,requested)
 return [...profiles.filter(p=>p.id!==profile.id),profile]
}

// History must be keyed by profile as well as model. A user selecting a new
// model gets a new conversation namespace without affecting any other agent.
export const piConversationIdentity=profile=>JSON.stringify([profile.id,profile.provider,profile.model])
