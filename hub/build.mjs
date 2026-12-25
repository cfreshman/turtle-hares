import {readFileSync,writeFileSync,mkdirSync,existsSync,copyFileSync,readdirSync,lstatSync} from 'node:fs'
import {resolve,join,dirname,relative,isAbsolute} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {createRequire} from 'node:module'
import {createHash} from 'node:crypto'
import {readDeployment,writeBrowserDeployment} from '../messages/site/deployment.mjs'
const sourceRoot=resolve(dirname(fileURLToPath(import.meta.url)),'..')
const files=['dictation-archive.mjs','file-bucket.mjs','hub-lane.mjs','import-snapshot.mjs','node-app.mjs','pc-blob-relay.mjs','rain-media-lane.mjs','scheduler.mjs','server-entry.mjs','socket-auth.mjs','socket-client.mjs','socket-server.mjs','sqlite-d1.mjs','package.json','package-lock.json']
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
function copyTree(src,dst){
 mkdirSync(dst,{recursive:true})
 for(const entry of readdirSync(src,{withFileTypes:true})){
  const a=join(src,entry.name),b=join(dst,entry.name)
  if(entry.isSymbolicLink())throw Error('Unexpected symlink in release asset')
  if(entry.isDirectory())copyTree(a,b)
  else if(entry.isFile()){
   if(entry.name.startsWith('.')||/\.(?:pem|key|sqlite|db)$/i.test(entry.name)||/^(?:credentials|secrets|tokens)(?:\.|$)/i.test(entry.name))throw Error('Private or unexpected public asset filename.')
   copyFileSync(a,b)
  }
 }
}
export function buildHub({root=sourceRoot,dependencyRoot=root,output}={}){
 const site=join(root,'messages/site'),hub=join(root,'hub'),profile=readDeployment(site)
 const release=JSON.parse(readFileSync(join(site,'public/release.json'),'utf8')).version
 if(!/^\d{4}\.\d\d\.\d\d\.\d+$/.test(release))throw Error('Invalid release.')
 const outDir=join(hub,'dist'),dest=resolve(output??join(outDir,release)),rel=relative(outDir,dest)
 if(!rel||rel==='..'||isAbsolute(rel)||rel.split(/[\\/]/).includes('..'))throw Error('Build output must be a new hub/dist subdirectory.')
 if(existsSync(dest))throw Error('Release output already exists. Choose a new directory.')
 // The installed signed worker and pairing descriptor remain local runtime
 // inputs. Never fabricate either or publish them to Git.
 const descriptor=join(site,'worker/desktop.json')
 const {pk,hash:desktopHash}=JSON.parse(readFileSync(descriptor,'utf8'))
 if(!/^B[\w-]{86}$/.test(pk)||!/^[\w-]{43}$/.test(desktopHash))throw Error('Invalid local pairing descriptor.')
 const pub=join(site,'public')
 const receiver=JSON.parse(readFileSync(join(pub,'receiver.json'),'utf8'))
 const signed=readFileSync(join(pub,'turtle-hares-worker.mjs'))
 if(receiver.sha256!==hash(signed)||receiver.size!==signed.length||typeof receiver.signature!=='string'||!receiver.signature)throw Error('Signed receiver manifest does not match installed worker.')
 const esbuild=createRequire(join(dependencyRoot,'messages/site/package.json'))('esbuild')
 mkdirSync(outDir,{recursive:true});mkdirSync(dest)
 for(const file of files)copyFileSync(join(hub,file),join(dest,file))
 const outSite=join(dest,'site')
 mkdirSync(outSite);copyTree(pub,join(outSite,'public'))
 copyTree(join(site,'drizzle'),join(outSite,'drizzle'))
 for(const file of ['shell.html','connect.html'])copyFileSync(join(site,file),join(outSite,file))
 mkdirSync(join(outSite,'worker'));copyFileSync(descriptor,join(outSite,'worker/desktop.json'))
 writeFileSync(join(dest,'deployment.local.json'),JSON.stringify(profile)+'\n',{mode:0o600})
 writeBrowserDeployment(outSite,profile)
 writeFileSync(join(outSite,'public/connector.sha256'),receiver.sha256+'\n')
 esbuild.buildSync({absWorkingDir:site,entryPoints:['worker/chat.js'],bundle:true,platform:'node',target:'node22',format:'esm',outfile:join(outSite,'chat-bundle.mjs')})
 esbuild.buildSync({absWorkingDir:site,entryPoints:['worker/push-entry.js'],bundle:true,platform:'browser',target:'safari16',format:'iife',outfile:join(outSite,'public/worker.js')})
 if(!existsSync(join(outSite,'public',profile.dotAvatar.slice(1))))throw Error('Configured public avatar missing in release assets.')
 const deployedManifest={version:release,files:Object.fromEntries(['site/chat-bundle.mjs','site/public/worker.js','site/public/app.mjs','site/public/release.json'].map(p=>[p,hash(readFileSync(join(dest,p)))]))}
 writeFileSync(join(dest,'source-build-manifest.json'),JSON.stringify(deployedManifest,null,2)+'\n')
 return {output:dest,version:release}
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)console.log(buildHub())

