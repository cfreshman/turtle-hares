import { sqliteTable, text, integer, uniqueIndex, index } from 'drizzle-orm/sqlite-core';
export const tableMetadata=sqliteTable('table_metadata',{
  id:text('id').primaryKey(),revision:integer('revision').notNull(),op:text('op').notNull(),
  box:text('box').notNull(),iv:text('iv').notNull(),updated:integer('updated').notNull(),writer:text('writer').notNull()
});
export const tableItems=sqliteTable('table_items',{
  id:text('id').primaryKey(),revision:integer('revision').notNull(),op:text('op').notNull(),
  box:text('box').notNull(),iv:text('iv').notNull(),updated:integer('updated').notNull(),writer:text('writer').notNull()
});
export const taskNotes=sqliteTable('task_notes',{
  seq:integer('seq').primaryKey({autoIncrement:true}),id:text('id').notNull().unique(),
  task:text('task').notNull(),tag:text('tag').notNull(),iv:text('iv'),box:text('box'),
  created:integer('created').notNull(),removed:integer('removed')
},t=>[index('task_notes_page').on(t.task,t.removed,t.seq)]);
export const peerCalls=sqliteTable('peer_calls',{
  id:text('id').primaryKey(),device:text('device').notNull(),agent:text('agent').notNull(),
  assignment:text('assignment').notNull(),packet:text('packet').notNull(),response:text('response'),
  expires:integer('expires').notNull()
},t=>[index('calls_inbox').on(t.device,t.expires),index('calls_expiry').on(t.expires)]);
export const workspace=sqliteTable('workspace',{
  id:text('id').primaryKey(), revision:integer('revision').notNull(), op:text('op').notNull(),
  box:text('box').notNull(), iv:text('iv').notNull(), updated:integer('updated').notNull(),
  kind:text('kind').notNull().default('card'), parent:text('parent'), plan:text('plan'), archived:integer('archived').notNull().default(0),
  waiting:text('waiting').notNull().default('[]'),finished:integer('finished').notNull().default(0),
  writer:text('writer'), holder:text('holder'), machine:text('machine'), claimed:text('claimed'), heldAt:integer('held_at'),
  epoch:integer('epoch').notNull().default(0), claimOp:text('claim_op'), changedBy:text('changed_by'),
  goalRevision:integer('goal_revision'),goalOp:text('goal_op'),goalIv:text('goal_iv'),goalBox:text('goal_box')
},t=>[index('task_parent').on(t.parent),index('task_plan').on(t.plan),index('task_machine').on(t.machine)]);
export const boardAgents=sqliteTable('board_agents',{
  id:text('id').primaryKey(), label:text('label').notNull(), proof:text('proof').notNull().unique(),
  expires:integer('expires').notNull(), wrapped:text('wrapped').notNull(), iv:text('iv').notNull(),
  auth:text('auth').unique(), linked:integer('linked'), used:integer('used')
});
export const stations=sqliteTable('stations',{
  agent:text('agent').primaryKey(),pk:text('pk').notNull(),seen:integer('seen').notNull(),
  info:text('info').notNull(),mode:text('mode').notNull(),session:text('session').notNull(),access:text('access'),
  version:text('version'),stage:text('stage'),stageAt:integer('stage_at'),handover:text('handover'),
  renderer:text('renderer')
});
export const assignments=sqliteTable('assignments',{
  id:text('id').primaryKey(),agent:text('agent').notNull(),pk:text('pk').notNull(),
  task:text('task').notNull(),revision:integer('revision').notNull(),epoch:integer('epoch').notNull(),
  status:text('status').notNull(),request:text('request').notNull(),created:integer('created').notNull(),
  expires:integer('expires').notNull(),updated:integer('updated').notNull(),result:text('result'),
  viewed:integer('viewed'),copy:integer('copy').default(0).notNull(),
  step:integer('step'),totalSteps:integer('total_steps'),renderPhase:text('render_phase'),
  background:integer('background').default(0).notNull()
},t=>[index('assignment_station').on(t.agent,t.status),index('assignment_task').on(t.task,t.status)]);
export const currentDream=sqliteTable('current_dream',{
  slot:integer('slot').primaryKey(),device:text('device').notNull(),root:text('root').notNull(),id:text('id').notNull(),
  observed:integer('observed').notNull(),expires:integer('expires').notNull(),image:integer('image').notNull(),
  envelope:text('envelope').notNull(),visible:integer('visible'),release:text('release')
});
export const meters=sqliteTable('meters',{
  seq:integer('seq').primaryKey({autoIncrement:true}),device:text('device').notNull(),
  ref:text('ref').notNull(),kind:text('kind').notNull(),stamp:integer('stamp').notNull(),
  packet:text('packet').notNull(),visible:integer('visible')
},t=>[uniqueIndex('meter_ref').on(t.device,t.kind,t.ref),index('meter_seq').on(t.device,t.seq)]);
export const appRequests=sqliteTable('app_requests',{
  id:text('id').primaryKey(),agent:text('agent').notNull(),assignment:text('assignment').notNull(),
  pk:text('pk').notNull(),device:text('device').notNull(),created:integer('created').notNull(),
  expires:integer('expires').notNull(),request:text('request').notNull(),decision:text('decision')
},t=>[index('active_app_requests').on(t.device,t.expires)]);
export const pending=sqliteTable('requests',{
  code:text('code').primaryKey(),pk:text('pk').notNull(),hash:text('hash').notNull(),expires:integer('expires').notNull()
},t=>[index('pending_expiry').on(t.expires)]);
export const scans=sqliteTable('scans',{
  id:text('id').primaryKey(),expires:integer('expires').notNull(),status:text('status').notNull(),
  code:text('code'),proof:text('proof'),hash:text('hash')
});
export const live=sqliteTable('live',{
  seq:integer('seq').primaryKey({autoIncrement:true}),id:text('id').notNull().unique(),
  device:text('device').notNull(),sender:text('sender').notNull(),at:integer('at').notNull(),
  iv:text('iv').notNull(),box:text('box').notNull()
},t=>[index('live_read').on(t.device,t.sender,t.seq)]);
export const peer=sqliteTable('peer',{
  id:integer('id').primaryKey(),code:text('code').notNull(),pk:text('pk').notNull(),hash:text('hash').notNull(),
  at:integer('at').notNull(),subscription:text('subscription'),lastpush:text('lastpush'),seen:integer('seen').notNull().default(0),
  archive:text('archive')
});
export const msgs=sqliteTable('msgs',{
  seq:integer('seq').primaryKey({autoIncrement:true}),id:text('id').notNull().unique(),device:text('device').notNull(),
  sender:text('sender').notNull(),iv:text('iv').notNull(),box:text('box').notNull(),at:integer('at').notNull()
},t=>[uniqueIndex('nonce').on(t.device,t.sender,t.iv),index('delivery').on(t.device,t.seq)]);
export const relocationLease=sqliteTable('relocation_lease',{
  id:integer('id').primaryKey(),owner:text('owner').notNull(),expires:integer('expires').notNull(),sealed:integer('sealed').notNull().default(0)
});

export const agentTracks=sqliteTable('agent_tracks',{
  id:text('id').primaryKey().notNull(),revision:integer('revision').notNull(),op:text('op').notNull(),iv:text('iv').notNull(),box:text('box').notNull(),updated:integer('updated').notNull()
});
export const agentTrackNotes=sqliteTable('agent_track_notes',{
  seq:integer('seq').primaryKey({autoIncrement:true}).notNull(),id:text('id').notNull().unique(),track:text('track').notNull().references(()=>agentTracks.id),iv:text('iv').notNull(),box:text('box').notNull(),created:integer('created').notNull()
},t=>[index('agent_track_notes_track').on(t.track,t.seq)]);
