import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {join,dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {openGallery,defaultArchive,validSha,validSeed} from './core.mjs';
const here=dirname(fileURLToPath(import.meta.url));
const publicDir=join(here,'public');
const mainCsp="default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob: data:; connect-src 'self'; worker-src 'self'; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const workerCsp="default-src 'none'; script-src 'self' 'unsafe-eval'; connect-src 'none'; worker-src 'none'; object-src 'none'; base-uri 'none';";
const routes=new Map([
 ['/',{file:'index.html',mime:'text/html; charset=utf-8',csp:mainCsp}],
 ['/viewer.js',{file:'viewer.js',mime:'text/javascript; charset=utf-8',csp:mainCsp}],
 ['/style.css',{file:'style.css',mime:'text/css; charset=utf-8',csp:mainCsp}],
 ['/render-worker.js',{file:'render-worker.js',mime:'text/javascript; charset=utf-8',csp:workerCsp}]
]);
const baseHeaders={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
function reply(res,status,body,mime='application/json; charset=utf-8',headers={}){
 const bytes=Buffer.isBuffer(body)?body:Buffer.from(typeof body==='string'?body:JSON.stringify(body));
 res.writeHead(status,{...baseHeaders,'Content-Type':mime,'Content-Length':bytes.length,...headers});res.end(bytes);
}
async function readBytes(req,max=12*1024*1024){
 const chunks=[];let n=0;
 for await(const c of req){n+=c.length;if(n>max)throw Error('PNG frame too large.');chunks.push(c);}
 return Buffer.concat(chunks,n);
}
export async function startKiosk2({root=defaultArchive(),host='127.0.0.1',port=18771,builtinFile}={}){
 if(host!=='127.0.0.1')throw Error('Kiosk-2 is a local viewer.');
 const gallery=await openGallery({root,...(builtinFile?{builtinFile}:{})});
 const server=http.createServer(async(req,res)=>{
  try{
   const actual=server.address()?.port,allowed=new Set(['127.0.0.1:'+actual,'localhost:'+actual]);
   if(!allowed.has(req.headers.host)){reply(res,403,{error:'Local viewer only.'});return;}
   const url=new URL(req.url,'http://'+req.headers.host),route=routes.get(url.pathname);
   if(req.method==='GET'&&route){reply(res,200,await readFile(join(publicDir,route.file)),route.mime,{'Content-Security-Policy':route.csp});return;}
   if(req.method==='GET'&&url.pathname==='/api/catalog'){reply(res,200,await gallery.list());return;}
   if(req.method==='GET'&&url.pathname.startsWith('/api/source/')){
    const id=url.pathname.slice('/api/source/'.length),art=await gallery.getSource(id);
    if(art)reply(res,200,art.source,'text/plain; charset=utf-8');else reply(res,404,{error:'Artwork not found.'});return;
   }
   if(req.method==='POST'&&url.pathname==='/api/archive'){
    if(req.headers.origin!=='http://'+req.headers.host||req.headers['content-type']!=='image/png'){reply(res,403,{error:'Viewer archive request required.'});return;}
    const id=url.searchParams.get('source'),seedStr=url.searchParams.get('seed'),seed=Number(seedStr);
    if(!validSha(id)||seedStr===null||seedStr.trim()===''||!validSeed(seed)){reply(res,400,{error:'Invalid frame metadata.'});return;}
    try{reply(res,200,await gallery.archiveFrame({sourceSha256:id,seed,bytes:await readBytes(req)}))}
    catch(e){reply(res,400,{error:e.message});}return;
   }
   reply(res,404,{error:'Not found.'});
  }catch{if(!res.headersSent)reply(res,500,{error:'Kiosk-2 request failed.'});else res.end();}
 });
 await new Promise((ok,fail)=>{server.once('error',fail);server.listen(port,host,ok)});
 return {server,gallery,url:'http://'+host+':'+server.address().port,close:()=>new Promise((ok,fail)=>server.close(e=>e?fail(e):ok()))};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const port=Number(process.env.KIOSK2_PORT||18771);const app=await startKiosk2({port});
 console.log('Kiosk-2 viewer: '+app.url+'\nArchive: '+app.gallery.root+'\nNo model or other Kiosk service started.');
}
