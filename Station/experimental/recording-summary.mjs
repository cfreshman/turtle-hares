import {DatabaseSync} from 'node:sqlite';
import {join} from 'node:path';
// Only duration metadata: no archive bytes, transcript, keys or recordings read here.
export function recordingArchiveSummary(local){
 let db;try{
  db=new DatabaseSync(join(local,'phone-messages.sqlite'),{readOnly:true});
  const count=Number(db.prepare("SELECT count(*) AS n FROM (SELECT DISTINCT kind,hash FROM recording_files WHERE kind IN ('dictation','note'))").get().n)
  if(!db.prepare('PRAGMA table_info(recording_files)').all().some(c=>c.name==='duration_seconds'))return {count,known:0,seconds:null,durationKnown:false};
  const hasRefs=!!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='recording_reference_durations'").get();
  // Join metadata only to the exact still-existing archive identity; no stale hash or receipt can count.
  const references=hasRefs?` UNION ALL SELECT r.kind,r.hash,CASE WHEN typeof(x.seconds) IN ('real','integer') AND x.seconds>0 AND x.seconds<=86400 THEN x.seconds END,x.conflict FROM recording_reference_durations x JOIN recording_files r ON r.device=x.device AND r.message=x.message AND r.clip=x.clip AND r.hash=x.hash AND r.kind='dictation'`:'';
  const r=db.prepare(`WITH validated AS (SELECT kind,hash,CASE WHEN typeof(duration_seconds) IN ('real','integer') AND duration_seconds>0 AND duration_seconds<=86400 THEN duration_seconds END AS seconds,0 AS conflict FROM recording_files WHERE kind IN ('dictation','note')${references}),
    unique_media AS (SELECT kind,hash,CASE WHEN MAX(conflict)=0 AND MIN(seconds)=MAX(seconds) THEN MIN(seconds) END AS seconds FROM validated GROUP BY kind,hash)
    SELECT count(seconds) AS known,sum(seconds) AS seconds FROM unique_media`).get();
  return {count,known:Number(r.known),seconds:Number(r.known)>0&&Number.isFinite(r.seconds)?r.seconds:null,durationKnown:count>0&&Number(r.known)===count};
 }finally{db?.close()}
}
