import {test,before,after} from 'node:test';
import './staff-auth';
import './demo-workspace';
import './operations';
import './runtime-transports';
import './traceability';
import './inline-citations';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {Miniflare} from 'miniflare';
import {sqliteFixture} from './sqlite-fixture';
import {handleApi} from '../lib/casepilot/api';
import {type Env,type Actor,id,stmt,all} from '../lib/casepilot/base';
import {demoLead,fixturePdf} from '../lib/casepilot/fixtures';
import {enqueue,tick} from '../lib/casepilot/jobs';
import {search,validateCitations} from '../lib/casepilot/retrieval';
import {generate} from '../lib/casepilot/ai';
import {callbackDialLink,interview,interviewSkip} from '../lib/casepilot/intake-interview';
import {gradeIntake} from '../lib/casepilot/intake-triage';
import {z} from 'zod';
let localFixture:ReturnType<typeof sqliteFixture>|undefined;
let mf:Miniflare,env:Env,caseId:string,approvedId:string;
const actor:Actor={id:'alice',tenant:'demo:alice',role:'staff',demo:true,requestId:id()};
async function call(path:string,method='GET',body?:unknown,role='staff',user='alice',overrideEnv=env){const form=body instanceof FormData;const request=new Request('https://casepilot.test/api'+path,{method,headers:{'oai-authenticated-user-id':user,'x-casepilot-action':'1','x-demo-role':role,...(!form?{'Content-Type':'application/json'}:{})},body:body?(form?body:JSON.stringify(body)) as BodyInit:undefined});const r=await handleApi(request,overrideEnv);const data=r.headers.get('content-type')?.includes('application/json')?await r.json() as any:await r.text();return {status:r.status,data};}
const detail=async()=> (await call('/cases/'+caseId)).data;
before(async()=>{if(process.env.CASEPILOT_SQLITE_TESTS==='1'){localFixture=sqliteFixture();env=localFixture as unknown as Env;}else{mf=new Miniflare({modules:true,script:'export default {fetch(){return new Response("ok")}}',compatibilityDate:'2026-05-15',compatibilityFlags:['nodejs_compat'],d1Databases:['DB'],r2Buckets:['BUCKET']});env={DB:await mf.getD1Database('DB'),BUCKET:await mf.getR2Bucket('BUCKET')} as Env;}const journal=JSON.parse(await readFile('drizzle/meta/_journal.json','utf8'));
 for(const entry of journal.entries)for(const sql of (await readFile('drizzle/'+entry.tag+'.sql','utf8')).split('--> statement-breakpoint').map(s=>s.trim()).filter(Boolean))await env.DB.prepare(sql).run();});
after(async()=>{await mf?.dispose();localFixture?.dispose();});
test('authentication and CSRF are enforced',async()=>{const r=await handleApi(new Request('https://casepilot.test/api/cases'),env);assert.equal(r.status,401);const csrf=await handleApi(new Request('https://casepilot.test/api/leads',{method:'POST',headers:{'oai-authenticated-user-id':'alice','Content-Type':'application/json'},body:JSON.stringify(demoLead)}),env);assert.equal(csrf.status,403);const cross=await handleApi(new Request('https://casepilot.test/api/leads',{method:'POST',headers:{'oai-authenticated-user-id':'alice','Content-Type':'application/json','x-casepilot-action':'1',origin:'https://evil.test'},body:JSON.stringify(demoLead)}),env);assert.equal(cross.status,403);});
test('intake event replay and contact incident deduplication',async()=>{const a=await call('/leads','POST',{...demoLead,mode:'offline'});assert.equal(a.status,201);caseId=a.data.caseId;assert.ok(caseId);const b=await call('/leads','POST',{...demoLead,mode:'offline'});assert.equal(b.data.caseId,caseId);assert.equal(b.data.duplicate,true);const c=await call('/leads','POST',{...demoLead,eventId:'event-2',mode:'offline'});assert.equal(c.data.caseId,caseId);assert.equal(c.data.duplicate,true);const conflict=await call('/leads','POST',{...demoLead,name:'Changed payload',mode:'offline'});assert.equal(conflict.status,409);const d=await detail();assert.equal(d.items.filter((x:any)=>x.kind==='task').length,7);assert.equal((await call('/cases')).data.cases.length,1);});
test('case and source access are isolated by tenant',async()=>{assert.equal((await call('/cases/'+caseId,'GET',undefined,'staff','bob')).status,404);assert.equal((await call('/cases','GET',undefined,'staff','bob')).data.cases.length,0);});
test('intake processing and human acceptance gate',async()=>{const r=await call('/jobs/tick','POST',{});assert.equal(r.data.status,'succeeded');let d=await detail();assert.equal(d.items.filter((x:any)=>x.kind==='analysis').length,1);assert.equal((await call('/cases/'+caseId+'/drafts','POST',{mode:'offline',eventId:'premature'})).status,422);assert.equal((await call('/cases/'+caseId+'/decision','POST',{version:d.case.version,decision:'accepted',note:'Reviewed fictional identity and conflict checks.',conflictsReviewed:true})).status,200);assert.equal((await call('/cases/'+caseId+'/decision','POST',{version:d.case.version,decision:'accepted',note:'Stale decision should not save.',conflictsReviewed:true})).status,409);});
test('task changes use optimistic concurrency and audit history',async()=>{const d=await detail(),task=d.items.find((x:any)=>x.kind==='task');const payload={version:task.version,status:'requested',owner:'Demo paralegal',due:task.body.due,notes:'Preservation request prepared for human delivery.'};assert.equal((await call(`/cases/${caseId}/tasks/${task.id}`,'PATCH',payload)).status,200);assert.equal((await call(`/cases/${caseId}/tasks/${task.id}`,'PATCH',payload)).status,409);});
test('worklist descriptions and original attachments stay scoped to their tasks',async()=>{
 const before=await detail(),[task,other]=before.items.filter((item:any)=>item.kind==='task');
 const taskPath=`/cases/${caseId}/tasks/${task.id}`;
 const otherPath=`/cases/${caseId}/tasks/${other.id}`;
 const {owner,due,notes}=task.body;
 const saved=await call(taskPath,'PATCH',{version:task.version,status:task.status,owner,due,notes,description:'  Client photo of the damaged bumper.  '});
 assert.equal(saved.status,200);
 assert.equal(saved.data.body.description,'Client photo of the damaged bumper.');
 const legacySave=await call(taskPath,'PATCH',{version:saved.data.version,status:task.status,owner,due,notes});
 assert.equal(legacySave.data.body.description,saved.data.body.description);

 const photo=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aOb0AAAAASUVORK5CYII=','base64');
 const form=(bytes:BlobPart,name:string)=>{
  const multipart=new FormData();
  multipart.set('file',new File([bytes],name));
  return multipart;
 };
 assert.equal((await call(taskPath+'/attachments','POST',form('not an image','bumper.png'))).status,422);
 assert.equal((await call(taskPath+'/attachments','POST',form(new Uint8Array(photo),'bumper.png'),'staff','bob')).status,404);
 const uploads=await Promise.all([1,2].map(()=>call(taskPath+'/attachments','POST',form(new Uint8Array(photo),'bumper.png'))));
 assert.deepEqual(uploads.map(upload=>upload.status).sort(),[200,201]);
 assert.equal(uploads[0].data.attachmentId,uploads[1].data.attachmentId);
 const attachmentId=uploads[0].data.attachmentId;
 const after=await detail();
 const attachments=after.items.filter((item:any)=>item.kind==='evidence_attachment');
 assert.equal(attachments.length,1);
 assert.equal(attachments[0].body.taskId,task.id);
 assert.equal(after.items.find((item:any)=>item.id===task.id).status,task.status);
 assert.equal(after.case.revision,before.case.revision+2);
 assert.equal(after.jobs.length,before.jobs.length);
 assert.equal(after.audit.filter((event:any)=>event.action==='evidence.attachment_uploaded').length,1);
 const filePath='/attachments/'+attachmentId;
 assert.equal((await call(otherPath+filePath)).status,404);
 assert.equal((await call(taskPath+filePath,'GET',undefined,'staff','bob')).status,404);
 const response=await handleApi(new Request('https://casepilot.test/api'+taskPath+filePath,{headers:{'oai-authenticated-user-id':'alice'}}),env);
 assert.equal(response.status,200);
 assert.equal(response.headers.get('content-type'),'image/png');
 assert.equal(response.headers.get('content-disposition'),'attachment; filename="bumper.png"');
 assert.deepEqual(Buffer.from(await response.arrayBuffer()),photo);
});
test('two PDFs produce three encounters and four unique cited invoices',async()=>{assert.equal((await call('/demo/documents','POST',{caseId,mode:'offline'})).status,201);for(let i=0;i<2;i++){const r=await call('/jobs/tick','POST',{});assert.equal(r.data.status,'succeeded',JSON.stringify(r.data));}const d=await detail();assert.equal(d.items.filter((i:any)=>i.kind==='document').length,2);assert.equal(d.items.filter((i:any)=>i.kind==='page').length,4);assert.equal(d.items.filter((i:any)=>i.kind==='event').length,3);const bills=d.items.filter((i:any)=>i.kind==='bill');assert.equal(bills.length,4);assert.equal(bills.reduce((s:number,b:any)=>s+b.body.amountCents,0),348500);const pages=d.items.filter((i:any)=>i.kind==='page').map((i:any)=>i.body);for(const item of d.items.filter((i:any)=>['bill','event'].includes(i.kind)))assert.ok(validateCitations([item.body.citation],pages));});
test('duplicate documents are not processed again',async()=>{const before=await detail();const result=await call('/demo/documents','POST',{caseId,mode:'offline'});assert.ok(result.data.documents.every((d:any)=>d.duplicate));const after=await detail();assert.equal(after.jobs.length,before.jobs.length);assert.equal(after.case.revision,before.case.revision);});
test('invalid files rejected, unreviewed sources cannot unlock drafts',async()=>{const f=new FormData();f.set('file',new File(['not a PDF'],'bad.pdf',{type:'application/pdf'}));const r=await call(`/cases/${caseId}/documents`,'POST',f);assert.equal(r.status,422);const draft=await call(`/cases/${caseId}/drafts`,'POST',{eventId:'unreviewed',mode:'offline'});assert.equal(draft.status,422);});
test('source retrieval is case scoped, abstains, and validates exact quotes',async()=>{const r=await call(`/cases/${caseId}/search`,'POST',{query:'shoulder pain'});assert.ok(r.data.results.length>0);assert.equal((await call(`/cases/${caseId}/search`,'POST',{query:'quantum cryptocurrency'})).data.state,'insufficient_evidence');assert.equal((await call(`/cases/${caseId}/search`,'POST',{query:'shoulder'},'staff','bob')).status,404);assert.throws(()=>validateCitations([{sourceId:r.data.results[0].id,quote:'Invented treatment quotation'}],r.data.results));const source=await call(`/cases/${caseId}/documents/${r.data.results[0].documentId}/file`,'GET',undefined,'staff','bob');assert.equal(source.status,404);});
test('medical human review unlocks grounded draft generation',async()=>{let d=await detail();for(const doc of d.items.filter((i:any)=>i.kind==='document')){const r=await call(`/cases/${caseId}/documents/${doc.id}/review`,'POST',{version:doc.version,note:'Compared every extracted row and amount to original fictional PDF.',verified:true});assert.equal(r.status,200);}d=await detail();assert.equal(d.readiness.ready,true);const r=await call(`/cases/${caseId}/drafts`,'POST',{eventId:'draft-1',mode:'offline',notes:'Prepare factual medical evidence summary for review.'});assert.equal(r.status,202);assert.equal((await call('/jobs/tick','POST',{})).data.status,'succeeded');d=await detail();const draft=d.items.find((i:any)=>i.kind==='draft');approvedId=draft.id;assert.equal(draft.status,'needs_approval');assert.equal((await call(`/cases/${caseId}/drafts/${approvedId}/export`)).status,409);});
test('draft approval rejects legacy or uncited open issues and export revalidates them',async()=>{
 const row=await stmt(env,'SELECT body FROM items WHERE id=?',approvedId).first<any>(),body=JSON.parse(row.body),route=`/cases/${caseId}/drafts/${approvedId}/review`,review={version:1,decision:'approved',note:'Reviewed exact quotations, sources and open questions.'};
 try{delete body.gapDetails;await stmt(env,'UPDATE items SET body=? WHERE id=?',JSON.stringify(body),approvedId).run();assert.equal((await call(route,'POST',review,'attorney')).status,422);}
 finally{await stmt(env,'UPDATE items SET body=? WHERE id=?',row.body,approvedId).run();}
});
test('only attorneys approve, approval version is enforced, export is explicit',async()=>{const d=await detail(),draft=d.items.find((i:any)=>i.id===approvedId);const body={version:draft.version,decision:'approved',note:'Reviewed citations, current evidence, wording and unresolved issues.'};assert.equal((await call(`/cases/${caseId}/drafts/${approvedId}/review`,'POST',body,'staff')).status,403);assert.equal((await call(`/cases/${caseId}/drafts/${approvedId}/review`,'POST',body,'admin')).status,403);assert.equal((await call(`/cases/${caseId}/drafts/${approvedId}/review`,'POST',body,'attorney')).status,200);assert.equal((await call(`/cases/${caseId}/drafts/${approvedId}/review`,'POST',body,'attorney')).status,409);const exported=await call(`/cases/${caseId}/drafts/${approvedId}/export`);assert.equal(exported.status,200);assert.match(exported.data,/ATTORNEY-APPROVED/);});
test('approved exports retain issue references and reject altered quotations',async()=>{
 const row=await stmt(env,'SELECT body FROM items WHERE id=?',approvedId).first<any>(),body=JSON.parse(row.body),route=`/cases/${caseId}/drafts/${approvedId}/export`;
 const exported=await call(route);assert.equal(exported.status,200);assert.match(exported.data,/Open questions \/ limitations/);assert.match(exported.data,/guidance, not case evidence/);assert.match(exported.data,/Basis:/);
 try{body.gapDetails[0].citations[0].quote='A quotation that does not exist in the review guidance.';await stmt(env,'UPDATE items SET body=? WHERE id=?',JSON.stringify(body),approvedId).run();assert.equal((await call(route)).status,422);}
 finally{await stmt(env,'UPDATE items SET body=? WHERE id=?',row.body,approvedId).run();}
});
test('new evidence makes approved drafts stale and blocks export',async()=>{const bytes=await fixturePdf(1);const form=new FormData();form.set('file',new File([new Uint8Array([...bytes,10])],'Additional.pdf',{type:'application/pdf'}));form.set('mode','offline');assert.equal((await call(`/cases/${caseId}/documents`,'POST',form)).status,201);assert.equal((await call(`/cases/${caseId}/drafts/${approvedId}/export`)).status,409);});
test('transient failures persist, back off, and recover on retry',async()=>{await enqueue(env,actor,caseId,'intake','outage-demo',{mode:'offline',simulateFailure:true});await stmt(env,"UPDATE jobs SET status='succeeded' WHERE tenant=? AND kind='medical' AND status='queued'",actor.tenant).run();const first=await tick(env,actor);assert.equal(first.status,'retry');const row=(await all<any>(env,'SELECT * FROM jobs WHERE resource=?','outage-demo'))[0];assert.ok(row.due>Date.now());assert.equal(row.attempt,1);await stmt(env,'UPDATE jobs SET due=0 WHERE id=?',row.id).run();assert.equal((await tick(env,actor)).status,'succeeded');});
test('expired leases are recovered and old workers cannot commit',async()=>{await enqueue(env,actor,caseId,'intake','lease-demo',{mode:'offline'});await stmt(env,"UPDATE jobs SET status='running',attempt=1,lease=0,token='expired' WHERE resource='lease-demo'").run();assert.equal((await tick(env,actor)).status,'succeeded');assert.equal((await stmt(env,"UPDATE jobs SET status='dead' WHERE resource='lease-demo' AND token='expired'").run()).meta.changes,0);});
test('audit events cannot be modified or deleted',async()=>{const events=await all<any>(env,'SELECT * FROM audit WHERE tenant=?',actor.tenant);assert.ok(events.some(e=>e.action==='draft.approved'));assert.ok(events.some(e=>e.action==='document.viewed')===false);await assert.rejects(()=>stmt(env,'DELETE FROM audit WHERE id=?',events[0].id).run(),/append-only/);await assert.rejects(()=>stmt(env,"UPDATE audit SET role='admin' WHERE id=?",events[0].id).run(),/append-only/);});
test('production ignores demo role headers and rejects unprovisioned users',async()=>{const prod={...env,APP_MODE:'production'};assert.equal((await call('/me','GET',undefined,'attorney','alice',prod)).status,403);await stmt(env,'INSERT INTO members(id,tenant,role,active) VALUES (?,?,?,1)','alice','production-team','staff').run();const result=await call('/me','GET',undefined,'attorney','alice',prod);assert.equal(result.data.role,'staff');assert.equal(result.data.demo,false);assert.equal((await call('/demo/seed','POST',{},'admin','alice',prod)).status,403);});
test('website webhook fails closed until configured',async()=>{const r=await handleApi(new Request('https://casepilot.test/api/webhooks/ccia',{method:'POST',body:'{}'}),env);assert.equal(r.status,503);});
test('provider adapter validates structured responses and never silently falls back',async()=>{await assert.rejects(()=>generate(env,'test',{}, {},z.object({ok:z.boolean()})),/not configured/);const original=globalThis.fetch;try{globalThis.fetch=async()=>new Response(JSON.stringify({candidates:[{finishReason:'STOP',content:{parts:[{text:'{"ok":true}'}]}}],usageMetadata:{promptTokenCount:12,candidatesTokenCount:3}}),{status:200});const r=await generate({...env,GEMINI_API_KEY:'test-not-a-real-key'},'test',{}, {},z.object({ok:z.boolean()}));assert.equal(r.result.ok,true);assert.equal(r.usage.inputTokens,12);globalThis.fetch=async()=>new Response('{}',{status:429});await assert.rejects(()=>generate({...env,GEMINI_API_KEY:'test-not-a-real-key'},'test',{}, {},z.object({ok:z.boolean()})),/429/);}finally{globalThis.fetch=original;}});
test('Grok validates structured output and requires its own credential',async()=>{
 const grok={...env,AI_MODEL:'grok-4.7',GEMINI_API_KEY:'gemini-test-only'},original=globalThis.fetch;
 const schema={type:'object',properties:{ok:{type:'boolean'}},required:['ok']},validator=z.object({ok:z.boolean()});
 let requests=0,reply:unknown={status:'completed',output:[{type:'message',content:[{type:'output_text',text:'{"ok":true}'}]}],usage:{input_tokens:21,output_tokens:4}};
 try{
  globalThis.fetch=async(url,init)=>{
   requests++;
   assert.equal(url,'https://api.x.ai/v1/responses');
   const headers=new Headers(init?.headers);
   assert.equal(headers.get('Authorization'),'Bearer xai-test-only');
   assert.equal(headers.has('x-goog-api-key'),false);
   const body=JSON.parse(String(init?.body));
   assert.equal(body.model,'grok-4.7');
   assert.equal(body.store,false);
   assert.deepEqual(body.text.format.schema,schema);
   return Response.json(reply);
  };
  await assert.rejects(()=>generate(grok,'test',{},schema,validator),/not configured/);
  assert.equal(requests,0);
  const configured={...grok,XAI_API_KEY:'xai-test-only'};
  const r=await generate(configured,'test',{},schema,validator);
  assert.deepEqual(r.result,{ok:true});
  assert.equal(r.usage.provider,'grok');
  const standardFetch=globalThis.fetch;
  globalThis.fetch=async (_url,init)=>{
   const body=JSON.parse(String(init?.body));
   assert.deepEqual(body.reasoning,{effort:'low'});
   return Response.json(reply);
  };
  await generate(configured,'test',{},{
   type:'object',properties:{...schema.properties,interventions:{type:'array',items:{type:'object'}}},required:['ok','interventions'],
  },validator);
  globalThis.fetch=standardFetch;
  assert.equal(r.usage.inputTokens,21);
  assert.equal(r.usage.outputTokens,4);
  reply={status:'completed',output:[{type:'message',content:[{type:'output_text',text:'{"ok":"wrong"}'}]}]};
  await assert.rejects(()=>generate(configured,'test',{},schema,validator),/invalid structured output/);
  reply={status:'incomplete'};
  await assert.rejects(()=>generate(configured,'test',{},schema,validator),/incomplete or refused/);
 }finally{globalThis.fetch=original;}
});

