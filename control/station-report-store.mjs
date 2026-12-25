import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
const DB='station-reports.sqlite', DAY=86400000;
const clean=v=>typeof v==='string'?v.trim():'';
function plain(v){return !!v&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(v)}
export function stationReportStore(root,{clock=Date.now}={}){
 const path=join(root,DB);
 return async function publish(args,{actor,active}){
  const text=clean(args?.text);actor=clean(actor);
  if(!plain(text)||!plain(actor))throw Error('Use a substantive plain-text report and an authorized agent identity.');
  if(typeof active!=='function'||!await active())throw Error('Station report requires the current authorized activity.');
  const at=clock();if(!Number.isSafeInteger(at)||at<0)throw Error('Invalid system time.');
  const db=new DatabaseSync(path);
  try{
   db.exec('PRAGMA busy_timeout=3000; CREATE TABLE IF NOT EXISTS station_reports(id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, actor TEXT NOT NULL, text TEXT NOT NULL)');
   const result=db.prepare('INSERT INTO station_reports(at,actor,text) VALUES(?,?,?)').run(at,actor,text);
   return {report:{id:Number(result.lastInsertRowid),at,actor,text}};
  }finally{db.close()}
 }
}
export function readStationReports(root,{limit=100,clock=Date.now}={}){
 const path=join(root,DB);if(!existsSync(path))return [];
 const count=Math.min(100,Math.max(0,Number.isSafeInteger(limit)?limit:100));
 const db=new DatabaseSync(path,{readOnly:true});
 try{
  db.exec('PRAGMA busy_timeout=3000');
  if(!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='station_reports'").get())return [];
  const cutoff=clock()-DAY;
  return db.prepare('SELECT id,at,actor,text FROM station_reports ORDER BY at DESC,id DESC LIMIT ?').all(count)
    .filter((row,i)=>i<30||row.at>=cutoff).reverse();
 }finally{db.close()}
}
