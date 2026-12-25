// Separate encrypted Table record format. The existing board key and authorization
// remain scoped to content; a Table item cannot grant access or dispatch work.
import {encode,decode,random} from './keys.mjs'
import {tableItem,tableSnapshot,tableQuery,tableMetadata,tableDirectory,MAIN_TABLE} from './table-data.mjs'
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const bytes=s=>new TextEncoder().encode(s)
const aad=(id,revision,op,metadata=false)=>bytes('turtle-hares/'+(metadata?'table-metadata':'table')+'/v1/'+id+'/'+revision+'/'+op)
const key=secret=>crypto.subtle.importKey('raw',decode(secret),'AES-GCM',false,['encrypt','decrypt'])
export async function packTableRecord(secret,item,base,op=crypto.randomUUID(),metadata=false){
 const n=metadata?tableMetadata(item):tableItem(item)
 if(!(uuid.test(n.id)||metadata&&n.id===MAIN_TABLE)||!uuid.test(op)||!Number.isSafeInteger(base)||base<0||n.revision!==base+1)throw Error('Use the current Table revision and retry key.')
 const iv=random(12),box=encode(await crypto.subtle.encrypt({name:'AES-GCM',iv:decode(iv),additionalData:aad(n.id,n.revision,op,metadata)},await key(secret),bytes(JSON.stringify(n))))
 if(box.length>100000)throw Error('Use an artifact reference for larger content.')
 return {id:n.id,op,base,iv,box}
}
export async function unpackTableRecord(secret,row,metadata=false){
 if(!(uuid.test(row?.id)||metadata&&row?.id===MAIN_TABLE)||!uuid.test(row?.op)||!Number.isSafeInteger(row.revision)||row.revision<1)throw Error('Invalid Table record.')
 const raw=await crypto.subtle.decrypt({name:'AES-GCM',iv:decode(row.iv),additionalData:aad(row.id,row.revision,row.op,metadata)},await key(secret),decode(row.box))
 const value=(metadata?tableMetadata:tableItem)(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw)))
 if(value.id!==row.id||value.revision!==row.revision)throw Error('Table record failed verification.')
 return {...value,updated:row.updated}
}
async function readRecords(secret,post,metadata=false){
 const items=[];let after
 for(;;){
   const page=await post('board-table-read',{...(after?{after}:{}),...(metadata?{collection:'metadata'}:{})})
   if(!Array.isArray(page?.rows))throw Error('Invalid Table page.')
   for(const row of page.rows)items.push(await unpackTableRecord(secret,row,metadata))
   if(!page.after)break
   if(!(uuid.test(page.after)||metadata&&page.after===MAIN_TABLE)||after&&page.after<=after||!page.rows.length||page.rows.at(-1).id!==page.after)throw Error('Invalid Table cursor.')
   after=page.after
 }
 return items
}
export async function readTableCatalog(secret,post){
 const [items,records]=await Promise.all([readRecords(secret,post),readRecords(secret,post,true)])
 return {items,tables:tableDirectory(records,{includeArchived:true})}
}
export function tableView(catalog,id=MAIN_TABLE){
 const metadata=catalog.tables.find(t=>t.id===id)
 if(!metadata)throw Error('Table not found.')
 return tableSnapshot({id,metadata,tables:tableDirectory(catalog.tables),items:catalog.items.filter(n=>n.table===id)})
}
export async function readTable(secret,post,id=MAIN_TABLE){return tableView(await readTableCatalog(secret,post),id)}
export async function saveTableMetadata(secret,post,{metadata,base,key:op}){
 return post('board-table-write',{...await packTableRecord(secret,metadata,base,op,true),collection:'metadata'})
}
export async function saveTable(secret,post,{item,base,key:op}){
 return post('board-table-write',await packTableRecord(secret,item,base,op))
}
export function queryTable(snapshot,command={}){
 const all=tableQuery(snapshot.items,{bounds:command.bounds,search:command.search})
 if(command.id)return {table:snapshot.id,item:all.find(n=>n.id===command.id)||null}
 const offset=command.offset??0,limit=command.limit??12
 if(!Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(limit)||limit<1||limit>40)throw Error('Use a valid Table page.')
 const rows=all.slice(offset,offset+limit)
 return {table:snapshot.id,total:all.length,items:rows.map(({body,...item})=>({...item,preview:body.slice(0,300)})),...(offset+rows.length<all.length?{next:offset+rows.length}:{})}
}