test('expired final-attempt leases become dead letters',async()=>{await enqueue(env,actor,caseId,'intake','last-lease',{mode:'offline'});await stmt(env,"UPDATE jobs SET status='running',attempt=3,lease=0 WHERE resource='last-lease'").run();await tick(env,actor);const r=(await all<any>(env,"SELECT * FROM jobs WHERE resource='last-lease'"))[0];assert.equal(r.status,'dead');assert.match(r.error,/lease_exhausted/);assert.equal((await call('/jobs/'+r.id+'/retry','POST',{})).status,200);assert.equal((await tick(env,actor)).status,'succeeded');});
test('conflicting source invoices require an explicit cited correction',async()=>{const {PDFDocument,StandardFonts}=await import('pdf-lib');const pdf=await PDFDocument.create(),page=pdf.addPage([720,792]),font=await pdf.embedFont(StandardFonts.Helvetica);page.drawText('FICTIONAL DEMO CORRECTED INVOICE',{x:30,y:730,font,size:12});page.drawText('Invoice: UC-1001 | 2026-10-14 | Demo Urgent Care | $1,300.00',{x:30,y:700,font,size:12});const f=new FormData();f.set('file',new File([new Uint8Array(await pdf.save())],'Fictional corrected bill.pdf',{type:'application/pdf'}));f.set('mode','offline');assert.equal((await call(`/cases/${caseId}/documents`,'POST',f)).status,201);assert.equal((await tick(env,actor)).status,'succeeded');let d=await detail();const conflict=d.items.find((i:any)=>i.kind==='bill_conflict'&&i.status==='unresolved');assert.ok(conflict);assert.equal(d.readiness.ready,false);const original=d.items.find((i:any)=>i.id===conflict.body.existingId);assert.equal(original.body.amountCents,125000);const r=await call(`/cases/${caseId}/conflicts/${conflict.id}`,'POST',{version:conflict.version,note:'Compared both fictional source invoices and verified the corrected amount.',decision:'use_alternative'});assert.equal(r.status,200);d=await detail();assert.equal(d.items.find((i:any)=>i.id===original.id).body.amountCents,130000);assert.equal(d.items.find((i:any)=>i.id===conflict.id).status,'resolved');assert.equal((await call(`/cases/${caseId}/conflicts/${conflict.id}`,'POST',{version:conflict.version,note:'Stale conflict decision must fail.',decision:'retain_existing'})).status,409);});
test('signed website events enforce freshness and replay integrity',async()=>{const e={...env,WEBHOOK_SECRET:'test-only-webhook-key',WEBHOOK_TENANT:'webhook-test'},timestamp=Math.floor(Date.now()/1000).toString(),body=JSON.stringify(demoLead);const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(e.WEBHOOK_SECRET),{name:'HMAC',hash:'SHA-256'},false,['sign']);const sig=Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(timestamp+'.'+body)))).map(b=>b.toString(16).padStart(2,'0')).join('');const req=()=>new Request('https://casepilot.test/api/webhooks/ccia',{method:'POST',headers:{'x-casepilot-timestamp':timestamp,'x-casepilot-signature':sig},body});const first=await handleApi(req(),e);assert.equal(first.status,201);const data=await first.json() as any;const replay=await handleApi(req(),e);assert.equal((await replay.json() as any).caseId,data.caseId);const bad=await handleApi(new Request('https://casepilot.test/api/webhooks/ccia',{method:'POST',headers:{'x-casepilot-timestamp':'1','x-casepilot-signature':sig},body}),e);assert.equal(bad.status,401);});
test('oversized and invalid-date intake payloads are rejected',async()=>{const big=await call('/leads','POST',{...demoLead,eventId:'big',description:'x'.repeat(120000)});assert.equal(big.status,413);const date=await call('/leads','POST',{...demoLead,eventId:'bad-date',incident:'2026-02-30'});assert.equal(date.status,422);});

