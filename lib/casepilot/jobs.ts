import {getPolicy} from './automation';
import {type Env,type Actor,type Item,id,now,stmt,one,all,getCase,auditStmt,AppError,fail} from './base';
import {type AIUsage,type Mode} from './ai';
import type {InterventionBody,InterventionReport} from './intervention';
import {type Source} from './retrieval';
import {legalReadiness,approvedLegalSources} from './legal';
import {pdfPages,extractMedical} from './medical';
import {draftCase,analyzeIntake} from './drafting';
import {messageSources,normalizeMessages,type FieldTrace} from './traceability';
export type Job={id:string;tenant:string;case_id:string;kind:string;resource:string;status:string;attempt:number;due:number;lease:number;token:string;error:string|null;body:string;created:string;updated:string};
export function jobStmt(env:Env,a:Actor,caseId:string,kind:string,resource:string,body:unknown){return stmt(env,'INSERT INTO jobs (id,tenant,case_id,kind,resource,status,due,lease,token,body,created,updated) VALUES (?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(tenant,kind,resource) DO NOTHING',id(),a.tenant,caseId,kind,resource,'queued',Date.now(),0,id(),JSON.stringify(body),now(),now());}
export async function enqueue(env:Env,a:Actor,caseId:string,kind:string,resource:string,body:unknown){await env.DB.batch([jobStmt(env,a,caseId,kind,resource,body),auditStmt(env,a,'job.queued',resource,caseId,{kind})]);return one<Job>(env,'SELECT * FROM jobs WHERE tenant=? AND kind=? AND resource=?',a.tenant,kind,resource);}
export async function sourcesFor(env:Env,a:Actor,caseId:string){return (await all<Item>(env,"SELECT * FROM items WHERE tenant=? AND case_id=? AND kind='page' ORDER BY dedupe",a.tenant,caseId)).map(i=>JSON.parse(i.body) as Source);}
export async function readiness(env:Env,a:Actor,caseId:string){const c=await getCase(env,a,caseId);const docs=await all<Item>(env,"SELECT * FROM items WHERE tenant=? AND case_id=? AND kind='document'",a.tenant,caseId);const blockers:string[]=[];if(c.status!=='accepted')blockers.push('Staff must accept intake.');if(!docs.length)blockers.push('Upload medical evidence.');if(!a.demo&&docs.some(d=>JSON.parse(d.body).scan?.status!=='clean'))blockers.push('Every production document requires an approved malware scan.');if(docs.some(d=>d.status!=='reviewed'))blockers.push('Review every medical document.');const conflicts=await one<{n:number}>(env,"SELECT count(*) n FROM items WHERE tenant=? AND case_id=? AND kind='bill_conflict' AND status='unresolved'",a.tenant,caseId);if(conflicts?.n)blockers.push('Resolve conflicting invoices.');blockers.push(...(await legalReadiness(env,a,caseId)).blockers);return {ready:!blockers.length,blockers,revision:c.revision};}
function fencedItem(env:Env,a:Actor,j:Job,kind:string,dedupe:string,status:string,body:unknown,itemId=id()){
 return stmt(env,"INSERT INTO items (id,tenant,case_id,kind,dedupe,status,body,created,token) SELECT ?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM jobs WHERE id=? AND token=? AND status='succeeded') ON CONFLICT(case_id,kind,dedupe) DO NOTHING",itemId,a.tenant,j.case_id,kind,dedupe,status,JSON.stringify(body),now(),id(),j.id,j.token);
}
export async function tick(env:Env,a:Actor,automatic=false){
 const policy=await getPolicy(env,a.tenant);if(automatic&&policy.defaultMode==='assist')return {processed:false,awaitingEmployee:true};
 const t=Date.now(),token=id();
 await stmt(env,"UPDATE jobs SET status='dead',error='lease_exhausted: Worker lease expired after the final attempt.',updated=? WHERE tenant=? AND status='running' AND lease<? AND attempt>=3",now(),a.tenant,t).run();
 await stmt(env,'DELETE FROM rate_limits WHERE expires<?',t).run();
 const j=await stmt(env,"UPDATE jobs SET status='running',attempt=attempt+1,lease=?,token=?,updated=? WHERE id=(SELECT id FROM jobs WHERE tenant=? AND attempt<3 AND ((status IN ('queued','retry') AND due<=?) OR (status='running' AND lease<?)) ORDER BY due,id LIMIT 1) RETURNING *",t+120000,token,now(),a.tenant,t,t).first<Job>();
 if(!j)return {processed:false};
 await auditStmt(env,a,'job.started',j.id,j.case_id,{kind:j.kind,attempt:j.attempt}).run();
 try{
 const body=JSON.parse(j.body) as {mode:Mode;notes?:string;simulateFailure?:boolean};if(body.simulateFailure&&j.attempt===1)throw new AppError(503,'simulated_outage','Simulated upstream interruption. Retry will succeed.');
 const c=await getCase(env,a,j.case_id);const output:D1PreparedStatement[]=[];let usage:unknown,extra:unknown,expectedRevision:number|undefined;
 const requestReview=(workflow:InterventionBody['workflow'],report:InterventionReport|undefined,model:AIUsage,trigger?:string)=>{
  if(!report)return undefined;
  const interventionId=id();
  const body:InterventionBody={...report,workflow,usage:{provider:model.provider,model:model.model},trigger};
  output.push(fencedItem(env,a,j,'intervention',j.id,'pending',body,interventionId));
  output.push(stmt(env,`INSERT INTO audit (id,tenant,case_id,actor,role,action,resource,detail,request_id,created)
   SELECT ?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM items WHERE id=? AND tenant=?)`,
   id(),a.tenant,c.id,a.id,a.role,'intervention.requested',interventionId,JSON.stringify({workflow,jobId:j.id}),a.requestId,now(),interventionId,a.tenant));
  return interventionId;
 };
 if(j.kind==='intake'){
  const transcripts=await all<Item>(env,"SELECT * FROM items WHERE tenant=? AND case_id=? AND kind='client_conversation' ORDER BY created DESC LIMIT 5",a.tenant,c.id);
   const clientSources=transcripts.flatMap(item=>{const t=JSON.parse(item.body);const referenced=new Set(Object.values(t.fieldSources||{}).flatMap(f=>(f as FieldTrace).citations.map(c=>c.sourceId)));return messageSources(normalizeMessages(item.dedupe,t.messages)).filter(s=>referenced.has(s.id));});
   const result=await analyzeIntake(env,c,body.mode,clientSources);usage=result.usage;requestReview('intake',result.intervention,result.usage);output.push(fencedItem(env,a,j,'analysis',j.resource,'complete',result.result));
 }else if(j.kind==='medical'){
  const document=await one<Item>(env,"SELECT * FROM items WHERE tenant=? AND case_id=? AND id=? AND kind='document'",a.tenant,j.case_id,j.resource);if(!document)throw new AppError(404,'document_missing','Document is unavailable.');const d=JSON.parse(document.body);const file=await env.BUCKET.get(d.key);if(!file)throw new AppError(503,'file_unavailable','Stored PDF is unavailable.');
  const pages=await pdfPages(await file.arrayBuffer(),d.name,document.id);const extracted=await extractMedical(env,pages,body.mode);usage=extracted.usage;
  const interventionId=requestReview('medical',extracted.intervention,extracted.usage,d.name);
  for(const p of pages)output.push(fencedItem(env,a,j,'page',`${document.id}:${p.page}`,'active',p,p.id));
  for(const event of extracted.result.events)output.push(fencedItem(env,a,j,'event',[event.date,event.provider.toLowerCase(),event.summary.toLowerCase()].join('|'),'unreviewed',event));
  for(const bill of extracted.result.bills){
   const dedupe=bill.provider.toLowerCase().trim()+'|'+bill.invoice.toLowerCase().trim();
   output.push(fencedItem(env,a,j,'bill',dedupe,'unreviewed',bill));
   output.push(stmt(env,"INSERT INTO items (id,tenant,case_id,kind,dedupe,status,body,created,token) SELECT ?,?,?,'bill_conflict',?,'unresolved',json_object('existingId',existing.id,'alternative',json(?)),?,? FROM items existing WHERE existing.tenant=? AND existing.case_id=? AND existing.kind='bill' AND existing.dedupe=? AND json_extract(existing.body,'$.amountCents')<>? AND EXISTS(SELECT 1 FROM jobs WHERE id=? AND token=? AND status='succeeded') ON CONFLICT(case_id,kind,dedupe) DO NOTHING",id(),a.tenant,j.case_id,dedupe+'|'+j.resource,JSON.stringify(bill),now(),id(),a.tenant,j.case_id,dedupe,bill.amountCents,j.id,j.token));
  }
  output.push(stmt(env,"UPDATE items SET status=?,body=?,version=version+1 WHERE id=? AND tenant=? AND EXISTS(SELECT 1 FROM jobs WHERE id=? AND token=? AND status='succeeded')",interventionId?'needs_intervention':'needs_review',JSON.stringify({...d,interventionId,pages:pages.length,warnings:extracted.result.warnings,warningDetails:extracted.result.warningDetails,usage:extracted.usage}),document.id,a.tenant,j.id,j.token));
  output.push(stmt(env,"UPDATE cases SET revision=revision+1,updated=? WHERE id=? AND tenant=? AND EXISTS(SELECT 1 FROM jobs WHERE id=? AND token=? AND status='succeeded')",now(),j.case_id,a.tenant,j.id,j.token));extra={pages:pages.length,events:extracted.result.events.length,bills:extracted.result.bills.length};
 }else if(j.kind==='draft'){
  const ready=await readiness(env,a,j.case_id);if(!ready.ready)throw new AppError(422,'approval_gate',ready.blockers.join(' '));expectedRevision=c.revision;const result=await draftCase(env,c,await sourcesFor(env,a,j.case_id),body.mode,body.notes||'',await approvedLegalSources(env,a,j.case_id));usage=result.usage;
  const interventionId=requestReview('draft',result.intervention,result.usage,result.result.title);
  output.push(fencedItem(env,a,j,'draft',j.resource,interventionId?'needs_intervention':'needs_approval',{...result.result,interventionId,evidenceRevision:c.revision,usage:result.usage,legalSources:await approvedLegalSources(env,a,j.case_id),review:null},j.resource));
 }else throw new AppError(422,'job_kind','Unsupported workflow.');
 const guard=expectedRevision===undefined?'':" AND EXISTS(SELECT 1 FROM cases WHERE id=? AND tenant=? AND revision=? AND status='accepted')";
 const args:unknown[]=[JSON.stringify({...body,usage,result:extra}),now(),j.id,j.token,Date.now()];if(expectedRevision!==undefined)args.push(c.id,a.tenant,expectedRevision);
 if((await getPolicy(env,a.tenant)).version!==policy.version)throw new AppError(409,'policy_changed','Automation policy changed during processing. Requeue for current policy.');
 const result=await env.DB.batch([stmt(env,"UPDATE jobs SET status='succeeded',lease=0,error=NULL,body=?,updated=? WHERE id=? AND token=? AND status='running' AND lease>?"+guard,...args),...output,stmt(env,"INSERT INTO audit (id,tenant,case_id,actor,role,action,resource,detail,request_id,created) SELECT ?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM jobs WHERE id=? AND token=? AND status='succeeded')",id(),a.tenant,j.case_id,a.id,a.role,'job.succeeded',j.id,JSON.stringify({kind:j.kind,usage,automation:{mode:policy.defaultMode,policyVersion:policy.version,trigger:automatic?'automatic':'employee'}}),a.requestId,now(),j.id,j.token)]);
 if(!result[0].meta.changes)throw new AppError(409,'stale_job','The evidence or processing lease changed. Retry with current evidence.');return {processed:true,jobId:j.id,status:'succeeded'};
 }catch(error){const app=error instanceof AppError?error:new AppError(500,'processing_failed','Processing failed. Inspect the document or retry.');const permanent=app.status>=400&&app.status<500&&![408,409,429].includes(app.status);const status=permanent||j.attempt>=3?'dead':'retry';const message=app.code+': '+app.message;
 await env.DB.batch([stmt(env,"UPDATE jobs SET status=?,lease=0,due=?,error=?,updated=? WHERE id=? AND token=? AND status='running'",status,Date.now()+Math.min(60000,1000*2**j.attempt),message,now(),j.id,j.token),auditStmt(env,a,'job.'+status,j.id,j.case_id,{code:app.code,attempt:j.attempt})]);return {processed:true,jobId:j.id,status,error:message};
 }
}
export async function retryJob(env:Env,a:Actor,jobId:string){const j=await one<Job>(env,'SELECT * FROM jobs WHERE id=? AND tenant=?',jobId,a.tenant);if(!j)fail(404,'not_found','Job not found.');if(!['dead','retry'].includes(j.status))fail(409,'conflict','Only failed jobs can be retried.');await env.DB.batch([stmt(env,"UPDATE jobs SET status='queued',attempt=0,due=?,token=?,updated=? WHERE id=? AND tenant=? AND status IN ('dead','retry')",Date.now(),id(),now(),jobId,a.tenant),auditStmt(env,a,'job.requeued',jobId,j.case_id)]);return {queued:true};}
