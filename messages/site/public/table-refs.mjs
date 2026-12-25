import {tableBounds} from './table-data.mjs'
const id=v=>typeof v==='string'&&/^[a-zA-Z0-9_.:-]{1,128}$/.test(v)
export function tableRefList(values){
 if(!Array.isArray(values))return []
 const out=[],seen=new Set()
 for(const v of values){
   if(!v||!(v.table==='table'||/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v.table??'')))continue
   let ref
   if(v.kind==='table-item'&&id(v.item)&&Number.isSafeInteger(v.revision)&&v.revision>0)ref={kind:v.kind,table:v.table,item:v.item,revision:v.revision}
   if(v.kind==='table-region')try{ref={kind:v.kind,table:v.table,bounds:tableBounds({x:v.bounds.x1,y:v.bounds.y1},{x:v.bounds.x2,y:v.bounds.y2})}}catch{}
   if(!ref)continue
   const k=JSON.stringify(ref);if(seen.has(k))continue
   seen.add(k);out.push(ref)
   if(out.length===8)break
 }
 return out
}
export function tableRefLabel(ref){return ref.kind==='table-item'?'Table item '+ref.item.slice(0,8):'Table selection'}
export function tableRefBody(body,refs){
 const list=tableRefList(refs)
 if(!list.length)return body
 // Plain reference data on the existing, user-initiated message. This does not
 // itself open a file, invoke a tool, or change a Table item.
 return [body,...list.map(ref=>'Table reference: '+JSON.stringify(ref))].filter(Boolean).join('\n')
}
export function tableRefCaption(message){
 const refs=tableRefList(message.tableRefs)
 return refs.length&&typeof message.tableCaption==='string'&&tableRefBody(message.tableCaption,refs)===message.body?message.tableCaption:message.body
}

// Resolve only typed references to messages in the current authorized view.
// "<message-id>:photo:<zero-based-index>" identifies a chat photo;
// "<message-id>:mac:0" identifies a completed Mac picture. A plain message
// ID selects the first picture. No arbitrary URL or file path is read.
export function tableImageSource(item,messages){
 if(item?.kind!=='image'||!id(item.asset)||!Array.isArray(messages))return null
 const match=item.asset.match(/^([a-zA-Z0-9_.-]+):(photo|mac):([0-9]{1,2})$/)
 const messageId=match?match[1]:item.asset
 if(item.source&&(item.source.kind!=='chat'||item.source.id!==messageId))return null
 const message=messages.find(m=>m.id===messageId&&!m.queued)
 if(!message)return null
 const kind=match?match[2]:message.localPicture?'mac':'photo',index=match?Number(match[3]):0
 if(kind==='mac'&&index===0&&message.localPicture&&message.status==='answered'&&message.opened?.result)return{message,index,kind}
 if(kind==='photo'&&message.photo&&index<(message.photo.count||1))return{message,index,kind}
 return null
}