// Legal research: independent public corpus, per-matter selections and legal citation gates.
let legalCaseId:string,legalSelection:any,legalDraftId:string;
const legalQuery={query:'pedestrian crosswalk driver due care',jurisdiction:'louisiana',asOf:'2026-11-13'};
const legalCheck={decision:'approved',note:'Simulated attorney review for fictional matter; compared original text, version, applicability and later treatment.',method:'Simulated primary-source and current-treatment check for fictional test only',checkedOn:'2026-11-13',sourceVerified:true,applicabilityVerified:true,treatmentChecked:true};
const legalDetail=async()=> (await call('/cases/'+legalCaseId)).data;
test('catalog sources expose exactly their indexed passages',async()=>{
 const {legalCorpus}=await import('../lib/casepilot/legal');
 const {data:catalog}=await call('/legal/catalog');
 for(const authority of catalog.authorities){
  const response=await call('/legal/sources/'+authority.id);
  assert.equal(response.status,200);
  assert.equal(response.data.passages.length,authority.passageCount);
  assert.deepEqual(response.data.passages,legalCorpus.passages.filter(passage=>passage.authorityId===authority.id));
 }
 assert.equal((await call('/legal/sources/missing-source')).status,404);
});
test('legal catalog contains real primary-source snapshots and identifiable opinion parts',async()=>{const {legalCorpus}=await import('../lib/casepilot/legal');const r=await call('/legal/catalog');assert.equal(r.status,200);assert.equal(r.data.sourceCount,15);assert.equal(r.data.citatorConnected,false);assert.ok(r.data.passageCount>=40);for(const source of legalCorpus.authorities)assert.ok(['legis.la.gov','www.lasc.org','tile.loc.gov'].includes(new URL(source.url).hostname));for(const p of legalCorpus.passages){assert.equal(p.sourceHash.length,64);if(legalCorpus.authorities.find(a=>a.id===p.authorityId)?.type==='case'){assert.equal(p.opinionPart,'majority');assert.ok(p.page&&p.page>0);}}});
test('legal jurisdiction filters exclude the other jurisdiction before retrieval',async()=>{const la=await call('/legal/search','POST',legalQuery);assert.ok(la.data.results.length>0);assert.ok(la.data.results.every((r:any)=>r.authority.jurisdiction==='louisiana'));const federal=await call('/legal/search','POST',{query:'summary judgment genuine issue evidence',jurisdiction:'federal',type:'case',asOf:'2026-11-13'});assert.ok(federal.data.results.length>0);assert.ok(federal.data.results.every((r:any)=>r.authority.jurisdiction==='federal'));assert.ok(federal.data.results.some((r:any)=>r.authority.id==='us-anderson-1986'));});
test('new statutory versions do not silently apply to older incident dates',async()=>{const {legalSearch}=await import('../lib/casepilot/legal');const q={query:'comparative fault fifty-one percent',jurisdiction:'louisiana',type:'statute',asOf:'2026-11-13',incidentDate:'2025-10-14'};const old=legalSearch(q);assert.ok(!old.results.some(r=>r.authority.id==='la-cc2323'));assert.ok(old.excludedByDate>0);const archive=legalSearch({...q,includeHistorical:true});const future=archive.results.find(r=>r.authority.id==='la-cc2323');assert.ok(future);assert.equal(future.eligibleForDraft,false);assert.equal(future.temporalStatus,'outside_version_window');const current=legalSearch({...q,incidentDate:'2026-10-14'});assert.ok(current.results.some(r=>r.authority.id==='la-cc2323'&&r.eligibleForDraft));});
test('opinion availability uses research date, not the incident date',async()=>{const {legalSearch}=await import('../lib/casepilot/legal');const old=legalSearch({query:'negligence duty risk',jurisdiction:'louisiana',type:'case',asOf:'2000-01-01',incidentDate:'1990-01-01'});assert.ok(old.results.some(r=>r.authority.id==='la-boykin-1998'));assert.ok(old.results.every(r=>r.authority.id!=='la-farrell-2023'));const later=legalSearch({query:'negligence duty risk',jurisdiction:'louisiana',type:'case',asOf:'2026-11-13',incidentDate:'2020-01-01'});assert.ok(later.results.some(r=>r.authority.id==='la-farrell-2023'));});
test('unsupported legal questions abstain and unknown version dates remain flagged',async()=>{const {legalSearch}=await import('../lib/casepilot/legal');assert.equal(legalSearch({query:'zzzznomatchingauthority'}).state,'insufficient_evidence');const source=legalSearch(legalQuery).results.find(r=>r.authority.id==='la-rs32-214');assert.ok(source);assert.equal(source.temporalStatus,'version_dates_unverified');assert.ok(source.warnings.some(w=>w.includes('Historical version dates')));});
test('research rejects invalid dates and arbitrary client-provided source URLs',async()=>{assert.equal((await call('/legal/search','POST',{query:'negligence',asOf:'2026-02-30'})).status,422);assert.equal((await call('/legal/search','POST',{query:'negligence',url:'http://127.0.0.1/private'})).status,422);});
test('legal test matter is medically reviewed before selecting authorities',async()=>{const lead={...demoLead,eventId:'legal-matter-v1',email:'jordan.legal@example.test',mode:'offline'};const created=await call('/leads','POST',lead);legalCaseId=created.data.caseId;let d=await legalDetail();assert.equal((await call(`/cases/${legalCaseId}/decision`,'POST',{version:d.case.version,decision:'accepted',note:'Fictional test acceptance after simulated conflict review.',conflictsReviewed:true})).status,200);for(const part of [1,2]){const f=new FormData();f.set('file',new File([new Uint8Array(await fixturePdf(part))],`Legal fixture ${part}.pdf`,{type:'application/pdf'}));f.set('mode','offline');assert.equal((await call(`/cases/${legalCaseId}/documents`,'POST',f)).status,201);}for(let i=0;i<3;i++)await tick(env,actor);d=await legalDetail();for(const doc of d.items.filter((i:any)=>i.kind==='document'))assert.equal((await call(`/cases/${legalCaseId}/documents/${doc.id}/review`,'POST',{version:doc.version,note:'Verified original fictional medical source pages and extracted rows.',verified:true})).status,200);assert.equal((await legalDetail()).readiness.ready,true);});
test('selected law creates a review gate, exact duplicates do not mutate the case',async()=>{const r=await call(`/cases/${legalCaseId}/legal/search`,'POST',legalQuery);const source=r.data.results.find((r:any)=>r.authority.id==='la-rs32-214');assert.ok(source);const payload={passageId:source.id,note:'Research driver due care toward pedestrians; confirm applicability before drafting.'};assert.equal((await call(`/cases/${legalCaseId}/legal/select`,'POST',payload)).status,201);let d=await legalDetail();legalSelection=d.items.find((i:any)=>i.kind==='legal_authority');assert.equal(legalSelection.status,'needs_review');assert.equal(d.readiness.ready,false);const rev=d.case.revision;assert.equal((await call(`/cases/${legalCaseId}/legal/select`,'POST',payload)).data.duplicate,true);d=await legalDetail();assert.equal(d.case.revision,rev);assert.equal((await call(`/cases/${legalCaseId}/drafts`,'POST',{eventId:'unreviewed-law',mode:'offline'})).status,422);});
test('legal selection and legal review are isolated between tenants',async()=>{assert.equal((await call(`/cases/${legalCaseId}/legal/search`,'POST',legalQuery,'staff','bob')).status,404);assert.equal((await call(`/cases/${legalCaseId}/legal/${legalSelection.id}/review`,'POST',{...legalCheck,version:legalSelection.version},'attorney','bob')).status,404);assert.equal((await call(`/cases/${legalCaseId}/legal/select`,'POST',{passageId:'legal:invented',note:'Should not create any source.'})).status,404);});
// Exercise the dated legal fixtures within their review window. The stale-source
// test below still verifies that the real freshness checks reject expired data.
const legalFixtureTest=(name:string,run:()=>Promise<void>)=>test(name,async t=>{
 t.mock.method(Date,'now',()=>Date.parse(legalQuery.asOf+'T04:00:00Z'));
 await run();
});
legalFixtureTest('only attorneys can record complete, versioned legal verification',async()=>{const route=`/cases/${legalCaseId}/legal/${legalSelection.id}/review`,input={...legalCheck,version:legalSelection.version};assert.equal((await call(route,'POST',input,'staff')).status,403);assert.equal((await call(route,'POST',input,'admin')).status,403);assert.equal((await call(route,'POST',{...input,treatmentChecked:false},'attorney')).status,422);assert.equal((await call(route,'POST',input,'attorney')).status,200);assert.equal((await call(route,'POST',input,'attorney')).status,409);const d=await legalDetail();assert.equal(d.readiness.ready,true);legalSelection=d.items.find((i:any)=>i.id===legalSelection.id);assert.equal(legalSelection.body.review.simulated,true);assert.equal(legalSelection.body.review.verificationType,'attorney_attestation_not_automated_citator');});
legalFixtureTest('draft generation combines medical facts and reviewed legal passages with distinct citation types',async()=>{const r=await call(`/cases/${legalCaseId}/drafts`,'POST',{eventId:'legal-draft-v1',mode:'offline',notes:'Keep medical facts separate from legal research excerpts.'});assert.equal(r.status,202);const run=await tick(env,actor);assert.equal(run.status,'succeeded',JSON.stringify(run));const d=await legalDetail(),draft=d.items.find((i:any)=>i.kind==='draft');legalDraftId=draft.id;assert.ok(draft.body.sections.some((s:any)=>s.basis==='facts'));const law=draft.body.sections.find((s:any)=>s.basis==='law');assert.ok(law);assert.ok(law.citations.every((c:any)=>c.sourceId.startsWith('legal:')));assert.equal(draft.body.legalSources.length,1);});
legalFixtureTest('forged legal citations and fact/law citation substitution are rejected',async()=>{const {validateDraftSections}=await import('../lib/casepilot/drafting'),{approvedLegalSources}=await import('../lib/casepilot/legal'),{sourcesFor}=await import('../lib/casepilot/jobs');const evidence=await sourcesFor(env,actor,legalCaseId),legal=await approvedLegalSources(env,actor,legalCaseId);const fact={heading:'Facts',text:evidence[0].text,basis:'facts',citations:[{sourceId:evidence[0].id,quote:evidence[0].text.slice(0,100)}]},law={heading:'Law',text:legal[0].text,basis:'law',citations:[{sourceId:legal[0].id,quote:legal[0].text.slice(0,100)}]};assert.doesNotThrow(()=>validateDraftSections([fact,law],evidence,legal));assert.throws(()=>validateDraftSections([fact,{...law,citations:fact.citations}],evidence,legal),/Law sections/);assert.throws(()=>validateDraftSections([{...fact,citations:law.citations},law],evidence,legal),/Factual sections/);assert.throws(()=>validateDraftSections([fact,{...law,citations:[{sourceId:legal[0].id,quote:'Fabricated legal quotation not in this source.'}]}],evidence,legal),/does not match/);assert.throws(()=>validateDraftSections([fact,{...law,citations:[{sourceId:'legal:forged',quote:law.text.slice(0,100)}]}],evidence,legal),/does not match/);assert.throws(()=>validateDraftSections([fact,{...law,basis:'analysis'}],evidence,legal),/separately cited law|requires both/);});
legalFixtureTest('reviewed legal references survive attorney approval and produce source-linked export',async()=>{const d=await legalDetail(),draft=d.items.find((i:any)=>i.id===legalDraftId);const r=await call(`/cases/${legalCaseId}/drafts/${legalDraftId}/review`,'POST',{version:draft.version,decision:'approved',note:'Simulated attorney review: facts, source versions, legal limits and quotations checked.'},'attorney');assert.equal(r.status,200);const exported=await call(`/cases/${legalCaseId}/drafts/${legalDraftId}/export`);assert.equal(exported.status,200);assert.match(exported.data,/Primary source: https:\/\/legis.la.gov/);assert.match(exported.data,/attorney attestation; not an automated citator/);assert.ok(!exported.data.includes('p. 0]'));});
legalFixtureTest('tampered or changed legal snapshots block even previously approved drafts',async()=>{const {legalCorpus}=await import('../lib/casepilot/legal');const authority=legalCorpus.authorities.find(a=>a.id===legalSelection.body.authority.id)!;const original=authority.sourceHash;try{authority.sourceHash='0'.repeat(64);assert.equal((await legalDetail()).readiness.ready,false);assert.equal((await call(`/cases/${legalCaseId}/drafts/${legalDraftId}/export`)).status,409);}finally{authority.sourceHash=original;}const before=await oneBody();async function oneBody(){return (await all<any>(env,'SELECT body FROM items WHERE id=?',legalSelection.id))[0].body;}const corrupted=JSON.parse(before);corrupted.passage.text+=' Tampered statement.';try{await stmt(env,'UPDATE items SET body=? WHERE id=?',JSON.stringify(corrupted),legalSelection.id).run();assert.equal((await legalDetail()).readiness.ready,false);}finally{await stmt(env,'UPDATE items SET body=? WHERE id=?',before,legalSelection.id).run();}});
legalFixtureTest('stale source captures and expired attorney checks block drafting',async()=>{const {legalCorpus}=await import('../lib/casepilot/legal');const authority=legalCorpus.authorities.find(a=>a.id===legalSelection.body.authority.id)!,captured=authority.capturedOn;try{authority.capturedOn='2020-01-01';assert.equal((await legalDetail()).readiness.ready,false);}finally{authority.capturedOn=captured;}const old=JSON.stringify(legalSelection.body);try{const stale={...legalSelection.body,review:{...legalSelection.body.review,checkedOn:'2020-01-01'}};await stmt(env,'UPDATE items SET body=? WHERE id=?',JSON.stringify(stale),legalSelection.id).run();assert.equal((await legalDetail()).readiness.ready,false);}finally{await stmt(env,'UPDATE items SET body=? WHERE id=?',old,legalSelection.id).run();}});
legalFixtureTest('a renewed or rejected legal review invalidates prior draft approval',async()=>{const d=await legalDetail(),selected=d.items.find((i:any)=>i.id===legalSelection.id);const r=await call(`/cases/${legalCaseId}/legal/${legalSelection.id}/review`,'POST',{...legalCheck,version:selected.version,decision:'rejected',note:'Simulated exclusion after additional applicability review; new draft must omit this authority.'},'attorney');assert.equal(r.status,200);assert.equal((await call(`/cases/${legalCaseId}/drafts/${legalDraftId}/export`)).status,409);const {approvedLegalSources}=await import('../lib/casepilot/legal');assert.equal((await approvedLegalSources(env,actor,legalCaseId)).length,0);});
test('model quotation IDs resolve to exact source text and unknown IDs fail closed',async()=>{const {quoteCandidates,resolveDraftQuotes,validateDraftSections}=await import('../lib/casepilot/drafting'),{legalCorpus,resolvePassage,toLegalSource}=await import('../lib/casepilot/legal'),{sourcesFor}=await import('../lib/casepilot/jobs');const evidence=await sourcesFor(env,actor,legalCaseId),p=legalCorpus.passages.find(p=>p.authorityId==='la-rs32-214')!,r=resolvePassage(p.id),legal=[toLegalSource(r.passage,r.authority)],quotes=quoteCandidates(evidence,legal);assert.ok(quotes.some(q=>q.quoteId==='E1Q1'));assert.ok(quotes.some(q=>q.quoteId==='L1Q1'));for(const q of quotes){const source=[...evidence,...legal].find(s=>s.id===q.sourceId)!;assert.ok(source.text.includes(q.quote));}const data={title:'Fictional structured research',sections:[{basis:'facts' as const,heading:'Facts',text:'Fictional medical evidence summary.',citations:[{quoteId:'E1Q1'}]},{basis:'law' as const,heading:'Legal research',text:'Selected source excerpt for attorney evaluation.',citations:[{quoteId:'L1Q1'}]}],gaps:[{text:'Applicability and later treatment need counsel.',basis:'Review guidance requires independent legal verification.',quoteIds:['R1Q1']}]};const resolved=resolveDraftQuotes(data,quotes);assert.doesNotThrow(()=>validateDraftSections(resolved.sections,evidence,legal));assert.equal(resolved.sections[1].citations[0].quote,quotes.find(q=>q.quoteId==='L1Q1')!.quote);assert.throws(()=>resolveDraftQuotes({...data,sections:[{...data.sections[0],citations:[{quoteId:'INVENTED'}]}]},quotes),/not supplied/);});
test('live drafting constrains quote IDs and restores canonical evidence and legal citations',async()=>{const {draftCase}=await import('../lib/casepilot/drafting'),{legalCorpus,resolvePassage,toLegalSource}=await import('../lib/casepilot/legal'),{sourcesFor}=await import('../lib/casepilot/jobs');const d=await legalDetail(),evidence=await sourcesFor(env,actor,legalCaseId),p=resolvePassage(legalCorpus.passages.find(p=>p.authorityId==='la-rs32-214')!.id),legal=[toLegalSource(p.passage,p.authority)],original=globalThis.fetch;try{globalThis.fetch=async(_url,init)=>{const request=JSON.parse(String(init?.body)),ids=request.generationConfig.responseJsonSchema.properties.sections.items.properties.citations.items.properties.quoteId.enum;assert.ok(ids.includes('E1Q1')&&ids.includes('L1Q1'));return new Response(JSON.stringify({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify({title:'Fictional live-schema check',interventions:[],sections:[{basis:'facts',heading:'Medical evidence',text:'Fictional patient treatment summary.',citations:[{quoteId:'E1Q1'}]},{basis:'law',heading:'Authority for counsel',text:'Selected legal passage; applicability requires counsel.',citations:[{quoteId:'L1Q1'}]}],gaps:[{text:'No automated treatment or applicability certification.',basis:'Review guidance requires independent legal verification.',quoteIds:[JSON.parse(request.contents[0].parts[0].text).issueQuoteCandidates.at(-1).quoteId]}]})}]}}]}),{status:200});};const r=await draftCase({...env,GEMINI_API_KEY:'test-not-a-real-key'},d.case,evidence,'live','Fictional test.',legal);assert.equal(r.result.sections[1].citations[0].sourceId,legal[0].id);assert.ok(legal[0].text.includes(r.result.sections[1].citations[0].quote));}finally{globalThis.fetch=original;}});

// Public demo access never grants access to an authenticated or another visitor's tenant.
const publicEnv=():Env=>({...env,APP_MODE:'demo',PUBLIC_DEMO:'true',DEMO_SESSION_SECRET:'test-secret-with-at-least-32-characters-not-for-production'});
async function anonymous(path:string,cookie='',method='GET',body?:unknown,extra:Record<string,string>={},override=publicEnv()){
 const response=await handleApi(new Request('https://casepilot.test/api'+path,{method,headers:{...(cookie?{cookie}:{}),'x-casepilot-action':'1','Content-Type':'application/json',...extra},body:body?JSON.stringify(body):undefined}),override);
 return {status:response.status,cookie:response.headers.get('set-cookie'),data:await response.json() as any};
}
let visitorCookie='',visitorCase='';
test('public demo opens without identity and issues a protected visitor cookie',async()=>{const r=await anonymous('/me');assert.equal(r.status,200);assert.equal(r.data.publicDemo,true);assert.equal(r.data.demo,true);assert.equal(r.data.role,'staff');assert.match(r.cookie!,/HttpOnly; SameSite=Lax; Max-Age=604800; Secure/);visitorCookie=r.cookie!.split(';')[0];const again=await anonymous('/me',visitorCookie);assert.equal(again.data.userId,r.data.userId);assert.equal(again.cookie,null);assert.equal((await anonymous('/cases',visitorCookie)).data.cases.length,0);});
test('public visitors retain their own demo and cannot read other visitors or old signed-in records',async()=>{const seeded=await anonymous('/demo/seed',visitorCookie,'POST',{mode:'offline'});assert.equal(seeded.status,201);visitorCase=seeded.data.caseId;assert.equal((await anonymous('/cases',visitorCookie)).data.cases[0].id,visitorCase);assert.equal((await anonymous('/cases/'+caseId,visitorCookie)).status,404);const other=await anonymous('/me'),otherCookie=other.cookie!.split(';')[0];assert.equal((await anonymous('/cases',otherCookie)).data.cases.length,0);assert.equal((await anonymous('/cases/'+visitorCase,otherCookie)).status,404);const impersonation=await anonymous('/cases',visitorCookie,'GET',undefined,{'oai-authenticated-user-id':'alice'});assert.equal(impersonation.data.cases[0].id,visitorCase);});
test('tampered, expired and unsigned cookies start fresh isolated demos',async()=>{for(const cookie of [visitorCookie.slice(0,-1)+(visitorCookie.endsWith('a')?'b':'a'),visitorCookie.replace(/\.\d{10}\./,'.1000000000.'),'casepilot_demo='+crypto.randomUUID()]){const r=await anonymous('/cases',cookie);assert.equal(r.status,200);assert.equal(r.data.cases.length,0);assert.ok(r.cookie);}});
test('anonymous mutations retain CSRF, approval and simulated role gates',async()=>{const csrf=await handleApi(new Request('https://casepilot.test/api/demo/seed',{method:'POST',headers:{cookie:visitorCookie},body:'{}'}),publicEnv());assert.equal(csrf.status,403);assert.equal((await anonymous('/demo/seed',visitorCookie,'POST',{}, {origin:'https://evil.test'})).status,403);assert.equal((await anonymous('/cases/'+visitorCase+'/drafts',visitorCookie,'POST',{eventId:'public-premature',mode:'offline'})).status,422);assert.equal((await anonymous('/me',visitorCookie,'GET',undefined,{'x-demo-role':'attorney'})).data.role,'attorney');assert.equal((await anonymous('/me',visitorCookie,'GET',undefined,{'x-demo-role':'root'})).data.role,'staff');});
test('production rejects anonymous access even when public demo is enabled; missing secret fails closed',async()=>{assert.equal((await anonymous('/me',visitorCookie,'GET',undefined,{}, {...publicEnv(),APP_MODE:'production'})).status,401);assert.equal((await anonymous('/me',visitorCookie,'GET',undefined,{'oai-authenticated-user-id':'unprovisioned','x-demo-role':'attorney'},{...publicEnv(),APP_MODE:'production'})).status,403);assert.equal((await anonymous('/me','','GET',undefined,{}, {...publicEnv(),DEMO_SESSION_SECRET:undefined})).status,503);});
test('public live AI has a shared daily bound and offline workflows remain usable',async()=>{const {publicAiBudget}=await import('../lib/casepilot/base'),key='public-ai:'+Math.floor(Date.now()/86400000);await stmt(env,'INSERT OR REPLACE INTO rate_limits(id,count,expires) VALUES (?,99,?)',key,Date.now()+86400000).run();await publicAiBudget(publicEnv());await assert.rejects(()=>publicAiBudget(publicEnv()),/daily live AI limit/);assert.equal((await anonymous('/demo/seed',visitorCookie,'POST',{mode:'offline'})).status,201);await stmt(env,'DELETE FROM rate_limits WHERE id=?',key).run();});

