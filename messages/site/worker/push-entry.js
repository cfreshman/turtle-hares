import { channel } from '../public/keys.mjs'
const TH_OPEN=d=>channel(d,d.desk,'phone',d.code)
const cache='th-shell-202'
const assets=['/','/app.mjs','/recall.mjs','/app.css','/store.mjs','/photo.mjs','/speech.mjs','/keys.mjs','/icons.svg','/icon-40.png','/icon-192.png','/icon-180.png','/app.webmanifest','/noto-sans-mono.ttf']
self.addEventListener('install',e=>e.waitUntil(caches.open(cache).then(c=>c.addAll(assets)).catch(()=>{}).then(()=>self.skipWaiting())))
assets.push('/ingress-safety.mjs','/settings-health.mjs','/hibernate.mjs','/settings-health.css','/public-tool-panel.mjs','/fast-final.mjs','/automations.mjs','/deployment-profile.mjs','/deployment-profile.local.js','/share-recording.mjs')
assets.push('/panels.mjs','/usage.mjs','/outputs.mjs','/reader101.mjs','/v1/reader-frame','/board.mjs','/board.css','/board-data.mjs','/table-data.mjs','/table-wire.mjs','/table-pane.mjs','/table-pane.css','/table-compose.css','/table-refs.mjs','/app-permissions.mjs','/bloom.mjs','/ripple.mjs','/markdown-it.min.js','/scanner.mjs','/jsQR.js','/pcm.js','/pictures.mjs','/render-codec.mjs')
assets.push('/socket-client.mjs','/now-playing.mjs','/now-playing.css','/documents.mjs','/readings.mjs','/score-history.mjs','/pca.mjs','/readings.css','/finish.css','/character.mjs','/audio-notes.mjs','/recording-data.mjs','/recordings.mjs','/animated-note.mjs','/voice-format.mjs','/voice-paint.mjs','/agents.mjs')
self.addEventListener('activate',e=>e.waitUntil((async()=>{
  for(const name of await caches.keys())if(name.startsWith('th-shell-')&&name!==cache)await caches.delete(name)
  await self.clients.claim()
})()))
self.addEventListener('fetch',e=>{
 const u=new URL(e.request.url)
 if(e.request.method!=='GET'||u.origin!==location.origin||!assets.includes(u.pathname))return
 e.respondWith(fetch(e.request).catch(()=>caches.match(u.pathname)))
})
const setting=name=>new Promise(resolve=>{
 const open=indexedDB.open('th-messages-v1',1)
 open.onupgradeneeded=()=>open.result.createObjectStore('state')
 open.onerror=()=>resolve(false)
 open.onsuccess=()=>{try{const r=open.result.transaction('state').objectStore('state').get(name);r.onsuccess=()=>resolve(r.result);r.onerror=()=>resolve(false)}catch{resolve(false)}}
})
self.addEventListener('push',event=>{
 event.waitUntil((async()=>{
  let title='New message',body='Tap to open the conversation.',id,cards=false
  try{
    const data=event.data.json(),m=data.envelope
    if(data.type==='test'){title='Notifications are on';body='Your PC can reach this phone.'}
    if(data.type==='approval'){title='Computer Use';body='Review a request in Cards.';id=data.id;cards=true}
    if(m&&m.from==='pc'){
      id=m.id
      const d=await setting('device')
      if(d&&d.code===m.device){
       const msg=await (await TH_OPEN(d)).open(m)
       title=({codex:'Astra',luna:'Luna',terra:'Terra',sol:'Sol',astra:'Astra',spark4:'Spark',qwen4:'Qwen4',system:'PC status'})[msg.author]||title
       body=msg.ask?'Your input is needed.':'New message'
       if(await setting('previews'))body=(msg.title||msg.body).slice(0,160)
      }
    }
  }catch{}
  await self.registration.showNotification(title,{body,icon:'/icon-192.png?v=10',badge:'/icon-192.png?v=10',data:{id,cards},...(id?{tag:'message-'+id}:{} )})
  const clients=await self.clients.matchAll({type:'window',includeUncontrolled:true})
  clients.forEach(c=>c.postMessage('refresh'))
 })())
})
self.addEventListener('notificationclick',event=>{
 event.notification.close()
 event.waitUntil((async()=>{
  try{
    if(self.registration.getNotifications)for(const n of await self.registration.getNotifications())try{n.close()}catch{}
    await self.navigator.clearAppBadge?.()
  }catch{}
  const tabs=await self.clients.matchAll({type:'window',includeUncontrolled:true})
  const cards=event.notification.data?.cards
  for(const t of tabs)if('focus' in t){await t.focus();t.postMessage(cards?'openCards':'refresh');return}
  await self.clients.openWindow(cards?'/#cards':'/')
 })())
})


