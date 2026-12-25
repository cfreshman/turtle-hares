// Send only observed milestones. These events update the activity area
// without creating Chat entries or push notifications.
export function linkedProgress({publish,clock=Date.now,beat=25000}){
 const paths=new Set()
 let read=0,hits=0,turn=0,closed=false,at=0,summary='Opening the assigned workspace',phase='working',last=''
 function emit(force=false){
   const time=clock()
   if(closed||!force&&time-at<4000)return
   if(!force&&last===summary&&time-at<beat)return
   last=summary;at=time
   void Promise.resolve(publish(summary,phase)).catch(()=>{})
 }
 emit(true)
 const timer=setInterval(()=>emit(true),beat)
 timer.unref?.()
 return {
   observe(event){
     if(closed)return
     if(event.workerUsage?.steps)turn=event.workerUsage.steps
     const t=event.workerEvent
     if(!t||!t.ok)return
     const subject=turn?' · Turn '+turn:''
     phase='working'
     switch(t.name){
       case 'read_chat':summary='Checked the assigned messages';break
       case 'list_workspace':summary='Checked the workspace scope';break
       case 'find_text':
         hits=t.matches||0
         summary=hits?'Found '+hits+' matching '+(hits===1?'line':'lines'):t.related?'Checking related lines':'No exact match yet';break
       case 'read_file':
         paths.add(t.path);read++
         summary='Read '+read+' '+(read===1?'section':'sections')+' in '+paths.size+' '+(paths.size===1?'file':'files');break
       case 'replace_text':case 'write_candidate':summary='Saved candidate revision '+t.revision;break
       case 'run_checks':phase='checking';summary=t.passed?'Candidate checks passed':'A check failed';break
       default:return
     }
     summary+=subject
     emit(phase==='checking')
   },
   close(){
     if(closed)return
     closed=true;clearInterval(timer)
     void Promise.resolve(publish('','idle')).catch(()=>{})
   }
 }
}