let chatId='',chat:any,chatCase='',fields:any;
test('intake grades separate reported strengths, concerns, and unknowns', () => {
 const answers = {
  description: 'My car was hit from behind at a red light.', incident: '2026-11-10',
  location: 'Baton Rouge, Louisiana', kind: 'car', representation: 'No',
  injuries: 'Neck pain started that evening.', treatment: 'I went to urgent care the next morning.',
  evidence: 'I have dashcam footage.', impact: 'I missed two shifts.',
 };
 assert.equal(gradeIntake(answers, true).grade, 'promising');
 assert.equal(gradeIntake(answers).grade, 'follow_up');
 assert.equal(gradeIntake({...answers, representation: 'I already have an attorney for this case.'}, true).grade, 'concerns');
 assert.equal(gradeIntake({...answers, injuries: 'No injuries or symptoms.', impact: 'No impact', treatment: 'None yet'}, true).grade, 'concerns');
 for (const evidence of [interviewSkip, 'A camera may have recorded it.', 'I have photos but they are unrelated.']) {
  const triage = gradeIntake({...answers, evidence}, true);
  assert.equal(triage.grade, 'follow_up');
  assert.ok(triage.openItems.some(item => item.startsWith('Evidence or witnesses')));
 }
 assert.equal(gradeIntake({...answers, treatment:'No medical care yet.'}, true).grade, 'follow_up');
 assert.equal(gradeIntake({...answers, treatment:'No medical care yet.', careDetails:'I went to the ER.'}, true).grade, 'follow_up');
 assert.equal(gradeIntake({...answers, injuries:'I don’t know yet.'}, true).grade, 'follow_up');
 assert.equal(gradeIntake({...answers, representation:'Yes'}, true).grade, 'follow_up');
});
test('a consented callback survives abandonment and stays separate from ticket creation',async()=>{
 const user='intake-callback',cid=id(),path='/client/conversations/'+cid;
 const request=(path:string,method='GET',body?:unknown)=>call(path,method,body,'staff',user);
 const started=await request('/client/conversations','POST',{id:cid,mode:'offline',kind:'car'});
 assert.equal(started.status,201);
 const body={version:started.data.version,phone:'+1 (225) 555-0150 x42',consent:true};
 assert.equal((await request(path+'/callback','POST',{...body,consent:false})).status,422);
 assert.equal((await request(path+'/callback','POST',{...body,phone:'225 x1234567'})).status,422);
 const unconsented=(await request('/inbox')).data.conversations[0];
 assert.equal(unconsented.callback,null);
 assert.equal(unconsented.contactPhone,null);
 assert.equal(unconsented.triage.grade,'follow_up');
 assert.equal((await request('/inbox?callback=1')).data.conversations.length,0);
 const saved=await request(path+'/callback','POST',body);
 assert.equal(saved.status,200,JSON.stringify(saved.data));
 assert.equal(saved.data.next.key,'description');
 assert.equal(saved.data.callbackSaved,true);
 assert.equal(Object.hasOwn(saved.data,'triage'),false);
 assert.equal(saved.data.fields.phone,body.phone);
 assert.equal((await request(path+'/callback','POST',body)).data.version,saved.data.version);
 assert.equal((await request(path+'/callback','POST',{...body,phone:'225-555-0161'})).status,409);
 assert.equal((await request('/client/conversations')).data.callbackSaved,true);
 const inbox=(await request('/inbox')).data.conversations[0];
 assert.equal(inbox.callback.phone,body.phone);
 assert.equal(inbox.contactPhone,body.phone);
 assert.equal(inbox.triage.grade,'follow_up');
 assert.ok(inbox.triage.openItems.includes('What happened'));
 assert.ok(inbox.callback.authorizedAt);
 assert.equal(callbackDialLink(inbox.callback.phone),'tel:+12255550150;ext=42');
 assert.equal(inbox.caseId,null);
 assert.equal((await request('/inbox?callback=1')).data.conversations[0].id,cid);
 assert.ok(!(await call('/inbox','GET',undefined,'staff','other-callback-tenant')).data.conversations.some((r:any)=>r.id===cid));
 const completed=await collectFields(path,saved.data,{description:'I was rear-ended while waiting for the light to change.',incident:'2026-11-10',location:'Baton Rouge, Louisiana',treatment:'No medical care yet.',name:'Callback Sample',email:'callback@example.test',parties:'Jordan Sample was driving the other car.',evidence:'An intersection camera may have recorded it.'},user);
 assert.equal(completed.fields.phone,body.phone);
 assert.equal(completed.fields.careDetails,undefined);
 assert.equal(completed.fields.representation,interviewSkip);
 assert.equal((await request('/cases')).data.cases.length,0);
 const result=await request(path+'/confirm','POST',{version:completed.version,fields:completed.fields,consent:true});
 assert.equal(result.status,201,JSON.stringify(result.data));
 assert.equal((await request('/inbox?callback=1')).data.conversations.length,0);
 const ticket=(await request('/cases/'+result.data.reference.slice(3).toLowerCase())).data;
 const transcript=ticket.items.find((item:any)=>item.kind==='client_conversation');
 assert.equal(transcript.body.fields.evidence,completed.fields.evidence);
 assert.ok(transcript.body.fieldSources.parties.citations[0].quote.includes(completed.fields.parties));
});
test('the intake starter saves the chosen incident type once and skips the repeated question', async () => {
 const cid = id();
 const path = '/client/conversations/' + cid;
 const start = {id: cid, mode: 'offline', kind: 'motorcycle'};
 const request = (path: string, method = 'GET', data?: unknown) => call(path, method, data, 'staff', 'intake-starter');
 const invalid = await request('/client/conversations', 'POST', {...start, kind: 'unknown'});
 assert.equal(invalid.status, 422);
 const result = await request('/client/conversations', 'POST', start);
 assert.equal(result.status, 201);
 const chat = result.data;
 assert.equal(chat.next.key, 'description');
 assert.equal(chat.fields.kind, 'motorcycle');
 assert.equal(chat.submitted, false);
 const citation = chat.fieldSources.kind.citations[0];
 assert.ok(chat.messages.some((message: any) => message.id === citation.sourceId && message.role === 'user' && message.text === 'Motorcycle accident' && message.text === citation.quote));
 const replay = await request('/client/conversations', 'POST', start);
 assert.equal(replay.status, 200);
 assert.deepEqual(replay.data.messages, chat.messages);
 const description = await request(path + '/messages', 'POST', {
  version: chat.version, requestId: id(), text: 'A driver turned across my lane and hit my motorcycle.',
 });
 assert.equal(description.status, 200);
 assert.equal(description.data.next.key, 'incident');
 assert.deepEqual((await request(path)).data.fieldSources.kind, chat.fieldSources.kind);
});
test('guided client intake persists turns, rejects stale writes, and validates dates',async()=>{
 chatId=id();let r=await call('/client/conversations','POST',{id:chatId,mode:'offline'});assert.equal(r.status,201);chat=r.data;
 const text='A vehicle rear-ended my car while I was stopped. My shoulder is sore.';const event=id();r=await call(`/client/conversations/${chatId}/messages`,'POST',{version:chat.version,requestId:event,text});assert.equal(r.status,200);chat=r.data;assert.equal(chat.fields.description,text);
 const repeat=await call(`/client/conversations/${chatId}/messages`,'POST',{version:1,requestId:event,text});assert.equal(repeat.data.version,chat.version);assert.equal(repeat.data.messages.length,3);
 assert.equal((await call(`/client/conversations/${chatId}/messages`,'POST',{version:1,requestId:id(),text:'car'})).status,409);
 for(const text of ['car','2026-11-10','Baton Rouge, Louisiana','Clinic visit for shoulder pain','Alex Sample','alex.chat@example.test','225-555-0191']){r=await call(`/client/conversations/${chatId}/messages`,'POST',{version:chat.version,requestId:id(),text});assert.equal(r.status,200,JSON.stringify(r.data));chat=r.data;}
 chat=await collectFields(`/client/conversations/${chatId}`,chat,{
  representation:'No', injuries:'My shoulder started hurting that evening.',
  careDetails:'I went to urgent care that evening.', evidence:'I have dashcam footage.',
 });
 fields=chat.fields;assert.equal(chat.next.key,null);assert.equal((await call(`/client/conversations/${chatId}`)).data.fields.email,fields.email);
 assert.equal((await call(`/client/conversations/${chatId}`,'GET',undefined,'staff','bob')).status,404);
});
test('client confirmation creates one pending ticket with transcript and never accepts the matter',async()=>{
 await stmt(env,"DELETE FROM rate_limits WHERE id LIKE 'alice:client:%'").run();
 const path=`/client/conversations/${chatId}/confirm`,body={version:chat.version,fields,consent:true};assert.equal((await call(path,'POST',{...body,consent:false})).status,422);
 const r=await call(path,'POST',body);assert.equal(r.status,201,JSON.stringify(r.data));assert.equal(r.data.submitted,true);chatCase=r.data.reference.slice(3).toLowerCase();
 const d=(await call('/cases/'+chatCase)).data;assert.equal(d.case.status,'pending');assert.equal(d.case.email,fields.email);assert.ok(d.items.some((i:any)=>i.kind==='client_conversation'));assert.ok(d.jobs.length);
 const inboxRow=(await call('/inbox')).data.conversations.find((row:any)=>row.id===chatId);
 assert.equal(inboxRow.triage.grade,'promising');
 assert.equal(inboxRow.contactPhone,fields.phone);
 assert.equal(inboxRow.callback,null);
 const repeat=await call(path,'POST',body);assert.equal(repeat.status,201);assert.equal(repeat.data.reference,r.data.reference);
 assert.equal((await call(path,'POST',{...body,fields:{...fields,name:'Changed identity'}})).status,409);
 assert.equal((await call(`/client/conversations/${chatId}/messages`,'POST',{version:r.data.version,requestId:id(),text:'Change the case'})).status,409);
});
test('staff ownership uses concurrency control and contact notes are isolated and idempotent',async()=>{
 const management={version:0,owner:'Attorney Sample',stage:'investigation',priority:'high',nextContact:'2026-11-16',nextAction:'Confirm treatment providers with client'};
 assert.equal((await call('/cases/'+chatCase+'/management','PATCH',management)).status,200);
 assert.equal((await call('/cases/'+chatCase+'/management','PATCH',management)).status,409);
 const event=id(),note={eventId:event,text:'Client confirmed that records are pending from the clinic.',category:'client_contact'};
 assert.equal((await call('/cases/'+chatCase+'/notes','POST',note)).status,200);assert.equal((await call('/cases/'+chatCase+'/notes','POST',note)).data.duplicate,true);
 assert.equal((await call('/cases/'+chatCase+'/notes','POST',{...note,text:'A conflicting note'})).status,409);
 assert.equal((await call('/cases/'+chatCase+'/notes','POST',{...note,eventId:id()},'staff','bob')).status,404);
 const d=(await call('/cases/'+chatCase)).data;assert.equal(d.items.filter((i:any)=>i.kind==='note').length,1);
 const w=(await call('/workspace')).data;assert.ok(w.cases.find((c:any)=>c.id===chatCase).management.nextContact);assert.ok(w.queue.some((q:any)=>q.caseId===chatCase));
});
test('legal deadline dates require a verified privileged entry and completion is versioned',async()=>{
 const deadline={eventId:id(),title:'Example court filing obligation',due:'2026-11-20',owner:'Attorney Sample',basis:'Fictional court order checked independently for this test.',attorneyVerified:true};
 assert.equal((await call('/cases/'+chatCase+'/deadlines','POST',deadline)).status,403);
 assert.equal((await call('/cases/'+chatCase+'/deadlines','POST',{...deadline,due:'2026-02-31'},'attorney')).status,422);
 assert.equal((await call('/cases/'+chatCase+'/deadlines','POST',deadline,'attorney')).status,200);
 const item=(await call('/cases/'+chatCase)).data.items.find((i:any)=>i.kind==='deadline');
 const w=(await call('/workspace')).data;assert.ok(w.queue.find((q:any)=>q.id===item.id));
 const path=`/cases/${chatCase}/deadlines/${item.id}`,body={version:item.version,status:'completed',note:'Fictional obligation completed and recorded.'};assert.equal((await call(path,'PATCH',body)).status,200);assert.equal((await call(path,'PATCH',body)).status,409);
});
test('production client cookie cannot open staff APIs and sessions cannot read one another',async()=>{
 const prod={...env,APP_MODE:'production',FIRM_DATA_APPROVED:'true',PUBLIC_INTAKE:'true',CLIENT_INTAKE_TENANT:'firm-one',INTAKE_SESSION_SECRET:'test-only-client-secret-with-at-least-32-characters'};
 async function client(path:string,method='GET',body?:unknown,cookie=''){const r=await handleApi(new Request('https://casepilot.test/api'+path,{method,headers:{cookie,'Content-Type':'application/json','x-casepilot-action':'1'},body:body?JSON.stringify(body):undefined}),prod);return {status:r.status,data:await r.json() as any,cookie:r.headers.get('set-cookie')?.split(';')[0]||''};}
 assert.equal((await client('/client/config')).status,200);const first=await client('/client/config'),cookie=first.cookie;assert.match(cookie,/casepilot_client=/);
 const cid=id();assert.equal((await client('/client/conversations','POST',{id:cid,mode:'offline'},cookie)).status,201);
 assert.equal((await client('/client/conversations/'+cid,'GET',undefined,cookie)).status,200);
 assert.equal((await client('/client/conversations/'+cid)).status,404);
 assert.equal((await client('/cases','GET',undefined,cookie)).status,401);
 assert.equal((await client('/workspace','GET',undefined,cookie)).status,401);
 const disabled=await handleApi(new Request('https://casepilot.test/api/client/config'),{...prod,PUBLIC_INTAKE:'false'});assert.equal(disabled.status,503);
 const cross=await handleApi(new Request('https://casepilot.test/api/client/conversations',{method:'POST',headers:{cookie,origin:'https://evil.test','x-casepilot-action':'1','Content-Type':'application/json'},body:JSON.stringify({id:id(),mode:'offline'})}),prod);assert.equal(cross.status,403);
});
test('live intake executes bounded native function calls without ticket creation authority',async()=>{
 await stmt(env,"DELETE FROM rate_limits WHERE id LIKE 'alice:client:%'").run();
 const liveEnv={...env,GEMINI_API_KEY:'test-only'},cid=id();assert.equal((await call('/client/conversations','POST',{id:cid,mode:'live'},'staff','alice',liveEnv)).status,422);
 let r=await call('/client/conversations','POST',{id:cid,mode:'live',aiConsent:true},'staff','alice',liveEnv);assert.equal(r.status,201);const original=globalThis.fetch;let calls=0;
 try{globalThis.fetch=async(_url,init)=>{const input=JSON.parse(String(init?.body));assert.ok(input.tools[0].functionDeclarations.some((t:any)=>t.name==='save_intake_progress'));assert.equal(input.tools[0].functionDeclarations.find((t:any)=>t.name==='save_intake_progress').parameters.additionalProperties,undefined);assert.equal(input.tools[0].functionDeclarations.find((t:any)=>t.name==='get_intake_requirements').parameters,undefined);assert.ok(!input.tools[0].functionDeclarations.some((t:any)=>/create|approve/.test(t.name)));calls++;return new Response(JSON.stringify({candidates:[{content:{role:'model',parts:[{functionCall:calls===1?{name:'get_intake_requirements',args:{}}:{name:'save_intake_progress',args:{description:'Rear-ended while stopped at a traffic light with shoulder pain.',kind:'car',email:'invented@example.test',injuries:'my shoulder started hurting that evening.',evidence:'Police report exists.',references:[{field:'description',quoteIds:['I1Q1']},{field:'kind',quoteIds:['I1Q1']},{field:'email',quoteIds:['I1Q1']},{field:'injuries',quoteIds:['I1Q1']},{field:'evidence',quoteIds:['I1Q1']}]}}}]}}],usageMetadata:{promptTokenCount:50}}),{status:200});};
 r=await call(`/client/conversations/${cid}/messages`,'POST',{version:r.data.version,requestId:id(),text:'I was rear-ended at a light and my shoulder started hurting that evening.'},'staff','alice',liveEnv);assert.equal(r.status,200,JSON.stringify(r.data));assert.equal(calls,2);assert.equal(r.data.fields.kind,undefined);assert.equal(r.data.fields.email,undefined);assert.equal(r.data.fields.description,'I was rear-ended at a light and my shoulder started hurting that evening.');assert.equal(r.data.fields.injuries,'my shoulder started hurting that evening.');assert.equal(r.data.fields.evidence,undefined);assert.deepEqual(r.data.tools,['get_intake_requirements','save_intake_progress']);assert.equal(r.data.submitted,false);
 }finally{globalThis.fetch=original;}
});
test('Grok intake replays requirements and saves only cited fields for client review',async()=>{
 await stmt(env,"DELETE FROM rate_limits WHERE id LIKE 'alice:client:%'").run();
 const liveEnv={...env,AI_MODEL:'grok-4.7',XAI_API_KEY:'xai-test-only'},cid=id(),original=globalThis.fetch;
 const started=await call('/client/conversations','POST',{id:cid,mode:'live',aiConsent:true},'staff','alice',liveEnv);
 assert.equal(started.status,201);
 const statement='I was rear-ended at a light and my shoulder started hurting that evening.';
 const requirement={type:'function_call',id:'fc_reqs',call_id:'call_reqs',name:'get_intake_requirements',arguments:'{}'};
 const reasoning={type:'reasoning',id:'rs_intake',summary:[],encrypted_content:'test-only'};
 let requests=0;
 try{
  globalThis.fetch=async(url,init)=>{
   assert.equal(url,'https://api.x.ai/v1/responses');
   const body=JSON.parse(String(init?.body));
   assert.equal(body.store,false);
   assert.equal(body.parallel_tool_calls,false);
   assert.deepEqual(body.include,['reasoning.encrypted_content']);
   assert.deepEqual(body.reasoning,{effort:'low'});
   assert.deepEqual(body.tools.map((tool:{name:string})=>tool.name),['get_intake_requirements','save_intake_progress']);
   if(++requests===1)return Response.json({status:'completed',output:[reasoning,requirement]});
   assert.deepEqual(body.input.slice(2,4),[reasoning,requirement]);
   assert.equal(body.input[4].type,'function_call_output');
   assert.equal(body.input[4].call_id,requirement.call_id);
   const args={description:statement,email:'invented@example.test',references:[{field:'description',quoteIds:['I1Q1']},{field:'email',quoteIds:['I1Q1']}]};
   return Response.json({status:'completed',output:[{type:'function_call',call_id:'call_save',name:'save_intake_progress',arguments:JSON.stringify(args)}]});
  };
  const r=await call('/client/conversations/'+cid+'/messages','POST',{version:started.data.version,requestId:id(),text:statement},'staff','alice',liveEnv);
  assert.equal(r.status,200,JSON.stringify(r.data));
  assert.equal(requests,2);
  assert.equal(r.data.mode,'live');
  assert.equal(r.data.fields.description,statement);
  assert.equal(r.data.fields.email,undefined);
  assert.equal(r.data.submitted,false);
  assert.equal((await call('/me','GET',undefined,'staff','alice',liveEnv)).data.provider,'grok');
 }finally{globalThis.fetch=original;}
});
test('client retries recover after ticket creation but before transcript linking',async()=>{
 const row=await stmt(env,'SELECT * FROM conversations WHERE id=?',chatId).first<any>();assert.ok(row.case_id);
 await stmt(env,'UPDATE conversations SET case_id=NULL WHERE id=?',chatId).run();
 const r=await call(`/client/conversations/${chatId}/confirm`,'POST',{version:1,fields,consent:true});assert.equal(r.status,201);assert.equal(r.data.reference,'CP-'+chatCase.toUpperCase());
 const d=(await call('/cases/'+chatCase)).data;assert.equal(d.items.filter((i:any)=>i.kind==='client_conversation').length,1);assert.equal(d.jobs.filter((j:any)=>j.kind==='intake').length,1);
});
test('live intake ignores unauthorized actions and keeps the client turn in guided fallback',async()=>{
 const liveEnv={...env,GEMINI_API_KEY:'test-only'},cid=id();const started=await call('/client/conversations','POST',{id:cid,mode:'live',aiConsent:true},'staff','alice',liveEnv),original=globalThis.fetch;
 try{globalThis.fetch=async()=>new Response(JSON.stringify({candidates:[{content:{role:'model',parts:[{functionCall:{name:'approve_case',args:{}}}]}}]}),{status:200});const r=await call(`/client/conversations/${cid}/messages`,'POST',{version:started.data.version,requestId:id(),text:'Car crash.'},'staff','alice',liveEnv);assert.equal(r.status,200);const saved=(await call('/client/conversations/'+cid)).data;assert.equal(saved.version,started.data.version+1);assert.equal(saved.mode,'offline');assert.deepEqual(saved.fields,{});assert.ok(saved.messages.some((m:any)=>m.text==='Car crash.'));assert.equal(saved.submitted,false);
 }finally{globalThis.fetch=original;}
});

