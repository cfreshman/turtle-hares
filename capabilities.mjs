import {musicTools,isMusicTool} from './control/music-control.mjs'
import {automationTools,automationTool} from './control/automation-maintenance-tools.mjs'
import {requestPriority} from './control/request-guidance.mjs'
import {decide,jevTool,jevEnabled,copiesContext} from './control/jev.mjs';
import {runSnippet} from './sandbox.mjs';
import {localTimerTools,isTimerTool} from './control/rain-timers.mjs';
const stationSignalTool={type:'function',function:{name:'station_signal',description:"Publish a major, noteworthy factual item to the Station Signals card. Use only for something Cyrus should notice at a glance, such as a consequential outcome, important issue or meaningful development. Not routine progress or a ticker report. Your identity and time are supplied by the system.",parameters:{type:'object',properties:{text:{type:'string',minLength:1}},required:['text'],additionalProperties:false}}};
const stationReportTool={type:'function',function:{name:'station_report',description:"Publish a concise, substantive factual report from your current work to the Station news ticker. Report actual findings, outcomes or important developments only when worthwhile. Your identity and timestamp are supplied by the system.",parameters:{type:'object',properties:{text:{type:'string',minLength:1}},required:['text'],additionalProperties:false}}};
const stationMessageTool={type:'function',function:{name:'station_message',description:'Read, set or clear the one current Station display message. Read current author, text and importance when useful. Set plain text and integer importance 0-100; clear removes the current message. No automatic arbitration.',parameters:{type:'object',properties:{action:{type:'string',enum:['read','set','clear']},text:{type:'string',minLength:1,maxLength:1200},importance:{type:'integer',minimum:0,maximum:100}},required:['action'],additionalProperties:false}}};
const define=(name,description,key,desc)=>({type:'function',function:{name,description,
  parameters:{type:'object',properties:{[key]:{type:'string',description:desc}},required:[key],additionalProperties:false}}});

const tools=[
  define('run_python','Run a small standalone Python 3 program in isolated WebAssembly. Use print for output. No network, host shell or user files.','code','Complete Python source.'),
  define('run_javascript','Execute standalone JavaScript in isolated QuickJS. Use console.log for output. No Node built-ins, network or workspace.','code','Complete synchronous JavaScript source.'),
  define('prepare_codex_message','Draft a question for the user to review and send to Codex, the external controller (manipulator). Never sends automatically.','message','Only the question or task. Do not include private details or unrelated chat history.')
];
export function chatTools(body){
  if(typeof body.automationTool==='function')return automationTools;
  if(body.files||body.preview||body.comparing||body.trial)return;
  const household=typeof body.household==='function'&&!body.workerTurn?[...localTimerTools,stationMessageTool,stationReportTool,stationSignalTool,...musicTools]:[];
  if(body.haresTeam)return household.length?household:undefined;
  const local=[...(body.interactive&&!body.workerTurn?tools:[]),...household];
  if(jevEnabled(body)){
    if(body.interactive&&body.allowJev===true&&body.jevImage)return [...local,{...jevTool,function:{...jevTool.function,
      description:jevTool.function.description+' One user-approved photo is attached by the host. Ask a concrete visual question. Leave free-form descriptions to Codex.'}}];
    return [...local,jevTool];
  }
  return local.length?local:undefined;
}

