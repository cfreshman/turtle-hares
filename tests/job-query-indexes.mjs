import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {ensureJobQueryIndexes} from '../control/job-query-indexes.mjs';
const db=new DatabaseSync(':memory:');
db.exec('CREATE TABLE jobs(id TEXT PRIMARY KEY,modified INTEGER,data TEXT NOT NULL)');
const put=db.prepare('INSERT OR REPLACE INTO jobs VALUES(?,?,?)');
db.exec('BEGIN');for(let i=0;i<10000;i++)put.run('dictionary-'+i,i,JSON.stringify({type:'local',status:'completed',workflow:'dictionary',body:'x'.repeat(1500)}));for(const [id,row]of Object.entries({queued:{type:'local',status:'queued'},controller:{type:'controller',status:'needs_controller',phone:{device:'phone'},desktop:{threadId:'luna',role:'orchestrator',actor:'Luna'}},pending:{type:'local',status:'completed',phone:{message:'message'}},delivered:{type:'local',status:'completed',phone:{message:'message',sent:'sent'}}}))put.run(id,10001,JSON.stringify(row));db.exec('COMMIT');
const queries=[
  {sql:"SELECT id FROM jobs WHERE json_extract(data,'$.status') = ? ORDER BY modified ASC,rowid",args:['queued'],index:'jobs_status_modified'},
  {sql:"SELECT json_extract(data,'$.model') AS model FROM jobs WHERE json_extract(data,'$.status')='running' LIMIT 1",args:[],index:'jobs_status_modified'},
  {sql:"SELECT json_extract(data,'$.desktop.actor') AS actor FROM jobs WHERE json_extract(data,'$.phone.device')=? AND json_extract(data,'$.desktop.threadId')=? AND json_extract(data,'$.desktop.role')='orchestrator' ORDER BY modified DESC LIMIT 1",args:['phone','luna'],index:'jobs_coordinator_origin'},
  {sql:"SELECT data FROM jobs WHERE json_extract(data,'$.phone.message') IS NOT NULL AND json_extract(data,'$.type')='local' AND json_extract(data,'$.phone.sent') IS NULL AND json_extract(data,'$.status') IN ('completed','failed') LIMIT 5",args:[],index:'jobs_undelivered_local'},
  {sql:'SELECT id FROM jobs WHERE modified BETWEEN ? AND ?',args:[10000,10001],index:'jobs_modified'},
];
const before=queries.map(q=>db.prepare(q.sql).all(...q.args));ensureJobQueryIndexes(db);ensureJobQueryIndexes(db);for(const [i,q]of queries.entries()){const plan=db.prepare('EXPLAIN QUERY PLAN '+q.sql).all(...q.args).map(x=>x.detail).join('; ');assert.ok(plan.includes(q.index),plan);assert.deepEqual(db.prepare(q.sql).all(...q.args),before[i]);console.log('PASS',q.index,plan)}
put.run('queued',10002,JSON.stringify({type:'local',status:'running',model:'glimmer'}));assert.deepEqual(db.prepare(queries[0].sql).all(...queries[0].args),[]);assert.equal(db.prepare(queries[1].sql).get().model,'glimmer');assert.equal(db.prepare('SELECT count(*) n FROM jobs').get().n,10004);db.close();console.log('PASS non-destructive migration and status transition');
