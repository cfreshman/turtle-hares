import {deploymentProfile} from './deployment-profile.mjs'
// The Table is content-only. Geometry and attachment references do not dispatch
// jobs, grant access to linked assets, or imply authority to change the record.
const finite=n=>typeof n==='number'&&Number.isFinite(n)
const text=(v,max,empty=false)=>{if(typeof v!=='string'||v.length>max||(!empty&&!v.trim()))throw Error('Invalid table text.');return v}
const identifier=v=>{if(typeof v!=='string'||!/^[A-Za-z0-9_.:-]{1,128}$/.test(v))throw Error('Invalid table identifier.');return v}
const num=(v,lo,hi)=>{if(!finite(v)||v<lo||v>hi)throw Error('Invalid table geometry.');return v}
const color=v=>typeof v==='string'&&/^#[a-f0-9]{6}$/i.test(v)?v:undefined
const kinds=new Set(['note','image','document','reference','landmark'])
const limit=1e7
export const MAIN_TABLE='table'
export const tableIdentifier=v=>{if(v!==MAIN_TABLE&&!(typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v)))throw Error('Invalid table ID.');return v}
export const mainTable={id:MAIN_TABLE,name:'Main',description:'The curated, presentable table for '+deploymentProfile.ownerName+'.',importance:100,hue:42,revision:0}
export function tableMetadata(v){
 if(!v||!Number.isSafeInteger(v.revision)||v.revision<1||!Number.isInteger(v.importance))throw Error('Invalid table metadata.')
 const id=tableIdentifier(v.id)
 if(v.archived!==undefined&&typeof v.archived!=='boolean')throw Error('Invalid table archive state.')
 if(id===MAIN_TABLE&&v.archived===true)throw Error('Main cannot be archived.')
 return {id,revision:v.revision,name:text(v.name,150),description:text(v.description,16000),importance:id===MAIN_TABLE?100:num(v.importance,0,100),hue:num(v.hue,0,360),...(v.archived===true?{archived:true}:{})}
}
export function tableDirectory(records,{includeArchived=false}={}){
 const main=records.find(t=>t.id===MAIN_TABLE)||mainTable
 return [main,...records.filter(t=>t.id!==MAIN_TABLE&&(includeArchived||!t.archived)).sort((a,b)=>b.importance-a.importance||a.name.localeCompare(b.name)||a.id.localeCompare(b.id))]
}
export const tableBackground=hue=>`hsl(${Number.isFinite(hue)?hue:42} 37% 94%)`
export const tableGrid=hue=>`hsl(${Number.isFinite(hue)?hue:42} 15% 71%)`
export function occupiedBounds(items){
 if(!items.length)return null
 return items.reduce((b,n)=>({x1:Math.min(b.x1,n.x),y1:Math.min(b.y1,n.y),x2:Math.max(b.x2,n.x+n.width),y2:Math.max(b.y2,n.y+n.height)}),{x1:Infinity,y1:Infinity,x2:-Infinity,y2:-Infinity})
}
export function surveyTable(items){
 const active=items.filter(n=>!n.archived),bounds=occupiedBounds(active)
 if(!bounds)return {count:0,bounds:null,landmarks:[],regions:[]}
 const dx=Math.max(1,(bounds.x2-bounds.x1)/3),dy=Math.max(1,(bounds.y2-bounds.y1)/3),bins=new Map()
 for(const n of active){const x=Math.min(2,Math.floor((n.x+n.width/2-bounds.x1)/dx)),y=Math.min(2,Math.floor((n.y+n.height/2-bounds.y1)/dy)),k=x+','+y;const bin=bins.get(k)||[];bin.push(n);bins.set(k,bin)}
 return {count:active.length,bounds,landmarks:active.filter(n=>n.kind==='landmark').slice(0,40).map(({id,title,x,y})=>({id,title,x,y})),regions:[...bins.values()].map(nodes=>({count:nodes.length,bounds:occupiedBounds(nodes),examples:nodes.slice(0,4).map(n=>n.title)}))}
}
export function tableItem(input){
 if(!input||!kinds.has(input.kind)||!Number.isSafeInteger(input.revision)||input.revision<1)throw Error('Invalid table item.')
 const result={id:identifier(input.id),table:tableIdentifier(input.table??MAIN_TABLE),kind:input.kind,revision:input.revision,
   title:text(input.title,300),body:text(input.body??'',65536,true),author:text(input.author??'',120,true),editedBy:text(input.editedBy??input.author??'',120,true),
   x:num(input.x,-limit,limit),y:num(input.y,-limit,limit),width:num(input.width,16,100000),height:num(input.height,16,100000),
   z:num(input.z,-limit,limit),archived:input.archived===true,color:color(input.color)}
 if(input.asset!==undefined)result.asset=identifier(input.asset)
 if(input.source!==undefined){
   if(!input.source||!['chat','task','plan','artifact','document'].includes(input.source.kind))throw Error('Invalid table source.')
   result.source={kind:input.source.kind,id:identifier(input.source.id)}
 }
 if(input.updated!==undefined){if(!Number.isSafeInteger(input.updated)||input.updated<0)throw Error('Invalid item update.');result.updated=input.updated}
 return result
}
export function tableSnapshot(value){
 if(!value||!Array.isArray(value.items))throw Error('Invalid table snapshot.')
 const items=value.items.map(tableItem)
 if(new Set(items.map(x=>x.id)).size!==items.length)throw Error('Duplicate table item.')
 return {id:identifier(value.id),items,metadata:value.metadata??mainTable,tables:Array.isArray(value.tables)?value.tables:[]}
}
export function tableBounds(a,b){
 const x1=num(a?.x,-limit,limit),x2=num(b?.x,-limit,limit),y1=num(a?.y,-limit,limit),y2=num(b?.y,-limit,limit)
 return {x1:Math.min(x1,x2),y1:Math.min(y1,y2),x2:Math.max(x1,x2),y2:Math.max(y1,y2)}
}
export function intersects(item,b){return item.x<=b.x2&&item.x+item.width>=b.x1&&item.y<=b.y2&&item.y+item.height>=b.y1}
export function tableQuery(items,{bounds,search}={}){
 const q=typeof search==='string'?search.trim().toLowerCase():null
 const box=bounds?tableBounds({x:bounds.x1,y:bounds.y1},{x:bounds.x2,y:bounds.y2}):null
 return items.filter(item=>!item.archived&&(!box||intersects(item,box))&&(q===null||q===''?q!==''||item.kind==='landmark':(item.title+' '+item.body+' '+item.author).toLowerCase().includes(q)))
 .sort((a,b)=>q!==null?Number(b.kind==='landmark')-Number(a.kind==='landmark')||a.title.localeCompare(b.title)||a.id.localeCompare(b.id):a.z-b.z||a.id.localeCompare(b.id))
}
export const itemAttachment=(table,item)=>({kind:'table-item',table:identifier(table),item:identifier(item.id),revision:tableItem(item).revision})
export const regionAttachment=(table,box)=>({kind:'table-region',table:identifier(table),bounds:tableBounds({x:box.x1,y:box.y1},{x:box.x2,y:box.y2})})
export function tableCamera(value){if(!value||!finite(value.x)||!finite(value.y)||Math.abs(value.x)>limit||Math.abs(value.y)>limit||!finite(value.scale)||value.scale<.12||value.scale>4)return null;return{x:value.x,y:value.y,scale:value.scale}}
export const cameraOrigin=width=>({x:0,y:0,scale:width<600?.72:.95})
export function screenToWorld(camera,width,height,point){return{x:camera.x+(point.x-width/2)/camera.scale,y:camera.y+(point.y-height/2)/camera.scale}}
export function zoomCamera(camera,width,height,point,factor){
 if(!finite(factor)||factor<=0)throw Error('Invalid zoom.')
 const anchor=screenToWorld(camera,width,height,point),scale=Math.max(.12,Math.min(4,camera.scale*factor))
 return{x:anchor.x-(point.x-width/2)/scale,y:anchor.y-(point.y-height/2)/scale,scale}
}
