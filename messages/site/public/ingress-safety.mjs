const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v)
const hex=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v)
export function safetyCard(m){
 const f=m?.safetyApproval
 return m?.author==='system'&&m.cardType==='approval'&&m.ask===true&&uuid(m.id)&&uuid(f?.message)&&m.reply===f.message&&uuid(f.nonce)&&hex(f.fingerprint)&&Number.isSafeInteger(f.expires)
}
export function safetyOpen(m,all,device,now=Date.now()){
 return safetyCard(m)&&(!m.device||m.device===device)&&m.safetyApproval.expires>now&&
 !all.some(r=>r.author==='system'&&r.kind==='safetyResolution'&&r.reply===m.id&&r.safetyResolution?.message===m.safetyApproval.message&&(!r.device||r.device===device))
}
export function safetyDecisionPayload(m,action){
 if(!safetyCard(m)||!['approve','decline'].includes(action)||m.safetyApproval.expires<=Date.now())throw Error('Approval no longer active')
 return {kind:'safetyDecision',body:action==='approve'?'Approved this exact held request.':'Declined this held request.',reply:m.id,
 decision:{...m.safetyApproval,card:m.id,action}}
}
export function safetyButtons({button,m,send,notice,confirm=globalThis.confirm}){
 const submit=(action,event)=>{
  // Do not admit programmatic .click(), dictation, text replies or a generic
  // agent-facing approval. The paired UI must deliberately press a button.
  if(!event?.isTrusted)return
  if(m.safetyApproval.expires<=Date.now()){notice('This approval expired. Send the original request again if intended.');return}
  if(action==='approve'&&!confirm('Approve this exact held message and allow its requested work to proceed?'))return
  void send(m,action)
 }
 return [button('Approve exact request',e=>submit('approve',e)),button('Decline',e=>submit('decline',e))]
}
