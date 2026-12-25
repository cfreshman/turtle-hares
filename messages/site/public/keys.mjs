// Same Web Crypto operations in Safari and Node. No private keys are sent to the relay.
// Single photos keep their original wire format. Albums share a message ID
// and a single authenticated blob so retries and expiry stay atomic.
export const maxPhotos=16,albumLimit=19200000
export async function packPhotos(blobs){
 if(!blobs.length||blobs.length>maxPhotos)throw Error('Invalid photo count.')
 if(blobs.length===1)return blobs[0].arrayBuffer()
 const parts=[]
 for(const blob of blobs){
   if(!blob.size||blob.size>3100000)throw Error('Invalid photo size.')
   const length=new ArrayBuffer(4)
   new DataView(length).setUint32(0,blob.size)
   parts.push(length,blob)
 }
 const pack=new Blob(parts)
 if(pack.size>albumLimit)throw Error('Use fewer photos in this message.')
 return pack.arrayBuffer()
}
export function unpackPhotos(buffer,count=1){
 if(!Number.isInteger(count)||count<1||count>maxPhotos||buffer.byteLength>albumLimit)throw Error('Invalid attachment.')
 const bytes=buffer instanceof Uint8Array?buffer:new Uint8Array(buffer)
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),photos=[]
 let offset=0
 for(let i=0;i<count;i++){
   const n=count===1?buffer.byteLength:view.getUint32(offset)
   if(count!==1)offset+=4
   if(n<4||n>3100000||offset+n>buffer.byteLength||view.getUint16(offset)!==0xffd8||view.getUint16(offset+n-2)!==0xffd9)throw Error('Invalid JPEG attachment.')
   photos.push(bytes.subarray(offset,offset+n))
   offset+=n
 }
 if(offset!==buffer.byteLength)throw Error('Unexpected attachment data.')
 return photos
}

