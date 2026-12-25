import {strict as assert} from 'node:assert'
import {randomUUID} from 'node:crypto'
import {mkdtemp,writeFile,readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {relay} from './board-relay.mjs'
import {channel} from '../messages/public/keys.mjs'
import {prepareDocuments} from '../messages/documents.mjs'

export async function docFixture(d1=false,actual=false){
 const env=await relay({d1})
 const {phone,pc,device,desk,client}=env
 const dir=await mkdtemp(resolve('work/doc-'))
 const files=[]
 for(const [name,title,kind] of [['three-computers.html','Three computers, three jobs','navy'],['reload-times.html','Where the 20 seconds went','orange']]){
   const path=actual?resolve('work/artifacts',name):join(dir,name)
   if(!actual)await writeFile(path,'<!doctype html><html lang="en"><head><meta charset="utf-8"><title>'+title+'</title><style>html{background:white;font:17px monospace;color:'+kind+'}article{min-height:160vh}h1{font-size:24px}</style></head><body><article><h1>'+title+'</h1><div id="chart"></div></article><footer>End of '+kind+'</footer><script>const data={value:"'+kind+'"};document.getElementById("chart").textContent=data.value</script></body></html>')
   files.push({path,title})
 }
 const args={files,body:'Two original reports',requestKey:'fixture.documents.'+randomUUID(),model:'astra'}
 const prepared=await prepareDocuments(args,env)
 const again=await prepareDocuments(args,env)
 assert.deepEqual(again,prepared)
 const attachments=JSON.parse(prepared.detail.split('\n')[1])
 const writer=await channel(pc,phone.pk,'pc',device)
 const msg=await writer.seal({body:prepared.body,author:'astra',detail:prepared.detail})
 await desk('send',msg)
 const download=(ref,token=phone.token,message=msg.id)=>client('https://test.invalid/v1/document',{method:'POST',headers:{'Content-Type':'application/json','x-th-key':token},body:JSON.stringify({device,id:ref.id,message})})
 return {...env,prepared,msg,files,attachments,download}
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const env=await docFixture(process.argv.includes('--d1'))
 try{
   const {pc,phone,files,device,attachments,download}=env
   assert.equal(attachments.length,2)
   assert.notEqual(attachments[0].id,attachments[1].id)
   const phoneKeys=await channel(phone,pc.pk,'phone',device)
   for(const [i,ref] of attachments.entries()){
     const res=await download(ref)
     assert.equal(res.status,200)
     const body=await res.arrayBuffer()
     assert(!Buffer.from(body).includes('<html'))
     assert.deepEqual(Buffer.from(await phoneKeys.photoOpen(body,ref.id,'pc','document')),await readFile(files[i].path))
     await assert.rejects(phoneKeys.photoOpen(body,attachments[1-i].id,'pc','document'))
     assert.equal((await download(ref,pc.token)).status,403)
     assert.equal((await download(ref,phone.token,randomUUID())).status,404)
   }
   const frame=await env.client('https://test.invalid/v1/document-frame',{method:'GET'})
   const policy=frame.headers.get('Content-Security-Policy')
   assert.match(policy,/sandbox allow-scripts/)
   assert.doesNotMatch(policy,/allow-same-origin/)
   assert.match(policy,/connect-src 'none'/)
   assert.match(policy,/form-action 'none'/)
   console.log('PASS two distinct encrypted HTML originals, idempotent upload, authenticated message and isolated viewer')
 }finally{await env.close()}
}
