import {RESTART_WRAP_UP} from '../control/restart-wrapup.mjs'
// Production lifecycle boundary for the Pi Durable SDK. Not selected until
// existing paired tool pipeline and journal reconciliation are verified.
import {sealPiTranscript,openPiTranscript} from './pi-native-storage.mjs';
import {validPiProvider,isLocalPiProfile,localCompaction} from './pi-local-provider.mjs';

export function encryptedStorageClass(MemoryStorage){
 return class EncryptedDurableStorage extends MemoryStorage{
   #queue=Promise.resolve(); #options;
   constructor(options){super();this.#options=options;options.db.exec('CREATE TABLE IF NOT EXISTS pi_durable_commits (device TEXT NOT NULL, conversation TEXT NOT NULL, seq INTEGER NOT NULL, box TEXT NOT NULL, PRIMARY KEY(device,conversation,seq))')}
   #check(){if(!this.#options.isCurrent())throw Error('Pairing changed.')}
   static async open(options){
     const store=new this(options);let seq=1;
     for(const row of options.db.prepare('SELECT seq,box FROM pi_durable_commits WHERE device=? AND conversation=? ORDER BY seq').iterate(options.device,options.conversation)){
       store.#check();
       const record=await openPiTranscript(options.keys,JSON.parse(row.box),options.conversation);
       if(record.kind!=='piDurableCommit'||record.device!==options.device||record.conversation!==options.conversation||record.commitSeq!==seq||row.seq!==seq||!Array.isArray(record.writes))throw Error('Invalid Durable journal.');
       store.prepareCommit(record.writes,seq).apply();seq++;
       try{options.onReplayed?.(record.writes)}catch{}
     }
     return store;
   }
   commit(batches,receive,context){
     const perform=async()=>{
       const o=this.#options,seqs=[];let refused;
       for(const writes of batches){
         try{
           this.#check();
           const prepared=this.prepareCommit(writes);
           const box=await sealPiTranscript(o.keys,{kind:'piDurableCommit',body:'Durable Pi commit',device:o.device,conversation:o.conversation,commitSeq:prepared.seq,writes:prepared.writes},o.conversation);
           this.#check();
           o.db.prepare('INSERT INTO pi_durable_commits(device,conversation,seq,box) VALUES(?,?,?,?)').run(o.device,o.conversation,prepared.seq,JSON.stringify(box));
           seqs.push(prepared.apply());
           // Notify only after the encrypted submission commit succeeds, before SDK publication.
           try{o.onCommitted?.(prepared.writes)}catch{}
         }catch(error){refused=error;break}
       }
       for(const [index,seq] of seqs.entries())receive(index,seq);
       return refused?{kind:'refused',stored:seqs.length,refused}:{kind:'stored',stored:seqs.length};
     };
     const result=this.#queue.then(perform);this.#queue=result.catch(()=>{});return result;
   }
   async close(context){await this.#queue;return super.close(context)}
 };
}
export function nativeSessionInit(pi,manager){
 if(!pi?.convertToLlm||!manager?.buildSessionContext)throw Error('Native Pi session projection unavailable.');
 const context=pi.convertToLlm(manager.buildSessionContext().messages);
 if(!Array.isArray(context))throw Error('Native history projection unavailable.');
 return async(tx,conversationId)=>{
   for(const message of context){
     if(!['user','assistant','toolResult','system'].includes(message.role))throw Error('Unsupported native Pi message.');
     await tx.appendEntry(conversationId,{kind:'th.native-import',model:[message]});
   }
 };
}
const uuid=id=>typeof id==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id);
export function pairedUserReceiptObserver(observe){
 const pending=new Set(),seen=new Set();
 function accept(writes,publish){
  if(!Array.isArray(writes))return;
  for(const w of writes){const r=w?.value,id=r?.requestId;if(w.type!=='submission'||r?.type!=='input'||!uuid(id)||seen.has(id))continue;
   seen.add(id);if(publish&&['queued','placed'].includes(r.status)&&pending.delete(id))try{observe?.({messageReceived:true})}catch{}
  }
 }
 return {expect(id){if(uuid(id)&&!seen.has(id))pending.add(id)},forget(id){pending.delete(id)},committed(writes){accept(writes,true)},replayed(writes){accept(writes,false)}};
}
export function reportVerifiedStart(runtime,agent,observe){
 const selection=agent?.model;if(!selection||typeof selection.provider!=='string'||typeof selection.modelId!=='string')return;
 const model=runtime.getModel?.(selection.provider,selection.modelId);
 if(!model||model.provider!==selection.provider||model.id!==selection.modelId)return;
 const name=typeof model.name==='string'&&model.name.trim()?model.name:model.id;
 const level=agent.thinkingLevel,mapped=model.thinkingLevelMap?.[level];
 const effort=typeof mapped==='string'?mapped:typeof level==='string'?level:undefined;
 try{observe?.({runMetadata:{model:name,...(effort?{effort}:{})}})}catch{}
}

/** Lifecycle only; no network or arbitrary tool dispatcher is provided here.
 * binding is constructed by host code, never a phone or model argument.
 * reconcile must verify EVERY pending submission's paired job before opening
 * a writable harness; an incomplete migration is not permission to resume.
 */
export async function openPairedDurable({sdk,context,pi,runtime,profile,db,owner,conversation,manager,binding,isCurrent,authorizeJob,reconcile,observe}){
 if(!sdk?.Harness||!sdk.MemoryStorage||!sdk.AssistantEntry||!context||!uuid(profile?.id)||!validPiProvider(profile)||!binding?.registry||binding.verifiedExistingPipeline!==true||typeof authorizeJob!=='function'||typeof reconcile!=='function'||typeof isCurrent!=='function')throw Error('Durable existing-tool and pairing integration is not verified.');
 const check=()=>{if(!isCurrent())throw Error('Pairing changed.')};check();
 if(!runtime.getModel(profile.provider,profile.model))throw Error('Configured model unavailable.');
 const Storage=encryptedStorageClass(sdk.MemoryStorage),userReceipts=pairedUserReceiptObserver(observe);
 const reopen=()=>Storage.open({db,device:owner.device,conversation,keys:owner.keys,isCurrent,onCommitted:userReceipts.committed,onReplayed:userReceipts.replayed});let storage=await reopen();
 // Must be validated by caller before SDK opening, because submit/wait starts scheduling.
 const reconciled=await reconcile({device:owner.device,conversation,storage,reopen});
 if(reconciled!==true&&reconciled?.verified!==true)throw Error('Unreconciled Durable jobs; no model or tool started.');
 if(reconciled?.storage)storage=reconciled.storage;
 check();
 const settings=isLocalPiProfile(profile)?{compaction:localCompaction(runtime.getModel(profile.provider,profile.model).contextWindow)}:undefined;
 const harness=await sdk.Harness.open(storage,{models:runtime,registry:binding.registry,...(settings?{settings}:{})},context);
 let root;
 try{
   const thinkingLevel=profile.thinking||'off';
   root=await harness.root(context,{agent:{model:{provider:profile.provider,modelId:profile.model},thinkingLevel,cwd:profile.workspace,instructions:binding.instructions},...(manager?{init:nativeSessionInit(pi,manager)}:{})});
   // The SDK ignores root creation options when this conversation already exists.
   const agent=await root.agent(context);
   check();
   if(agent.thinkingLevel!==thinkingLevel)await root.configure({thinkingLevel},context);
   check();reportVerifiedStart(runtime,await root.agent(context),observe);
 }catch(error){await harness.close(context);throw error}
 let closed=false;
 const ensureJob=async(job)=>{
   check();if(closed||!uuid(job?.id)||job.phone?.device!==owner.device||job.desktop?.worker?.kind!=='pi'||job.desktop.worker.threadId!==profile.id||job.desktop.worker.model!==profile.model||await authorizeJob(job)!==true)throw Error('Durable paired job not authorized.');check();
 };
 async function submit(job,{prompt,images=[],steer=false}){
   await ensureJob(job);
   if(typeof prompt!=='string'||!prompt.trim()||!Array.isArray(images))throw Error('Invalid paired input.');
   // Use normalized images originating only in the authenticated attachment loader.
   const content=images.length?[{type:'text',text:prompt},...images.map(image=>{if(!image?.data||!['image/jpeg','image/png','image/webp','image/gif'].includes(image.mimeType))throw Error('Invalid paired image.');return {type:'image',data:image.data,mimeType:image.mimeType}})]:prompt;
   userReceipts.expect(job.id);
   try{return await root.submit({type:'input',content,requestId:job.id,whenBusy:steer?'steer':'reject',...(steer?{whenIdle:'reject'}:{})},context)}catch(error){
     if(steer&&sdk.ConversationIdle&&error instanceof sdk.ConversationIdle)return {unadmitted:'conversation-idle'};
     throw error;
   }finally{userReceipts.forget(job.id)}
 }
 async function submitWrapUp(requestId){
   check();if(closed||!uuid(requestId))throw Error('Invalid operator request.');
   try{return await root.submit({type:'input',content:RESTART_WRAP_UP,requestId,whenBusy:'steer',whenIdle:'reject'},context)}catch(error){if(sdk.ConversationIdle&&error instanceof sdk.ConversationIdle)return {unadmitted:'conversation-idle'};throw error}
 }
 async function waitWrapUp(submission){check();if(closed)throw Error('Durable conversation closed.');return commitSubmission(submission)}
 async function wait(job,submission){
   await ensureJob(job);return commitSubmission(submission)
 }
 async function commitSubmission(submission){
   const settled=await submission.wait(context);check();
   if(settled.status!=='done'||settled.type!=='input')throw Error('Durable request did not finish.');
   const entry=await root.commit(tx=>tx.entry(sdk.AssistantEntry,settled.answer),context);
   return {answer:entry?.model?.[0]?.content?.filter(block=>block.type==='text').map(block=>block.text).join('\n').trim(),settled};
 }
 return {submit,wait,submitWrapUp,waitWrapUp,usage:()=>harness.usage(context),async abort(){check();return root.abort(context)},async close(){if(!closed){closed=true;await harness.close(context)}}};
}