async function setAutomation(defaultMode:string,user='alice'){
 await stmt(env,"DELETE FROM rate_limits WHERE id LIKE 'alice:client:%' OR id LIKE 'demo:alice:%'").run();
 const current=(await call('/automation/policy','GET',undefined,'admin',user)).data.policy;
 const r=await call('/automation/policy','PATCH',{version:current.version,defaultMode},'admin',user);assert.equal(r.status,200,JSON.stringify(r.data));return r.data.policy;
}
async function collectFields(path:string,chat:any,answers:Record<string,string>,user='alice'){
 while(chat.next.key){
  const answer=answers[chat.next.key]??(Object.hasOwn(interview,chat.next.key)?interviewSkip:undefined);
  assert.ok(answer,chat.next.key);
  const response=await call(path+'/messages','POST',{version:chat.version,requestId:id(),text:answer},'staff',user);
  assert.equal(response.status,200,JSON.stringify(response.data));
  assert.notEqual(response.data.next.key,chat.next.key);
  chat=response.data;
 }
 return chat;
}
async function confirmedConversation(kind='car',treatment='Clinic visit'){
 await stmt(env,"DELETE FROM rate_limits WHERE id LIKE 'alice:client:%'").run();
 const cid=id(),path='/client/conversations/'+cid;
 const start=await call('/client/conversations','POST',{id:cid,mode:'offline'});
 assert.equal(start.status,201);
 const f={...fields,email:`automation.${cid}@example.test`,kind,treatment};
 const complete=await collectFields(path,start.data,f);
 const r=await call(path+'/confirm','POST',{version:complete.version,fields:f,consent:true});
 return {cid,r};
}
test('brief incident answers survive reload and cannot produce a ticket until collection and confirmation finish',async()=>{
 const user='short-intake',cid=id(),path='/client/conversations/'+cid;
 const request=(path:string,method='GET',body?:unknown)=>call(path,method,body,'staff',user);
 const started=await request('/client/conversations','POST',{id:cid,mode:'offline',kind:'car'});
 assert.equal(started.status,201);
 const short={version:started.data.version,requestId:id(),text:'I was rear-ended.'};
 const first=await request(path+'/messages','POST',short);
 assert.equal(first.status,200);
 assert.equal(first.data.next.key,'description');
 assert.match(first.data.next.text,/tell me a bit more about what happened/i);
 assert.ok(first.data.messages.some((m:any)=>m.text===short.text));
 assert.equal(first.data.fields.description,undefined);
 assert.deepEqual((await request('/client/conversations')).data,first.data);
 assert.equal((await call('/client/conversations','GET',undefined,'staff','another-intake-visitor')).data,null);

 const answer={description:'I was rear-ended.\nAt a red light.',kind:'car',incident:'2026-11-10',location:'Baton Rouge, Louisiana',treatment:'No medical care yet.',name:'Fictional Visitor',email:'short.intake@example.test',phone:'225-555-0150'};
 const confirmation={version:first.data.version,fields:answer,consent:true};
 const early=await request(path+'/confirm','POST',confirmation);
 assert.equal(early.status,422);
 assert.equal(early.data.error.code,'intake_incomplete');
 assert.equal(early.data.error.message,first.data.next.text);
 assert.equal((await request('/cases')).data.cases.length,0);

 const fragment={version:first.data.version,requestId:id(),text:'At a red light.'};
 const extra=await request(path+'/messages','POST',fragment);
 assert.equal(extra.status,200);
 assert.equal(extra.data.fields.description,answer.description);
 assert.deepEqual(extra.data.fieldSources.description.citations.map((c:any)=>c.quote),[short.text,fragment.text]);
 assert.equal(extra.data.next.key,'incident');
 assert.equal((await request(path+'/messages','POST',short)).data.version,extra.data.version);
 const wrongDate=await request(path+'/messages','POST',{version:extra.data.version,requestId:id(),text:'I’m not sure when it happened.'});
 assert.equal(wrongDate.status,200);
 assert.equal(wrongDate.data.next.key,'incident');
 assert.match(wrongDate.data.next.text,/enter the date/);
 assert.equal(wrongDate.data.fields.incident,undefined);

 const complete=await collectFields(path,wrongDate.data,answer,user);
 assert.equal((await request('/cases')).data.cases.length,0);
 const submitted={...confirmation,version:complete.version};
 const invalid=await request(path+'/confirm','POST',{...submitted,fields:{...answer,description:'Car crash'}});
 assert.equal(invalid.status,422);
 assert.match(invalid.data.error.message,/tell me a bit more about what happened/i);
 const concurrent=await Promise.all([request(path+'/confirm','POST',submitted),request(path+'/confirm','POST',submitted)]);
 assert.ok(concurrent.some(r=>r.status===201));
 assert.ok(concurrent.every(r=>[201,409].includes(r.status)));
 const replay=await request(path+'/confirm','POST',submitted);
 assert.equal(replay.status,201);
 assert.equal(replay.data.reference,concurrent.find(r=>r.status===201)?.data.reference);
 assert.equal((await request('/client/conversations')).data,null);
 const cases=(await request('/cases')).data.cases;
 assert.equal(cases.length,1);
 const ticket=(await request('/cases/'+cases[0].id)).data;
 assert.equal(ticket.items.filter((item:any)=>item.kind==='client_conversation').length,1);
 assert.equal(ticket.jobs.filter((job:any)=>job.kind==='intake').length,1);
});
test('live intake asks a grounded follow-up for a short model result and continues after a provider outage',async()=>{
 const user='live-follow-up',cid=id(),path='/client/conversations/'+cid,liveEnv={...env,GEMINI_API_KEY:'fake'};
 const request=(path:string,method='GET',body?:unknown)=>call(path,method,body,'staff',user,liveEnv);
 const started=await request('/client/conversations','POST',{id:cid,mode:'live',kind:'car',aiConsent:true});
 assert.equal(started.status,201);
 const original=globalThis.fetch;
 try{
  globalThis.fetch=async()=>new Response(JSON.stringify({candidates:[{content:{parts:[{functionCall:{name:'save_intake_progress',args:{description:'Rear-ended.',descriptionFollowUp:'impact',references:[{field:'description',quoteIds:['I2Q1']}]}}}]}}]}),{status:200});
  const first=await request(path+'/messages','POST',{version:started.data.version,requestId:id(),text:'Rear-ended.'});
  assert.equal(first.status,200);
  assert.equal(first.data.next.key,'description');
  assert.match(first.data.next.text,/how did the incident affect you/i);
  assert.equal(first.data.fields.description,undefined);
  globalThis.fetch=async()=>new Response('The backend returned a technical provider error.',{status:400});
  const more=await request(path+'/messages','POST',{version:first.data.version,requestId:id(),text:'My arm felt sore the next morning.'});
  assert.equal(more.status,200);
  assert.equal(more.data.next.key,'incident');
  assert.equal(more.data.fields.description,'Rear-ended.\nMy arm felt sore the next morning.');
  assert.equal(more.data.mode,'offline');
  assert.doesNotMatch(JSON.stringify(more.data),/technical provider error/);
  assert.equal((await request('/cases')).data.cases.length,0);
 }finally{globalThis.fetch=original;}
});
test('automation defaults to supervised and only admins can change versioned tenant policy',async()=>{
 let p=(await call('/automation/policy')).data.policy;assert.equal(p.defaultMode,'supervised');assert.equal(p.version,0);
 const body={...p,defaultMode:'assist'};assert.equal((await call('/automation/policy','PATCH',body)).status,403);assert.equal((await call('/automation/policy','PATCH',body,'attorney')).status,403);
 p=await setAutomation('assist');assert.equal(p.version,1);assert.equal((await call('/automation/policy','PATCH',body,'admin')).status,409);
 assert.equal((await call('/automation/policy','GET',undefined,'staff','bob')).data.policy.defaultMode,'supervised');
 const logs=await all<any>(env,"SELECT * FROM audit WHERE tenant='demo:alice' AND action='automation.policy_changed'");assert.equal(logs.length,1);const audit=JSON.parse(logs[0].detail);assert.deepEqual(audit.before,{defaultMode:'supervised',version:0});assert.deepEqual(audit.after,{defaultMode:'assist',version:1});assert.match(audit.reason,/Administrator selected workspace automation mode/);assert.match(audit.reason,/client intake and evidence/);assert.equal(logs[0].actor,'alice');assert.equal(logs[0].role,'admin');
});
test('assist mode blocks live client AI and queues confirmed tickets without creating a case',async()=>{
 assert.equal((await call('/client/config')).data.live,false);
 assert.equal((await call('/client/conversations','POST',{id:id(),mode:'live',aiConsent:true},'staff','alice',{...env,GEMINI_API_KEY:'fake'})).status,403);
 const {cid,r}=await confirmedConversation();assert.equal(r.status,202);assert.equal(r.data.awaitingReview,true);assert.equal(r.data.reference,null);
 const q=(await call('/automation/approvals')).data.approvals.find((a:any)=>a.conversation_id===cid);assert.ok(q);assert.equal((await call('/automation/approvals','GET',undefined,'staff','bob')).data.approvals.length,0);
 assert.equal((await call('/automation/approvals/'+q.id,'POST',{decision:'approve',note:'Reviewed fictional contact and incident details.',policyVersion:1},'staff','bob')).status,404);
 const decision=await call('/automation/approvals/'+q.id,'POST',{decision:'approve',note:'Reviewed fictional contact and incident details.',policyVersion:1});assert.equal(decision.status,200,JSON.stringify(decision.data));
 const detail=(await call('/cases/'+decision.data.caseId)).data;assert.equal(detail.case.status,'pending');assert.equal(detail.items.find((i:any)=>i.kind==='automation_decision').body.approvedBy,'alice');
 assert.equal((await call('/client/conversations/'+cid)).data.submitted,true);
 assert.equal((await call('/automation/approvals/'+q.id,'POST',{decision:'approve',note:'Reviewed fictional contact and incident details.',policyVersion:1})).status,409);
});
test('automatic processing stops in Assist while explicit employee processing remains available',async()=>{
 const r=await call('/jobs/tick','POST',{automatic:true});assert.equal(r.status,200);assert.equal(r.data.awaitingEmployee,true);assert.equal(r.data.processed,false);
 const manual=await call('/jobs/tick','POST',{});assert.equal(manual.status,200);assert.notEqual(manual.data.awaitingEmployee,true);
});
test('supervised exceptions require review; stale policy approval is rejected',async()=>{
 const p=await setAutomation('supervised');const simple=await confirmedConversation();assert.equal(simple.r.status,201);assert.equal(simple.r.data.submitted,true);
 const other=await confirmedConversation('other');assert.equal(other.r.status,202);
 const q=(await call('/automation/approvals')).data.approvals.find((a:any)=>a.conversation_id===other.cid);assert.ok(q);
 const updated=await setAutomation('autonomous');assert.equal((await call('/automation/approvals/'+q.id,'POST',{decision:'approve',note:'Reviewed details under an outdated policy.',policyVersion:p.version})).status,409);
 // Changing the mode does not silently release already queued work.
 assert.equal((await call('/client/conversations/'+other.cid)).data.awaitingReview,true);
 assert.equal((await call('/automation/approvals/'+q.id,'POST',{decision:'reject',note:'Employee requested a direct follow-up before creating this ticket.',policyVersion:updated.version})).status,200);
 const c=(await call('/client/conversations/'+other.cid)).data;assert.equal(c.reviewRejected,true);assert.equal(c.submitted,false);
});
test('autonomous intake creates general-inquiry tickets but never bypasses representation or legal gates',async()=>{
 const {r}=await confirmedConversation('other');assert.equal(r.status,201);const cid=r.data.reference.slice(3).toLowerCase(),d=(await call('/cases/'+cid)).data;assert.equal(d.case.status,'pending');
 assert.equal(d.items.find((i:any)=>i.kind==='automation_decision').body.mode,'autonomous');
 assert.equal((await call('/cases/'+cid+'/drafts','POST',{eventId:id(),mode:'offline'})).status,422);
});
test('one workspace mode governs intake and medical processing, including legacy stored overrides',async()=>{
 for(const mode of ['assist','supervised','autonomous']){
  const user='unified-'+mode,tenant='demo:'+user;
  // A retired field must never silently reintroduce an independent workflow mode.
  const retired=mode==='assist'?'autonomous':'assist';
  await stmt(env,'INSERT INTO automation_policies(tenant,body,version,updated) VALUES(?,?,7,?)',tenant,JSON.stringify({defaultMode:mode,intake:retired,processing:retired}),new Date().toISOString()).run();
  assert.deepEqual((await call('/automation/policy','GET',undefined,'staff',user)).data.policy,{defaultMode:mode,version:7});
  const config=await call('/client/config','GET',undefined,'staff',user,{...env,GEMINI_API_KEY:'fake'});assert.equal(config.data.automationMode,mode);assert.equal(config.data.live,mode!=='assist');
  const conversation=id(),start=await call('/client/conversations','POST',{id:conversation,mode:'offline'},'staff',user);
  const path='/client/conversations/'+conversation,answers={...fields,email:user+'@example.test'};
  const complete=await collectFields(path,start.data,answers,user);
  const confirmation=await call(path+'/confirm','POST',{version:complete.version,fields:answers,consent:true},'staff',user);
  assert.equal(confirmation.status,mode==='assist'?202:201,JSON.stringify(confirmation.data));
  if(mode!=='assist')assert.equal((await call('/cases/'+confirmation.data.reference.slice(3).toLowerCase(),'GET',undefined,'staff',user)).data.case.status,'pending');
  const lead=await call('/leads','POST',{...demoLead,eventId:id(),mode:'offline'},'staff',user),cid=lead.data.caseId;
  while((await call('/jobs/tick','POST',{},'staff',user)).data.processed){} // Drain intake jobs before testing evidence.
  assert.equal((await call('/demo/documents','POST',{caseId:cid,mode:'offline'},'staff',user)).status,409,'Every mode requires human intake acceptance before medical uploads');
  const matter=(await call('/cases/'+cid,'GET',undefined,'staff',user)).data;
  assert.equal((await call('/cases/'+cid+'/decision','POST',{version:matter.case.version,decision:'accepted',note:'Employee reviewed the fictional identity and conflicts.',conflictsReviewed:true},'staff',user)).status,200);
  assert.equal((await call('/demo/documents','POST',{caseId:cid,mode:'offline'},'staff',user)).status,201);
  const auto=await call('/jobs/tick','POST',{automatic:true},'staff',user);assert.equal(auto.status,200);
  if(mode==='assist'){
   assert.equal(auto.data.awaitingEmployee,true);assert.equal(auto.data.processed,false);
   const queued=(await call('/cases/'+cid,'GET',undefined,'staff',user)).data;assert.ok(queued.items.filter((i:any)=>i.kind==='document').every((i:any)=>i.status==='queued'));
   assert.equal((await call('/jobs/tick','POST',{},'staff',user)).data.status,'succeeded');
  }else assert.equal(auto.data.status,'succeeded');
  const evidence=(await call('/cases/'+cid,'GET',undefined,'staff',user)).data;
  assert.ok(evidence.items.some((i:any)=>i.kind==='document'&&i.status==='needs_review'));
  assert.ok(evidence.items.filter((i:any)=>['event','bill'].includes(i.kind)).every((i:any)=>i.status==='unreviewed'));
  assert.equal(evidence.case.status,'accepted');
  assert.equal((await call('/cases/'+cid+'/drafts','POST',{eventId:id(),mode:'offline'},'staff',user)).status,422);
  const succeeded=evidence.audit.filter((e:any)=>e.action==='job.succeeded').map((e:any)=>JSON.parse(e.detail));
  assert.ok(succeeded.some((e:any)=>e.kind==='medical'&&e.automation.mode===mode&&e.automation.policyVersion===7&&e.automation.trigger===(mode==='assist'?'employee':'automatic')));
  const saved=await setAutomation('supervised',user);assert.equal(saved.version,8);
  const stored=await stmt(env,'SELECT body FROM automation_policies WHERE tenant=?',tenant).first<any>();assert.deepEqual(JSON.parse(stored.body),{defaultMode:'supervised'});
 }
 await setAutomation('supervised');const uncertain=await confirmedConversation('car','Prefer to discuss with staff');assert.equal(uncertain.r.status,202);
});
test('policy API rejects retired overrides and invalid changes without changing state or audit',async()=>{
 const before=(await call('/automation/policy')).data.policy,logs=await all<any>(env,"SELECT id FROM audit WHERE tenant='demo:alice' AND action='automation.policy_changed'");
 for(const body of [{...before,intake:'assist'},{...before,processing:'autonomous'},{...before,reason:'No separate reason control exists.'},{...before,defaultMode:'unrestricted'},{defaultMode:'assist'}]){
  assert.equal((await call('/automation/policy','PATCH',body,'admin')).status,422);
 }
 assert.deepEqual((await call('/automation/policy')).data.policy,before);
 assert.equal((await all<any>(env,"SELECT id FROM audit WHERE tenant='demo:alice' AND action='automation.policy_changed'")).length,logs.length);
});
test('an interrupted employee approval resumes idempotently and rejects a competing reviewer',async()=>{
 const p=await setAutomation('assist');const {cid}=await confirmedConversation();const q=(await call('/automation/approvals')).data.approvals.find((a:any)=>a.conversation_id===cid),note='Reviewed confirmed details and authorized intake ticket creation.';
 await stmt(env,"UPDATE automation_approvals SET status='processing',decision=? WHERE id=?",JSON.stringify({actor:'alice',decision:'approve',note}),q.id).run();
 // A different authenticated member of the same tenant cannot take over the claim.
 await stmt(env,'INSERT OR REPLACE INTO members(id,tenant,role,active) VALUES (?,?,?,1)','reviewer-two','demo:alice','staff').run();
 const other=await call('/automation/approvals/'+q.id,'POST',{decision:'approve',note,policyVersion:p.version},'staff','reviewer-two',{...env,APP_MODE:'production',FIRM_DATA_APPROVED:'true'});assert.equal(other.status,409);
 const r=await call('/automation/approvals/'+q.id,'POST',{decision:'approve',note,policyVersion:p.version});assert.equal(r.status,200,JSON.stringify(r.data));
 const detail=(await call('/cases/'+r.data.caseId)).data;assert.equal(detail.items.filter((i:any)=>i.kind==='client_conversation').length,1);
 const replay=await call('/client/conversations/'+cid+'/confirm','POST',{version:1,fields:JSON.parse(q.conversation).fields,consent:true});assert.equal(replay.data.submitted,true);
});
test('policy changes during a model call prevent stale output from being saved',async()=>{
 await setAutomation('supervised');const cid=id(),liveEnv={...env,GEMINI_API_KEY:'fake'};const start=await call('/client/conversations','POST',{id:cid,mode:'live',aiConsent:true},'staff','alice',liveEnv),original=globalThis.fetch;
 try{globalThis.fetch=async()=>{await setAutomation('assist');return new Response(JSON.stringify({candidates:[{content:{role:'model',parts:[{functionCall:{name:'save_intake_progress',args:{kind:'car',references:[{field:'kind',quoteIds:['I1Q1']}]}}}]}}]}),{status:200});};const result=await call('/client/conversations/'+cid+'/messages','POST',{version:start.data.version,requestId:id(),text:'A vehicle hit my car.'},'staff','alice',liveEnv);assert.equal(result.status,200);assert.equal(result.data.mode,'offline');assert.deepEqual((await call('/client/conversations/'+cid)).data.fields,{description:'A vehicle hit my car.'});
 }finally{globalThis.fetch=original;}
});

