import {interventionAlerts,resolveReview} from './intervention-records';
import {lawUploads,openLawUpload,saveLawUpload} from './law-library-uploads';
import {matterChat} from './matter-chat';
import {priorDecisions} from './prior-decisions';
import {attachEvidence,downloadEvidence} from './evidence-attachments';
import {intakeEvidenceTitles} from './intake-assessment';
import {demoResearchQuestions} from './demo-questions';
import {attachDemoCaseFiles,seedDemoWorkspace} from './demo-data';
import {demoAuth} from './demo-session';
import {conversationInbox} from './inbox';
import {correctCase,reopenCase,revokeDraft} from './corrections';
import {scanUpload} from './upload-safety';
import {operationsApi,serviceWorker,operation} from './operations';
import {aiConfigured,aiSettings} from './ai-transport';
import {z,ZodError} from 'zod';
import {staffApi} from '../staff/api';
import {employeeActor} from '../staff/identity';
import {StaffError} from '../staff/access';
import {type Env,type Actor,type Item,type Case,AppError,actorFor,fail,id,now,sha,stmt,one,all,auditStmt,getCase,getItem,itemView,itemStmt,parseJson,readBounded,rateLimit,requireRole} from './base';
import {policyRequest,approvals} from './automation';
import {decideApproval} from './approval-decisions';
import {workspace,matterWork} from './workspace';
import {clientIntake} from './client-intake';
import {intake,decideCase} from './intake';
import {enqueue,jobStmt,tick,retryJob,readiness,sourcesFor,type Job} from './jobs';
import {search,validateCitations} from './retrieval';
import {caseMedicalFiles,demoLead,fixturePdf} from './fixtures';
import {type Mode} from './ai';
import {legalCatalog,legalSearch,legalSourcePassages,resolvePassage,selectLegal,reviewLegal,approvedLegalSources,legalCorpus,isLegalSource} from './legal';
import {validateAdvice,reviewPolicy} from './advice';
import {validateDraftSections} from './drafting';
const modeZ=z.enum(['offline','live']);
const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin'}});
const updateZ=z.object({version:z.number().int().positive(),status:z.enum(['needed','requested','received','not_applicable']),owner:z.string().max(100),due:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),notes:z.string().max(2000),description:z.string().trim().max(2000).optional()}).strict();
async function boundedForm(request:Request,fileLabel='PDF'){const reader=request.body?.getReader();if(!reader)fail(400,'file_required',`Choose a file for this ${fileLabel} upload.`);const chunks:Uint8Array[]=[];let length=0;while(true){const part=await reader.read();if(part.done)break;length+=part.value.length;if(length>9*1024*1024){await reader.cancel();fail(413,'too_large',`${fileLabel} uploads are limited to 8 MB.`);}chunks.push(part.value);}const data=new Uint8Array(length);let offset=0;for(const c of chunks){data.set(c,offset);offset+=c.length;}try{return await new Response(data,{headers:{'Content-Type':request.headers.get('content-type')||''}}).formData();}catch{fail(400,'invalid_upload','The file upload could not be read. Choose the file again.');}}
export async function uploadPdf(env:Env,a:Actor,caseId:string,name:string,bytes:ArrayBuffer,mode:Mode){
 const c=await getCase(env,a,caseId);if(c.status!=='accepted')fail(409,'intake_gate','Accept intake before uploading medical records.');if(bytes.byteLength>8*1024*1024)fail(413,'too_large','Maximum file size is 8 MB.');if(!new TextDecoder().decode(bytes.slice(0,5)).startsWith('%PDF-'))fail(422,'pdf_required','Choose a valid PDF.');
 const hash=await sha(bytes);const existing=await one<Item>(env,"SELECT * FROM items WHERE tenant=? AND case_id=? AND kind='document' AND dedupe=?",a.tenant,caseId,hash);if(existing)return {documentId:existing.id,duplicate:true};
 const scan=await scanUpload(env,bytes);
 const documentId=id(),key=`${await sha(a.tenant)}/${caseId}/${documentId}.pdf`;await env.BUCKET.put(key,bytes,{httpMetadata:{contentType:'application/pdf'}});
 try{await env.DB.batch([itemStmt(env,a,caseId,'document',hash,'queued',{name:name.replace(/[^a-zA-Z0-9 ._-]/g,'_').slice(0,140),sha:hash,key,bytes:bytes.byteLength,pages:0,warnings:[],scan,mode},documentId),jobStmt(env,a,caseId,'medical',documentId,{mode}),stmt(env,'UPDATE cases SET revision=revision+1,updated=? WHERE id=? AND tenant=?',now(),caseId,a.tenant),auditStmt(env,a,'document.uploaded',documentId,caseId,{sha:hash,mode})]);}catch(error){await env.BUCKET.delete(key);throw error;}
 // Concurrent identical uploads can lose the unique-content insert; remove the unused object and job.
 const actual=await one<Item>(env,"SELECT * FROM items WHERE tenant=? AND case_id=? AND kind='document' AND dedupe=?",a.tenant,caseId,hash);if(actual?.id!==documentId){await env.BUCKET.delete(key);await stmt(env,"DELETE FROM jobs WHERE tenant=? AND resource=? AND status='queued'",a.tenant,documentId).run();return {documentId:actual?.id,duplicate:true};}return {documentId,duplicate:false};
}
async function updateItem(env:Env,a:Actor,item:Item,body:unknown,status:string,version:number,action:string,revision=false){
 if(item.version!==version)fail(409,'conflict','This record changed. Refresh before saving.');const token=id();const statements=[stmt(env,'UPDATE items SET body=?,status=?,version=version+1,token=? WHERE id=? AND tenant=? AND version=?',JSON.stringify(body),status,token,item.id,a.tenant,version)];
 if(revision)statements.push(stmt(env,'UPDATE cases SET revision=revision+1,updated=? WHERE id=? AND tenant=? AND EXISTS(SELECT 1 FROM items WHERE id=? AND token=?)',now(),item.case_id,a.tenant,item.id,token));
 statements.push(stmt(env,'INSERT INTO audit (id,tenant,case_id,actor,role,action,resource,detail,request_id,created) SELECT ?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM items WHERE id=? AND token=?)',id(),a.tenant,item.case_id,a.id,a.role,action,item.id,JSON.stringify({from:item.status,to:status,version:version+1,actorName:a.name,actorEmail:a.email}),a.requestId,now(),item.id,token));
 const r=await env.DB.batch(statements);if(!r[0].meta.changes)fail(409,'conflict','This record changed.');return itemView(await getItem(env,a,item.case_id,item.id));
}
async function signedWebhook(request:Request,env:Env){
 if(!env.WEBHOOK_SECRET||!env.WEBHOOK_TENANT)fail(503,'webhook_unconfigured','Website integration has not been configured.');const timestamp=request.headers.get('x-casepilot-timestamp')||'',sig=request.headers.get('x-casepilot-signature')||'';if(!/^\d+$/.test(timestamp)||Math.abs(Date.now()/1000-Number(timestamp))>300||!/^[a-f0-9]{64}$/.test(sig))fail(401,'signature','Invalid or expired webhook signature.');const raw=await readBounded(request,50000);if(raw.length>50000)fail(413,'too_large','Payload too large.');const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(env.WEBHOOK_SECRET),{name:'HMAC',hash:'SHA-256'},false,['verify']);const signature=new Uint8Array(sig.match(/../g)!.map(x=>parseInt(x,16)));if(!await crypto.subtle.verify('HMAC',key,signature,new TextEncoder().encode(timestamp+'.'+raw)))fail(401,'signature','Invalid webhook signature.');let payload;try{payload=JSON.parse(raw);}catch{fail(400,'invalid_json','Invalid webhook JSON.');}const a:Actor={id:'website-webhook',tenant:env.WEBHOOK_TENANT,role:'staff',demo:false,requestId:id()};await rateLimit(env,a.tenant+':webhook',60);const result=await intake(env,a,payload);await enqueue(env,a,result.caseId,'intake',result.caseId,{mode:aiConfigured(env)?'live':'offline'});return json(result,201);
}
async function dispatch(request:Request,env:Env,session:{cookie?:string}){
 const url=new URL(request.url),path=url.pathname.replace(/^\/api\/?/,'').split('/').filter(Boolean),method=request.method;
 if(path.join('/')==='health'){try{await stmt(env,'SELECT id FROM cases LIMIT 1').all();return json({status:'ok',database:'ready',mode:env.APP_MODE||'demo',version:'3.7.0',legalCorpusVersion:legalCorpus.version,legalSourceCount:legalCorpus.authorities.length});}catch{return json({status:'degraded',database:'migration_required'},503);}}
 if(path.join('/')==='service/worker')return serviceWorker(request,env);
 if(path[0]==='demo-auth')return demoAuth(request,env);
 if(path[0]==='staff')return staffApi(request,env,path);
 const employee=path[0]==='employee';if(employee)path.shift();
 if(path[0]==='client'&&!employee)return clientIntake(request,env,session,path);
 if(!employee&&path.join('/')==='webhooks/ccia'&&method==='POST')return signedWebhook(request,env);
 const a=employee?await employeeActor(request,env):await actorFor(request,env);session.cookie=a.sessionCookie;await rateLimit(env,a.tenant+':'+(method==='GET'?'read':'write'),method==='GET'?300:120);
 if(method!=='GET'){if(request.headers.get('x-casepilot-action')!=='1')fail(403,'csrf','Missing action header.');const origin=request.headers.get('origin');if(origin&&origin!==url.origin)fail(403,'origin','Cross-origin changes are not allowed.');}
 if(method!=='GET'&&env.APP_MODE==='production'&&env.FIRM_DATA_APPROVED!=='true'&&path[0]!=='demo')fail(503,'firm_approval_required','Production data handling has not been approved by the firm.');
 if(path[0]==='ops'&&path.length>1)return operationsApi(request,env,a,path);
 if(path[0]==='automation'){if(path[1]==='policy'&&['GET','PATCH'].includes(method))return json(await policyRequest(request,env,a));if(path[1]==='approvals'&&method==='GET')return json(await approvals(env,a));if(path[1]==='approvals'&&path[2]&&method==='POST')return json(await decideApproval(request,env,a,path[2]));fail(404,'not_found','Endpoint not found.');}
 if(path[0]==='inbox')return json(await conversationInbox(request,env,a,path));
 if(path[0]==='workspace'&&method==='GET')return json(await workspace(env,a));
 if(path[0]==='me'){const ai=aiSettings(env);return json({userId:a.id,name:a.name,email:a.email,role:a.role,demo:a.demo,employee:!!a.employee,mock:!!a.mock,publicDemo:!!a.publicDemo,people:a.employee?await all(env,'SELECT user_id,display_name,email FROM staff_members WHERE tenant=?',a.tenant):[],provider:ai.ready?ai.provider:'offline',model:ai.model,integrations:{website:!!env.WEBHOOK_SECRET,crm:false,atlas:'ported-bm25',scheduler:env.OPERATIONS_SECRET?'authenticated-service':'console-driven'}});}
 if(path[0]==='legal'){
  if(path[1]==='uploads'){
   if(path.length===2&&method==='GET')return json({uploads:await lawUploads(env,a)});
   if(path.length===2&&method==='POST'){
    requireRole(a,'attorney','admin');
    const file=(await boundedForm(request,'Law Library PDF')).get('file');
    if(!file||typeof file==='string')fail(422,'file_required','Choose a text-readable PDF.');
    const result=await saveLawUpload(env,a,file);
    return json(result,result.duplicate?200:201);
   }
   if(path.length===3&&method==='GET')return openLawUpload(env,a,path[2]);
  }
  if(path[1]==='catalog'&&method==='GET'){
   const catalog=legalCatalog();
   return json(a.demo&&!a.employee?{...catalog,demoResults:legalSearch({query:demoResearchQuestions[0].question})}:catalog);
  }
  if(path[1]==='sources'&&path.length===3&&method==='GET')return json(legalSourcePassages(path[2]));
  if(path[1]==='search'&&method==='POST'){const result=legalSearch(await parseJson(request));await auditStmt(env,a,'legal.searched',legalCorpus.version,null,{results:result.results.length,corpusVersion:legalCorpus.version}).run();return json(result);}
  if(path[1]==='passage'&&method==='GET')return json(resolvePassage(decodeURIComponent(path[2]||'')));
 }
 if(path[0]==='cases'&&path.length===1&&method==='GET'){const list=await all<Case>(env,'SELECT * FROM cases WHERE tenant=? ORDER BY created DESC LIMIT 200',a.tenant);return json({cases:list});}
 if(path[0]==='leads'&&method==='POST'){const input=await parseJson(request);const mode=modeZ.parse(input.mode??'offline');const {mode:_,...lead}=input;const result=await intake(env,a,lead);await enqueue(env,a,result.caseId,'intake',result.caseId,{mode});return json(result,201);}
 if(path[0]==='demo'&&method==='POST'){
  if(!a.demo)fail(403,'demo_only','Demo tools are disabled in production mode.');
  if(path[1]==='workspace'){
   await seedDemoWorkspace(env,a);
   return json({ready:true});
  }
  const input=await parseJson(request),mode=modeZ.parse(input.mode??'offline');
  if(path[1]==='seed'){
   const result=await intake(env,a,demoLead);
   const matter=await getCase(env,a,result.caseId);
   if(matter.email===demoLead.email&&matter.name===demoLead.name)await attachDemoCaseFiles(env,a,matter.id);
   await enqueue(env,a,result.caseId,'intake',result.caseId,{mode});
   return json(result,201);
  }
  if(path[1]==='failure'){
   const c=await getCase(env,a,z.string().parse(input.caseId));
   if(c.email!==demoLead.email)fail(422,'demo_case','Use the fictional demo matter.');
   return json({job:await enqueue(env,a,c.id,'intake','failure-demo:'+id(),{mode:'offline',simulateFailure:true})},202);
  }
  if(path[1]==='documents'){
   const c=await getCase(env,a,z.string().parse(input.caseId));
   if(c.email!==demoLead.email||c.name!==demoLead.name)fail(422,'demo_case','Sample records can only be attached to the fictional Jordan Avery case.');
   if(c.status!=='accepted')fail(409,'intake_gate','Accept intake before uploading medical records.');
   const results=[];
   for(const [index,file] of caseMedicalFiles.entries()){
    const legacy=await fixturePdf(index+1);
    const legacyHash=await sha(legacy.buffer.slice(legacy.byteOffset,legacy.byteOffset+legacy.byteLength) as ArrayBuffer);
    const existing=await one<{id:string}>(env,"SELECT id FROM items WHERE tenant=? AND case_id=? AND kind='document' AND dedupe=?",a.tenant,c.id,legacyHash);
    if(existing){results.push({documentId:existing.id,duplicate:true});continue;}
    const pdf=await file.create();
    results.push(await uploadPdf(env,a,c.id,file.name,pdf.buffer.slice(pdf.byteOffset,pdf.byteOffset+pdf.byteLength) as ArrayBuffer,mode));
   }
   return json({documents:results},201);
  }
 }
 if(path[0]==='jobs'){if(path[1]==='tick'&&method==='POST'){const body=z.object({automatic:z.boolean().default(false)}).strict().parse(await parseJson(request));return json(await tick(env,a,body.automatic));}if(path[2]==='retry'&&method==='POST')return json(await retryJob(env,a,path[1]));if(method==='GET'){
  const [jobs,reviewAlerts]=await Promise.all([
   all(env,'SELECT * FROM jobs WHERE tenant=? ORDER BY created DESC LIMIT 150',a.tenant),
   url.searchParams.has('reviewAlerts')?interventionAlerts(env,a):undefined,
  ]);
  return json({jobs,reviewAlerts});
 }}
 if(path[0]==='ops'&&method==='GET'){const jobs=await all(env,'SELECT status,count(*) count FROM jobs WHERE tenant=? GROUP BY status',a.tenant);const recent=await all(env,'SELECT * FROM audit WHERE tenant=? ORDER BY created DESC,id DESC LIMIT 80',a.tenant);return json({jobs,audit:recent,checks:{database:'connected',objectStorage:!!env.BUCKET,ai:aiConfigured(env)?'configured':'offline',website:env.WEBHOOK_SECRET?'configured, not verified':'not connected',crm:'not connected',scheduler:(await operation(env,a.tenant,'worker'))?.updated||'No unattended worker heartbeat for this workspace',retrieval:'Case-scoped Atlas-derived BM25; pgvector not connected',legalResearch:legalCorpus.authorities.length+' public-source snapshots; no citator; manual attorney checks required'}});}
 if(path[0]!=='cases'||!path[1])fail(404,'not_found','Endpoint not found.');const caseId=path[1],c=await getCase(env,a,caseId);
 if(path[2]==='prior-decisions')return json(await priorDecisions(request,env,a,c,path));
 if(path[2]==='interventions'&&path.length===4&&method==='POST')return json(await resolveReview(request,env,a,caseId,path[3]));
 if(path[2]==='chat'&&path.length===3&&['GET','POST'].includes(method))return json(await matterChat(request,env,a,c));
 if(path.length===2&&method==='GET'){
  const [items,notes,attachments,jobs,ready,audit,interventions]=await Promise.all([
   all<Item>(env,"SELECT * FROM items WHERE case_id=? AND tenant=? AND kind NOT IN ('evidence_attachment','matter_chat','note','prior_decision','intervention') ORDER BY created,id LIMIT 800",caseId,a.tenant),
   all<Item>(env,"SELECT * FROM items WHERE case_id=? AND tenant=? AND kind='note' ORDER BY created,id",caseId,a.tenant),
   all<Item>(env,"SELECT * FROM items WHERE case_id=? AND tenant=? AND kind='evidence_attachment' ORDER BY created,id",caseId,a.tenant),
   all<Job>(env,'SELECT * FROM jobs WHERE case_id=? AND tenant=? ORDER BY created DESC',caseId,a.tenant),
   readiness(env,a,caseId),
   all(env,'SELECT * FROM audit WHERE case_id=? AND tenant=? ORDER BY created DESC,id DESC LIMIT 100',caseId,a.tenant),
   all<Item>(env,`SELECT * FROM items WHERE case_id=? AND tenant=? AND kind='intervention'
    AND (status='pending' OR id IN (SELECT id FROM items WHERE case_id=? AND tenant=? AND kind='intervention'
     AND status='resolved' ORDER BY created DESC,id DESC LIMIT 50)) ORDER BY created DESC,id DESC`,caseId,a.tenant,caseId,a.tenant),
  ]);
  const records=[...items,...notes].sort((a,b)=>a.created.localeCompare(b.created)||a.id.localeCompare(b.id));
  return json({case:c,items:[...records,...attachments].map(itemView),jobs,readiness:ready,audit,interventions:interventions.map(itemView)});
 }
 if(['management','notes','deadlines'].includes(path[2]))return json(await matterWork(request,env,a,caseId,path));
 if(path[2]==='legal'){
  if(path[3]==='search'&&method==='POST'){const body=await parseJson(request);const result=legalSearch({...body,incidentDate:c.incident});await auditStmt(env,a,'legal.searched',legalCorpus.version,caseId,{results:result.results.length,incidentDate:c.incident,asOf:result.asOf}).run();return json(result);}
  if(path[3]==='select'&&method==='POST')return json(await selectLegal(env,a,caseId,await parseJson(request)),201);
  if(path[4]==='review'&&method==='POST')return json(await reviewLegal(env,a,caseId,path[3],await parseJson(request)));
 }
 if(path[2]==='analysis'&&method==='POST'){const input=z.object({eventId:z.string().uuid(),mode:modeZ}).strict().parse(await parseJson(request));return json({job:await enqueue(env,a,caseId,'intake','analysis:'+caseId+':'+input.eventId,{mode:input.mode})},202);}
 if(path[2]==='correction'&&method==='PATCH')return json(await correctCase(request,env,a,caseId));
 if(path[2]==='reopen'&&method==='POST')return json(await reopenCase(request,env,a,caseId));
 if(path[2]==='drafts'&&path[4]==='revoke'&&method==='POST')return json(await revokeDraft(request,env,a,caseId,path[3]));
 if(path[2]==='decision'&&method==='POST'){const body=z.object({version:z.number().int().positive(),decision:z.enum(['accepted','declined']),note:z.string().min(5).max(2000),conflictsReviewed:z.literal(true)}).strict().parse(await parseJson(request));return json(await decideCase(env,a,caseId,body.decision,body.version,body.note));}
 if(path[2]==='tasks'&&path.length===4&&method==='PATCH'){
  const item=await getItem(env,a,caseId,path[3],'task'),input=updateZ.parse(await parseJson(request));
  const {version,status,...fields}=input,body=JSON.parse(item.body);
  const descriptionChanged=fields.description!==undefined&&fields.description!==(body.description??'');
  return json(await updateItem(env,a,item,{...body,...fields},status,version,'evidence.updated',descriptionChanged));
 }
 if(path[2]==='tasks'&&path[4]==='attachments'){
  if(path.length===5&&method==='POST'){
   const task=await getItem(env,a,caseId,path[3],'task');
   const file=(await boundedForm(request,'Evidence')).get('file');
   if(!file||typeof file==='string')fail(422,'file_required','Choose a file to attach.');
   const result=await attachEvidence(env,a,task,file);
   return json(result,result.duplicate?200:201);
  }
  if(path.length===6&&method==='GET'){
   const task=await getItem(env,a,caseId,path[3],'task');
   return downloadEvidence(env,a,task,path[5],url.searchParams.get('preview')==='1');
  }
  if(path.length===7&&path[6]==='process'&&method==='POST'){
   if(c.status!=='accepted')fail(409,'intake_gate','Accept intake before processing medical records.');
   const task=await getItem(env,a,caseId,path[3],'task');
   const attachment=await getItem(env,a,caseId,path[5],'evidence_attachment');
   const file=JSON.parse(attachment.body);
   if(file.taskId!==task.id)fail(404,'not_found','Attachment not found in this folder.');
   if(JSON.parse(task.body).title!==intakeEvidenceTitles.medical||file.contentType!=='application/pdf'){
    fail(422,'medical_pdf','Choose a PDF in the Medical records folder.');
   }
   const input=z.object({mode:modeZ}).strict().parse(await parseJson(request));
   const original=await env.BUCKET.get(file.key);
   if(!original)fail(404,'file_missing','File unavailable.');
   const result=await uploadPdf(env,a,caseId,file.name,await original.arrayBuffer(),input.mode);
   return json(result,result.duplicate?200:201);
  }
 }
 if(path[2]==='documents'&&path.length===3&&method==='POST'){const form=await boundedForm(request);const file=form.get('file');if(!file||typeof file==='string')fail(422,'file_required','Choose a PDF.');const mode=modeZ.parse(form.get('mode')||'offline');return json(await uploadPdf(env,a,caseId,file.name,await file.arrayBuffer(),mode),201);}
 if(path[2]==='documents'&&path[4]==='file'&&method==='GET'){const d=await getItem(env,a,caseId,path[3],'document'),body=JSON.parse(d.body),file=await env.BUCKET.get(body.key);if(!file)fail(404,'file_missing','File unavailable.');await auditStmt(env,a,'document.viewed',d.id,caseId).run();return new Response(file.body,{headers:{'Content-Type':'application/pdf','Content-Disposition':`inline; filename="${body.name}"`,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"sandbox"}});}
 if(path[2]==='documents'&&path[4]==='review'&&method==='POST'){const d=await getItem(env,a,caseId,path[3],'document'),input=z.object({version:z.number().int().positive(),note:z.string().min(5).max(2000),verified:z.literal(true)}).strict().parse(await parseJson(request));if(d.status!=='needs_review')fail(409,'review_gate','Process the document before reviewing it.');const body=JSON.parse(d.body);if(body.warnings?.some((w:string)=>/OCR|No sample-format/.test(w)))fail(422,'incomplete_extraction','This document requires OCR or manual extraction before review can be completed.');return json(await updateItem(env,a,d,{...body,review:{actor:a.id,actorName:a.name,actorEmail:a.email,note:input.note,at:now()}},'reviewed',input.version,'medical.reviewed',true));}
 if(path[2]==='conflicts'&&method==='POST'){
  const conflict=await getItem(env,a,caseId,path[3],'bill_conflict'),input=z.object({version:z.number().int().positive(),note:z.string().min(5).max(2000),decision:z.enum(['retain_existing','use_alternative'])}).strict().parse(await parseJson(request));
  if(conflict.status!=='unresolved'||conflict.version!==input.version)fail(409,'conflict','This invoice conflict has already changed.');
  const content=JSON.parse(conflict.body),bill=await getItem(env,a,caseId,content.existingId,'bill');validateCitations([content.alternative.citation],await sourcesFor(env,a,caseId));
  const token=id(),body={...content,resolution:{...input,actor:a.id,at:now()}},commands=[stmt(env,"UPDATE items SET status='resolved',body=?,version=version+1,token=? WHERE id=? AND tenant=? AND version=? AND status='unresolved' AND EXISTS(SELECT 1 FROM items WHERE id=? AND tenant=? AND version=?)",JSON.stringify(body),token,conflict.id,a.tenant,input.version,bill.id,a.tenant,bill.version)];
  if(input.decision==='use_alternative')commands.push(stmt(env,"UPDATE items SET body=?,version=version+1,token=? WHERE id=? AND tenant=? AND version=? AND EXISTS(SELECT 1 FROM items WHERE id=? AND token=?)",JSON.stringify({...content.alternative,correction:{actor:a.id,note:input.note,at:now()}}),id(),bill.id,a.tenant,bill.version,conflict.id,token));
  commands.push(stmt(env,'UPDATE cases SET revision=revision+1,updated=? WHERE id=? AND tenant=? AND EXISTS(SELECT 1 FROM items WHERE id=? AND token=?)',now(),caseId,a.tenant,conflict.id,token),stmt(env,'INSERT INTO audit (id,tenant,case_id,actor,role,action,resource,detail,request_id,created) SELECT ?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM items WHERE id=? AND token=?)',id(),a.tenant,caseId,a.id,a.role,'invoice.conflict_resolved',conflict.id,JSON.stringify(input),a.requestId,now(),conflict.id,token));const result=await env.DB.batch(commands);if(!result[0].meta.changes)fail(409,'conflict','Invoice data changed during review.');return json({resolved:true});
 }
 if(path[2]==='search'&&method==='POST'){const input=z.object({query:z.string().min(2).max(500)}).strict().parse(await parseJson(request));const results=search(await sourcesFor(env,a,caseId),input.query);await auditStmt(env,a,'evidence.searched',caseId,caseId,{resultCount:results.length}).run();return json({results,state:results.length?'answered':'insufficient_evidence'});}
 if(path[2]==='drafts'&&path.length===3&&method==='POST'){const input=z.object({eventId:z.string().min(1).max(100),mode:modeZ,notes:z.string().max(2000).default('')}).strict().parse(await parseJson(request));const ready=await readiness(env,a,caseId);if(!ready.ready)fail(422,'draft_gate',ready.blockers.join(' '));const resource=await sha(caseId+'|'+input.eventId);const old=await one<Job>(env,"SELECT * FROM jobs WHERE tenant=? AND kind='draft' AND resource=?",a.tenant,resource);if(old){const oldBody=JSON.parse(old.body);if(oldBody.mode!==input.mode||oldBody.notes!==input.notes)fail(409,'idempotency_conflict','This draft request ID was used for different inputs.');return json({job:old,duplicate:true});}return json({job:await enqueue(env,a,caseId,'draft',resource,{mode:input.mode,notes:input.notes})},202);}
 if(path[2]==='drafts'&&path[4]==='review'&&method==='POST'){
  requireRole(a,'attorney');const draft=await getItem(env,a,caseId,path[3],'draft'),body=JSON.parse(draft.body),input=z.object({version:z.number().int().positive(),decision:z.enum(['approved','rejected']),note:z.string().min(5).max(2000)}).strict().parse(await parseJson(request));if(draft.status!=='needs_approval'||draft.version!==input.version)fail(409,'conflict','This draft changed or has already been reviewed.');const ready=await readiness(env,a,caseId);if(body.evidenceRevision!==c.revision||!ready.ready)fail(409,'stale_draft','Evidence changed or is incomplete. Generate a new draft after review.');validateDraftSections(body.sections,await sourcesFor(env,a,caseId),await approvedLegalSources(env,a,caseId));validateAdvice(body.gapDetails,body.gaps,[...await sourcesFor(env,a,caseId),...await approvedLegalSources(env,a,caseId)]);const token=id();const reviewed={...body,review:{actor:a.id,actorName:a.name,actorEmail:a.email,role:a.role,note:input.note,at:now(),decision:input.decision}};
  const results=await env.DB.batch([stmt(env,"UPDATE items SET status=?,body=?,version=version+1,token=? WHERE id=? AND tenant=? AND version=? AND status='needs_approval' AND EXISTS(SELECT 1 FROM cases WHERE id=? AND tenant=? AND revision=?)",input.decision,JSON.stringify(reviewed),token,draft.id,a.tenant,input.version,c.id,a.tenant,c.revision),stmt(env,'INSERT INTO audit (id,tenant,case_id,actor,role,action,resource,detail,request_id,created) SELECT ?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM items WHERE id=? AND token=?)',id(),a.tenant,caseId,a.id,a.role,'draft.'+input.decision,draft.id,JSON.stringify({note:input.note,version:input.version,actorName:a.name,actorEmail:a.email}),a.requestId,now(),draft.id,token)]);if(!results[0].meta.changes)fail(409,'stale_draft','Evidence or draft changed during review.');return json({status:input.decision});
 }
 if(path[2]==='drafts'&&path[4]==='export'&&method==='GET'){
  const draft=await getItem(env,a,caseId,path[3],'draft'),body=JSON.parse(draft.body);
  if(draft.status!=='approved'||body.evidenceRevision!==c.revision||!(await readiness(env,a,caseId)).ready)fail(409,'export_gate','Export requires current evidence and attorney approval.');
  const evidence=await sourcesFor(env,a,caseId),legal=await approvedLegalSources(env,a,caseId),sources=[...evidence,...legal,reviewPolicy];
  validateDraftSections(body.sections,evidence,legal);validateAdvice(body.gapDetails,body.gaps,sources);
  const reference=(ref:{sourceId:string;quote:string})=>{
   const source=sources.find(s=>s.id===ref.sourceId);if(!source)fail(422,'citation_invalid','An export reference is unavailable.');
   if(source.id===reviewPolicy.id)return `[CasePilot evidence review workflow v1 - guidance, not case evidence] "${ref.quote}"`;
   if(isLegalSource(source))return `[${source.name}, ${source.locator}] "${ref.quote}"\nPrimary source: ${source.url}\nCurrent-status check: ${source.review?.method||'not recorded'} (attorney attestation; not an automated citator)`;
   return `[${source.name}, p. ${source.page}] "${ref.quote}"`;
  };
  const text=[...(a.demo?['FICTIONAL DEMO — SIMULATED ATTORNEY APPROVAL']:[]),'ATTORNEY-APPROVED WORK PRODUCT — HUMAN DELIVERY REQUIRED',body.title,
   ...body.sections.flatMap((s:any)=>['\n['+(s.basis||'facts').toUpperCase()+'] '+s.heading,s.text,...s.citations.map(reference)]),
   '\nOpen questions / limitations (not established facts)',...body.gapDetails.flatMap((g:any)=>['[UNCERTAINTY] '+g.text,'Basis: '+g.basis,...g.citations.map(reference)]),
   '\nApproved '+body.review.at+' by '+(body.review.actorName||body.review.actor)+' ('+body.review.actor+')'].join('\n');
  await auditStmt(env,a,'draft.exported',draft.id,caseId).run();
  return new Response(text,{headers:{'Content-Type':'text/plain; charset=utf-8','Content-Disposition':'attachment; filename="casepilot-approved-work-product.txt"','Cache-Control':'no-store'}});
 }

 if(path[2]==='audit'&&method==='GET'){requireRole(a,'admin','attorney');return json({caseId,events:await all(env,'SELECT * FROM audit WHERE tenant=? AND case_id=? ORDER BY created,id LIMIT 5000',a.tenant,caseId)});}
 return fail(404,'not_found','Endpoint not found.');
}
export async function handleApi(request:Request,env:Env):Promise<Response>{
 const session:{cookie?:string}={};let response:Response;
 const client=new URL(request.url).pathname.startsWith('/api/client/');
 const unavailable='Online intake is temporarily unavailable. Please try again or contact the firm directly.';
 try{
  if(!env.DB||!env.BUCKET)response=json({error:{code:'bindings_unavailable',message:client?unavailable:'Database and file storage must be configured.'}},503);
  else response=await dispatch(request,env,session);
 }catch(error){
  if(error instanceof ZodError)response=json({error:{code:'validation',message:client?'Please check your answer and try again.':error.issues.map(i=>i.path.join('.')+': '+i.message).join('; ')}},422);
  else if(error instanceof StaffError)response=json({error:{code:'staff_auth',message:client?unavailable:error.message}},error.status);
  else if(error instanceof AppError){
   let message=error.message;
   if(client){
    if(error.status>=500&&!['firm_approval_required','intake_disabled'].includes(error.code))message=unavailable;
    else if(error.code==='invalid_json')message='We couldn’t read that answer. Please try again.';
    else if(error.code==='csrf')message='Please reload the intake page to continue.';
   }
   response=json({error:{code:error.code,message}},error.status);
  }else{
   console.error(JSON.stringify({event:'api_error',name:error instanceof Error?error.name:'unknown'}));
   response=json({error:{code:'internal',message:client?unavailable:'An unexpected error occurred. Please try again.'}},500);
  }
 }

 if(session.cookie)response.headers.append('Set-Cookie',session.cookie);
 return response;
}
