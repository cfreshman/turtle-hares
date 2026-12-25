import {DatabaseSync} from 'node:sqlite'
import {readFile,mkdir,readdir,stat} from 'node:fs/promises'
import {createReadStream} from 'node:fs'
import {createHash} from 'node:crypto'
import {resolve,join} from 'node:path'
import {createInterface} from 'node:readline'
import {sqliteD1} from './sqlite-d1.mjs'
import {fileBucket} from './file-bucket.mjs'
const allowed=['app_requests','assignments','board_agents','current_dream','live','meters','msgs','peer','peer_calls','requests','scans','stations','table_items','table_metadata','task_notes','workspace','sqlite_sequence']
const snapshot=resolve(process.argv[2]||''),target=resolve(process.argv[3]||''),schema=resolve(process.argv[4]||'')
if(!process.argv[2]||!process.argv[3]||!process.argv[4]||!target.startsWith('/var/lib/turtle-hares/state-'))throw Error('Specify snapshot, new service state, and schema folder.')
const manifest=JSON.parse(await readFile(join(snapshot,'manifest.json'),'utf8'))
if(manifest.version!==1||Object.keys(manifest.tables).length!==allowed.length||allowed.some(t=>!manifest.tables[t]))throw Error('Unexpected snapshot schema')
const digest=v=>createHash('sha256').update(v).digest('hex')
async function hashFile(path){const h=createHash('sha256');for await(const c of createReadStream(path))h.update(c);return h.digest('hex')}
for(const table of allowed){
 const info=manifest.tables[table]
 if(!Number.isSafeInteger(info.count)||info.count<0||await hashFile(join(snapshot,'rows',table+'.jsonl'))!==info.sha256)throw Error('Row export validation failed')
}
for(const obj of manifest.objects){
 if(obj.file!==digest(obj.key)||!Number.isSafeInteger(obj.size)||obj.size<0||obj.size>60_000_000)throw Error('Unexpected attachment metadata')
 const path=join(snapshot,'objects',obj.file)
 if((await stat(path)).size!==obj.size||await hashFile(path)!==obj.sha256)throw Error('Object checksum validation failed')
}
await mkdir(target,{recursive:true,mode:0o700})
if((await readdir(target)).length)throw Error('Destination state directory is not empty')
const filename=join(target,'relay.sqlite'),shim=sqliteD1(filename);shim.migrate(schema);shim.close()
const db=new DatabaseSync(filename),bucket=fileBucket(join(target,'bucket'))
const ident=s=>{if(!/^[a-z_][a-z0-9_]*$/i.test(s))throw Error('Invalid schema column');return '"'+s+'"'}
let rowsTotal=0
try{
 db.exec('PRAGMA foreign_keys=OFF; BEGIN IMMEDIATE')
 try{
   for(const table of allowed){
     const full=ident(table),columns=db.prepare('PRAGMA table_info('+full+')').all().map(x=>x.name),count=db.prepare('SELECT count(*) n FROM '+full).get().n
     if(table==='sqlite_sequence'){db.exec('DELETE FROM sqlite_sequence')}
     else if(count!==0)throw Error('Target table is not empty')
     const insert=db.prepare('INSERT INTO '+full+' ('+columns.map(ident).join(',')+') VALUES ('+columns.map(()=>'?').join(',')+')')
     let n=0
     for await(const line of createInterface({input:createReadStream(join(snapshot,'rows',table+'.jsonl')),crlfDelay:Infinity})){
       const row=JSON.parse(line)
       if(Object.keys(row).length!==columns.length||columns.some(c=>!Object.hasOwn(row,c)))throw Error('Unexpected row fields')
       const values=columns.map(c=>row[c])
       if(values.some(v=>v!==null&&typeof v!=='string'&&typeof v!=='number'))throw Error('Unexpected row value')
       insert.run(...values);n++
     }
     if(n!==manifest.tables[table].count||db.prepare('SELECT count(*) n FROM '+full).get().n!==n)throw Error('Import row count mismatch')
     rowsTotal+=n
   }
   db.exec('COMMIT')
 }catch(e){db.exec('ROLLBACK');throw e}
 db.exec('PRAGMA foreign_keys=ON')
 if(db.prepare('PRAGMA integrity_check').get().integrity_check!=='ok')throw Error('SQLite integrity check failed')
 for(const obj of manifest.objects){
   const result=await bucket.put(obj.key,await readFile(join(snapshot,'objects',obj.file)),{customMetadata:obj.metadata,onlyIf:{etagDoesNotMatch:'*'}})
   if(!result||result.size!==obj.size)throw Error('Object import failed')
 }
 let n=0,cursor
 do{const page=await bucket.list({limit:500,...(cursor?{cursor}:{})});n+=page.objects.length;cursor=page.truncated?page.cursor:null}while(cursor)
 if(n!==manifest.objects.length)throw Error('Imported object count mismatch')
 console.log('Imported and verified '+rowsTotal+' rows and '+n+' objects; SQLite integrity OK')
}finally{db.close();bucket.close()}
