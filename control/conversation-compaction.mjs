import {createHash} from 'node:crypto'

const messageText=message=>[
  message.title,message.body,message.detail,message.note?.transcript,
  message.photo?'[Photo attached; image pixels are not in this text summary.]':''
].filter(value=>typeof value==='string'&&value.trim()).join('\n').trim()

export function compactionTurns(messages=[]){
  const turns=[]
  for(const message of messages){
    if(!message||!Number.isSafeInteger(message.seq)||typeof message.id!=='string'||
      message.kind&&message.kind!=='voice'||message.ongoing)continue
    const text=messageText(message)
    if(!text)continue
    const speaker=message.author==='you'?'Cyrus':message.agentLabel||message.author||'assistant'
    const reply=typeof message.reply==='string'?' reply='+message.reply:''
    turns.push({role:message.author==='you'?'user':'assistant',
      content:'[seq='+message.seq+' id='+message.id+' speaker='+speaker+reply+']\n'+text})
  }
  return turns
}

export function compactionSourceHash(messages=[]){
  return createHash('sha256').update(JSON.stringify(messages.map(message=>({
    seq:message.seq,id:message.id,author:message.author,body:message.body,title:message.title,
    detail:message.detail,transcript:message.note?.transcript,reply:message.reply
  })))).digest('hex')
}

// Advance one contiguous chunk older than the verbatim phone tail. Raw
// messages remain encrypted in the phone database; a failed summary never
// advances the cursor, so it can be retried without skipping source material.
export async function compactConversationRange({device,mobile,compact,signal,send=()=>{},keepRecent=40,pageSize=100}){
  if(!device||!mobile?.owns(device))return {status:'offline'}
  const state=await mobile.conversationMemory(device)
  const boundary=mobile.conversationBoundary(keepRecent,device)
  if(!boundary||boundary<=state.throughSeq)return {status:'current',throughSeq:state.throughSeq}
  const messages=await mobile.conversationPage(state.throughSeq,boundary,pageSize,device)
  if(!messages.length)return {status:'current',throughSeq:state.throughSeq}
  const turns=compactionTurns(messages)
  const generated=turns.length?await compact({turns,previousSummary:state.summary,signal,send}):state.summary
  let summary,summaryTokens,summaryTargetTokens
  if(typeof generated==='string')summary=generated
  else if(generated&&typeof generated==='object'&&!Array.isArray(generated)){
    summary=generated.summary
    if(generated.model!=='qwen4'||!Number.isSafeInteger(generated.tokens)||generated.tokens<1||
      !Number.isSafeInteger(generated.targetTokens)||generated.targetTokens<generated.tokens)
      throw Error('Qwen4 returned invalid summary metadata; the source cursor was not advanced.')
    summaryTokens=generated.tokens
    summaryTargetTokens=generated.targetTokens
  }
  if(typeof summary!=='string'||turns.length&&!summary.trim()||Buffer.byteLength(summary,'utf8')>16000)
    throw Error('Qwen4 did not produce a compact summary within the storage limit; the source cursor was not advanced.')
  const throughSeq=messages.at(-1).seq
  const next={version:1,device,throughSeq,summary:summary.trim(),sourceHash:compactionSourceHash(messages),
    messageCount:(state.messageCount||0)+messages.length,model:'qwen4',updated:Date.now(),
    ...(summaryTokens?{summaryTokens,summaryTargetTokens}:{})}
  signal?.throwIfAborted()
  const result=await mobile.saveConversationMemory(device,next,state.throughSeq)
  return result?.saved?{status:'compacted',throughSeq,messageCount:messages.length,summaryChars:summary.length,summaryTokens}:
    {status:'conflict',throughSeq:state.throughSeq}
}