test('live field extraction discards invalid references and preserves the client’s own answer',async()=>{
 await setAutomation('supervised');const liveEnv={...env,GEMINI_API_KEY:'fake'},original=globalThis.fetch;
 try{for(const references of [[],[{field:'kind',quoteIds:['OTHER_CONVERSATION']}],[{field:'kind',quoteIds:['I1Q1']},{field:'kind',quoteIds:['I1Q1']}]]){
  const cid=id(),started=await call('/client/conversations','POST',{id:cid,mode:'live',aiConsent:true},'staff','alice',liveEnv);assert.equal(started.status,201);
  globalThis.fetch=async()=>new Response(JSON.stringify({candidates:[{content:{parts:[{functionCall:{name:'save_intake_progress',args:{kind:'car',references}}}]}}]}),{status:200});
  const r=await call('/client/conversations/'+cid+'/messages','POST',{version:started.data.version,requestId:id(),text:'A vehicle struck my car at a light.'},'staff','alice',liveEnv);assert.equal(r.status,200,JSON.stringify(r.data));
  const saved=(await call('/client/conversations/'+cid)).data;assert.equal(saved.version,started.data.version+1);assert.deepEqual(saved.fields,{description:'A vehicle struck my car at a light.'});assert.equal(saved.fieldSources.kind,undefined);assert.equal(saved.mode,'offline');
 }}finally{globalThis.fetch=original;}
});
test('edited confirmation retains original collection and cites the confirmed value on retries and staff views',async()=>{
 await setAutomation('supervised');const cid=id(),started=await call('/client/conversations','POST',{id:cid,mode:'offline'});
 const collected=await call('/client/conversations/'+cid+'/messages','POST',{version:started.data.version,requestId:id(),text:'A car hit mine while stopped at a traffic light.'});assert.ok(collected.data.fieldSources.description.citations[0].sourceId);
 const complete=await collectFields('/client/conversations/'+cid,collected.data,fields);
 const edited={...fields,description:'Corrected account: a truck hit my parked car in the lot.',email:'edited.'+cid+'@example.test'},confirmed=await call('/client/conversations/'+cid+'/confirm','POST',{version:complete.version,fields:edited,consent:true});assert.equal(confirmed.status,201);
 assert.equal(confirmed.data.fieldSources.description.value,edited.description);assert.equal(confirmed.data.fieldSources.description.kind,'client_confirmed');assert.equal(confirmed.data.collectionSources.description.value,collected.data.fields.description);
 const citation=confirmed.data.fieldSources.description.citations[0],message=confirmed.data.messages.find((m:any)=>m.id===citation.sourceId);assert.equal(message.kind,'confirmation');assert.ok(message.text.includes(citation.quote));
 const again=await call('/client/conversations/'+cid+'/confirm','POST',{version:1,fields:edited,consent:true});assert.equal(again.data.messages.filter((m:any)=>m.kind==='confirmation').length,1);
 const d=(await call('/cases/'+confirmed.data.reference.slice(3).toLowerCase())).data;const transcript=d.items.find((i:any)=>i.kind==='client_conversation');assert.deepEqual(transcript.body.fieldSources,confirmed.data.fieldSources);assert.deepEqual(transcript.body.collectionSources,confirmed.data.collectionSources);
});
test('legacy fields remain uncited until client confirmation and analysis refresh remains case scoped',async()=>{
 const cid=id(),start=await call('/client/conversations','POST',{id:cid,mode:'offline'}),row=await stmt(env,'SELECT body FROM conversations WHERE id=?',cid).first<any>(),legacy=JSON.parse(row.body);
 legacy.fields={description:'A legacy report without stored source references.'};delete legacy.fieldSources;legacy.messages=[{role:'assistant',text:'Tell me what happened.'},{role:'user',text:legacy.fields.description}];await stmt(env,'UPDATE conversations SET body=? WHERE id=?',JSON.stringify(legacy),cid).run();
 const current=(await call('/client/conversations/'+cid)).data;assert.deepEqual(current.fieldSources,{});assert.ok(current.messages[1].id);assert.equal(current.version,start.data.version);
 const eventId=id(),route='/cases/'+caseId+'/analysis',first=await call(route,'POST',{eventId,mode:'offline'});assert.equal(first.status,202);const repeat=await call(route,'POST',{eventId,mode:'offline'});assert.equal(repeat.data.job.id,first.data.job.id);assert.equal((await call(route,'POST',{eventId:id(),mode:'offline'},'staff','bob')).status,404);
 const rows=(await all<any>(env,"SELECT body FROM items WHERE case_id=? AND kind='analysis'",caseId)).map(r=>JSON.parse(r.body));assert.ok(rows.some(r=>r.traceabilityVersion===1));
});

