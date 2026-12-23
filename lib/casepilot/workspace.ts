import {demoDay} from './demo-calendar';
import {z} from 'zod';
import {type Env,type Actor,type Item,all,one,stmt,itemStmt,auditStmt,getCase,fail,id,now,itemView,parseJson} from './base';
const calendar=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(s=>!Number.isNaN(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s,'Use a valid date.');
const management=z.object({owner:z.string().trim().min(1).max(100),stage:z.enum(['intake','investigation','treatment','demand_preparation','negotiation','litigation','closed']),priority:z.enum(['normal','high','urgent']),nextContact:z.union([z.literal(''),calendar]),nextAction:z.string().trim().max(500)}).strict();
export async function workspace(env:Env,a:Actor){
 const cases=await all<any>(env,'SELECT * FROM cases WHERE tenant=? ORDER BY created DESC LIMIT 500',a.tenant);
 const items=(await all<Item>(env,"SELECT * FROM items WHERE tenant=? AND kind IN ('task','document','draft','management','deadline') ORDER BY created DESC LIMIT 5000",a.tenant)).map(itemView);
 const today=a.demo&&!a.employee?demoDay():now().slice(0,10),byCase=new Map(cases.map(c=>[c.id,c]));
 const queue=items.filter(i=>(i.kind==='task'&&!['received','not_applicable'].includes(i.status))||(i.kind==='document'&&i.status==='needs_review')||(i.kind==='draft'&&i.status==='needs_approval')||(i.kind==='deadline'&&i.status==='open')).filter(i=>byCase.get(i.case_id)?.status!=='declined'&&items.find(m=>m.kind==='management'&&m.case_id===i.case_id)?.body.stage!=='closed').map(i=>({id:i.id,caseId:i.case_id,name:byCase.get(i.case_id)?.name||'Matter',kind:i.kind,status:i.status,title:i.body.title||i.body.name||(i.kind==='draft'?'Review working draft':'Review extraction'),due:i.body.due||'',owner:i.body.owner||items.find(m=>m.kind==='management'&&m.case_id===i.case_id)?.body.owner||'Unassigned',overdue:!!i.body.due&&i.body.due<today,tab:i.kind==='document'?'medical':i.kind==='draft'?'drafts':i.kind==='deadline'?'overview':'evidence'})).sort((x,y)=>(Number(y.overdue)-Number(x.overdue))||(x.due||'9999').localeCompare(y.due||'9999'));
 return {today,cases:cases.map(c=>({...c,management:items.find(i=>i.kind==='management'&&i.case_id===c.id)?.body||null})),queue,counts:{approvals:(await one<{n:number}>(env,"SELECT count(*) n FROM automation_approvals WHERE tenant=? AND status IN ('pending','processing')",a.tenant))?.n||0,inquiries:cases.filter(c=>c.status==='pending').length,reviews:queue.filter(q=>q.kind==='document'||q.kind==='draft').length,overdue:queue.filter(q=>q.overdue).length,open:cases.filter(c=>c.status==='accepted'&&items.find(i=>i.kind==='management'&&i.case_id===c.id)?.body.stage!=='closed').length},truncated:cases.length===500||items.length===5000};
}
export async function matterWork(request:Request,env:Env,a:Actor,caseId:string,path:string[]){
 await getCase(env,a,caseId);
 if(path[2]==='management'&&request.method==='PATCH'){
  const {version,...data}=management.extend({version:z.number().int().nonnegative()}).parse(await parseJson(request));
  const existing=await one<Item>(env,"SELECT * FROM items WHERE tenant=? AND case_id=? AND kind='management' AND dedupe='matter'",a.tenant,caseId);const token=id();
  if((existing?.version||0)!==version)fail(409,'conflict','Matter ownership changed. Refresh before saving.');
  const itemId=existing?.id||id();
  const command=existing?stmt(env,'UPDATE items SET body=?,version=version+1,token=? WHERE id=? AND tenant=? AND version=?',JSON.stringify(data),token,itemId,a.tenant,version):stmt(env,"INSERT INTO items(id,tenant,case_id,kind,dedupe,status,body,created,token) VALUES (?,?,?,'management','matter','active',?,?,?) ON CONFLICT(case_id,kind,dedupe) DO NOTHING",itemId,a.tenant,caseId,JSON.stringify(data),now(),token);
  const r=await env.DB.batch([command,stmt(env,'INSERT INTO audit(id,tenant,case_id,actor,role,action,resource,detail,request_id,created) SELECT ?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM items WHERE id=? AND token=?)',id(),a.tenant,caseId,a.id,a.role,'matter.management_updated',itemId,JSON.stringify({version:version+1,fields:Object.keys(data)}),a.requestId,now(),itemId,token)]);if(!r[0].meta.changes)fail(409,'conflict','Matter changed. Refresh before saving.');return {saved:true};
 }
 if(path[2]==='notes'&&request.method==='POST'){
  const data=z.object({eventId:z.string().uuid(),text:z.string().trim().min(5).max(5000),category:z.enum(['case_note','client_contact','strategy'])}).strict().parse(await parseJson(request));
  const existing=await one<Item>(env,"SELECT * FROM items WHERE tenant=? AND case_id=? AND kind='note' AND dedupe=?",a.tenant,caseId,data.eventId);
  if(existing){const old=JSON.parse(existing.body);if(old.text!==data.text||old.category!==data.category)fail(409,'idempotency_conflict','This note request was already used.');return {saved:true,duplicate:true};}
  await env.DB.batch([itemStmt(env,a,caseId,'note',data.eventId,'recorded',{text:data.text,category:data.category,actor:a.id,actorName:a.name,actorEmail:a.email,role:a.role,at:now()}),auditStmt(env,a,'matter.note_added',data.eventId,caseId,{category:data.category})]);return {saved:true};
 }
 if(path[2]==='deadlines'&&request.method==='POST'){
  const data=z.object({eventId:z.string().uuid(),title:z.string().trim().min(5).max(180),due:calendar,owner:z.string().trim().min(1).max(100),basis:z.string().trim().min(10).max(2000),attorneyVerified:z.literal(true)}).strict().parse(await parseJson(request));
  if(!['attorney','admin'].includes(a.role))fail(403,'forbidden','An attorney or admin must verify a legal deadline.');
  const existing=await one<Item>(env,"SELECT * FROM items WHERE tenant=? AND case_id=? AND kind='deadline' AND dedupe=?",a.tenant,caseId,data.eventId);if(existing){const old=JSON.parse(existing.body);if(['title','due','owner','basis'].some(k=>old[k]!==data[k as keyof typeof data]))fail(409,'idempotency_conflict','This deadline request was already used.');return {saved:true,duplicate:true};}
  await env.DB.batch([itemStmt(env,a,caseId,'deadline',data.eventId,'open',{...data,verifiedBy:a.id,verifiedAt:now()}),auditStmt(env,a,'deadline.recorded',data.eventId,caseId,{due:data.due})]);return {saved:true};
 }
 if(path[2]==='deadlines'&&path[3]&&request.method==='PATCH'){
  const data=z.object({version:z.number().int().positive(),status:z.literal('completed'),note:z.string().trim().min(5).max(2000)}).strict().parse(await parseJson(request));
  const item=await one<Item>(env,"SELECT * FROM items WHERE tenant=? AND case_id=? AND id=? AND kind='deadline'",a.tenant,caseId,path[3]);if(!item)fail(404,'not_found','Deadline not found.');const token=id();
  const r=await env.DB.batch([stmt(env,"UPDATE items SET status='completed',body=?,version=version+1,token=? WHERE id=? AND tenant=? AND version=? AND status='open'",JSON.stringify({...JSON.parse(item.body),completion:{note:data.note,actor:a.id,actorName:a.name,actorEmail:a.email,at:now()}}),token,item.id,a.tenant,data.version),stmt(env,'INSERT INTO audit(id,tenant,case_id,actor,role,action,resource,detail,request_id,created) SELECT ?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM items WHERE id=? AND token=?)',id(),a.tenant,caseId,a.id,a.role,'deadline.completed',item.id,JSON.stringify({note:data.note}),a.requestId,now(),item.id,token)]);if(!r[0].meta.changes)fail(409,'conflict','Deadline changed. Refresh before saving.');return {saved:true};
 }
 fail(404,'not_found','Endpoint not found.');
}