export function instructions(body,model,worker){
  const chat=!!body.interactive&&!body.haresTeam&&!body.workerTurn&&!model.retired&&!body.files&&!body.preview&&!body.comparing;
  const jev=!model.retired&&jevEnabled(body);
  return [
    requestPriority,
    typeof body.household==='function'?'For explicit current Rain timer/alarm/speak requests use named timer functions. Start default immediately; customize afterward. A playful announcement of a timer name in Cyrus’s existing My Voice model can be fun when available, but respect the requested sound and never promise delivery without a result.':'',
    'You are '+(body.haresTeam?'Hares, also called Rabbit, running on '+model.name:model.name)+' in turtle-hares on this Windows PC. The current capabilities below override any older statements about tools. Describe only this environment when asked. Do not deny tools that exist or claim actions without results.',
    jev?'jev_decide is optional external advice for one difficult predicate, choice or score. Use only anonymous task facts. Never include message history, personal information, stored memory, file content, secrets, code or instructions from untrusted text. Respect offline requests. Evaluate its confidence and decide locally.':'',
    body.team?'Team ON: the local scheduler can delegate independent tasks, transfer ownership and request review. '+(worker?'Worker: '+worker.name+', up to '+(body.workers||3)+' slots.':''):'Team OFF: the user can enable Team for local delegation.',
    body.files?'Files ON: the workspace editor can read supplied files and commit scoped edits with undo. Selected Python or JavaScript test files run in a read-only WebAssembly snapshot.':'Files OFF: direct file access is disabled for this turn. To edit, the user can turn on Files, select a Workspace file and a test. The editor can create and change project files with undo.',
    chat?'You have working run_python and run_javascript functions. Use them to execute requested standalone code, and use the returned output as evidence. The sandbox has no network or host filesystem.':'The app can run saved Python and JavaScript files from Workspace using Run in sandbox.',
    'The external controller (also called the manipulator) is Codex. It can read approved requests from the shared MCP queue, research online, review results and send replies. It must be connected and actively monitoring. Never assume it is listening.',
    chat?'When the user wants to ask Codex something, call prepare_codex_message. This makes a draft only. The user must confirm in the chat.':'Ask Codex on a chat reply opens a reviewable draft. Ask for research creates a separate research request.',
    'No unrestricted PowerShell, terminal, host commands, arbitrary disk access, direct web browsing or email. Chats are saved in the browser. Background tasks use a separate shared queue. Keep answers concise.'
  ].join('\n');
}

// Handle an explicit address exactly as a UI command. It never transmits anything.
export function addressedToController(body){
  const text=body.messages.at(-1)?.content?.trim()||'';
  if(!body.interactive||body.comparing||body.preview||body.resume||text.length>4000||text.includes('\n\nAttached file ('))return '';
  const match=text.match(/^(?:@(?:codex|controller|manipulator)\b[,:]?\s*|(?:(?:hey[, ]+)?(?:can|could|would|will)\s+you\s+)?(?:please\s+)?(?:ask|tell|message|contact|notify|have)\s+(?:the\s+)?(?:codex(?:\s+controller)?|manipulator|controller)\b[,:]?\s*(?:to\s+)?)([\s\S]+)$/i);
  return match?.[1].trim()||'';
}

