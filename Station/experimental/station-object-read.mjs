import {openKiosk3DArchive,validKiosk3DId} from '../../KioskArchive/kiosk3d-reader.mjs'
import {openKiosk3DSemantic} from '../../KioskArchive/kiosk3d-semantic.mjs'

// Legacy display labels are curated from the six already verified archive
// records; they are not producer names and never modify the immutable tars.
const legacyObjectTitles=new Map([
 ['run-b14d259d-ff33-4eba-8ee1-207fef6aa15e','Moai'],
 ['run-b42e0e50-9eab-499b-9730-b9286f1a6d86','Enigma machine'],
 ['run-92023323-896d-4199-aa60-beb2e87432d2',"Rubik’s cube"],
 ['run-a5bb7f2a-ec59-440f-9415-96b2275479e7','Great white shark'],
 ['run-f16f624b-b39c-4650-be0b-2d37668a6625','Sphinx of Giza'],
 ['run-e77cbb45-da61-4e9f-bc0c-41568124f452','Coelacanth']
])
export function objectTitle(item){return item.name||legacyObjectTitles.get(item.id)||'Archived object'}

// Only inspect the two actual Jev error reviews, never the separate
// duplicate-view probability. A missing or malformed pair stays unknown.
export async function objectErrorProbability(archive,item){
 try{
  const record=await archive.read(item.id)
  const reviews=['primary-review.json','opposite-review.json']
  if(!reviews.every(name=>record.files.some(file=>file.name===name)))return null
  const probabilities=[]
  for(const name of reviews){
   const artifact=await archive.artifact(item.id,name)
   const chunks=[]
   for await(const chunk of artifact.stream())chunks.push(Buffer.from(chunk))
   const review=JSON.parse(Buffer.concat(chunks).toString('utf8'))
   if(review.ok!==true||review.malformed===true||!Number.isFinite(review.probability)||review.probability<0||review.probability>1)return null
   probabilities.push(review.probability)
  }
  return Math.max(...probabilities)
 }catch{return null}
}

export function makeStationObjects(archive=openKiosk3DArchive(),semantic=openKiosk3DSemantic({root:archive.root,archive})){
 async function catalogue(query){
  const catalogue=await archive.list()
  const items=[]
  for(const item of catalogue.items){
   const errorProbability=await objectErrorProbability(archive,item)
   items.push({...item,title:objectTitle(item),...(errorProbability===null?{}:{errorProbability})})
  }
  if(!query)return {items,total:items.length}
  const {items:literal}=await archive.list({query})
  const results=await semantic.search({query,limit:50}).catch(()=>null)
  const byId=new Map(items.map(item=>[item.id,item]))
  const matches=new Map(literal.filter(item=>byId.has(item.id)).map(item=>[item.id,byId.get(item.id)]))
  for(const item of items)if(item.title!=='Archived object'&&item.title.toLocaleLowerCase().includes(query.toLocaleLowerCase()))matches.set(item.id,item)
  for(const match of results?.matches||[])if(byId.has(match.id))matches.set(match.id,byId.get(match.id))
  return {items:[...matches.values()],total:items.length,semantic:!!results?.indexed}
 }
 async function detail(id){
  if(!validKiosk3DId(id||''))return null
  const record=await archive.read(id).catch(()=>null)
  return record?{...record,title:objectTitle(record)}:null
 }
 async function media(id,name){
  const record=await detail(id)
  if(!record||!name||record.model.name!==name&&!record.sourceImages.some(image=>image.name===name))return null
  return archive.artifact(id,name).catch(()=>null)
 }
 return {catalogue,detail,media}
}
