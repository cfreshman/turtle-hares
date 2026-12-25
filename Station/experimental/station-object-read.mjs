import {openKiosk3DArchive,validKiosk3DId} from '../../KioskArchive/kiosk3d-reader.mjs'
import {openKiosk3DSemantic} from '../../KioskArchive/kiosk3d-semantic.mjs'

export function makeStationObjects(archive=openKiosk3DArchive(),semantic=openKiosk3DSemantic({root:archive.root,archive})){
 async function catalogue(query){
  const catalogue=await archive.list()
  const items=await Promise.all(catalogue.items.map(async item=>{
   const record=await archive.read(item.id).catch(()=>null)
   const name=record?.idea?.trim().split(/[:\n,]/,1)[0]?.trim()
   return {...item,...(name?{title:name.charAt(0).toUpperCase()+name.slice(1)}:{})}
  }))
  if(!query)return {items,total:items.length}
  const {items:literal}=await archive.list({query})
  const results=await semantic.search({query,limit:50}).catch(()=>null)
  const byId=new Map(items.map(item=>[item.id,item]))
  const matches=new Map(literal.filter(item=>byId.has(item.id)).map(item=>[item.id,byId.get(item.id)]))
  for(const match of results?.matches||[])if(byId.has(match.id))matches.set(match.id,byId.get(match.id))
  return {items:[...matches.values()],total:items.length,semantic:!!results?.indexed}
 }
 async function detail(id){
  if(!validKiosk3DId(id||''))return null
  return archive.read(id).catch(()=>null)
 }
 async function media(id,name){
  const record=await detail(id)
  if(!record||!name||record.model.name!==name&&!record.sourceImages.some(image=>image.name===name))return null
  return archive.artifact(id,name).catch(()=>null)
 }
 return {catalogue,detail,media}
}
