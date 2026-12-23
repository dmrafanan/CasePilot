import {z} from 'zod';
import {type Env,type Actor,one,all,stmt,now,id,fail,requireRole,parseJson} from './base';
export const automationMode=z.enum(['assist','supervised','autonomous']);
export type AutomationMode=z.infer<typeof automationMode>;
const policyBody=z.object({defaultMode:automationMode}).strict();
export type Policy=z.infer<typeof policyBody>&{version:number};
export async function getPolicy(env:Env,tenant:string):Promise<Policy>{
 const p=await one<{body:string;version:number}>(env,'SELECT body,version FROM automation_policies WHERE tenant=?',tenant);
 // Older records can contain workflow overrides. The selected workspace mode
 // now governs every workflow; omit retired fields from the public policy.
 return p?{...policyBody.strip().parse(JSON.parse(p.body)),version:p.version}:{defaultMode:'supervised',version:0};
}
export function intakeReview(p:Policy,fields:Record<string,string>){const mode=p.defaultMode;if(mode==='assist')return 'Assist mode: employee must review and create this intake ticket.';if(mode==='supervised'&&(fields.kind==='other'||/unsure|not sure|prefer to discuss|unknown/i.test([fields.description,fields.location,fields.treatment].join(' '))))return 'Supervised exception: general inquiry or explicitly uncertain details require staff review.';return null;}
export async function policyRequest(request:Request,env:Env,a:Actor){
 if(request.method==='GET')return {policy:await getPolicy(env,a.tenant),boundaries:['Representation decisions stay with staff.','Medical verification and legal approval remain human decisions.','No external delivery or filing is enabled by a mode change.']};
 requireRole(a,'admin');const {version,...body}=policyBody.extend({version:z.number().int().nonnegative()}).parse(await parseJson(request));
 const current=await getPolicy(env,a.tenant);if(current.version!==version)fail(409,'policy_conflict','Automation policy changed. Refresh before saving.');
 const reason=`Administrator selected workspace automation mode: ${current.defaultMode} → ${body.defaultMode}. Applies to client intake and evidence/drafting processing.`;
 const command=version===0?stmt(env,'INSERT INTO automation_policies(tenant,body,version,updated) VALUES (?,?,1,?) ON CONFLICT(tenant) DO NOTHING',a.tenant,JSON.stringify(body),now()):stmt(env,'UPDATE automation_policies SET body=?,version=version+1,updated=? WHERE tenant=? AND version=?',JSON.stringify(body),now(),a.tenant,version);
 const r=await env.DB.batch([command,stmt(env,'INSERT INTO audit(id,tenant,case_id,actor,role,action,resource,detail,request_id,created) SELECT ?,?,NULL,?,?,?,?,?,?,? WHERE changes()=1',id(),a.tenant,a.id,a.role,'automation.policy_changed',a.tenant,JSON.stringify({before:current,after:{...body,version:version+1},reason}),a.requestId,now())]);if(!r[0].meta.changes)fail(409,'policy_conflict','Automation policy changed. Refresh before saving.');return {policy:await getPolicy(env,a.tenant)};
}
export async function approvals(env:Env,a:Actor){return {policy:await getPolicy(env,a.tenant),approvals:await all(env,"SELECT p.*,c.body conversation FROM automation_approvals p JOIN conversations c ON c.id=p.conversation_id AND c.tenant=p.tenant WHERE p.tenant=? AND p.status IN ('pending','processing') ORDER BY p.created LIMIT 200",a.tenant)};}