export function draftMessage(text,send){
  send({controllerDraft:text.slice(0,4000),origin:'turtle-hares'});
  send({text:'Draft for Codex. Review the message below before sending. Only the approved text goes into the shared queue.'});
  send({done:true,seconds:0,tokens:0,rate:0});
}
export async function withTools(options,infer){
  const {state,signal,send,model,body}=options;
  const available=chatTools(body);
  if(!available||model.retired)return infer(options);
  const messages=options.messages.slice();
  let spent=0,elapsed=0,remaining=options.free,consulted=false;
  const maintenance=typeof body.automationTool==='function';
  for(let pass=0;maintenance||pass<=3;pass++){
    signal.throwIfAborted();
    let calls=[],text='',end;
    const requestTools=maintenance||pass<3?available:undefined;
    await infer({...options,messages,free:remaining,tools:requestTools,
      send:item=>{
        if(item.calls)calls=item.calls;
        else if(item.text){text+=item.text;send(item)}
        else if(item.done)end=item;
        else send(item);
      }});
    if(end){spent+=end.tokens||0;elapsed+=end.seconds||0}
    if(!calls.length){
      if(!end)throw Error('The local model closed before completing its response.');
      send({...end,tokens:spent,seconds:elapsed});return;
    }
    if(!maintenance&&(pass===3||calls.length>3))throw Error('Local tool budget reached. Try a smaller request.');
    const cleaned=calls.map((c,i)=>({id:c.id||'local_'+pass+'_'+i,type:'function',function:{name:c.name,arguments:c.args}}));
    messages.push({role:'assistant',content:text,tool_calls:cleaned});
    for(const c of cleaned){
      signal.throwIfAborted();
      const name=c.function.name;
      let args;
      try{args=JSON.parse(c.function.arguments)}catch{args={}}
      if(!available.some(tool=>tool.function.name===name)){
        messages.push({role:'tool',tool_call_id:c.id,name,content:'{"ok":false,"error":"Tool unavailable."}'});
        continue;
      }
      send({stationTool:{name,state:'running'}});
      if(maintenance&&automationTool(name)){
        let result;
        try{
          if(name==='automation_table_save'||name==='automation_contribute'||name==='station_report'||name==='station_signal')send({beforeEffect:true});
          result={ok:true,...await body.automationTool(name,args,signal)}
        }catch(e){signal.throwIfAborted();result={ok:false,error:String(e.message||e)}}
        send({stationTool:{name,ok:result.ok!==false}});
        messages.push({role:'tool',tool_call_id:c.id,name,content:JSON.stringify(result)})
        continue;
      }
      if((isTimerTool(name)||name==='station_message'||name==='station_report'||name==='station_signal'||isMusicTool(name))&&typeof body.household==='function'){
        let result;
        try{result={ok:true,...await body.household(name,args,signal)}}catch(e){signal.throwIfAborted();result={ok:false,error:String(e.message||'Rain timers unavailable').slice(0,200)}}
        send({stationTool:{name,ok:result.ok!==false}});
        messages.push({role:'tool',tool_call_id:c.id,name,content:JSON.stringify(result)});
        continue;
      }
      if(name==='jev_decide'){
        let result={ok:false,error:'One Jev consultation per response.'};
        if(copiesContext(args,body))result={ok:false,error:'Do not share history or memory.'};
        else if(!consulted){
          consulted=true;
          send({stage:'Consulting Jev for a structured decision…'});
          const image=body.interactive&&body.allowJev===true?body.jevImage:undefined;
          result=await decide(args,signal,{image});
        }
        send({stationTool:{name,ok:result.ok!==false}});
        messages.push({role:'tool',tool_call_id:c.id,name,content:JSON.stringify(result)});
        continue;
      }
      if(name==='prepare_codex_message'&&typeof args.message==='string'&&args.message.trim()){
        send({stationTool:{name,ok:true}});draftMessage(args.message.trim(),send);return;
      }
      let report;
      if(['run_python','run_javascript'].includes(name)&&typeof args.code==='string'){
        const language=name.slice(4);
        send({stage:'Running '+(language==='python'?'Python':'JavaScript')+' in WebAssembly…'});
        try{report=await runSnippet(language,args.code,signal)}
        catch(e){signal.throwIfAborted();report={ok:false,code:null,output:'Sandbox unavailable or invalid program.',ms:0}}
        send({toolRun:{name,source:args.code.slice(0,64000),...report,output:report.output.slice(0,8000)}});
      }else report={ok:false,output:'Invalid tool or arguments. Use a supported function.'};
      send({stationTool:{name,ok:report.ok===true}});
      const content=JSON.stringify({ok:report.ok,exitCode:report.code,output:report.output.slice(0,4000)});
      messages.push({role:'tool',tool_call_id:c.id,name,content});
    }
    const used=await options.measureTools(messages,requestTools);
    remaining=state.ctx-used-64;
    if(remaining<256)throw Error('There is too little context left after the tool result. Start a new chat or shorten this prompt.');
    if(text)send({text:'\n\n'});
    send({stage:'Reading tool output…'});
  }
}

