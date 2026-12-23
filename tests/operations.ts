import {describe,test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {Miniflare} from 'miniflare';
import {sqliteFixture} from './sqlite-fixture';
import {handleApi,uploadPdf} from '../lib/casepilot/api';
import {type Env,type Actor,type Item,getItem,id,stmt,sha} from '../lib/casepilot/base';
import {attachEvidence} from '../lib/casepilot/evidence-attachments';
import {intake} from '../lib/casepilot/intake';
import {demoLead,fixturePdf} from '../lib/casepilot/fixtures';
import {enqueue} from '../lib/casepilot/jobs';
import {geminiRequest} from '../lib/casepilot/ai-transport';
import {scanUpload} from '../lib/casepilot/upload-safety';
import {restoreSnapshot} from '../scripts/restore-snapshot.mjs';
import {operation} from '../lib/casepilot/operations';
import {PDFDocument} from 'pdf-lib';
import {pdfPages} from '../lib/casepilot/medical';

describe('production preparation and recovery',()=>{
 let env:Env,fixture:{dispose:()=>void|Promise<void>},caseId:string,otherCase:string,snapshotId:string,exportText:string,folder:string;
 const actor:Actor={id:'operator',tenant:'demo:operator',role:'admin',demo:true,requestId:id()};
 const secret='test-only-background-secret-with-at-least-32-characters';
 async function call(p:string,method='GET',body?:unknown,role='admin',user='operator'){
  const response=await handleApi(new Request('https://casepilot.test/api'+p,{method,headers:{'oai-authenticated-user-id':user,'x-casepilot-action':'1','x-demo-role':role,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined}),env);
  return {response,data:response.headers.get('content-type')?.includes('application/json')?await response.json() as any:await response.text()};
 }
 const worker=(body:unknown={action:'tick'},token=secret)=>handleApi(new Request('https://casepilot.test/api/service/worker',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)}),env);
 before(async()=>{
  if(process.env.CASEPILOT_SQLITE_TESTS==='1'){const f=sqliteFixture();fixture=f;env=f as unknown as Env;}else{const f=new Miniflare({modules:true,script:'export default {fetch(){return new Response("ok")}}',compatibilityDate:'2026-05-15',compatibilityFlags:['nodejs_compat'],d1Databases:['DB'],r2Buckets:['BUCKET']});fixture=f;env={DB:await f.getD1Database('DB'),BUCKET:await f.getR2Bucket('BUCKET')} as Env;}
  env={...env,APP_MODE:'demo',OPERATIONS_SECRET:secret,STAFF_TENANT:actor.tenant};
  const journal=JSON.parse(await readFile('drizzle/meta/_journal.json','utf8'));
  for(const entry of journal.entries)for(const sql of (await readFile('drizzle/'+entry.tag+'.sql','utf8')).split('--> statement-breakpoint').map(s=>s.trim()).filter(Boolean))await env.DB.prepare(sql).run();
  caseId=(await intake(env,actor,demoLead)).caseId;
  otherCase=(await intake(env,{...actor,tenant:'demo:other'},{...demoLead,eventId:'other-event'})).caseId;
  await stmt(env,"UPDATE cases SET status='accepted' WHERE id=?",caseId).run();
  const pdf=await fixturePdf(1);await uploadPdf(env,actor,caseId,'Fictional.pdf',pdf.buffer.slice(pdf.byteOffset,pdf.byteOffset+pdf.byteLength) as ArrayBuffer,'offline');
  folder=await mkdtemp(path.join(tmpdir(),'casepilot-recovery-test-'));
 });
 after(async()=>{await fixture?.dispose();await rm(folder,{recursive:true,force:true});});
 test('service worker fails closed and rejects browser roles and caller-supplied tenants',async()=>{
  assert.equal((await worker({},'incorrect')).status,401);
  assert.equal((await worker({tenant:'demo:other'})).status,422);
  assert.equal((await call('/service/worker','POST',{})).response.status,401);
 });
 test('unattended tick processes only the configured tenant and persists a heartbeat',async()=>{
  await enqueue(env,{...actor,tenant:'demo:other'},otherCase,'intake','other-job',{mode:'offline'});
  const r=await worker();assert.equal(r.status,200);assert.equal((await operation(env,actor.tenant,'worker')).status,'ok');
  assert.equal((await stmt(env,"SELECT status FROM jobs WHERE tenant='demo:other'").first<{status:string}>())?.status,'queued');
 });
 test('unattended processing honors Assist mode and leaves human decisions untouched',async()=>{
  await stmt(env,"INSERT OR REPLACE INTO automation_policies(tenant,body,version,updated) VALUES(?,?,?,?)",actor.tenant,JSON.stringify({defaultMode:'assist'}),2,new Date().toISOString()).run();
  const lead=await intake(env,actor,{...demoLead,eventId:id(),email:'second@example.test'});await enqueue(env,actor,lead.caseId,'intake',id(),{mode:'offline'});
  assert.equal((await (await worker()).json() as any).processed,false);
  assert.equal((await stmt(env,'SELECT status FROM cases WHERE id=?',lead.caseId).first<{status:string}>())?.status,'pending');
 });
 test('recovery snapshots require admin authority and cannot cross tenants',async()=>{
  assert.equal((await call('/ops/snapshots','POST',{caseId},'staff')).response.status,403);
  assert.equal((await call('/ops/snapshots','POST',{caseId:otherCase})).response.status,404);
  const r=await call('/ops/snapshots','POST',{caseId});assert.equal(r.response.status,201);snapshotId=r.data.id;
  assert.equal(r.data.documents,1);
  const exported=await call('/ops/snapshots/'+snapshotId+'/export');assert.equal(exported.response.status,200);exportText=exported.data;
  assert.equal(exportText.trim().split('\n').length,2);
  assert.equal((await call('/ops/snapshots/'+snapshotId+'/export','GET',undefined,'admin','other')).response.status,404);
 });
 test('a downloaded snapshot restores to an isolated database with verified original PDFs',async()=>{
  const input=path.join(folder,'valid.ndjson');await writeFile(input,exportText);
  const report=await restoreSnapshot(input,path.join(folder,'restored'));assert.equal(report.documentsVerified,1);assert.equal(report.tables.cases,1);assert.equal(report.offlineOnly,true);
  await assert.rejects(()=>restoreSnapshot(input,path.join(folder,'restored')),/exist/i);
 });
 test('corrupted, truncated and cross-tenant exports fail restoration without leaving a recovery database',async()=>{
  const records=exportText.trim().split('\n').map(l=>JSON.parse(l));
  const variants=[exportText.split('\n')[0]+'\n',JSON.stringify(records[0])+'\n'+JSON.stringify({...records[1],data:'Y29ycnVwdA=='})+'\n'];
  const altered=structuredClone(records[0]);altered.manifest.tables.items[0].tenant='demo:attacker';altered.sha256=await sha(JSON.stringify(altered.manifest));variants.push(JSON.stringify(altered)+'\n'+JSON.stringify(records[1])+'\n');
  for(let i=0;i<variants.length;i++){const input=path.join(folder,'bad-'+i+'.ndjson'),output=path.join(folder,'bad-'+i);await writeFile(input,variants[i]);await assert.rejects(()=>restoreSnapshot(input,output));await assert.rejects(()=>readFile(path.join(output,'recovery.sqlite')));}
 });
 test('recovery preserves worklist attachment bytes and file type',async()=>{
  const row=await stmt(env,"SELECT id FROM items WHERE case_id=? AND kind='task' LIMIT 1",caseId).first<Pick<Item,'id'>>();
  assert.ok(row);
  const task=await getItem(env,actor,caseId,row.id,'task');
  const photo=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aOb0AAAAASUVORK5CYII=','base64');
  const {attachmentId}=await attachEvidence(env,actor,task,new File([new Uint8Array(photo)],'Evidence.png'));
  const snapshot=await call('/ops/snapshots','POST',{caseId});
  assert.equal(snapshot.data.documents,2);
  const exported=await call('/ops/snapshots/'+snapshot.data.id+'/export');
  const input=path.join(folder,'with-photo.ndjson'),destination=path.join(folder,'with-photo');
  await writeFile(input,exported.data);
  const report=await restoreSnapshot(input,destination);
  assert.equal(report.documentsVerified,2);
  assert.deepEqual(await readFile(path.join(destination,'objects',attachmentId+'.png')),photo);
 });
 test('retention is a dry run and legal holds exclude matters without deleting anything',async()=>{
  env.RETENTION_DAYS='1';await stmt(env,"UPDATE cases SET updated='2020-01-01T00:00:00.000Z' WHERE id=?",caseId).run();
  let r=await call('/ops/retention');assert.ok(r.data.candidates.some((c:any)=>c.caseId===caseId));assert.equal(r.data.deletionEnabled,false);
  assert.equal((await call('/ops/hold','POST',{caseId,hold:true,note:'Preserve pending attorney retention decision.'},'staff')).response.status,403);
  assert.equal((await call('/ops/hold','POST',{caseId,hold:true,note:'Preserve pending attorney retention decision.'})).response.status,200);
  r=await call('/ops/retention');assert.ok(!r.data.candidates.some((c:any)=>c.caseId===caseId));assert.ok(await stmt(env,'SELECT id FROM cases WHERE id=?',caseId).first());
 });
 test('readiness distinguishes configuration, operational evidence and remaining firm approvals',async()=>{
  const r=await call('/ops/readiness');assert.equal(r.data.productionReady,false);assert.equal(r.data.checks.find((c:any)=>c.key==='worker').ready,true);assert.equal(r.data.checks.find((c:any)=>c.key==='firm').ready,false);
 });
 test('production scanner rejects missing setup, malicious verdicts, hash mismatches and outages',async()=>{
  const bytes=new TextEncoder().encode('%PDF-fictional').buffer;await assert.rejects(()=>scanUpload({...env,APP_MODE:'production'},bytes),/approved malware/);
  const original=globalThis.fetch;try{
   const config={...env,APP_MODE:'production',PDF_SCANNER_URL:'https://scanner.example.test/pdf',PDF_SCANNER_TOKEN:'test-only'};
   for(const verdict of [{clean:false,sha256:await sha(bytes)},{clean:true,sha256:'wrong'}]){globalThis.fetch=async()=>Response.json(verdict);await assert.rejects(()=>scanUpload(config,bytes),/malware scan/);}
   globalThis.fetch=async()=>{throw new Error('offline');};await assert.rejects(()=>scanUpload(config,bytes),/No document was stored/);
   globalThis.fetch=async()=>Response.json({clean:true,sha256:await sha(bytes)});assert.equal((await scanUpload(config,bytes)).status,'clean');
  }finally{globalThis.fetch=original;}
 });
 test('production intake and worker remain disabled without the firm data approval',async()=>{
  const config={...env,APP_MODE:'production'};
  await assert.rejects(()=>intake(config,{...actor,demo:false},demoLead),/not been approved/);
  const r=await handleApi(new Request('https://casepilot.test/api/service/worker',{method:'POST',headers:{Authorization:'Bearer '+secret,'Content-Type':'application/json'},body:'{}'}),config);assert.equal(r.status,503);
 });
 test('PDF parsing rejects scripts and embedded attachments before extracting text',async()=>{
  for(const type of ['script','attachment']){
   const doc=await PDFDocument.create();doc.addPage();if(type==='script')doc.addJavaScript('example','app.alert("fictional")');else await doc.attach(new Uint8Array([1,2,3]),'example.bin');
   const bytes=await doc.save();await assert.rejects(()=>pdfPages(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength) as ArrayBuffer,'fictional.pdf',id()),/scripts and embedded attachments/);
  }
 });
 test('regional AI signs a fixed destination and never forwards the Google API key',async()=>{
  const original=globalThis.fetch;let captured:any;try{
   globalThis.fetch=async(input,init)=>{captured={input,init};return Response.json({ok:true});};
   const config={...env,GEMINI_API_KEY:'must-not-leak',GEMINI_RELAY_URL:'https://example.supabase.co/functions/v1/casepilot-gemini',GEMINI_RELAY_SECRET:secret};
   await geminiRequest(config,'gemini-test',{fictional:true},AbortSignal.timeout(1000));const h=new Headers(captured.init.headers);
   assert.equal(h.get('x-region'),'ap-southeast-1');assert.equal(h.get('x-goog-api-key'),null);assert.ok(!JSON.stringify(captured).includes('must-not-leak'));
   const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['verify']);
   assert.ok(await crypto.subtle.verify('HMAC',key,new Uint8Array(h.get('x-casepilot-signature')!.match(/../g)!.map(n=>parseInt(n,16))),new TextEncoder().encode(h.get('x-casepilot-time')+'.'+h.get('x-casepilot-nonce')+'.'+captured.init.body)));
   await assert.rejects(()=>geminiRequest({...config,GEMINI_RELAY_URL:'https://attacker.test/'},'gemini-test',{},AbortSignal.timeout(1000)),/not configured/);
  }finally{globalThis.fetch=original;}
 });
});
