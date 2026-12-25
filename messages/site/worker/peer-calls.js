// The only relay capability is asking the PC for an encrypted response
// inside an authenticated, active, PC-issued native Codex assignment.
const live=" JOIN assignments w ON w.id=c.assignment AND w.agent=c.agent AND w.status='running' AND w.revision>=0 JOIN stations s ON s.agent=w.agent AND s.pk=w.pk AND s.mode='codex' JOIN board_agents a ON a.id=w.agent JOIN peer p ON p.id=1 AND p.code=c.device AND json_extract(w.request,'$.peer')=p.code"
const valid=" WHERE c.device=? AND c.expires>? AND w.expires>? AND s.seen>? AND s.session<>''"
const args=(device,at)=>[device,at,at,at-60000]
export const inbox=(sql,device,at)=>sql('SELECT c.id,c.agent,c.assignment,c.packet,w.pk,w.request FROM peer_calls c'+live+valid+' AND c.response IS NULL ORDER BY c.expires LIMIT 4',...args(device,at))
export async function peerCall({name,data,pc,phone,check,validId,validCipher,run,get,now,hash,h,machine,reply,token}){
 const {agent,id,assignment,packet,device}=data,at=now()
 check(validId(agent)&&validId(id)&&validId(assignment)&&typeof device==='string'&&device.length===12)
 const bound=(from,cap)=>packet?.id===id&&packet.device==='station/'+agent&&packet.from===from&&validCipher(packet.iv,packet.box,cap)
 if(name==='peer-answer'){
   check(pc&&bound('pc',32700),403)
   const result=await run('UPDATE peer_calls SET response=? WHERE response IS NULL AND id IN (SELECT c.id FROM peer_calls c'+live+valid+' AND c.id=? AND c.assignment=? AND c.agent=?)',JSON.stringify(packet),...args(device,at),id,assignment,agent)
   return reply({stored:!!result.meta.changes})
 }
 check(!pc&&!phone&&agent===machine&&typeof data.session==='string'&&token.test(data.session),403)
 const session=await hash('station-v1/'+data.session)
 const values=[...args(device,at),id,assignment,agent,session,h]
 const lookup=()=>get('SELECT c.packet,c.response FROM peer_calls c'+live+valid+' AND c.id=? AND c.assignment=? AND c.agent=? AND s.session=? AND a.auth=?',...values)
 if(name==='peer-read'){
   const row=await lookup()
   check(row,403,'This work session has ended.')
   return reply({response:row.response})
 }
 check(name==='peer-ask'&&bound('phone',4500),403)
 const body=JSON.stringify(packet)
 await run('DELETE FROM peer_calls WHERE expires<=?',at)
 await run("INSERT OR IGNORE INTO peer_calls(id,device,agent,assignment,packet,expires) SELECT ?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM assignments w JOIN stations s ON s.agent=w.agent AND w.pk=s.pk JOIN peer p ON p.id=1 JOIN board_agents a ON a.id=s.agent WHERE w.id=? AND w.status='running' AND w.revision>=0 AND w.expires>? AND json_extract(w.request,'$.peer')=p.code AND p.code=? AND s.agent=? AND s.mode='codex' AND s.session=? AND s.seen>? AND a.auth=?) AND (SELECT count(*) FROM peer_calls WHERE assignment=? AND response IS NULL)<6",
    id,device,agent,assignment,body,at+35000,assignment,at,device,agent,session,at-60000,h,assignment)
 const row=await lookup()
 check(row&&row.packet===body,403,'This work session has ended.')
 return reply({response:row.response})
}
