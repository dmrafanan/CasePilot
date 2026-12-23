import {z} from 'zod';
import {all,fail,getItem,id,itemView,now,parseJson,requireRole,stmt,type Actor,type Env} from './base';
import type {InterventionBody} from './intervention';

export type InterventionAlert={caseId:string;name:string;openCount:number;latestId:string};

export function interventionAlerts(env:Env,a:Actor){
 return all<InterventionAlert>(env,`SELECT c.id AS caseId,c.name,count(*) AS openCount,
  max(i.created || i.id) AS latestId FROM items i JOIN cases c ON c.id=i.case_id AND c.tenant=i.tenant
  WHERE i.tenant=? AND i.kind='intervention' AND i.status='pending'
  GROUP BY c.id,c.name ORDER BY latestId DESC`,a.tenant);
}

const inputZ=z.object({
 version:z.number().int().positive(),
 option:z.number().int().min(0).max(3).nullable(),
 note:z.string().trim().min(10).max(2000),
}).strict();

export async function resolveReview(request:Request,env:Env,a:Actor,caseId:string,itemId:string){
 const input=inputZ.parse(await parseJson(request));
 const item=await getItem(env,a,caseId,itemId,'intervention');
 if(item.status!=='pending'||item.version!==input.version)
  fail(409,'intervention_changed','This request was already decided or has changed. Refresh before continuing.');
 const body:InterventionBody=JSON.parse(item.body);
 if(body.workflow==='draft')requireRole(a,'attorney');
 const title=input.option===null?'Reviewer’s own decision':body.options[input.option]?.title;
 if(!title)fail(422,'intervention_option','Select an available option or record your own decision.');
 const token=id();
 const resolution={option:input.option,note:input.note,actor:a.id,actorName:a.name,at:now()};
 const statements=[stmt(env,`UPDATE items SET body=?,status='resolved',version=version+1,token=?
  WHERE id=? AND tenant=? AND case_id=? AND version=? AND status='pending'`,
  JSON.stringify({...body,resolution}),token,item.id,a.tenant,caseId,input.version)];
 if(body.workflow==='draft'||body.workflow==='medical'){
  statements.push(stmt(env,`UPDATE items SET status=?,version=version+1,token=?
   WHERE tenant=? AND case_id=? AND kind=? AND status='needs_intervention'
   AND json_extract(body,'$.interventionId')=?
   AND EXISTS(SELECT 1 FROM items WHERE id=? AND token=?)`,
   body.workflow==='draft'?'needs_approval':'needs_review',id(),a.tenant,caseId,
   body.workflow==='draft'?'draft':'document',item.id,item.id,token));
 }
 statements.push(stmt(env,`INSERT INTO audit (id,tenant,case_id,actor,role,action,resource,detail,request_id,created)
  SELECT ?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM items WHERE id=? AND token=?)`,
  id(),a.tenant,caseId,a.id,a.role,'intervention.resolved',item.id,
  JSON.stringify({...resolution,actorEmail:a.email,workflow:body.workflow,decision:title}),a.requestId,resolution.at,item.id,token));
 const results=await env.DB.batch(statements);
 if(!results[0].meta.changes)fail(409,'intervention_changed','Another reviewer decided this request. Refresh for the recorded decision.');
 return itemView(await getItem(env,a,caseId,itemId,'intervention'));
}
