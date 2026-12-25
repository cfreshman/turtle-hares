import {execFileSync,execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {realpath,readFile} from 'node:fs/promises'
import {existsSync,readFileSync,realpathSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

const root=fileURLToPath(new URL('../',import.meta.url))
const gitEnv=Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^GIT_/i.test(k)))
const git=(cwd,...args)=>execFileSync('git',['--no-optional-locks','-C',cwd,...args],{
  env:gitEnv,windowsHide:true,encoding:'utf8',stdio:['ignore','pipe','ignore'],timeout:1800,maxBuffer:16384
}).trim()

// Only inspect this checkout. No user-supplied paths, remotes, prompts or file contents.
export function projectFacts(cwd=root){
  const out={repository:'unknown'}
  try{
    if(!existsSync(join(cwd,'.git')))out.repository='missing'
    else if(realpathSync.native(resolve(git(cwd,'rev-parse','--show-toplevel')))===realpathSync.native(resolve(cwd))){
      out.repository='initialized'
      try{
        const hash=git(cwd,'rev-parse','--verify','HEAD')
        if(/^[0-9a-f]{40,64}$/.test(hash))out.commit=hash.slice(0,7)
      }catch{}
      try{out.hasRemote=!!git(cwd,'remote')}catch{}
    }
  }catch{}
  try{
    const {version}=JSON.parse(readFileSync(join(cwd,'messages','site','public','release.json'),'utf8'))
    if(/^\d{4}\.\d\d\.\d\d\.\d+$/.test(version))out.phoneCheckout=version
  }catch{}
  return out
}

// Equivalent repository facts for periodic/interactive status, without blocking
// the receiver event loop on child processes. No new commands or paths.
const execFileAsync=promisify(execFile)
export async function projectFactsAsync(cwd=root){
  const out={repository:'unknown'}
  const asyncGit=async(...args)=>(await execFileAsync('git',['--no-optional-locks','-C',cwd,...args],{
    env:gitEnv,windowsHide:true,encoding:'utf8',timeout:1800,maxBuffer:16384
  })).stdout.trim()
  try{
    if(!existsSync(join(cwd,'.git')))out.repository='missing'
    else if(await realpath(resolve(await asyncGit('rev-parse','--show-toplevel')))===await realpath(resolve(cwd))){
      out.repository='initialized'
      await Promise.all([
        asyncGit('rev-parse','--verify','HEAD').then(hash=>{if(/^[0-9a-f]{40,64}$/.test(hash))out.commit=hash.slice(0,7)}).catch(()=>{}),
        asyncGit('remote').then(value=>{out.hasRemote=!!value}).catch(()=>{})
      ])
    }
  }catch{}
  try{
    const {version}=JSON.parse(await readFile(join(cwd,'messages','site','public','release.json'),'utf8'))
    if(/^\d{4}\.\d\d\.\d\d\.\d+$/.test(version))out.phoneCheckout=version
  }catch{}
  return out
}

