import {z} from 'zod';
import {type Env,type Actor,getCase,getItem,parseJson,leadSchema,stmt,id,now,fail,requireRole} from './base';
const reason=z.string().trim().min(10).max(2000);
async function commitCase(env:Env,a:Actor,caseId:string,version:number,fields:Record<string,unknown>,action:string,detail:unknown){
 const token=id(),keys=Object.keys(fields);
 const result=await env.DB.batch([stmt(env,`UPDATE cases SET ${keys.map(k=>k+'=?').join(',')},version=version+1,revision=revision+1,updated=?,token=? WHERE id=? AND tenant=? AND version=?`,...Object.values(fields),now(),token,caseId,a.tenant,version),stmt(env,'INSERT INTO audit(id,tenant,case_id,actor,role,action,resource,detail,request_id,created) SELECT ?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM cases WHERE id=? AND token=?)',id(),a.tenant,caseId,a.id,a.role,action,caseId,JSON.stringify({...detail as object,actorName:a.name,actorEmail:a.email}),a.requestId,now(),caseId,token)]);
 if(!result[0].meta.changes)fail(409,'conflict','This matter changed. Refresh before saving.');
 return {case:await getCase(env,a,caseId)};
}
export async function correctCase(request:Request,env:Env,a:Actor,caseId:string){
 const c=await getCase(env,a,caseId);
 const input=z.object({version:z.number().int().positive(),name:leadSchema.shape.name,email:leadSchema.shape.email,phone:leadSchema.shape.phone,incident:leadSchema.shape.incident,description:leadSchema.shape.description,reason}).strict().parse(await parseJson(request));
 const {version,reason:note,...fields}=input;
 const duplicate=await env.DB.prepare('SELECT id FROM cases WHERE tenant=? AND contact_key=? AND incident=? AND kind=? AND id<>?').bind(a.tenant,fields.email.toLowerCase(),fields.incident,c.kind,c.id).first();
 if(duplicate)fail(409,'duplicate_matter','These corrected details match another matter. Review that matter before proceeding.');
 return commitCase(env,a,caseId,version,{...fields,contact_key:fields.email.toLowerCase()},'case.corrected',{reason:note,before:{name:c.name,email:c.email,phone:c.phone,incident:c.incident,description:c.description},after:fields});
}
export async function reopenCase(request:Request,env:Env,a:Actor,caseId:string){
 requireRole(a,'attorney','admin');const c=await getCase(env,a,caseId);
 const input=z.object({version:z.number().int().positive(),reason}).strict().parse(await parseJson(request));
 if(!['accepted','declined'].includes(c.status))fail(409,'decision_gate','Only a decided intake can be returned to review.');
 return commitCase(env,a,caseId,input.version,{status:'pending'},'case.decision_reversed',{reason:input.reason,before:c.status,after:'pending'});
}
export async function revokeDraft(request:Request,env:Env,a:Actor,caseId:string,draftId:string){
 requireRole(a,'attorney');const d=await getItem(env,a,caseId,draftId,'draft');
 const input=z.object({version:z.number().int().positive(),reason}).strict().parse(await parseJson(request));
 if(d.status!=='approved')fail(409,'approval_gate','Only an approved draft can have its approval withdrawn.');
 const token=id(),body={...JSON.parse(d.body),revocation:{actor:a.id,actorName:a.name,at:now(),reason:input.reason}};
 const result=await env.DB.batch([stmt(env,"UPDATE items SET status='rejected',body=?,version=version+1,token=? WHERE id=? AND tenant=? AND version=? AND status='approved'",JSON.stringify(body),token,d.id,a.tenant,input.version),stmt(env,'INSERT INTO audit(id,tenant,case_id,actor,role,action,resource,detail,request_id,created) SELECT ?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM items WHERE id=? AND token=?)',id(),a.tenant,caseId,a.id,a.role,'draft.approval_withdrawn',d.id,JSON.stringify(body.revocation),a.requestId,now(),d.id,token)]);
 if(!result[0].meta.changes)fail(409,'conflict','This draft changed. Refresh before saving.');return {revoked:true};
}
