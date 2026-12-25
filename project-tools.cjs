// Public contract shared by MCP, local command-line clients and the loopback service.
const {join}=require('node:path');
const use=require('./control/bridge-deps.cjs');
const {z}=use('zod');
const id=z.string().uuid();
const key=z.string().min(8).max(128).regex(/^[A-Za-z0-9._:-]+$/).describe('One stable key per intended action. Retry with identical arguments after a lost response.');
const path=z.string().min(1).max(220);
const file=z.object({path,content:z.string().max(1048576),sha256:z.string().regex(/^[a-f0-9]{64}$/).optional()}).strict();
const batch=z.array(file).min(1).max(160);
const project={project:id};
const revision=z.number().int().min(0);
const view={...project,task:id.optional(),revision:revision.optional()};
const page={offset:z.number().int().min(0).optional(),limit:z.number().int().min(1).max(200).optional()};
const worker={model:z.enum(['auto','qwen4','spark4','spark17']).optional(),team:z.boolean().optional(),think:z.boolean().optional(),persistent:z.boolean().optional(),sourceRequest:id.optional(),
  workers:z.number().int().min(1).max(3).optional(),workerModel:z.enum(['spark4','spark17']).optional(),
  context:z.number().int().positive().optional(),workerContext:z.number().int().positive().optional(),allowResearch:z.boolean().optional()};
const edit=z.object({path,operation:z.enum(['write','replace']),find:z.string().max(1048576).optional(),content:z.string().max(1048576)}).strict();
const tools=[
  ['project_list','Find explicitly shared local project copies. Returns counts and IDs only. No host directory access.',{...page},true],
  ['project_create','Create a private, local project copy from supplied UTF-8 text only. Set seal true for a single complete batch, otherwise add batches then seal. Exclude secrets and unrelated material. No network.',{
    requestKey:key,title:z.string().trim().min(1).max(120),origin:z.string().max(260).optional(),ref:z.string().max(120).optional(),
    files:batch.optional(),seal:z.boolean().optional()}],
  ['project_add','Add new files to an unsealed copy. Each batch is atomic. Existing paths cannot be overwritten. Use the latest draft version.',{
    ...project,requestKey:key,version:revision,files:batch}],
  ['project_seal','Seal the immutable baseline. Verify its file count and optional tree digest. Local work always runs in a separate candidate.',{
    ...project,requestKey:key,version:revision,count:z.number().int().positive(),digest:z.string().length(64).optional()}],
  ['project_info','Get project identity, immutable baseline digest, recent task IDs, explicit project notes, and activity. No file bodies.',project,true],
  ['project_files','Page through file names, byte counts and SHA-256 digests. Omit task for the baseline. Use task for a candidate and revision for history.',{
    ...view,...page,prefix:z.string().max(220).optional()},true],
  ['project_search','Search a project or candidate for literal text with line numbers and bounded excerpts. No regex or shell. Page with offset.',{
    ...view,...page,query:z.string().min(1).max(500),prefix:z.string().max(220).optional(),caseSensitive:z.boolean().optional()},true],
  ['project_read','Read a bounded slice of a supplied source file. start is a one-based line. Alternatively provide offset in characters. Follow nextOffset to continue.',{
    ...view,path,start:z.number().int().positive().optional(),offset:page.offset,lines:z.number().int().positive().max(500).optional(),
    chars:z.number().int().min(1).max(60000).optional()},true],
  ['project_note','Append an explicit project decision, requirement, finding or verification note. Notes stay local and are separate from worker input. Never add secrets.',{
    ...project,requestKey:key,kind:z.enum(['goal','decision','constraint','finding','verification']),text:z.string().trim().min(1).max(6000),task:id.optional()}],
  ['project_notes','Page through saved project decisions, findings and verifications in reverse order.',{...project,...page},true],
  ['submit_project_task','Ask for analysis with read paths or propose changes to edit paths in a new isolated candidate. Provide tests as a project path or inline {path,content}. Only named files enter inference and sandbox runs. The model cannot edit checks. Optional fromTask + fromRevision continues a prior snapshot. All tasks require review.',{
    toolWorker:z.boolean().optional(),contextMessages:z.array(id).max(16).optional(),
    ...project,requestKey:key,title:z.string().trim().min(1).max(88),prompt:z.string().trim().min(1).max(96000),
    read:z.array(path).max(64).optional(),edit:z.array(path).max(16).optional(),
    tests:z.array(z.object({path,content:z.string().max(64000).optional()}).strict()).max(8).optional(),
    fromTask:id.optional(),fromRevision:revision.optional(),quiet:z.boolean().optional(),...worker}],
  ['task_summary','Get a compact task handoff with progress, scoped files, checks, candidate revision, changed paths, latest review, routing and a local link. Results and prompts are omitted by default.',{
    id,includeResult:z.boolean().optional(),includePrompt:z.boolean().optional()},true],
  ['candidate_history','Inspect immutable revisions and check results for a project job. Use these revisions to compare or restore.',{id,...page},true],
  ['candidate_diff','Read an exact unified patch for one task, ready for git apply. Defaults to project baseline vs latest. Optionally select a path, revision or prior revision. Check nextOffset for more.',{
    id,path:path.optional(),revision:revision.optional(),against:revision.optional(),offset:page.offset,chars:z.number().int().min(1).max(160000).optional()},true],
  ['candidate_verify','Re-run the fixed tests on the requested revision of an idle candidate. WASM only. Records evidence, never changes source.',{id,revision}],
  ['candidate_edit','Apply one atomic set of targeted edits in the candidate, never in the source repo. Only while idle and unapproved. Recheck after editing. Use the current revision to prevent stale writes.',{
     requestKey:key,id,revision,reason:z.string().trim().min(1).max(500),changes:z.array(edit).min(1).max(16)}],
  ['candidate_restore','Create a new revision from an earlier snapshot in this same candidate. Retains the full history. Recheck before review.',{
    requestKey:key,id,revision,restore:revision,reason:z.string().trim().min(1).max(500)}],
  ['operation_receipt','Recover the original response of a keyed action, without repeating it. Always re-read current state before the next change.',{requestKey:key},true],
  ['queue_activity','Read a compact, paginated queue feed after the last cursor. Includes failed jobs and items awaiting input as well as successful tasks. No response bodies.',{
    after:z.number().int().min(0).optional(),limit:page.limit},true],
];
module.exports={tools,key,validators:new Map(tools.map(([name,,spec])=>[name,z.object(spec).strict()]))};
