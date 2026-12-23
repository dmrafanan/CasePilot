import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {sqliteFixture} from './sqlite-fixture';
import {handleApi} from '../lib/casepilot/api';
import type {Env} from '../lib/casepilot/base';
import {demoDay} from '../lib/casepilot/demo-calendar';
import {intakeAssessment} from '../lib/casepilot/intake-assessment';

test('demo day changes at midnight in Manila',()=>{
 assert.equal(demoDay(0,Date.parse('2026-12-31T15:59:59Z')),'2026-12-31');
 assert.equal(demoDay(0,Date.parse('2026-12-31T16:00:00Z')),'2027-01-01');
});

test('mock staff demo: isolated workload, role permissions, review, reversal and corrections',async t=>{
 const fixture=sqliteFixture();const env={...fixture,APP_MODE:'demo',PUBLIC_DEMO:'true',DEMO_SESSION_SECRET:'test-only-mock-signing-secret-at-least-32-characters'} as unknown as Env;
 for(const file of (await readdir('drizzle')).filter(f=>f.endsWith('.sql')).sort())for(const sql of (await readFile('drizzle/'+file,'utf8')).split('--> statement-breakpoint').map(s=>s.trim()).filter(Boolean))await env.DB.prepare(sql).run();
 let cookie='',jordan:any,draft:any,approval:any;
 const call=async(path:string,method='GET',body?:unknown,role='admin',override=env)=>{
  const response=await handleApi(new Request('https://demo.test/api'+path,{method,headers:{cookie,origin:'https://demo.test','x-casepilot-action':'1','x-demo-role':role,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined}),override);
  const set=response.headers.get('set-cookie');if(set?.startsWith('casepilot_mock_staff='))cookie=set.split(';')[0];
  return {status:response.status,data:response.headers.get('content-type')?.includes('application/json')?await response.json() as any:await response.text()};
 };
 try{
 await t.test('test accounts seed realistic matters and do not accept role-header escalation',async()=>{
  assert.equal((await call('/demo-auth')).data.accounts.length,3);
  const signed=await call('/demo-auth','POST',{action:'login',role:'staff'});assert.equal(signed.status,200,JSON.stringify(signed.data));
  const me=await call('/me');assert.equal(me.data.name,'Maya Chen');assert.equal(me.data.role,'staff');assert.equal(me.data.mock,true);
  const cases=(await call('/cases')).data.cases;assert.equal(cases.length,6);assert.ok(cases.some((c:any)=>c.status==='declined'));jordan=cases.find((c:any)=>c.name==='Jordan Avery');
  for(const matter of cases){
   const chat=await call('/cases/'+matter.id+'/chat');
   assert.equal(chat.status,200);
   const samples=chat.data.entries.filter((entry:any)=>entry.synthetic);
   assert.equal(samples.length,matter.name==='Riley Torres'?3:2);
   for(const entry of samples)for(const point of entry.points)for(const citation of point.citations){
    assert.ok(entry.sources.some((source:any)=>source.id===citation.sourceId&&source.text.includes(citation.quote)));
   }
   if(matter.name==='Riley Torres'){
    assert.ok(samples.some((entry:any)=>entry.question.includes('hit by a bicycle')&&entry.sources.some((source:any)=>source.locator==='La. R.S. 32:194')));
   }
   if(matter.name==='Jordan Avery'){
    assert.ok(samples.some((entry:any)=>entry.sources.some((source:any)=>source.kind==='case_document')));
   }
  }
  const catalog=(await call('/legal/catalog')).data;
  assert.ok(catalog.demoResults.results.some((result:any)=>result.authority.id==='la-rs32-194'));
  const search=await call('/legal/search','POST',{query:'what if i got hit by bycycle'});
  assert.ok(search.data.results.some((result:any)=>result.authority.id==='la-rs32-194'));
  const detail=(await call('/cases/'+jordan.id)).data;draft=detail.items.find((i:any)=>i.kind==='draft');assert.ok(draft,'Seeded medical bundle must generate a draft');assert.equal(draft.status,'needs_approval');assert.ok(detail.readiness.ready);assert.equal(detail.case.incident,'2026-10-14');
  const assessment = intakeAssessment(detail.case.incident, detail.items);
  assert.equal(assessment.status,'strong');
  assert.equal(assessment.sameDayCare?.page,1);
  assert.equal(assessment.coverageFiles.length,2);
  for(const file of assessment.coverageFiles)assert.equal((await call(`/cases/${jordan.id}/tasks/${file.taskId}/attachments/${file.id}`)).status,200);
  const medical=detail.items.filter((item:any)=>item.kind==='document');
  assert.deepEqual(medical.map((item:any)=>item.body.name).sort(),['Fictional PT progress and imaging statement.pdf','Fictional urgent care and PT evaluation.pdf']);
  assert.equal(assessment.hasRecordedDeadlines,false);
  const report = assessment.incidentFiles[0];
  assert.equal(report.name,'Fictional incident report.pdf');
  assert.equal((await call(`/cases/${jordan.id}/tasks/${report.taskId}/attachments/${report.id}`)).status,200);
  assert.equal(intakeAssessment('2026-10-15', detail.items).status,'review');
  assert.equal(intakeAssessment(detail.case.incident, detail.items.map((item:any) =>
   item.kind === 'document' ? {...item, status:'needs_review'} : item)).status,'review');
  const sofia = cases.find((c:any) => c.name === 'Sofia Bennett');
  assert.equal(intakeAssessment(sofia.incident, (await call('/cases/'+sofia.id)).data.items).status,'gather');
  const workspace=(await call('/workspace')).data;assert.ok(!workspace.queue.some((q:any)=>q.name==='Leo Parker'));assert.ok(workspace.queue.some((q:any)=>q.overdue));
  assert.equal((await call(`/cases/${jordan.id}/drafts/${draft.id}/review`,'POST',{version:draft.version,decision:'approved',note:'Attempted approval by staff should be refused.'})).status,403);
  assert.equal((await call('/automation/policy','PATCH',{defaultMode:'assist',version:0})).status,403);
  const inbox=(await call('/inbox')).data.conversations;assert.equal(inbox.length,8);assert.ok(inbox.every((c:any)=>c.messages.length>=2));approval=inbox.find((c:any)=>c.approval?.status==='pending');
 });
 await t.test('public bootstrap is isolated and repeatable',async()=>{
  const request=(path:string,method='GET',publicCookie='')=>handleApi(new Request('https://demo.test/api'+path,{method,headers:{
   cookie:publicCookie,origin:'https://demo.test','x-casepilot-action':'1',
  }}),env);
  const bootstrap=await request('/demo/workspace','POST');
  assert.equal(bootstrap.status,200);
  const publicCookie=bootstrap.headers.get('set-cookie')!.split(';')[0];
  assert.match(publicCookie,/^casepilot_demo=/);
  assert.equal((await request('/demo/workspace','POST',publicCookie)).status,200);
  const {cases}=await (await request('/cases','GET',publicCookie)).json() as {cases:{id:string;name:string}[]};
  assert.equal(cases.length,6);
  const bicycle=cases.find(matter=>matter.name==='Riley Torres')!;
  const chat=await request('/cases/'+bicycle.id+'/chat','GET',publicCookie);
  assert.equal((await chat.json() as {entries:unknown[]}).entries.length,3);
  assert.equal((await call('/cases/'+bicycle.id)).status,404);
  const drafts=await request('/client/conversations','GET',publicCookie);
  assert.equal(await drafts.json(),null);
 });
 await t.test('Manila rollover preserves edits and refreshes only sample dates once',async()=>{
  const clock=Date.now;
  try{
   const start=clock();
   const detail=async()=>(await call('/cases/'+jordan.id)).data;
   const management=(await detail()).items.find((i:any)=>i.kind==='management');
   const saved=await call('/cases/'+jordan.id+'/management','PATCH',{...management.body,version:management.version,nextContact:'2030-01-14',nextAction:'Keep my changes'});
   assert.equal(saved.status,200);
   const before=(await call('/workspace')).data;
   Date.now=()=>start+86400000;
   for(let n=0;n<2;n++)assert.equal((await call('/demo/workspace','POST')).status,200);
   const after=(await call('/workspace')).data;
   assert.notEqual(after.today,before.today);
   assert.equal(after.cases.length,before.cases.length);
   assert.equal(after.queue.length,before.queue.length);
   assert.equal(after.cases.find((c:any)=>c.name==='Sofia Bennett').management.nextContact,after.today);
   const updated=after.cases.find((c:any)=>c.id===jordan.id).management;
   assert.equal(updated.nextContact,'2030-01-14');
   assert.equal(updated.nextAction,'Keep my changes');
   assert.equal((await detail()).items.filter((i:any)=>i.kind==='deadline').length,1);
  }finally{Date.now=clock;}
 });
 await t.test('independent mock browsers each receive an attorney-reviewable starter draft',async()=>{
  const firstBrowser=cookie;
  try{
   cookie='';
   assert.equal((await call('/demo-auth','POST',{action:'login',role:'staff'})).status,200);
   const cases=(await call('/cases')).data.cases;
   const starter=cases.find((c:any)=>c.name==='Jordan Avery');
   const detail=(await call('/cases/'+starter.id)).data;
   assert.equal(detail.items.find((i:any)=>i.kind==='draft')?.status,'needs_approval','Each browser must have its own starter draft');
   assert.ok(!detail.jobs.some((j:any)=>j.status==='dead'||j.status==='retry'),'Starter processing must complete independently');
  }finally{cookie=firstBrowser;}
 });
 await t.test('staff can save simulated replies, reject a ticket and cannot reverse it',async()=>{
  const r=await call('/inbox/'+approval.id,'POST',{version:approval.version,action:'reply',text:'Thank you for your inquiry. We will review your details before confirming any next step.'});assert.equal(r.status,200);assert.equal(r.data.simulated,true);
  const p=(await call('/automation/policy')).data.policy;assert.equal((await call('/automation/approvals/'+approval.approval.id,'POST',{decision:'reject',policyVersion:p.version,note:'Simulated scope review: details need clarification before ticket creation.'})).status,200);
  approval=(await call('/inbox')).data.conversations.find((c:any)=>c.id===approval.id);assert.equal(approval.approval.status,'rejected');assert.equal(approval.replies.length,1);
  assert.equal((await call('/inbox/'+approval.id,'POST',{version:approval.version,action:'reopen',text:'New information supports another staff review.'})).status,403);
 });
 await t.test('attorney switching preserves the workspace, approves, exports and withdraws a draft',async()=>{
  assert.equal((await call('/demo-auth','POST',{action:'login',role:'attorney'})).status,200);assert.equal((await call('/cases')).data.cases.length,6);assert.equal((await call('/me')).data.role,'attorney');
  assert.equal((await call(`/cases/${jordan.id}/drafts/${draft.id}/review`,'POST',{version:draft.version,decision:'approved',note:'Simulated attorney compared the cited fixture evidence and open questions.'})).status,200);
  assert.equal((await call(`/cases/${jordan.id}/drafts/${draft.id}/export`)).status,200);
  const rev=await call(`/cases/${jordan.id}/drafts/${draft.id}/revoke`,'POST',{version:draft.version+1,reason:'Additional fictional information requires a revised review.'});assert.equal(rev.status,200);
  assert.equal((await call(`/cases/${jordan.id}/drafts/${draft.id}/export`)).status,409);
  assert.equal((await call('/inbox/'+approval.id,'POST',{version:approval.version,action:'reopen',text:'New fictional information supports another staff review.'})).status,200);
  const queue=(await call('/automation/approvals')).data;assert.equal((await call('/automation/approvals/'+approval.approval.id,'POST',{decision:'approve',policyVersion:queue.policy.version,note:'Reviewed clarified fictional details and approved ticket creation.'})).status,200);assert.equal((await call('/cases')).data.cases.length,7);
 });
 await t.test('corrections preserve transcript, stale drafts and decision reversals are audited',async()=>{
  let detail=(await call('/cases/'+jordan.id)).data;const c=detail.case;
  const input={version:c.version,name:'Jordan Avery (corrected)',email:c.email,phone:c.phone,incident:c.incident,description:c.description,reason:'Corrected fictional client display name after a staff check.'};
  assert.equal((await call('/cases/'+jordan.id+'/correction','PATCH',input)).status,200);assert.equal((await call('/cases/'+jordan.id+'/correction','PATCH',input)).status,409);
  detail=(await call('/cases/'+jordan.id)).data;assert.equal(detail.case.revision,c.revision+1);assert.equal(detail.items.find((i:any)=>i.kind==='client_conversation').body.fields.name,'Jordan Avery');
  assert.equal((await call('/cases/'+jordan.id+'/reopen','POST',{version:detail.case.version,reason:'Reversing fictional intake acceptance for a new conflict review.'})).status,200);
  detail=(await call('/cases/'+jordan.id)).data;assert.equal(detail.case.status,'pending');assert.ok(detail.audit.some((a:any)=>a.action==='case.corrected'));assert.ok(detail.audit.some((a:any)=>a.action==='case.decision_reversed'));
 });
 await t.test('admin controls modes; production rejects mock cookies and fresh browsers stay isolated',async()=>{
  assert.equal((await call('/demo-auth','POST',{action:'login',role:'admin'})).status,200);
  for(const mode of ['assist','supervised','autonomous']){const p=(await call('/automation/policy')).data.policy;assert.equal((await call('/automation/policy','PATCH',{defaultMode:mode,version:p.version})).status,200);}
  let manual=(await call('/automation/policy')).data.policy;await call('/automation/policy','PATCH',{defaultMode:'assist',version:manual.version});
  await call('/cases/'+jordan.id+'/analysis','POST',{eventId:crypto.randomUUID(),mode:'offline'});
  const queued=(await call('/jobs')).data.jobs.filter((j:any)=>j.status==='queued').length;assert.ok(queued>0);
  await call('/demo-auth','POST',{action:'login',role:'staff'});assert.equal((await call('/jobs')).data.jobs.filter((j:any)=>j.status==='queued').length,queued,'Switching roles must not run manual processing');
  await call('/demo-auth','POST',{action:'login',role:'admin'});
  const prod={...env,APP_MODE:'production'};assert.equal((await call('/demo-auth','GET',undefined,'admin',prod)).data.enabled,false);assert.equal((await call('/demo-auth','POST',{action:'login',role:'admin'},'admin',prod)).status,404);assert.equal((await call('/cases','GET',undefined,'admin',prod)).status,401);
  const original=cookie;cookie=original.replace('.admin.','.attorney.');assert.equal((await call('/me')).data.mock,false);cookie='';assert.equal((await call('/cases')).data.cases.length,0);cookie=original;
  const noOrigin=await handleApi(new Request('https://demo.test/api/demo-auth',{method:'POST',headers:{'x-casepilot-action':'1','Content-Type':'application/json'},body:JSON.stringify({action:'login',role:'admin'})}),env);assert.equal(noOrigin.status,403);
  assert.equal((await call('/demo-auth','POST',{action:'logout'})).status,200);assert.equal((await call('/demo-auth')).data.member,null);
 });
 }finally{fixture.dispose();}
});
