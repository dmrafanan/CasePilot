import {z} from 'zod';
import {type Env,type Actor,one,stmt,id,now,fail,parseJson,auditStmt} from './base';
import {getPolicy} from './automation';
import {finalizeIntake} from './client-intake';
export async function decideApproval(request:Request,env:Env,a:Actor,approvalId:string){
 const input=z.object({decision:z.enum(['approve','reject']),note:z.string().trim().min(10).max(2000),policyVersion:z.number().int().nonnegative()}).strict().parse(await parseJson(request));
 const row=await one<any>(env,'SELECT * FROM automation_approvals WHERE id=? AND tenant=?',approvalId,a.tenant);if(!row)fail(404,'not_found','Approval not found.');
 const policy=await getPolicy(env,a.tenant);if(policy.version!==input.policyVersion)fail(409,'policy_conflict','Policy changed. Refresh and review the action under the current policy.');

 if(!['pending','processing'].includes(row.status))fail(409,'already_decided','This approval was already decided.');
 const conversation=await one<any>(env,'SELECT * FROM conversations WHERE id=? AND tenant=?',row.conversation_id,a.tenant);if(!conversation)fail(404,'not_found','Conversation not found.');
 const state=JSON.parse(conversation.body);const receipt={...input,actor:a.id,actorName:a.name,actorEmail:a.email,at:now(),policyVersion:policy.version};
 // Claim with immutable decision data. Only the same reviewer can resume an
 // interrupted approval; a rejection cannot race a ticket-creation attempt.
 if(row.status==='processing'){const old=JSON.parse(row.decision);if(old.actor!==a.id||old.decision!==input.decision||old.note!==input.note)fail(409,'approval_busy','Another decision is already being processed.');}
 else {const r=await stmt(env,"UPDATE automation_approvals SET status='processing',decision=? WHERE id=? AND tenant=? AND status='pending'",JSON.stringify(receipt),row.id,a.tenant).run();if(!r.meta.changes)fail(409,'approval_busy','Another reviewer claimed this action. Refresh before continuing.');}
 if(input.decision==='reject'){
  await env.DB.batch([stmt(env,"UPDATE automation_approvals SET status='rejected' WHERE id=? AND tenant=? AND status='processing'",row.id,a.tenant),stmt(env,'UPDATE conversations SET body=?,version=version+1,updated=? WHERE id=? AND tenant=?',JSON.stringify({...state,reviewRejected:true,awaitingReview:false}),now(),conversation.id,a.tenant),auditStmt(env,a,'automation.action_rejected',row.id,null,receipt)]);return {status:'rejected'};
 }
 const completed=await finalizeIntake(env,a,conversation,{mode:policy.defaultMode,version:policy.version,approvedBy:a.id});
 await env.DB.batch([stmt(env,"UPDATE automation_approvals SET status='approved' WHERE id=? AND tenant=? AND status='processing'",row.id,a.tenant),auditStmt(env,a,'automation.action_approved',row.id,completed.case_id,receipt)]);
 return {status:'approved',caseId:completed.case_id};
}
