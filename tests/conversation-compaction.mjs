import assert from 'node:assert/strict'
import {compactHistory,compactNoteUntil} from '../memory.mjs'
import {compactionTurns,compactionSourceHash,compactConversationRange} from '../control/conversation-compaction.mjs'

const messages=[
  {seq:1,id:'00000000-0000-4000-8000-000000000001',author:'you',body:'Use Qwen4 to compact the shared conversation.',dictated:true},
  {seq:2,id:'00000000-0000-4000-8000-000000000002',author:'spark4',agentLabel:'Hares',body:'I will preserve the original messages and summarize older turns.'},
  {seq:3,id:'00000000-0000-4000-8000-000000000003',author:'you',body:'Correction: do not discard any source messages.',dictated:true},
  {seq:4,id:'00000000-0000-4000-8000-000000000004',author:'system',kind:'activity',body:'Compacting'}
]
const turns=compactionTurns(messages)
assert.equal(turns.length,3)
assert.equal(turns[0].role,'user')
assert.match(turns[0].content,/seq=1 id=00000000-0000-4000-8000-000000000001/)
assert.equal(turns.at(-1).role,'user')
assert.match(turns.at(-1).content,/Correction: do not discard/)
assert.equal(compactionSourceHash(messages).length,64)

let summary=''
let throughSeq=0
const source=[...messages,{seq:5,id:'00000000-0000-4000-8000-000000000005',author:'sol',body:'The archive remains intact.'}]
const mobile={
  owns:()=>true,
  conversationMemory:async()=>({device:'paired',throughSeq,summary,sourceHash:'',messageCount:throughSeq}),
  conversationBoundary:keep=>{assert.equal(keep,2);return 3},
  conversationPage:async(after,before,limit)=>source.filter(m=>m.seq>after&&m.seq<=before).slice(0,limit),
  saveConversationMemory:async(device,next,expected)=>{
    assert.equal(device,'paired')
    if(expected!==throughSeq)return {saved:false}
    throughSeq=next.throughSeq;summary=next.summary;return {saved:true}
  }
}
const compactCalls=[]
const compact=async({turns,previousSummary})=>{
  compactCalls.push({turns,previousSummary})
  const text=previousSummary?previousSummary+' · later range':'Summary of '+turns[0].content
  return {summary:text,tokens:120,targetTokens:3000,model:'qwen4',context:32768}
}
const first=await compactConversationRange({device:'paired',mobile,compact,pageSize:2,keepRecent:2})
assert.equal(first.status,'compacted')
assert.equal(first.throughSeq,2)
assert.equal(first.messageCount,2)
assert.equal(compactCalls[0].previousSummary,'')
const second=await compactConversationRange({device:'paired',mobile,compact,pageSize:2,keepRecent:2})
assert.equal(second.throughSeq,3)
assert.equal(compactCalls[1].previousSummary,summary.slice(0,summary.indexOf(' · later range')))
assert.equal(compactionSourceHash(source.slice(0,4)).length,64)
const caughtUp=await compactConversationRange({device:'paired',mobile,compact,pageSize:2,keepRecent:2})
assert.equal(caughtUp.status,'current')

let generated=0,guide='',sourceText=''
const compacted=await compactHistory({turns,previousSummary:'Earlier notes.',context:32768,
  count:async text=>Math.ceil(text.length/4),
  generateNote:async(instructions,source)=>{generated++;guide=instructions;sourceText=source;return 'Chronological notes with corrections and source IDs.'},
  signal:new AbortController().signal,
  additionalInstructions:'Keep shared-chat source IDs with durable corrections.'})
assert(generated>0)
assert.match(guide,/source IDs with durable corrections/)
assert.match(sourceText,/Earlier working notes|Existing working notes/)
assert.match(sourceText,/Correction: do not discard any source messages/)
assert.equal(compacted,'Chronological notes with corrections and source IDs.')

const truncatedRequests=[]
const compactedAgain=await compactNoteUntil({guide:'Preserve source refs.',source:'Full original message batch.',count:async text=>text.length,
  generate:async request=>{
    truncatedRequests.push(request)
    assert.equal(request.maxTokens,64)
    assert.equal(request.targetTokens,64)
    if(request.pass===1){assert.equal(request.source,'Full original message batch.');return {text:'truncated draft',limited:true}}
    assert.match(request.source,/Complete original source for factual recovery/)
    assert.match(request.source,/Draft to revise/)
    assert.match(request.source,/measured 15 tokens/)
    return {text:'short, complete summary',limited:false}
  },signal:new AbortController().signal,targetTokens:64,minTokens:8,maxPasses:4})
assert.equal(compactedAgain,'short, complete summary')
assert.equal(truncatedRequests.length,2)

const retryRequests=[]
const counts=new Map([['overlong draft one',100],['overlong draft two',80],['fits target',40]])
const fitted=await compactNoteUntil({guide:'Preserve source refs.',source:'Full original message batch.',count:async text=>counts.get(text)??text.length,
  generate:async request=>{
    retryRequests.push(request)
    assert.equal(request.maxTokens,50)
    assert.equal(request.targetTokens,50)
    if(request.pass===1){assert.equal(request.source,'Full original message batch.');return 'overlong draft one'}
    if(request.pass===2){
      assert.match(request.source,/measured 100 tokens/)
      assert.match(request.source,/unchanged target of 50 tokens/)
      assert.match(request.source,/overlong draft one/)
      return 'overlong draft two'
    }
    if(request.pass===3){
      assert.match(request.source,/measured 80 tokens/)
      assert.match(request.source,/unchanged target of 50 tokens/)
      assert.match(request.source,/overlong draft two/)
      return 'fits target'
    }
    throw new Error('Unexpected extra retry.')
  },signal:new AbortController().signal,targetTokens:50,minTokens:8,maxPasses:4})
assert.equal(fitted,'fits target')
assert.equal(retryRequests.length,3)
assert(retryRequests.every(r=>r.maxTokens===50&&r.targetTokens===50))
assert.equal(first.summaryTokens,120)
console.log('PASS encrypted-source cursor compaction, chronological updates, Qwen result unwrapping and one-time save')
console.log('PASS first and retry budgets stay fixed; oversized drafts retry with measured counts, truncation retries with full source')
