// The Dictionary writer already owns checkpoints, deduplication and retries.
// Only its machine-issued submission keys distinguish routine work. A human
// comparison, review or assignment can also use Spark slots or mention words.
const submissions="kind='submit' AND (k GLOB '101.wordbase.spark*' OR k GLOB '101.wordbase.v[0-9]*' OR k GLOB '101.quality.*')"
const cache=new WeakMap()
export function routineDictionary(args){
 return !!(args.quiet&&args.isolatedContext&&!args.sourceRequest&&
   (/^101\.wordbase\.v[0-9]+\./.test(args.requestKey)||
    args.wordbaseSlots&&/^101\.(?:wordbase\.spark|quality\.)/.test(args.requestKey)))
}
export function ordinaryTask(db,field='jobs.id'){
 if(!cache.has(db)){
   const hasReceipts=db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='command_receipts'").get()
   // Keep historical receipts intact. This partial index also covers retries
   // from a writer already running when the desktop updates.
   if(hasReceipts)db.exec("CREATE INDEX IF NOT EXISTS dictionary_receipt_id ON command_receipts(json_extract(outcome,'$.id')) WHERE "+submissions)
   cache.set(db,!!hasReceipts)
 }
 // Remove TEXT affinity on the outer ID so SQLite seeks the JSON expression index.
 return cache.get(db)?"NOT EXISTS(SELECT 1 FROM command_receipts WHERE "+submissions+" AND json_extract(outcome,'$.id')=+"+field+")":"1"
}