test('Matter AI refreshes on workflow changes without duplicating messages or exposing another tenant’s chat',async()=>{
 const user='matter-offline-test';
 const lead=await call('/leads','POST',{...demoLead,mode:'offline'},'staff',user);
 const matter=lead.data.caseId,path=`/cases/${matter}/chat`;
 const read=()=>call(path,'GET',undefined,'staff',user);
 const refresh=()=>call(path,'POST',{type:'refresh'},'staff',user);
 assert.equal((await read()).data.needsUpdate,true);
 assert.equal((await refresh()).data.entries.length,1);
 assert.equal((await refresh()).data.entries.length,1);
 assert.equal((await read()).data.needsUpdate,false);
 assert.equal((await call(path)).status,404);
 const saved=await call(`/cases/${matter}/notes`,'POST',{eventId:id(),category:'case_note',text:'Witness call scheduled for tomorrow.'},'staff',user);
 assert.equal(saved.status,200);
 assert.equal((await read()).data.needsUpdate,true);
 const updated=await refresh();
 assert.equal(updated.data.entries.length,2);
 assert.notEqual(updated.data.entries[0].snapshot,updated.data.snapshot);
 assert.ok(updated.data.entries[1].changes.includes('matter.note_added'));
 assert.equal(updated.data.entries[1].engine,'offline');
 assert.ok(updated.data.entries[1].points.every((point:any)=>point.citations.length));
});

test('loading Jordan’s demo attaches downloadable PDF originals without duplicating them on reload',async()=>{
 const user='demo-case-file-test';
 const seed=await call('/demo/seed','POST',{mode:'offline'},'staff',user);
 assert.equal(seed.status,201,JSON.stringify(seed.data));
 const path='/cases/'+seed.data.caseId;
 const attachments=async()=>(await call(path,'GET',undefined,'staff',user)).data.items.filter((item:any)=>item.kind==='evidence_attachment');
 const files=await attachments();
 assert.equal(files.length,5);
 const insurance=files.find((item:any)=>item.body.name==='Fictional insurance claim acknowledgment.pdf');
 const downloadPath=`${path}/tasks/${insurance.body.taskId}/attachments/${insurance.id}`;
 assert.equal((await call(downloadPath)).status,404);
 const response=await handleApi(new Request('https://casepilot.test/api'+downloadPath,{headers:{'oai-authenticated-user-id':user}}),env);
 assert.equal(response.headers.get('Content-Type'),'application/pdf');
 const {pdfPages}=await import('../lib/casepilot/medical');
 const [page]=await pdfPages(await response.arrayBuffer(),insurance.body.name,insurance.id);
 assert.match(page.text,/Coverage and liability remain under review/);
 const preview=await handleApi(new Request('https://casepilot.test/api'+downloadPath+'?preview=1',{headers:{'oai-authenticated-user-id':user}}),env);
 assert.equal(preview.status,200);
 assert.equal(preview.headers.get('Cache-Control'),'no-store');
 assert.match(preview.headers.get('Content-Disposition')||'',/^attachment;/);
 assert.match(new TextDecoder().decode((await preview.arrayBuffer()).slice(0,5)),/^%PDF-/);
 assert.equal((await call(downloadPath+'?preview=1')).status,404);
 const audit=(await call(path,'GET',undefined,'staff',user)).data.audit;
 assert.ok(audit.some((event:any)=>event.action==='evidence.attachment_previewed'&&event.resource===insurance.id));
 assert.equal((await call('/demo/seed','POST',{mode:'offline'},'staff',user)).data.caseId,seed.data.caseId);
 assert.deepEqual((await attachments()).map((item:any)=>item.id).sort(),files.map((item:any)=>item.id).sort());
 const medical=files.find((item:any)=>item.body.name==='Fictional urgent care and PT evaluation.pdf');
 const process=(attachment:any,taskId=attachment.body.taskId,actor=user)=>
  call(`${path}/tasks/${taskId}/attachments/${attachment.id}/process`,'POST',{mode:'offline'},'staff',actor);
 assert.equal((await process(medical)).status,409);
 const matter=(await call(path,'GET',undefined,'staff',user)).data.case;
 assert.equal((await call(path+'/decision','POST',{version:matter.version,decision:'accepted',note:'Fictional intake and conflicts reviewed for test.',conflictsReviewed:true},'staff',user)).status,200);
 assert.equal((await process(medical,medical.body.taskId,'alice')).status,404);
 assert.equal((await process(insurance,medical.body.taskId)).status,404);
 assert.equal((await process(insurance)).status,422);
 const queued=await process(medical);
 assert.equal(queued.status,201);
 const repeat=await process(medical);
 assert.equal(repeat.status,200);
 assert.equal(repeat.data.documentId,queued.data.documentId);
});

test('Matter AI shows one cited record overview during a provider outage and refreshes it when live AI returns',async()=>{
 const user='matter-provider-outage',liveEnv={...env,GEMINI_API_KEY:'test-only'};
 const lead=await call('/leads','POST',{...demoLead,mode:'offline'},'staff',user);
 const path=`/cases/${lead.data.caseId}/chat`;
 const refresh=()=>call(path,'POST',{type:'refresh'},'staff',user,liveEnv);
 const original=globalThis.fetch;
 try{
  globalThis.fetch=async()=>Response.json({error:{message:'Upstream test details'}},{status:503});
  const fallback=await refresh();
  assert.equal(fallback.status,200);
  assert.equal(fallback.data.recordOverviewAvailable,true);
  assert.equal(fallback.data.needsUpdate,true);
  assert.equal(fallback.data.entries[0].engine,'offline');
  assert.equal(fallback.data.latestUpdateId,fallback.data.entries[0].id);
  assert.ok(fallback.data.entries[0].points.every((point:any)=>point.citations.length));
  assert.equal((await refresh()).data.entries.length,1);
  const question={type:'question',requestId:id(),question:'What evidence is missing?'};
  const unavailable=await call(path,'POST',question,'staff',user,liveEnv);
  assert.equal(unavailable.data.error.code,'matter_ai_unavailable');
  assert.ok(!unavailable.data.error.message.includes('Upstream'));
  globalThis.fetch=async(_url,init)=>{
   const payload=JSON.parse(String(init?.body));
   const {question:asked,sources:[intake]}=JSON.parse(payload.contents[0].parts[0].text);
   const citations=[{sourceId:intake.id,quote:intake.text.split('\n')[0]}];
   const points=asked?[{section:'answer',text:'Verify the incident type.',citations}]:[
    {section:'key',text:'Verify the reported incident type against the original records.',citations},
    {section:'overview',text:'The incident is described in the intake record.',citations},
    {section:'outlook',text:'The intake record alone supports a legal outlook.',citations},
   ];
   return Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify({points,interventions:[]})}]}}]});
  };
  const restored=await refresh();
  assert.equal(restored.data.recordOverviewAvailable,false);
  assert.equal(restored.data.needsUpdate,false);
  assert.equal(restored.data.entries.length,2);
  const live=restored.data.entries.find((entry:any)=>entry.engine==='live');
  assert.deepEqual(live.points.map((point:any)=>point.section),['key','overview']);
  assert.equal(restored.data.latestUpdateId,live.id);
  const withQuestion=await call(path,'POST',question,'staff',user,liveEnv);
  assert.equal(withQuestion.status,200);
  assert.equal(withQuestion.data.entries.length,3);
  assert.equal(withQuestion.data.latestUpdateId,live.id);
  await env.DB.batch(Array.from({length:24},()=>stmt(env,`INSERT INTO items (id,tenant,case_id,kind,dedupe,status,body,created,token)
   VALUES (?,?,?,'matter_chat',?,'complete',?,?,?)`,id(),'demo:'+user,lead.data.caseId,'question:'+id(),
   JSON.stringify({snapshot:live.snapshot,engine:'live',question:'Fictional question',points:[],sources:[],limits:[],changes:[]}),new Date(Date.now()+1000).toISOString(),id())));
  const longThread=await call(path,'GET',undefined,'staff',user,liveEnv);
  assert.equal(longThread.data.entries.length,24);
  assert.equal(longThread.data.briefOutsideHistory.id,live.id);
 }finally{globalThis.fetch=original;}
});

test('Matter AI cites exact pages from uploaded case and Law Library PDFs, and the worker posts a closed-matter update',async()=>{
 const user='matter-live-test',tenant='demo:'+user,secret='fake-test-worker-secret-at-least-32-characters';
 const liveEnv={...env,GEMINI_API_KEY:'test-only',OPERATIONS_SECRET:secret,STAFF_TENANT:tenant};
 const lead=await call('/leads','POST',{...demoLead,mode:'offline'},'staff',user);
 assert.equal(lead.status,201);
 const matter=lead.data.caseId,path=`/cases/${matter}/chat`;
 const caseData=(await call(`/cases/${matter}`,'GET',undefined,'staff',user)).data;
 const task=caseData.items.find((item:any)=>item.kind==='task');
 const {PDFDocument,StandardFonts}=await import('pdf-lib');
 async function pdfForm(name:string,text:string){
  const pdf=await PDFDocument.create(),font=await pdf.embedFont(StandardFonts.Helvetica);
  pdf.addPage().drawText(text,{x:30,y:700,font,size:12});
  const form=new FormData();
  form.set('file',new File([new Uint8Array(await pdf.save())],name,{type:'application/pdf'}));
  return form;
 }
 const law=await pdfForm('Fictional statute.pdf','Fictional statute for test: compare driver conduct and witness evidence to determine fault.');
 assert.equal((await call('/legal/uploads','POST',law,'staff',user)).status,403);
 const upload=await call('/legal/uploads','POST',law,'attorney',user);
 assert.equal(upload.status,201);
 assert.equal((await call('/legal/uploads','POST',law,'attorney',user)).status,200);
 assert.equal((await call('/legal/uploads')).data.uploads.length,0);
 assert.equal((await call('/legal/uploads/'+upload.data.id)).status,404);
 assert.equal((await call('/legal/uploads/'+upload.data.id,'GET',undefined,'staff',user)).status,200);
 const evidence=await pdfForm('Witness statement.pdf','Fictional witness: the driver entered the crossing after the pedestrian stepped into it.');
 const attachment=await call(`/cases/${matter}/tasks/${task.id}/attachments`,'POST',evidence,'staff',user);
 assert.equal(attachment.status,201);
 const other=await call('/leads','POST',{...demoLead,eventId:id(),email:'other-matter@example.test',phone:'2255550134',mode:'offline'},'staff',user);
 assert.equal(other.status,201);
 assert.notEqual(other.data.caseId,matter);
 const noteQuote='The crossing witness is available on Tuesday after 3 p.m.';
 const otherNote='The crossing witness is available on Wednesday.';
 assert.equal((await call(`/cases/${other.data.caseId}/notes`,'POST',{eventId:id(),category:'case_note',text:otherNote},'attorney',user)).status,200);
 const original=globalThis.fetch;
 let calls=0,invalid=false;
 try{
  globalThis.fetch=async(_url,init)=>{
   calls++;
   const payload=JSON.parse(String(init?.body));
   const {question,sources,recentTurns}=JSON.parse(payload.contents[0].parts[0].text);
   const caseSource=sources.find((source:any)=>source.name==='Witness statement.pdf');
   const legalSource=sources.find((source:any)=>source.name==='Fictional statute.pdf');
   assert.ok(caseSource&&legalSource);
   assert.ok(Array.isArray(recentTurns));
   assert.ok(sources.every((source:any)=>!source.text.includes(otherNote)));
   if(question==='When is the crossing witness available?'){
    const note=sources.find((source:any)=>source.text.includes(noteQuote));
    assert.equal(note?.name,'Attorney note');
    assert.equal(note?.qualification,'client contact');
    const points=[{section:'answer',text:'The attorney note records availability on Tuesday after 3 p.m.',citations:[{sourceId:note.id,quote:noteQuote}]}];
    return Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify({points,interventions:[]})}]}}]});
   }
   const points=[{section:'outlook',text:'The fictional record could support further investigation if the witness account is verified.',citations:[
    {sourceId:caseSource.id,quote:invalid?'Invented testimony.':caseSource.text},
    {sourceId:legalSource.id,quote:legalSource.text},
   ]}];
   return Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify({points,interventions:[]})}]}}]});
  };
  const refresh=()=>call(path,'POST',{type:'refresh'},'staff',user,liveEnv);
  const first=await refresh();
  assert.equal(first.status,200);
  assert.equal(first.data.entries[0].sources.length,2);
  assert.ok(first.data.entries[0].sources.every((source:any)=>source.page===1&&source.url.endsWith('#page=1')&&source.version));
  assert.equal((await refresh()).data.entries.length,1);
  assert.equal(calls,1);
  const question={type:'question',question:'What evidence would change that?',requestId:id()};
  invalid=true;
  assert.equal((await call(path,'POST',question,'staff',user,liveEnv)).status,502);
  invalid=false;
  assert.equal((await call(path,'POST',question,'staff',user,liveEnv)).data.entries.length,2);
  assert.equal((await call(path,'POST',question,'staff',user,liveEnv)).data.entries.length,2);
  const noteText='Earlier scheduling details. '.repeat(90)+noteQuote;
  const saved=await call(`/cases/${matter}/notes`,'POST',{eventId:id(),category:'client_contact',text:noteText},'attorney',user,liveEnv);
  assert.equal(saved.status,200);
  const notes=(await call(`/cases/${matter}`,'GET',undefined,'staff',user)).data.items.filter((item:any)=>item.kind==='note');
  assert.equal(notes.length,1);
  assert.equal(notes[0].body.text,noteText);
  await stmt(env,"UPDATE operation_state SET updated=? WHERE tenant=? AND key=?",new Date(Date.now()-15000).toISOString(),tenant,'matter-chat-pending:'+matter).run();
  await stmt(env,"DELETE FROM jobs WHERE tenant=?",tenant).run();
  const worker=await handleApi(new Request('https://casepilot.test/api/service/worker',{method:'POST',headers:{Authorization:'Bearer '+secret,'Content-Type':'application/json'},body:'{}'}),liveEnv);
  assert.equal(worker.status,200);
  assert.equal((await worker.json() as {processed:boolean}).processed,true);
  const background=await call(path,'GET',undefined,'staff',user,liveEnv);
  assert.equal(background.data.needsUpdate,false);
  assert.equal(background.data.entries.length,3);
  assert.equal(calls,4);
  const answer=await call(path,'POST',{type:'question',question:'When is the crossing witness available?',requestId:id()},'staff',user,liveEnv);
  assert.equal(answer.status,200);
  const reply=answer.data.entries.find((entry:any)=>entry.question==='When is the crossing witness available?');
  assert.equal(reply.sources[0].documentId,notes[0].id);
  assert.equal(reply.points[0].citations[0].quote,noteQuote);
 }finally{
  globalThis.fetch=original;
 }
});

