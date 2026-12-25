import {lookup} from 'node:dns/promises'
import {get} from 'node:https'
import {BlockList,isIP} from 'node:net'
import {createHash} from 'node:crypto'

const maxBytes=32*1024*1024
const reserved=new BlockList(),global6=new BlockList()
for(const subnet of ['0.0.0.0/8','10.0.0.0/8','100.64.0.0/10','127.0.0.0/8','169.254.0.0/16','172.16.0.0/12','192.0.0.0/24','192.0.2.0/24','192.88.99.0/24','192.168.0.0/16','198.18.0.0/15','198.51.100.0/24','203.0.113.0/24','224.0.0.0/3','2001::/23','2001:db8::/32','2002::/16','3fff::/20']){
 const [ip,width]=subnet.split('/')
 reserved.addSubnet(ip,Number(width),isIP(ip)===6?'ipv6':'ipv4')
}
global6.addSubnet('2000::',3,'ipv6')
function publicIP(ip){
 const v=isIP(ip)
 return (v===4||v===6&&global6.check(ip,'ipv6'))&&!reserved.check(ip,v===6?'ipv6':'ipv4')
}
function address(value){
 const u=URL.parse(value)
 if(!u||u.protocol!=='https:'||u.username||u.password||u.port||u.hash||u.href.length>8192||
    isIP(u.hostname.replace(/^\[|\]$/g,''))||!u.hostname.includes('.'))throw Error('Use a public HTTPS audio link.')
 return u
}

// Never infer permission from a URL in a model response, quotation or earlier chat.
export function requestedTrack(value,query,withoutMusic){
 if(value===undefined)return ''
 if(typeof value!=='string'||!value||withoutMusic)throw Error('Choose one soundtrack consistent with the paired request.')
 const links=String(query||'').match(/https:\/\/[^\s<>"\x00-\x1F]+/ig)||[]
 if(!links.some(link=>link===value||link.replace(/[.,;!?)\]}]+$/,'')===value))throw Error('Use the exact audio link supplied in the paired request.')
 return address(value).href
}

// Resolve and pin each hop separately. No cookies, credentials, referrer or reused sockets.
const download=(url,ip,signal)=>new Promise((resolve,reject)=>{
 const req=get(url,{agent:false,signal,family:isIP(ip),autoSelectFamily:false,
   lookup:(_host,_options,cb)=>cb(null,ip,isIP(ip)),headers:{Accept:'audio/*'}},resolve)
 req.once('error',reject)
})
export async function externalAudio(value,{resolve=lookup,request=download}={}){
 const signal=AbortSignal.timeout(25000)
 let url=address(value)
 for(let hop=0;hop<=3;hop++){
   const addresses=await Promise.race([resolve(url.hostname,{all:true,order:'ipv4first'}),
     new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(Error('Audio lookup timed out.')),{once:true}))])
   if(!addresses.length||addresses.some(({address:ip})=>!publicIP(ip)))throw Error('Audio must be publicly reachable.')
   const res=await request(url,addresses[0].address,signal)
   try{
     if([301,302,303,307,308].includes(res.statusCode)&&res.headers.location){
       url=address(URL.parse(res.headers.location,url)?.href)
       continue
     }
     if(res.statusCode!==200)throw Error('Audio returned HTTP '+res.statusCode+'.')
     const type=(res.headers['content-type']||'').split(';')[0].toLowerCase()
     if(!/^audio\/(?:mpeg|mp3|x-mp3|mp4|x-m4a|wav|wave|x-wav|flac|x-flac|ogg)$/.test(type)&&type!=='application/octet-stream')throw Error('Expected a direct audio file.')
     const size=Number(res.headers['content-length'])
     if(size>maxBytes)throw Error('Audio exceeds 32 MiB.')
     const parts=[]
     let n=0
     for await(const part of res){
       if((n+=part.length)>maxBytes)throw Error('Audio exceeds 32 MiB.')
       parts.push(part)
     }
     if(!n||Number.isFinite(size)&&n!==size)throw Error('Incomplete soundtrack.')
     const data=Buffer.concat(parts,n)
     const sig=data.toString('latin1',0,12)
     const format=sig.startsWith('ID3')||data[0]===255&&(data[1]&0xe6)===0xe2?'mp3':
       sig.startsWith('RIFF')&&sig.endsWith('WAVE')?'wav':sig.startsWith('fLaC')?'flac':
       sig.startsWith('OggS')?'ogg':sig.slice(4,8)==='ftyp'?'mov':''
     if(!format)throw Error('Unsupported audio file.')
     return {data,format,sourceSha256:createHash('sha256').update(data).digest('hex')}
   }finally{res.destroy()}
 }
 throw Error('Too many redirects for this audio link.')
}

export function musicMetadata(url,sourceSha256){
 const original=address(url)
 // Retain only the owner-facing source, never a signed redirect or query.
 return {music:'external',musicUrl:original.origin+original.pathname,sourceSha256}
}
