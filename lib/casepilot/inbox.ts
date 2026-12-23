import {z} from 'zod';
import {type Env,type Actor,all,one,parseJson,stmt,id,now,fail,requireRole} from './base';
import {gradeIntake} from './intake-triage';
export async function conversationInbox(request:Request,env:Env,a:Actor,path:string[]){
 if(request.method==='GET'){
  const callbacksOnly=new URL(request.url).searchParams.get('callback')==='1';
  const rows=await all<any>(env,"SELECT c.*,p.id approval_id,p.status approval_status,p.reason approval_reason,p.decision FROM conversations c LEFT JOIN automation_approvals p ON p.conversation_id=c.id AND p.tenant=c.tenant WHERE c.tenant=? AND (?=0 OR (c.case_id IS NULL AND json_extract(c.body, '$.callback.authorizedAt') IS NOT NULL)) ORDER BY c.updated DESC,c.id LIMIT 100",a.tenant,Number(callbacksOnly));
  return {conversations:rows.map(r=>{
   const body=JSON.parse(r.body);
   const callback=body.callback?.authorizedAt?{phone:body.confirmed?.phone||body.callback.phone,authorizedAt:body.callback.authorizedAt}:null;
   return {
    id:r.id,version:r.version,caseId:r.case_id,updated:r.updated,fields:body.fields,messages:body.messages,
    callback,contactPhone:callback?.phone||(body.confirmed?.consent===true?body.confirmed.phone:null),
    triage:gradeIntake(body.fields,!!(body.confirmed||r.case_id)),
    replies:body.staffReplies||[],synthetic:!!body.synthetic,
    approval:r.approval_id?{id:r.approval_id,status:r.approval_status,reason:r.approval_reason,decision:r.decision?JSON.parse(r.decision):null}:null,
   };
  })};
 }
 if(request.method!=='POST')fail(405,'method','Use POST.');
 const row=await one<any>(env,'SELECT * FROM conversations WHERE id=? AND tenant=?',path[1],a.tenant);if(!row)fail(404,'not_found','Conversation not found.');
 const input=z.object({version:z.number().int().positive(),action:z.enum(['reply','reopen']),text:z.string().trim().min(10).max(2000)}).strict().parse(await parseJson(request));
 if(row.version!==input.version)fail(409,'conflict','This conversation changed. Refresh before continuing.');
 const state=JSON.parse(row.body),token=id();
 if(input.action==='reply'){
  if(!a.mock)fail(403,'demo_only','Simulated replies are available inside the mock staff workspace only.');
  state.staffReplies=[...(state.staffReplies||[]),{id:token,text:input.text,actor:a.id,name:a.name,at:now(),simulated:true}];
  if(state.staffReplies.length>100)fail(422,'reply_limit','This demo thread has reached its reply limit.');
 }else{
  requireRole(a,'attorney','admin');
  const approval=await one<any>(env,"SELECT * FROM automation_approvals WHERE tenant=? AND conversation_id=? AND status='rejected'",a.tenant,row.id);
  if(!approval||row.case_id)fail(409,'decision_gate','Only a rejected ticket request can be reopened.');
  state.reviewRejected=false;state.awaitingReview=true;
  const result=await env.DB.batch([stmt(env,"UPDATE conversations SET body=?,version=version+1,updated=? WHERE id=? AND tenant=? AND version=?",JSON.stringify(state),now(),row.id,a.tenant,input.version),stmt(env,"UPDATE automation_approvals SET status='pending',decision=NULL WHERE id=? AND tenant=? AND status='rejected' AND changes()=1 AND EXISTS(SELECT 1 FROM conversations WHERE id=? AND version=?)",approval.id,a.tenant,row.id,input.version+1),stmt(env,'INSERT INTO audit(id,tenant,case_id,actor,role,action,resource,detail,request_id,created) SELECT ?,?,NULL,?,?,?,?,?,?,? WHERE changes()=1',id(),a.tenant,a.id,a.role,'automation.rejection_reversed',approval.id,JSON.stringify({reason:input.text,previousDecision:approval.decision,actorName:a.name}),a.requestId,now())]);
  if(!result[0].meta.changes||!result[1].meta.changes)fail(409,'conflict','The approval changed. Refresh before continuing.');
  return {reopened:true};
 }
 const result=await env.DB.batch([stmt(env,'UPDATE conversations SET body=?,version=version+1,updated=? WHERE id=? AND tenant=? AND version=?',JSON.stringify(state),now(),row.id,a.tenant,input.version),stmt(env,'INSERT INTO audit(id,tenant,case_id,actor,role,action,resource,detail,request_id,created) SELECT ?,?,?,?,?,?,?,?,?,? WHERE changes()=1',id(),a.tenant,row.case_id,a.id,a.role,'demo.reply_recorded',row.id,JSON.stringify({text:input.text,simulated:true,actorName:a.name}),a.requestId,now())]);
 if(!result[0].meta.changes)fail(409,'conflict','This conversation changed. Refresh before sending.');return {saved:true,simulated:true};
}
