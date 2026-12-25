// Bounded forward paging of only the existing paired chat scope. A cursor
// never acknowledges, redispatches, or reconstructs prior jobs.
export async function readChatDelta({afterSequence=0,limit=12,before,readPage,map=m=>m}){
 if(before!==undefined)throw Error('Use either before or afterSequence, not both.')
 if(!Number.isSafeInteger(afterSequence)||afterSequence<0||!Number.isSafeInteger(limit)||limit<1||limit>40)throw Error('Invalid chat cursor.')
 const rows=await readPage(afterSequence,limit+1)
 if(!Array.isArray(rows)||rows.length>limit+1)throw Error('Invalid chat page.')
 let cursor=afterSequence
 for(const row of rows){
   if(!row||!Number.isSafeInteger(row.seq)||row.seq<=cursor)throw Error('Chat page is not in sequence order.')
   cursor=row.seq
 }
 const page=rows.slice(0,limit)
 return {messages:page.map(row=>({...map(row),seq:row.seq})),nextAfterSequence:page.at(-1)?.seq??afterSequence,hasMore:rows.length>limit}
}
