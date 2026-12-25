import {machine as thMachineConfig} from "../config/machines.mjs"
// A derived index, independent of the writer. Only committed draft receipts are
// consumed. Raw model output, prompts, job IDs and file paths stay on this PC.
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
export const wordRoot=()=>join((process.env.TURTLE_LIBRARY_HOME||(thMachineConfig.windowsDevDirectorySlash+"/101GB"))+'-operations','1gb','wordbase')
export const fingerprint=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex')
const validWord=w=>typeof w==='string'&&/^[a-z]{1,32}$/.test(w)
export function wordIndex(root=wordRoot()){
 mkdirSync(root,{recursive:true})
 const db=new DatabaseSync(join(root,'reference.sqlite'))
 db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;')
 db.exec('CREATE TABLE IF NOT EXISTS ingest(singleton INTEGER PRIMARY KEY, cursor INTEGER, processed INTEGER,total INTEGER);'+
   'INSERT OR IGNORE INTO ingest VALUES(1,0,0,0);'+
   'CREATE TABLE IF NOT EXISTS revisions(hash TEXT PRIMARY KEY,word TEXT NOT NULL,senses TEXT NOT NULL,author TEXT,flags TEXT,created INTEGER,previous TEXT);'+
   'CREATE INDEX IF NOT EXISTS byword ON revisions(word,created);'+
   'CREATE TABLE IF NOT EXISTS entries(word TEXT PRIMARY KEY,seq INTEGER UNIQUE NOT NULL,current TEXT NOT NULL REFERENCES revisions(hash),readable INTEGER,flagged INTEGER);'+
   'CREATE INDEX IF NOT EXISTS readable ON entries(readable,seq);'+
   'CREATE INDEX IF NOT EXISTS current_revision ON entries(current);'+
   'CREATE INDEX IF NOT EXISTS byprefix ON entries(readable,word);'+
   'CREATE TABLE IF NOT EXISTS scores(hash TEXT,rubric TEXT,score REAL,model TEXT,tokens INTEGER,ms INTEGER,at INTEGER,PRIMARY KEY(hash,rubric));')
 const head=db.prepare('SELECT * FROM ingest WHERE singleton=1')
 const add=db.prepare('INSERT OR IGNORE INTO revisions(hash,word,senses,author,flags,created,previous) VALUES(?,?,?,?,?,?,?)')
 const insert=db.prepare('INSERT INTO entries VALUES(?,?,?,?,?)')
 const step=db.prepare('UPDATE ingest SET cursor=?,processed=?,total=? WHERE singleton=1')
 const tallies=db.prepare('SELECT COUNT(*) AS readable,coalesce(SUM(flagged),0) AS flagged FROM entries WHERE readable=1')
 const get=db.prepare('SELECT r.*,e.flagged,e.seq,(SELECT score FROM scores WHERE hash=r.hash ORDER BY at DESC LIMIT 1) AS score FROM entries e JOIN revisions r ON r.hash=e.current WHERE e.word=? AND e.readable=1')
 function transaction(fn){
   db.exec('BEGIN IMMEDIATE')
   try{const v=fn();db.exec('COMMIT');return v}catch(e){db.exec('ROLLBACK');throw e}
 }
 function refresh(){
   const s=JSON.parse(readFileSync(join(root,'progress.json'),'utf8'))
   if(!Number.isSafeInteger(s.index)||s.index<0||s.index>s.total||s.processed>s.total)throw Error('Invalid Wordbase checkpoint.')
   let cursor=head.get().cursor
   while(cursor<s.index){
     const end=Math.min(s.index,cursor+250)
     const group=[]
     for(let i=cursor;i<end;i++){
       const p=join(root,'drafts',String(i+1).padStart(5,'0')+'.json')
       const r=JSON.parse(readFileSync(p,'utf8'))
       if(!Array.isArray(r.entries)||!r.entries.length||r.batch!==i+1)throw Error('Missing draft receipt.')
       group.push(r)
     }
     transaction(()=>{
       const base=head.get()
       if(base.cursor!==cursor)return
       let seq=base.processed
       for(const r of group)for(const e of r.entries){
         if(!validWord(e.word)||!Array.isArray(e.senses))throw Error('Malformed draft.')
         const senses=e.senses.filter(t=>typeof t==='string'&&t.trim()&&t.trim()!=='?')
         const key=fingerprint([e.word,senses])
         add.run(key,e.word,JSON.stringify(senses),r.model||'local',JSON.stringify(e.flags||[]),Date.now(),null)
         insert.run(e.word,++seq,key,+!!senses.length,+(e.status!=='draft'))
       }
       if(end===s.index&&seq!==s.processed)throw Error('Writer count does not match the committed receipts.')
       step.run(end,seq,s.total)
     })
     cursor=head.get().cursor
   }
   const {processed,total}=head.get()
   return {...tallies.get(),processed,total}
 }
 function entry(word){
   const r=validWord(word)&&get.get(word)
   if(!r)return null
   return {word:r.word,senses:JSON.parse(r.senses),model:r.author,flagged:!!r.flagged,score:r.score,seq:r.seq}
 }
 function browse({prefix='',offset=0,order='latest',before=0,limit=32}={}){
   if(typeof prefix!=='string'||!/^[a-z]{0,32}$/.test(prefix)||!Number.isSafeInteger(offset)||offset<0||
      !Number.isSafeInteger(before)||before<0||!Number.isSafeInteger(limit)||limit<1||limit>50||!['latest','az'].includes(order))throw Error('Invalid dictionary page.')
   const counts=refresh()
   const tail=order==='latest'?' ORDER BY e.seq DESC':' ORDER BY e.word'
   const condition=' WHERE e.readable=1 AND e.word>=? AND e.word<? AND e.seq<=?'
   const params=[prefix,prefix+'{',before||counts.processed]
   const data=db.prepare('SELECT e.word,e.seq,e.flagged,substr(json_extract(r.senses,\'$[0]\'),1,97) AS gloss FROM entries e JOIN revisions r ON e.current=r.hash'+condition+tail+' LIMIT ? OFFSET ?').all(...params,limit+1,offset)
   const matched=!prefix&&!before?counts.readable:db.prepare('SELECT count(*) AS n FROM entries e'+condition).get(...params).n
   return {counts,matched,offset,more:data.length>limit,rows:data.slice(0,limit),entry:prefix?entry(prefix):null}
 }
 return {db,refresh,entry,browse,transaction,close:()=>db.close()}
}
let current
export const activeWords=()=>current??=wordIndex()