export function statusIntent(query){
  const s=query.trim().toLowerCase().replace(/’/g,"'").replace(/^(?:(?:uh|um|okay|hey|so|well|right|please)[ ,.!]+)+/,'')
    .replace(/[\s?!.]+$/,'').replace(/\s+/g,' ')
  if(/^(?:\/?(?:status|queue|pc status|work status|task status|progress|what's running)|what (?:is|are) (?:it |you |we |they )?(?:being worked on|working on|running|doing)|what(?:'s| is) (?:being worked on|still open|left|pending|in progress|going on)|what(?:'s| is) (?:the )?(?:current |local |task |work )?status|what can we work on|where (?:did we leave off|are we)|any (?:pending|open|unfinished|active) (?:work|tasks|jobs)|what (?:work|tasks|jobs) (?:is|are) (?:still )?(?:open|pending|running|left))(?:(?: right)? now| currently)?$/.test(s))return 'work'
  if(/^(?:(?:is|did|does|has) (?:the )?(?:turtle[- ]?hares(?: project)?|project root|root|this project|this folder|this) (?:already )?(?:(?:have|got|become) )?(?:a )?git (?:repository|repo|init(?:ialized)?)|(?:did (?:we|you)|have (?:we|you)|has .{0,15}) (?:already )?(?:run )?git init(?: (?:at|in) (?:the )?(?:root|turtle[- ]?hares))?|(?:root |turtle[- ]?hares )?git (?:init )?status)(?: yet)?$/.test(s))return 'repository'
  return null
}

const labels={running:'Running',queued:'Queued',awaiting_review:'Awaiting review',waiting_for_research:'Waiting for research',needs_input:'Needs input',interrupted:'Interrupted',checkpoint:'Unfinished',blocked:'Blocked',failed:'Failed'}
export function formatStatus(state,kind='work'){
  const {facts}=state
  const lines=[]
  if(kind==='work'){
    if(!state.enabled)lines.push('Automatic local recovery is off.')
    const running=state.counts?.running??state.active.filter(t=>t.status==='running').length
    const queued=state.counts?.queued??state.active.filter(t=>t.status==='queued').length
    lines.push(!running&&!queued?'No local jobs are running or queued.':running+' running · '+queued+' queued')
    const shown=[...state.active.filter(t=>t.status==='running'),...state.active.filter(t=>t.status==='queued').slice(0,3),...state.attention].slice(0,7)
    for(const task of shown){
      const checkpoint=task.step>0?' · step '+task.step:''
      const stage=task.status==='running'&&task.stage?' · '+task.stage:''
      lines.push((labels[task.status]||task.status)+' · '+task.title+stage+checkpoint+(task.recovered?' (resumed)':'')+(task.next?' — '+task.next:''))
    }
    if(queued>3)lines.push('Plus '+(queued-3)+' more in the queue.')
    if(state.paused)lines.push(state.paused+' paused.'+(state.userPaused?' '+state.userPaused+' explicitly paused by the user.':''))
  }
  if(facts.repository==='initialized'){
    lines.push('turtle-hares already has a local Git repository'+(facts.commit?' at '+facts.commit:'')+'.'+(facts.hasRemote===false?' No remote is configured.':''))
  }else lines.push(facts.repository==='missing'?'No Git repository at the turtle-hares root.':'I couldn’t verify the root Git repository.')
  return lines.join('\n')
}

// A turn in progress can be interrupted at a persisted checkpoint. A phone
// receipt or a previous conversation by itself is never a runnable task.
export function createContinuity({db,mobile,read,write,inspect=projectFacts}){
  db.exec('CREATE TABLE IF NOT EXISTS th_continuity(singleton INTEGER PRIMARY KEY CHECK(singleton=1),enabled INTEGER NOT NULL); INSERT OR IGNORE INTO th_continuity VALUES(1,1)')
  const enabled=()=>!!db.prepare('SELECT enabled FROM th_continuity WHERE singleton=1').get().enabled
  const setEnabled=value=>{
    if(typeof value!=='boolean')throw Error('Provide a boolean for enabled.')
    db.prepare('UPDATE th_continuity SET enabled=? WHERE singleton=1').run(+value)
    return {enabled:value}
  }
  const receipt=db.prepare('SELECT 1 FROM phone_receipts WHERE device=? AND message=? AND job=?')
  function owns(job){
    if(!job.phone)return true
    const {device,message}=job.phone
    return !!(device&&message&&mobile?.owns(device)&&receipt.get(device,message,job.routeParent||job.id))
  }
  function eligible(job){
    if(!owns(job)||job.phone?.sent)return false
    if(!job.sourceRequest)return true
    let origin
    try{origin=read(job.sourceRequest)}catch{return false}
    return !!(origin.phone&&owns(origin)&&!origin.phone.sent&&origin.status==='needs_controller'&&origin.work?.state==='checkpoint')
  }
  function hold(j,why){
    j.status='paused';j.stage=why
    j.persistence={...j.persistence,hold:why}
    write(j)
  }
  function recover({phone=false}={}){
    const resumed=[],held=[]
    const rows=db.prepare("SELECT data FROM jobs WHERE json_extract(data,'$.type')='local' AND (json_extract(data,'$.status') IN ('running','queued') OR (json_extract(data,'$.sourceRequest') IS NOT NULL AND json_extract(data,'$.status') IN ('waiting_for_research','awaiting_review','paused','needs_input'))) ORDER BY modified").all()
    for(const row of rows){
      const j=JSON.parse(row.data)
      if(!!(j.phone||j.sourceRequest)!==phone)continue
      const p=j.persistence||{}
      if(!eligible(j)){
        if(j.researchId){
          const research=read(j.researchId)
          if(research.parent===j.id&&research.status==='needs_research'){research.status='cancelled';write(research)}
        }
        j.status='cancelled';j.stage='The originating request is no longer active.';write(j);continue
      }
      if(p.paused){j.status='paused';j.stage='Paused by controller';write(j);continue}
      if(j.status!=='running')continue
      const reason=!enabled()||p.enabled===false?'Automatic recovery is off.':
        !j.body?.messages?.length?'The task has no saved input.':
        p.effect||j.body.allowJev||(!p.version&&(j.body.files||j.body.trial||j.changes?.length))?'Verify earlier changes or external calls before resuming.':
        (p.attempts||0)>=2?'Repeated interruptions. Inspect the checkpoint before resuming.':null
      if(reason){hold(j,reason);held.push(j.id);continue}
      j.status='queued'
      j.stage=j.body.resume?'Continuing from the saved checkpoint':'Restarting interrupted local work'
      j.persistence={...p,version:1,attempts:(p.attempts||0)+1,recoveredAt:Date.now()}
      write(j);resumed.push(j.id)
    }
    return {resumed,held}
  }
  // A checkpoint can contain megabytes of source. Fetch only the small fields
  // needed for status and scope. Never place a prompt or result in the snapshot.
  const live=db.prepare(`SELECT id,modified as updated,
    json_extract(data,'$.type') type,json_extract(data,'$.status') status,
    json_extract(data,'$.title') title,json_extract(data,'$.model') model,
    json_extract(data,'$.stage') stage,json_extract(data,'$.startedAt') startedAt,
    json_extract(data,'$.progress') progress,json_extract(data,'$.persistence.pauseSource') pauseSource,
    CASE WHEN json_extract(data,'$.type')='local' AND json_extract(data,'$.status')<>'paused'
      THEN instr(json_extract(data,'$.body.messages[0].content'),json_extract(data,'$.title'))=0 END AS distinctTitle,
    json_extract(data,'$.phone.device') device,json_extract(data,'$.phone.message') message,
    json_extract(data,'$.sourceRequest') sourceRequest,json_extract(data,'$.project') project,
    json_extract(data,'$.desktop.actor') actor,json_extract(data,'$.work') work,
    json_extract(data,'$.body.resume.step') step,json_extract(data,'$.persistence.board.step') phoneStep,
    json_extract(data,'$.persistence.version') version,json_extract(data,'$.persistence.hold') hold,json_extract(data,'$.persistence.named') named,
    json_extract(data,'$.persistence.recoveredAt') recovered,
    json_type(data,'$.body') hasBody
    FROM jobs WHERE
    (type='local' AND status IN ('running','queued','waiting_for_research','needs_input','awaiting_review','paused','failed'))
    OR (type='cloud' AND status IN ('running','paused') AND json_extract(data,'$.persistence.localRoute')=1)
    OR (type='controller' AND status='needs_controller' AND json_extract(data,'$.work.state') IN ('checkpoint','blocked'))
    ORDER BY CASE status WHEN 'running' THEN 0 WHEN 'queued' THEN 1 ELSE 2 END,
      CASE WHEN status='queued' THEN modified ELSE -modified END, rowid`)
  function snapshot({exclude,device,details=true,limit=8,includeFacts=true}={}){
    const out={enabled:enabled(),facts:includeFacts?inspect():{},active:[],attention:[],counts:{running:0,queued:0},paused:0,userPaused:0,untrackedBlockers:0}
    for(const j of live.all()){
      if(j.message)j.phone={device:j.device,message:j.message}
      if(j.work)j.work=JSON.parse(j.work)
      if(j.id===exclude||!owns(j)||device&&j.phone&&j.phone.device!==device)continue
      if(j.sourceRequest&&!eligible(j))continue
      if(j.status==='paused'&&!j.hold){out.paused++;if(j.pauseSource==='user')out.userPaused++;continue}
      if(!j.version&&!j.work&&['needs_input','waiting_for_research','awaiting_review','failed'].includes(j.status)){out.untrackedBlockers++;continue}
      if(j.status==='failed'&&!j.hasBody)continue
      const status=j.work?.state||(j.status==='paused'?'interrupted':j.status)
      const list=['running','queued'].includes(status)?out.active:out.attention
      out.counts[status]=(out.counts[status]||0)+1
      if(list.length>=limit)continue
      const item={status,step:j.step??j.phoneStep??undefined,model:j.model||j.actor||undefined,updated:j.updated,recovered:!!j.recovered||undefined}
      if(details){
        item.id=j.id
        // Earlier resumes lost the explicit-title flag. Never use an inferred
        // prompt excerpt as a public title.
        const named=j.named||j.distinctTitle
        item.title=j.work?.title||(j.phone?'Local phone response':named?j.title:'Local task '+j.id.slice(0,8))
        if(status==='running'){
          item.stage=j.stage
          if(j.startedAt)item.startedAt=j.startedAt
          if(j.progress)item.progress=JSON.parse(j.progress)
        }
        if(status==='queued')item.position=out.counts.queued
        item.next=j.work?.next||j.hold||undefined
        if(j.project)item.project=j.project
      }
      list.push(item)
    }
    out.moreActive=out.counts.running+out.counts.queued-out.active.length
    return out
  }
  async function snapshotAsync(opts={}){
    const includeFacts=opts.includeFacts!==false
    const facts=includeFacts?await (inspect===projectFacts?projectFactsAsync():inspect()):{}
    return {...snapshot({...opts,includeFacts:false}),facts}
  }
  return {enabled,setEnabled,recover,eligible,owns,snapshot,snapshotAsync}
}
