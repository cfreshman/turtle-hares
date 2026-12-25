import {isLunaLight} from './models.mjs'
// Only public final answers from the same registered desktop turn. No caller-
// supplied identity, no arbitrary thread lookup, no tool outputs or commands.
export function readNativeAnswer(page,owner,id){
 const {thread,turns}=page||{}
 if(!isLunaLight(owner)||!owner.turnId||thread?.kind!=='codex'||thread.hostId!=='local'||thread.id!==owner.threadId||thread.model!==owner.model)return
 const turn=turns?.find(t=>t.id===owner.turnId)
 if(turn?.status!=='completed'||!Array.isArray(turn.items))return
 const read=turn.items.some(item=>item.type==='mcpToolCall'&&item.server==='turtle_hares'&&item.tool==='read_local_task'&&item.arguments?.id===id&&item.status==='completed')
 if(!read)return
 const final=turn.items.filter(x=>x.type==='agentMessage'&&x.phase==='final_answer')
 if(final.length!==1)return
 const text=final[0].text?.trim(),prefix='PHONE_REPLY '+id
 if(!text?.startsWith(prefix)||!/^\s/.test(text.slice(prefix.length)))return
 const answer=text.slice(prefix.length).trim()
 if(!answer||answer.length>5500||/\bPHONE_REPLY\b|-----BEGIN .*PRIVATE KEY|\bsk-[\w-]{16,}/i.test(answer))return
 return {answer,threadId:thread.id,turnId:turn.id}
}
