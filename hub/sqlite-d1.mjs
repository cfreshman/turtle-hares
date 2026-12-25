import {DatabaseSync} from 'node:sqlite'
import {readFileSync,readdirSync} from 'node:fs'
import {join} from 'node:path'
// Match the subset of D1 actually used by the current worker. All operations
// are synchronous inside one JS turn; batch uses a rollback-capable transaction.
export function sqliteD1(path){
 const db=new DatabaseSync(path)
 db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON')
 const owner=Symbol('sqlite-d1')
 function execute(statement,mode){
   const prepared=db.prepare(statement.query)
   if(mode==='first')return prepared.get(...statement.params)??null
   if(mode==='all')return {success:true,results:prepared.all(...statement.params),meta:{changes:0}}
   const result=prepared.run(...statement.params)
   return {success:true,results:[],meta:{changes:Number(result.changes),last_row_id:Number(result.lastInsertRowid)}}
 }
 function statement(query,params=[]){
   const item={owner,query,params,bind:(...args)=>statement(query,args)}
   item.first=async()=>execute(item,'first')
   item.all=async()=>execute(item,'all')
   item.run=async()=>execute(item,'run')
   return item
 }
 async function batch(items){
   if(items.some(x=>x.owner!==owner))throw Error('Foreign statement in batch')
   db.exec('BEGIN IMMEDIATE')
   try{
     const results=items.map(item=>{
       const query=item.query.trim()
       return execute(item,/^(SELECT|WITH|PRAGMA)\b/i.test(query)||/\bRETURNING\b/i.test(query)?'all':'run')
     })
     db.exec('COMMIT')
     return results
   }catch(error){db.exec('ROLLBACK');throw error}
 }
 function migrate(dir){
   db.exec('CREATE TABLE IF NOT EXISTS local_schema_migrations (name TEXT PRIMARY KEY)')
   for(const name of readdirSync(dir).filter(x=>/^\d{4}_.+\.sql$/.test(x)).sort()){
     if(db.prepare('SELECT 1 FROM local_schema_migrations WHERE name=?').get(name))continue
     db.exec('BEGIN IMMEDIATE')
     try{db.exec(readFileSync(join(dir,name),'utf8'));db.prepare('INSERT INTO local_schema_migrations VALUES (?)').run(name);db.exec('COMMIT')}
     catch(error){db.exec('ROLLBACK');throw Error('Migration '+name+' failed: '+error.message)}
   }
 }
 return {prepare:query=>statement(query),batch,migrate,close:()=>db.close()}
}
