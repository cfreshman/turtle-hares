// Single in-memory durable batch; commit the original cursor only after the
// unchanged sequential save succeeds. Live polling can proceed independently.
export function durableReceive({save,commit,active}){
 let task=null,failure=null;
 function takeError(){const e=failure;failure=null;return e&&active(e.scope)?e.error:null}
 function offer(rows,scope){
  if(task||failure||!rows.length||!active(scope))return false;
  task=(async()=>{for(const row of rows){if(!active(scope))return;await save(row);if(!active(scope))return;commit(row,scope)}})()
   .catch(error=>{if(active(scope))failure={error,scope}}).finally(()=>{task=null});
  return true;
 }
 return {offer,takeError,busy:()=>!!task};
}