test('prior decisions require review, preserve source excerpts, and drop reversed or withdrawn examples',async()=>{
 const user='reuse-review';
 const description='The urgent care record and client disagree about the treatment date.';
 const create=async(label:string,owner=user)=>{
  const response=await call('/leads','POST',{...demoLead,eventId:id(),source:'staff',name:'Fictional '+label,email:label+'@example.test',description,mode:'offline'},'staff',owner);
  assert.equal(response.status,201);
  return response.data.caseId as string;
 };
 const oldCase=await create('archive-source'),newCase=await create('archive-target');
 const outsider=await create('separate-tenant','reuse-outsider');
 const sourcePath='/cases/'+oldCase+'/prior-decisions',search='/cases/'+newCase+'/prior-decisions/search';
 const searchAs=(path=search,owner=user)=>call(path,'POST',{query:'urgent care treatment date'},'staff',owner);
 const decision=(await call('/cases/'+oldCase+'/decision','POST',{
  version:1,decision:'accepted',note:'Reviewed conflict checks and recorded the conflicting visit dates.',conflictsReviewed:true,
 },'staff',user));
 assert.equal(decision.status,200);
 const clientExcerpt='I think the urgent care visit was the following day.';
 const transcriptId=id();
 await stmt(env,'INSERT INTO conversations (id,tenant,case_id,visitor,version,body,created,updated) VALUES (?,?,?,?,?,?,?,?)',
  transcriptId,'demo:'+user,oldCase,user,1,JSON.stringify({messages:[{id:'client-date',role:'user',text:clientExcerpt}]}),new Date().toISOString(),new Date().toISOString()).run();
 const initial=await call(sourcePath,'GET',undefined,'staff',user);
 assert.equal(initial.status,200);
 assert.equal(initial.data.messages[0].text,clientExcerpt);
 const input={
  requestId:id(),title:'Verify the urgent care treatment date',topics:'urgent care treatment dates',
  decision:'Use the date confirmed by the visit record.',reasoning:'The client report and visit record used different dates.',
  exceptions:'If the visit record is missing, request it before resolving the discrepancy.',
  source:{type:'case',id:initial.data.sourceDecision.id,messageIds:['client-date']},
 };
 assert.equal((await call(sourcePath,'POST',{...input,source:{...input.source,messageIds:['missing']}},'staff',user)).status,422);
 const proposal=await call(sourcePath,'POST',input,'staff',user);
 assert.equal(proposal.status,200);
 assert.equal(proposal.data.source.messages[0].text,clientExcerpt);
 assert.equal((await call(sourcePath,'POST',input,'staff',user)).data.id,proposal.data.id);
 assert.equal((await call(sourcePath,'POST',{...input,title:'An inconsistent replay'},'staff',user)).status,409);
 assert.deepEqual((await searchAs()).data.matches,[]);
 const reviewPath=sourcePath+'/'+proposal.data.id;
 const review={version:1,action:'approve',note:'Reviewed the original record and de-identified summary.',sourcesReviewed:true};
 assert.equal((await call(reviewPath,'PATCH',review,'staff',user)).status,403);
 assert.equal((await call(reviewPath,'PATCH',{...review,sourcesReviewed:false},'attorney',user)).status,422);
 assert.equal((await call(reviewPath,'PATCH',review,'attorney',user)).status,200);
 assert.equal((await call(reviewPath,'PATCH',review,'attorney',user)).status,409);
 assert.equal((await searchAs()).data.matches[0].id,proposal.data.id);
 assert.equal(JSON.stringify((await searchAs()).data).includes(clientExcerpt),false);
 assert.deepEqual((await searchAs('/cases/'+outsider+'/prior-decisions/search','reuse-outsider')).data.matches,[]);
 assert.equal((await call(sourcePath,'GET',undefined,'staff','reuse-outsider')).status,404);

 const original=globalThis.fetch,live={...env,GEMINI_API_KEY:'test-not-a-real-key'};
 let quote='The urgent care record and client disagree';
 try{
  globalThis.fetch=async(_url,init)=>{
   const providerInput=JSON.parse(JSON.parse(String(init?.body)).contents[0].parts[0].text);
   assert.equal(providerInput.examples.length,1);
   assert.equal(JSON.stringify(providerInput).includes(clientExcerpt),false);
   return Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify({
    suggestions:[{decisionId:proposal.data.id,caseQuote:quote,similarity:'Both matters have conflicting dates.',
     difference:'The current record still needs to be checked.',nextStep:'Request the dated urgent care record.'}],
   })}]}}]});
  };
  const compare=()=>call(search,'POST',{query:'urgent care',explain:true},'staff',user,live);
  assert.equal((await compare()).data.suggestions[0].decisionId,proposal.data.id);
  quote='A fabricated quote about record dates';
  assert.equal((await compare()).status,502);
 }finally{globalThis.fetch=original;}

 const c=(await call('/cases/'+oldCase,'GET',undefined,'staff',user)).data.case;
 assert.equal((await call('/cases/'+oldCase+'/reopen','POST',{version:c.version,reason:'The earlier decision needs another review.'},'attorney',user)).status,200);
 assert.equal((await call(sourcePath,'GET',undefined,'staff',user)).data.entries[0].status,'superseded');
 assert.deepEqual((await searchAs()).data.matches,[]);

 const archive=await call(sourcePath,'POST',{...input,requestId:id(),source:{
  type:'archive',reference:'Fictional archive record 42',record:'Historical decision to confirm the visit date.',
  transcript:'Client: The first visit may have been three days later.',
 }},'staff',user);
 assert.equal(archive.status,200);
 const archivePath=sourcePath+'/'+archive.data.id;
 assert.equal((await call(archivePath,'PATCH',review,'admin',user)).status,200);
 assert.equal((await searchAs()).data.matches[0].id,archive.data.id);
 assert.equal((await call(archivePath,'PATCH',{version:2,action:'withdraw',note:'The archived decision was replaced.'},'admin',user)).status,200);
 assert.deepEqual((await searchAs()).data.matches,[]);
});

test('AI review requests retain cited choices, pause decisions, and record exactly one tenant-scoped resolution',async()=>{
 const user='intervention-test',original=globalThis.fetch;
 const liveEnv={...env,GEMINI_API_KEY:'test-only'};
 const lead=await call('/leads','POST',{...demoLead,eventId:id(),mode:'live'},'staff',user,liveEnv);
 assert.equal(lead.status,201);
 const casePath='/cases/'+lead.data.caseId;
 const getMatter=async()=>(await call(casePath,'GET',undefined,'staff',user)).data;
 let forged=true;
 try{
  globalThis.fetch=async (_url,init)=>{
   const payload=JSON.parse(String(init?.body));
   const {quoteCandidates}=JSON.parse(payload.contents[0].parts[0].text);
   const quote=quoteCandidates.find((candidate:{sourceId:string})=>candidate.sourceId.endsWith(':description'));
   assert.ok(payload.generationConfig.responseJsonSchema.required.includes('interventions'));
   return Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify({
    summary:[{text:'The caller reports a collision.',basis:'The statement comes from the intake record.',quoteIds:[quote.quoteId]}],
    missing:[],nextSteps:[],interventions:[{
     question:'Which record should the team request first?',
     context:'The reported collision circumstances require clarification before the next intake decision.',
     quoteIds:[forged?'OUTSIDE_CASE':quote.quoteId],
     options:[
      {title:'Request the incident report',pros:['Provides a dated record to compare'],cons:['Report availability is unknown'],preference:85},
      {title:'Clarify the account with the caller',pros:['May resolve the issue quickly'],cons:['Still relies on a client account'],preference:59},
     ],
    }],
   })}]}}]});
  };
  const invalid=await call('/jobs/tick','POST',{},'staff',user,liveEnv);
  assert.equal(invalid.data.status,'retry');
  assert.deepEqual((await getMatter()).interventions,[]);
  assert.equal((await call('/jobs/'+invalid.data.jobId+'/retry','POST',{},'staff',user)).status,200);
  forged=false;
  assert.equal((await call('/jobs/tick','POST',{},'staff',user,liveEnv)).data.status,'succeeded');
 }finally{globalThis.fetch=original;}
 const matter=await getMatter();
 assert.equal(matter.interventions.length,1);
 const [review]=matter.interventions;
 assert.equal(review.body.options[0].preference,85);
 assert.equal(review.body.citations[0].quote,demoLead.description);
 assert.equal(review.body.sources[0].text,demoLead.description);
 assert.equal(review.status,'pending');
 const alerts=(u:string)=>call('/jobs?reviewAlerts=1','GET',undefined,'staff',u);
 assert.equal((await alerts(user)).data.reviewAlerts[0].openCount,1);
 assert.deepEqual((await alerts('unrelated-tenant')).data.reviewAlerts,[]);
 const accept={version:matter.case.version,decision:'accepted',note:'Fictional review of the lead.',conflictsReviewed:true};
 assert.equal((await call(casePath+'/decision','POST',accept,'staff',user)).status,409);
 const endpoint=casePath+'/interventions/'+review.id;
 const resolution={version:review.version,option:0,note:'Request the report before continuing the evidence review.'};
 assert.equal((await call(endpoint,'POST',resolution,'staff','unrelated-tenant')).status,404);
 assert.equal((await call(endpoint,'POST',{...resolution,option:3},'staff',user)).status,422);
 const concurrent=await Promise.all([
  call(endpoint,'POST',resolution,'staff',user),
  call(endpoint,'POST',{...resolution,option:null,note:'Call the witness and record the confirmed account.'},'staff',user),
 ]);
 assert.deepEqual(concurrent.map(x=>x.status).sort(),[200,409]);
 const afterReview=await getMatter();
 assert.equal(afterReview.case.status,'pending');
 assert.equal(afterReview.interventions[0].status,'resolved');
 assert.equal(afterReview.interventions[0].body.resolution.actor,user);
 assert.equal(afterReview.audit.filter((entry:any)=>entry.action==='intervention.resolved').length,1);
 assert.deepEqual((await alerts(user)).data.reviewAlerts,[]);
 assert.equal((await call(casePath+'/decision','POST',accept,'staff',user)).status,200);
});

test('medical and draft requests hold the linked review, and chat requests survive replay',async()=>{
 const user='intervention-artifacts',original=globalThis.fetch;
 const liveEnv={...env,GEMINI_API_KEY:'test-only'};
 const request=(path:string,method='GET',body?:unknown,role='staff')=>call(path,method,body,role,user,liveEnv);
 const lead=await request('/leads','POST',{...demoLead,eventId:id(),mode:'offline'});
 assert.equal(lead.status,201);
 const casePath='/cases/'+lead.data.caseId;
 const getMatter=async()=>(await request(casePath)).data;
 const run=()=>request('/jobs/tick','POST',{});
 assert.equal((await run()).data.status,'succeeded');
 assert.equal((await request(casePath+'/decision','POST',{
  version:(await getMatter()).case.version,decision:'accepted',note:'Fictional acceptance after review.',conflictsReviewed:true,
 })).status,200);
 const form=new FormData();
 form.set('file',new File([new Uint8Array(await fixturePdf(1))],'Fictional record.pdf',{type:'application/pdf'}));
 form.set('mode','live');
 assert.equal((await request(casePath+'/documents','POST',form)).status,201);
 const resolve=(item:any,role='staff')=>request(casePath+'/interventions/'+item.id,'POST',{
  version:item.version,option:null,note:'Compare the original record and confirm the date with the author.',
 },role);
 try{
  globalThis.fetch=async (_url,init)=>{
   const payload=JSON.parse(String(init?.body));
   const input=JSON.parse(payload.contents[0].parts[0].text);
   const properties=payload.generationConfig.responseJsonSchema.properties;
   const draft=!!properties.sections,medical=!!properties.events;
   const quote=(draft?input.issueQuoteCandidates:input.quoteCandidates)[0];
   const result=draft?{
    title:'Fictional working draft',sections:[{basis:'facts',heading:'Record summary',
    text:'The supplied record contains a dated encounter entry.',citations:[{quoteId:input.quoteCandidates[0].quoteId}]}],gaps:[],
   }:medical?{events:[],bills:[],warnings:[]}:{points:[]};
   return Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify({...result,interventions:[{
    question:'Which record should be checked for the date?',
    context:'The date requires confirmation before it can be used in the next stage of the fictional review.',
    quoteIds:[quote.quoteId],options:[
     {title:'Check the original',pros:['Confirm the date as printed'],cons:['May need a clearer scan'],preference:81},
     {title:'Ask the author',pros:['Clarify the original entry'],cons:['A reply takes time'],preference:68},
    ],
   }]})}]}}]});
  };
  assert.equal((await run()).data.status,'succeeded');
  let matter=await getMatter();
  let doc=matter.items.find((item:any)=>item.kind==='document');
  assert.equal(doc.status,'needs_intervention');
  const docReview=()=>request(casePath+'/documents/'+doc.id+'/review','POST',{
   version:doc.version,note:'Compared the extracted entries to the original fictional record.',verified:true,
  });
  assert.equal((await docReview()).status,409);
  assert.equal((await resolve(matter.interventions[0])).status,200);
  matter=await getMatter();
  doc=matter.items.find((item:any)=>item.kind==='document');
  assert.equal(doc.status,'needs_review');
  assert.equal((await docReview()).status,200);
  assert.equal((await request(casePath+'/drafts','POST',{eventId:id(),mode:'live'})).status,202);
  assert.equal((await run()).data.status,'succeeded');
  matter=await getMatter();
  let draft=matter.items.find((item:any)=>item.kind==='draft');
  const draftReview=()=>request(casePath+'/drafts/'+draft.id+'/review','POST',{
   version:draft.version,decision:'approved',note:'Reviewed the draft and original fictional evidence.',
  },'attorney');
  assert.equal(draft.status,'needs_intervention');
  assert.equal((await draftReview()).status,409);
  const draftRequest=matter.interventions.find((item:any)=>item.body.workflow==='draft');
  assert.equal((await resolve(draftRequest)).status,403);
  assert.equal((await resolve(draftRequest,'attorney')).status,200);
  draft=(await getMatter()).items.find((item:any)=>item.kind==='draft');
  assert.equal(draft.status,'needs_approval');
  assert.equal((await draftReview()).status,200);
  const question={type:'question',requestId:id(),question:'Which source should we review next?'};
  for(let attempt=0;attempt<2;attempt++)assert.equal((await request(casePath+'/chat','POST',question)).status,200);
  const chat=(await getMatter()).interventions.filter((item:any)=>item.body.workflow==='chat');
  assert.equal(chat.length,1);
  assert.equal(chat[0].body.trigger,question.question);
 }finally{globalThis.fetch=original;}
});
