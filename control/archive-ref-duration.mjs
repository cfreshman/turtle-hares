// Metadata from exact recorded-message receipts on already-restored owner pairing channels.
// No media retrieval, new key access or tool endpoint.
import {setImmediate as yieldToUI} from "node:timers/promises"
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);
const duration=v=>typeof v==='number'&&Number.isFinite(v)&&v>0&&v<=86400;
export function archiveRefMetadata(item,packet,m,currentDevice){
 if(item.device===currentDevice||packet.device!==item.device||packet.id!==m.id||
    !['phone','pc'].includes(packet.from)||m.author!=='you'||m.kind||!uuid(m.id)||!Array.isArray(m.dictations))return [];
 return m.dictations.filter(x=>uuid(x?.id)&&duration(x.seconds)&&x.source!=='enroll')
   .map(x=>({device:item.device,message:m.id,clip:x.id,seconds:x.seconds}));
}
export function indexHistoricalRefDurations(db,refs,owns){
 if(!owns())throw Error('Owner history changed.');
 // Separate derived metadata; never modify historical archive records themselves.
 db.exec('CREATE TABLE IF NOT EXISTS recording_reference_durations(device TEXT NOT NULL,message TEXT NOT NULL,clip TEXT NOT NULL,hash TEXT NOT NULL,seconds REAL NOT NULL,conflict INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(device,message,clip,hash))');
 const found=db.prepare("SELECT hash FROM recording_files WHERE device=? AND message=? AND clip=? AND kind='dictation'");
 const insert=db.prepare("INSERT INTO recording_reference_durations(device,message,clip,hash,seconds) VALUES(?,?,?,?,?) ON CONFLICT(device,message,clip,hash) DO UPDATE SET conflict=CASE WHEN recording_reference_durations.seconds<>excluded.seconds THEN 1 ELSE recording_reference_durations.conflict END WHERE recording_reference_durations.seconds<>excluded.seconds AND recording_reference_durations.conflict=0");
 db.exec('SAVEPOINT owner_archive_ref_index');
 try{
  let changed=0;
  for(const row of refs){
   if(!owns())throw Error('Owner history changed.');
   if(!uuid(row.message)||!uuid(row.clip)||!duration(row.seconds))continue;
   const hash=found.get(row.device,row.message,row.clip)?.hash;
   if(typeof hash!=='string'||!/^[0-9a-f]{64}$/.test(hash)||row.hash!==hash)continue;
   changed+=Number(insert.run(row.device,row.message,row.clip,hash,row.seconds).changes);
  }
  if(!owns())throw Error('Owner history changed.');
  db.exec('RELEASE owner_archive_ref_index');return changed;
 }catch(error){db.exec('ROLLBACK TO owner_archive_ref_index; RELEASE owner_archive_ref_index');throw error}
}

// Only archive-linked message receipts; no conversation library, model, or recording payload.
export async function projectRestoredArchiveDurations(db,device,older,owns){
 if(!device||!(older instanceof Map)||!owns())throw Error('Owner history changed.');
 const readers=new Map([...older].filter(([d,r])=>d!==device&&r&&typeof r.open==='function'));
 if(!readers.size)return {receipts:0,indexed:0,failed:0};
 const page=db.prepare("SELECT r.rowid AS ref,r.device,r.id,r.box FROM received r WHERE r.rowid>? AND r.device IN (SELECT value FROM json_each(?)) AND EXISTS(SELECT 1 FROM recording_files f WHERE f.device=r.device AND f.message=r.id AND f.kind='dictation' AND f.duration_seconds IS NULL) ORDER BY r.rowid LIMIT 64");
 const archive=db.prepare("SELECT clip,hash FROM recording_files WHERE device=? AND message=? AND kind='dictation' AND duration_seconds IS NULL");
 let cursor=0,receipts=0,indexed=0,failed=0;
 const allowed=JSON.stringify([...readers.keys()]);
 for(;;){
  if(!owns())throw Error('Owner history changed.');
  const batch=page.all(cursor,allowed);
  if(!batch.length)break;
  const refs=[];
  for(const item of batch){
   if(!owns())throw Error('Owner history changed.');
   cursor=item.ref;receipts++;
   const expected=new Map(archive.all(item.device,item.id).map(r=>[r.clip,r.hash]));
   if(!expected.size)continue;
   try{
    const packet=JSON.parse(item.box);
    if(packet.device!==item.device||packet.id!==item.id)continue;
    const message=await readers.get(item.device).open(packet);
    if(!owns())throw Error('Owner history changed.');
    for(const ref of archiveRefMetadata(item,packet,message,device)){
     const hash=expected.get(ref.clip);
     if(typeof hash==='string')refs.push({...ref,hash});
    }
   }catch(error){if(!owns())throw error;failed++}
  }
  if(!owns())throw Error('Owner history changed.');
  indexed+=indexHistoricalRefDurations(db,refs,owns);
  await yieldToUI();
 }
 if(!owns())throw Error('Owner history changed.');
 return {receipts,indexed,failed};
}
