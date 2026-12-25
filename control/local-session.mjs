const named=/^(?:(?:turtle|qwen\s*4?|quen|quinn|rabbits?|hares|sparks?\s*4?)\s*[, :]\s*)?\/history(?:\s+(.*))?\s*$/i

export function historyRequest(text){
 const match=named.exec(text)
 if(!match)return
 const tail=match[1]?.trim()||''
 const open=/^show\s+([1-9]\d*)(?:\s+([0-9]+))?$/i.exec(tail)
 if(open){
   const cursor=Number(open[1]),offset=Number(open[2]||0)
   return Number.isSafeInteger(cursor)&&Number.isSafeInteger(offset)?{cursor,offset}:{invalid:true}
 }
 const cursor=/^(?:before\s+)([1-9]\d*)(?:\s+|$)/i.exec(tail)
 const before=cursor?Number(cursor[1]):Number.MAX_SAFE_INTEGER
 if(!Number.isSafeInteger(before))return {invalid:true}
 return {before,query:cursor?tail.slice(cursor[0].length):tail}
}

export function localSession(db,owns){
 const position=db.prepare('SELECT rowid AS cursor FROM jobs WHERE id=?')
 const page=db.prepare(`SELECT rowid AS cursor,
    json_extract(data,'$.phone.message') AS message,json_extract(data,'$.phone.sent') AS response,
    coalesce(json_extract(data,'$.query'),json_extract(data,'$.body.messages[0].content')) AS question,coalesce(json_extract(data,'$.answer'),json_extract(data,'$.result')) AS answer
 FROM jobs
 WHERE rowid<@before AND id<>@exclude
   AND json_extract(data,'$.phone.device')=@device AND json_extract(data,'$.model')=@model
   AND (json_extract(data,'$.phone.agentKey')=@agent OR json_extract(data,'$.phone.localSession')=@agent)
   AND json_extract(data,'$.status') IN ('answered','completed')
   AND json_extract(data,'$.phone.sent') IS NOT NULL AND json_extract(data,'$.phone.photo') IS NOT TRUE
   AND json_extract(data,'$.desktopScope') IS NULL
   AND json_extract(data,'$.persistence.localHistoryRead') IS NOT TRUE
   AND (@query='' OR instr(lower(coalesce(json_extract(data,'$.query'),json_extract(data,'$.body.messages[0].content'))),lower(@query))>0
     OR instr(lower(coalesce(json_extract(data,'$.answer'),json_extract(data,'$.result'))),lower(@query))>0)
 ORDER BY rowid DESC LIMIT @limit`)
 function read({device,model,exclude='',before=Number.MAX_SAFE_INTEGER,query='',limit=15}){
   if(!owns(device))return []
   return page.all({device,model,agent:'local/'+model,exclude,before:Math.min(before,position.get(exclude)?.cursor??before),query,limit})
 }
 function context(args){
   const turns=[]
   let budget=16000
   for(const row of read(args)){
     const question=row.question?.slice(0,2200),answer=row.answer?.slice(0,2600)
     if(!question||!answer||question.length+answer.length>budget)break
     budget-=question.length+answer.length
     turns.unshift([{id:row.message,speaker:'you',text:question},
       {id:row.response,reply:row.message,speaker:args.model,text:answer}])
   }
   return turns.flat()
 }
 function history(args){
   if(args.invalid)return 'Use a valid page number from a previous history result.'
   if(args.cursor){
     const row=read({...args,before:args.cursor+1,limit:1}).find(r=>r.cursor===args.cursor)
     if(!row)return 'That message is unavailable in this agent’s conversation.'
     const transcript='You: '+row.question+'\n'+args.name+': '+row.answer
     const end=args.offset+4600
     return transcript.slice(args.offset,end)+(end<transcript.length?'\n\nContinue: /history show '+args.cursor+' '+end:'')
   }
   const found=read({...args,limit:6})
   if(!found.length)return 'No matching messages in this agent’s conversation.'
   const parts=found.slice(0,5).map(row=>'You: '+row.question.slice(0,300)+'\n'+args.name+': '+row.answer.slice(0,380)+'\nOpen: /history show '+row.cursor)
   if(found.length>5)parts.push('Older messages: /history before '+found[4].cursor+(args.query?' '+args.query:''))
   return parts.join('\n\n')
 }
 return {context,history}
}
