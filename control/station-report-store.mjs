import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
const DAY=86400000;
const stores={report:{file:'station-reports.sqlite',table:'station_reports'},signal:{file:'station-signals.sqlite',table:'station_signals'}};
const clean=v=>typeof v==='string'?v.trim():'';
function plain(v){return !!v&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(v)}
function stationEntryStore(root,kind,{clock=Date.now}={}){
 const {file,table}=stores[kind],path=join(root,file);
 return async function publish(args,{actor,active}){
  const text=clean(args?.text);actor=clean(actor);
  if(!plain(text)||!plain(actor))throw Error('Use a substantive plain-text '+kind+' and an authorized agent identity.');
  if(typeof active!=='function'||!await active())throw Error('Station '+kind+' requires the current authorized activity.');
  const at=clock();if(!Number.isSafeInteger(at)||at<0)throw Error('Invalid system time.');
  const db=new DatabaseSync(path);
  try{
   db.exec(`PRAGMA busy_timeout=3000; CREATE TABLE IF NOT EXISTS ${table}(id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, actor TEXT NOT NULL, text TEXT NOT NULL)`);
   const result=db.prepare(`INSERT INTO ${table}(at,actor,text) VALUES(?,?,?)`).run(at,actor,text);
   return {[kind]:{id:Number(result.lastInsertRowid),at,actor,text}};
  }finally{db.close()}
 }
}
export const stationReportStore=(root,options)=>stationEntryStore(root,'report',options);
export const stationSignalStore=(root,options)=>stationEntryStore(root,'signal',options);
function readStationEntries(root,kind,{limit=100,clock=Date.now}={}){
 const {file,table}=stores[kind],path=join(root,file);if(!existsSync(path))return [];
 const count=Math.min(100,Math.max(0,Number.isSafeInteger(limit)?limit:100));
 const db=new DatabaseSync(path,{readOnly:true});
 try{
  db.exec('PRAGMA busy_timeout=3000');
  if(!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table))return [];
  const cutoff=clock()-DAY;
  return db.prepare(`SELECT id,at,actor,text FROM ${table} ORDER BY at DESC,id DESC LIMIT ?`).all(count)
    .filter((row,i)=>kind==='signal'||i<30||row.at>=cutoff).reverse();
 }finally{db.close()}
}
export const readStationReports=(root,options)=>readStationEntries(root,'report',options);
export const readStationSignals=(root,options)=>readStationEntries(root,'signal',options);
