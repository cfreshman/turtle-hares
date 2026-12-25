const ready=new Promise((resolve,reject)=>{
  const open=indexedDB.open('th-messages-v1',1)
  open.onupgradeneeded=()=>open.result.createObjectStore('state')
  open.onsuccess=()=>resolve(open.result)
  open.onerror=()=>reject(open.error)
})
async function op(type,cb){
  const db=await ready
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('state',type),r=cb(tx.objectStore('state'))
    tx.oncomplete=()=>resolve(r.result)
    tx.onabort=()=>reject(tx.error||new Error('Storage unavailable.'))
  })
}
export const get=k=>op('readonly',s=>s.get(k))
export const put=(k,v)=>op('readwrite',s=>s.put(v,k))
export const clear=()=>op('readwrite',s=>s.clear())
// Encrypted attachments only. Keep the index and eviction atomic across tabs.
export const mediaCache=(owner,id)=>get('encryptedMedia/'+owner+'/'+id)
export async function rememberMedia(owner,id,bytes){
 if(!owner||!id||!bytes?.byteLength||bytes.byteLength>6000000)return
 const db=await ready,key='encryptedMedia/'+owner+'/'+id
 await new Promise((resolve,reject)=>{
   const tx=db.transaction('state','readwrite'),s=tx.objectStore('state')
   const active=s.get('device'),index=s.get('encryptedMediaIndex')
   index.onsuccess=()=>{
     if(active.result?.code!==owner||!active.result?.paired)return
     const entries=[{key,size:bytes.byteLength},...(index.result||[]).filter(x=>x.key!==key)]
     let total=0
     const keep=[]
     for(const item of entries){
       if(keep.length>=40||total+item.size>24000000)s.delete(item.key)
       else{keep.push(item);total+=item.size}
     }
     s.put(bytes,key);s.put(keep,'encryptedMediaIndex')
   }
   tx.oncomplete=()=>resolve()
   tx.onabort=()=>reject(tx.error)
 })
}
// Atomically move acknowledged text's encrypted recordings into a separate durable outbox.
export const commitSentRecording=(out,entry)=>op('readwrite',s=>{
 // Keep annotated, not-yet-uploadable parts invisible to an already-open
 // older browser's archive uploader. Only the committed final ciphertext
 // enters the existing upload queue.
 const key=entry.parts?.some(p=>p.annotation)?'recordingPrep':'recordingOut'
 const r=s.get(key)
 r.onsuccess=()=>{const entries=r.result||[];if(!entries.some(p=>p.owner===entry.owner&&p.envelope.id===entry.envelope.id))s.put([...entries,entry],key)}
 s.put(out,'out');return r
})
// Resolve the exact durable bytes before upload. On a retry or another tab,
// use the already-materialized ciphertext, never generate a different upload
// for an acknowledged message/clip pair.
export function preparedRecordingEntry(current,expected,parts){
 if(!current||!Array.isArray(current.parts)||current.parts.length!==expected.length||parts.length!==expected.length)throw Error('Recording outbox changed')
 const same=(a,b)=>a.id===b.id&&a.seconds===b.seconds&&a.source===b.source
 if(!current.parts.every((p,i)=>same(p,expected[i])&&same(p,parts[i])))throw Error('Recording reference changed')
 if(!current.parts.some(p=>p.annotation))return current
 if(!current.parts.every((p,i)=>p.annotation?.id===expected[i].annotation?.id&&!parts[i].annotation&&parts[i].box?.byteLength>32))throw Error('Recording preparation changed')
 return {...current,parts}
}
export async function prepareRecordingUpload(owner,id,expected,parts){
 const db=await ready
 return new Promise((resolve,reject)=>{
   const tx=db.transaction('state','readwrite'),s=tx.objectStore('state')
   const active=s.get('device'),prep=s.get('recordingPrep'),out=s.get('recordingOut')
   let result=null
   out.onsuccess=()=>{
     if(active.result?.code!==owner||!active.result?.paired)return
     const waiting=prep.result||[],entries=out.result||[]
     const i=waiting.findIndex(p=>p.owner===owner&&p.envelope.id===id)
     const j=entries.findIndex(p=>p.owner===owner&&p.envelope.id===id)
     try{
       if(j>=0){result=preparedRecordingEntry(entries[j],expected,parts);if(result.parts.some(p=>p.annotation))throw Error('Uncommitted archive bytes');return}
       if(i<0)return
       result=preparedRecordingEntry(waiting[i],expected,parts)
       if(result.parts.some(p=>p.annotation))throw Error('Uncommitted archive bytes')
       s.put([...entries,result],'recordingOut')
       s.put(waiting.filter((_,index)=>index!==i),'recordingPrep')
     }catch{tx.abort()}
   }
   tx.oncomplete=()=>resolve(result)
   tx.onabort=()=>reject(tx.error||new Error('Recording preparation could not be committed'))
 })
}
export const removeRecordingUpload=(owner,id)=>op('readwrite',s=>{
 const r=s.get('recordingOut');r.onsuccess=()=>s.put((r.result||[]).filter(p=>p.owner!==owner||p.envelope.id!==id),'recordingOut');return r
})
export const queueRecording=items=>op('readwrite',s=>{
  s.delete('voicePending');s.delete('localDraft')
  return s.put(items,'out')
})