// Legacy HKDF protocol namespace. Changing it would invalidate every existing paired ciphertext.
const PAIRING_SALT_NAMESPACE='th.freshman.dev/device/'
const encoder=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true});
const subtle=globalThis.crypto.subtle;
const ec={name:'ECDH',namedCurve:'P-256'};
const text=v=>encoder.encode(v);
export function encode(bytes){
  let s='';for(const n of new Uint8Array(bytes))s+=String.fromCharCode(n);
  return btoa(s).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
}
export function decode(v){
  if(typeof v!=='string'||!/^[\w-]+$/.test(v))throw Error('Invalid binary value.');
  const raw=atob(v.replaceAll('-','+').replaceAll('_','/'));
  return Uint8Array.from(raw,c=>c.charCodeAt(0));
}
export const random=n=>encode(crypto.getRandomValues(new Uint8Array(n)));
export async function hash(s){return encode(await subtle.digest('SHA-256',text(s)))}
export async function scanProof(secret,link,code){
  const k=await subtle.importKey('raw',decode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  return encode(await subtle.sign('HMAC',k,text(['turtle-hares-qr-v1',link,code].join('|'))));
}
export async function identity(backup=false){
  const pair=await subtle.generateKey(ec,backup,['deriveBits']);
  return {pk:encode(await subtle.exportKey('raw',pair.publicKey)),privateKey:pair.privateKey,token:random(32)};
}
export async function publicKey(pk){return subtle.importKey('raw',decode(pk),ec,false,[])}
export async function companionOffer(self,code){
 const privateJwk=await subtle.exportKey('jwk',self.privateKey)
 return 'THC1.'+encode(text(JSON.stringify({v:1,pk:self.pk,privateJwk,token:self.token,code,desk:self.desk})))
}
export async function importCompanion(raw){
 if(typeof raw!=='string'||!raw.startsWith('THC1.'))throw Error('Scan a Turtle Hares companion link.')
 let value
 try{value=JSON.parse(decoder.decode(decode(raw.slice(5))))}catch{throw Error('Invalid companion link.')}
 const {v,pk,privateJwk,token,code,desk}=value
 if(v!==1||typeof pk!=='string'||!/^B[\w-]{86}$/.test(pk)||typeof token!=='string'||!token||typeof code!=='string'||!/^[A-HJ-NP-Z2-9]{12}$/.test(code)||
   privateJwk?.kty!=='EC'||privateJwk.crv!=='P-256'||typeof privateJwk.d!=='string'||typeof privateJwk.x!=='string'||typeof privateJwk.y!=='string'||!privateJwk.x||!privateJwk.y)throw Error('Invalid companion link.')
 const privateKey=await subtle.importKey('jwk',privateJwk,ec,true,['deriveBits'])
 const derived=encode(new Uint8Array([4,...decode(privateJwk.x),...decode(privateJwk.y)]))
 if(derived!==pk)throw Error('Companion key mismatch.')
 return {pk,privateKey,token,code,desk,hash:await hash(token)}
}
export async function fingerprint(pc,phone,tokenHash){
  const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes=new Uint8Array(await subtle.digest('SHA-256',text(['th-device-1',pc,phone,tokenHash].join('|'))));
  return Array.from(bytes.slice(0,12),x=>alphabet[x&31]).join('');
}
export async function agreement(self,peer){
  const pub=await publicKey(peer);
  return subtle.deriveBits({name:'ECDH',public:pub},self.privateKey,256);
}
export async function channel(self,peer,side,device){
  return derive(await agreement(self,peer),side,device)
}
export async function pastChannels(keys,archive){
  const result=new Map()
  if(!archive)return result
  const parsed=await keys.open(JSON.parse(archive))
  for(const [device,value] of JSON.parse(parsed.body)){
    result.set(device,await derive(decode(value).buffer,'phone',device))
  }
  return result
}
async function derive(seed,side,device){
  const master=await subtle.importKey('raw',seed,'HKDF',false,['deriveKey']);
  new Uint8Array(seed).fill(0);
  const keys={};
  for(const name of ['pc','phone']){
    keys[name]=await subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:text(PAIRING_SALT_NAMESPACE+device),
      info:text('turtle-hares/v1/'+name)},master,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  }
  const options=(from,id,iv)=>({name:'AES-GCM',iv:decode(iv),additionalData:text(['th1',device,from,id].join('|')),tagLength:128});
  return {
    async photoSeal(plain,id,kind='photo'){
      if(plain.byteLength>(kind==='dictation'?57800000:kind==='picture'?5000000:kind==='voice'||kind==='album'||kind==='note'?19200000:3100000))throw Error('Photo is too large.');
      const iv=crypto.getRandomValues(new Uint8Array(12));
      const body=new Uint8Array(await subtle.encrypt(options(side,kind+':'+id,encode(iv)),keys[side],plain));
      const box=new Uint8Array(12+body.byteLength);box.set(iv);box.set(body,12);return box;
    },
    async photoOpen(box,id,from='phone',kind='photo'){
      const bytes=new Uint8Array(box);
      if(bytes.length<32||bytes.length>(kind==='dictation'?57800028:kind==='picture'?5000028:kind==='voice'||kind==='album'||kind==='note'?19200028:3100028))throw Error('Invalid photo size.');
      const result=new Uint8Array(await subtle.decrypt(options(from,kind+':'+id,encode(bytes.subarray(0,12))),keys[from],bytes.subarray(12)));
      if(kind==='photo'&&(result[0]!==255||result[1]!==216||result[2]!==255||result.at(-2)!==255||result.at(-1)!==217))throw Error('Unsupported photo.');
      return result;
    },
    async seal(payload,id=crypto.randomUUID()){
      const raw=text(JSON.stringify(payload));
      if(raw.byteLength>24000)throw Error('Message is too long. Split it into smaller parts.');
      const data=new Uint8Array(Math.ceil(raw.length/256)*256).fill(32);data.set(raw);
      const iv=random(12);
      return {id,device,from:side,iv,box:encode(await subtle.encrypt(options(side,id,iv),keys[side],data))};
    },
    async open(item){
      if(item.device!==device||!['pc','phone'].includes(item.from))throw Error('Unexpected device.');
      const plain=await subtle.decrypt(options(item.from,item.id,item.iv),keys[item.from],decode(item.box));
      const msg=JSON.parse(decoder.decode(plain));
      if(!msg||typeof msg.body!=='string'||!msg.body.trim())throw Error('Invalid message.');
      // Native owner input has its own visible PC provenance. The PC
      // receiver additionally verifies its local microphone outbox receipt.
      const voice=item.from==='pc'&&msg.origin==='pc-voice'&&msg.to==='auto'&&msg.dictated===true&&
        !msg.kind&&typeof msg.voiceRequest==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(msg.voiceRequest)&&Number.isSafeInteger(msg.voiceCapturedAt)
      return {...msg,author:item.from==='phone'||voice?'you':(['codex','luna','terra','sol','astra','spark4','qwen4','system'].includes(msg.author)?msg.author:'system'),
        id:item.id,seq:item.seq,at:item.at};
    }
  };
}
