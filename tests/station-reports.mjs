import fs from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {DatabaseSync} from 'node:sqlite';
import {stationReportStore,readStationReports} from '../control/station-report-store.mjs';
import {createMaintenanceTools,automationTool} from '../control/automation-maintenance-tools.mjs';
import scope from '../control/pi-mcp-scope.cjs';
const temp=fs.mkdtempSync(join(tmpdir(),'th-station-report-fixture-'));
try{
 const day=86400000,now=1800000000000;let at=now-2*day,allowed=true;
 const report=stationReportStore(temp,{clock:()=>at}),read=()=>readStationReports(temp,{clock:()=>now});
 assert.deepEqual(read(),[]);
 assert(!fs.existsSync(join(temp,'station-reports.sqlite')));
 await assert.rejects(report({text:'fake'},{actor:'fixture',active:()=>false}),/authorized/);
 await assert.rejects(report({text:' '},{actor:'fixture',active:()=>true}),/plain-text/);
 for(let i=0;i<51;i++){at++;const r=await report({text:'fixture '+i,actor:'FORGED'},{actor:'Turtle',active:()=>allowed});assert.equal(r.report.id,i+1);assert.equal(r.report.actor,'Turtle')}
 assert.equal(read().length,30);assert.equal(read()[0].id,22);
 at=now-100;for(let i=0;i<110;i++){at++;await report({text:'new '+i},{actor:'Neutrino',active:()=>true})}
 assert.equal(read().length,100);assert.equal(read()[0].id,62);assert.equal(read().at(-1).id,161);
 const db=new DatabaseSync(join(temp,'station-reports.sqlite'),{readOnly:true});assert.equal(db.prepare('SELECT COUNT(*) AS n FROM station_reports').get().n,161);db.close();
 const source=fs.readFileSync(new URL('../bridge.mjs',import.meta.url),'utf8');
 const block=source.slice(source.indexOf("    if(op==='station_report'){\n      if(owner)"),source.indexOf("    if(op==='station_message'){\n      if(owner)"));
 assert(block);
 const jobs=[
 {id:'native-job',status:'needs_controller',phone:{device:'paired'},desktop:{threadId:'native'}},
 {id:'pi-job',status:'needs_controller',phone:{device:'paired'},desktop:{threadId:'native',worker:{threadId:'pi',state:'acknowledged',actor:'Turtle',kind:'pi'}}},
 {id:'other-job',status:'needs_controller',phone:{device:'other'},desktop:{threadId:'other',worker:{threadId:'other',state:'acknowledged',actor:'Private'}}},
 {id:'unack',status:'needs_controller',phone:{device:'paired'},desktop:{threadId:'native',worker:{threadId:'unack',state:'sent',actor:'Not ready'}}}
 ];
 const desk={pending:j=>j?.status==='needs_controller',pool:{primary:()=> 'native',coordinatorName:()=> 'Luna Max',profiles:()=>[]},handoffs:{workerWrite:(j,c)=>assert.equal(j.desktop.worker.threadId,c)}};
 const fn=vm.runInNewContext('(async(args,owner)=>{const op="station_report";'+block+'})',{desk,pending:{all:()=>jobs.map(j=>({data:JSON.stringify(j)}))},mobile:{owns:d=>d==='paired'},read:id=>jobs.find(j=>j.id===id),workerName:w=>w.actor,stationReport:report});
 const a=await fn({caller:'native',text:'native fixture',actor:'forged'},null);assert.equal(a.report.actor,'Luna Max');
 const b=await fn({caller:'pi',text:'pi fixture',actor:'forged'},null);assert.equal(b.report.actor,'Turtle');
 for(const caller of ['unknown','other','unack',undefined])await assert.rejects(fn({caller,text:'bad'},null),/assigned paired/);
 const owner=await fn({text:'owner fixture',actor:'forged'},{label:'PC owner CLI',active:()=>true});assert.equal(owner.report.actor,'PC owner CLI');
 jobs[1].status='answered';await assert.rejects(fn({caller:'pi',text:'closed'},null),/assigned paired/);
 assert.equal(scope.pairedMcpScope('station_report',false).scope,'job');
 const line=source.split('\n').find(s=>s.includes("if(op==='station_report')return stationReport(args,{actor:scheduled.actor,active})"));
 const scheduled=vm.runInNewContext('(async(args)=>{const op="station_report";'+line+'})',{stationReport:report,scheduled:{actor:'Neutrino'},active:()=>allowed});
 assert.equal((await scheduled({text:'scheduled fixture',actor:'forged'})).report.actor,'Neutrino');allowed=false;await assert.rejects(scheduled({text:'closed scheduled'}),/authorized/);
 allowed=true;assert(automationTool('station_report'));
 const legacy=createMaintenanceTools({active:()=>allowed,report:args=>report(args,{actor:'Qwen4',active:()=>allowed})});
 assert.equal((await legacy('station_report',{text:'legacy fixture'})).report.actor,'Qwen4');
 allowed=false;await assert.rejects(legacy('station_report',{text:'closed legacy'}),/no longer active/);
 assert(source.includes("if(op==='station_report')return stationReport(args,{actor:localAgentName"));
 console.log('PASS append-only report store, actual age/30/100 retention, trusted native/Pi/scheduled/owner/legacy actor paths and rejection of unpaired/unacknowledged/closed callers');
}finally{fs.rmSync(temp,{recursive:true,force:true})}
