import {z} from 'zod';
import {type Env,type Actor,type Case,type Item,all,one,stmt,id,now,sha,fail,getCase,parseJson,requireRole,auditStmt} from './base';
import {tick} from './jobs';
import {processMatterChatUpdate} from './matter-chat';
import {aiSettings} from './ai-transport';
import {authConfigured} from '../staff/supabase';

const encode=(value:unknown)=>new TextEncoder().encode(JSON.stringify(value));
type State={key:string;body:string;updated:string};
export async function saveOperation(env:Env,tenant:string,key:string,body:unknown){await stmt(env,'INSERT INTO operation_state(tenant,key,body,updated) VALUES(?,?,?,?) ON CONFLICT(tenant,key) DO UPDATE SET body=excluded.body,updated=excluded.updated',tenant,key,JSON.stringify(body),now()).run();}
export async function operation(env:Env,tenant:string,key:string){const row=await one<State>(env,'SELECT key,body,updated FROM operation_state WHERE tenant=? AND key=?',tenant,key);return row?{...JSON.parse(row.body),updated:row.updated}:null;}

// D1 batch captures a transactionally consistent matter snapshot. Document keys
// are immutable. Each copied file is hash checked; the manifest is written last.
export async function createSnapshot(env:Env,a:Actor,caseId:string){
 await getCase(env,a,caseId);
 const queries=[['cases','id'],['items','case_id'],['jobs','case_id'],['leads','case_id'],['audit','case_id'],['conversations','case_id']] as const;
 const rows=await env.DB.batch(queries.map(([table,column])=>stmt(env,`SELECT * FROM ${table} WHERE tenant=? AND ${column}=?`,a.tenant,caseId)));
 const tables=Object.fromEntries(queries.map(([table],i)=>[table,rows[i].results]));
 const snapshotId=id(),prefix=`recovery/${await sha(a.tenant)}/${snapshotId}`;
 const documents=(tables.items as Item[]).filter(row=>row.kind==='document'||row.kind==='evidence_attachment');
 if(documents.length>100||encode(tables).length>8000000)fail(422,'snapshot_limit','This matter exceeds the bounded recovery export. Use the operator backup procedure.');
 const objects:{documentId:string;key:string;copy:string;sha256:string;bytes:number}[]=[];
 for(const doc of documents){
  const data=JSON.parse(doc.body),object=await env.BUCKET.get(data.key);
  if(!object)fail(503,'snapshot_file','An original evidence file is missing. Snapshot was not completed.');
  const bytes=await object.arrayBuffer(),hash=await sha(bytes);
  if(hash!==data.sha)fail(503,'snapshot_integrity','An original evidence file failed its integrity check.');
  const copy=prefix+'/'+doc.id+'.'+(data.extension??'pdf');
  await env.BUCKET.put(copy,bytes,{httpMetadata:{contentType:data.contentType??'application/pdf'}});
  objects.push({documentId:doc.id,key:data.key,copy,sha256:hash,bytes:bytes.byteLength});
 }
 const manifest={format:'casepilot-matter-snapshot',version:1,id:snapshotId,tenant:a.tenant,caseId,capturedAt:now(),tables,objects};
 const bytes=encode(manifest),key=prefix+'/manifest.json';await env.BUCKET.put(key,bytes,{httpMetadata:{contentType:'application/json'}});
 const record={id:snapshotId,caseId,capturedAt:manifest.capturedAt,key,sha256:await sha(bytes.buffer),documents:objects.length,bytes:objects.reduce((n,o)=>n+o.bytes,bytes.length)};
 await saveOperation(env,a.tenant,'snapshot:'+snapshotId,record);
 await saveOperation(env,a.tenant,'case-snapshot:'+caseId,{id:snapshotId,capturedAt:manifest.capturedAt});
 await auditStmt(env,a,'recovery.snapshot_created',snapshotId,caseId,{documents:objects.length,manifestSha:record.sha256}).run();
 return record;
}

// NDJSON streams one evidence file at a time. No browser-visible object storage keys or
// unauthenticated download links. Offline restoration never touches live data.
export async function exportSnapshot(env:Env,a:Actor,snapshotId:string){
 const record=await operation(env,a.tenant,'snapshot:'+snapshotId);if(!record)fail(404,'snapshot_missing','Snapshot not found.');
 const stored=await env.BUCKET.get(record.key);if(!stored)fail(404,'snapshot_missing','Snapshot unavailable.');
 const bytes=await stored.arrayBuffer();if(await sha(bytes)!==record.sha256)fail(503,'snapshot_integrity','Snapshot manifest failed its integrity check.');
 const manifest=JSON.parse(new TextDecoder().decode(bytes));if(manifest.tenant!==a.tenant)fail(404,'snapshot_missing','Snapshot not found.');
 await auditStmt(env,a,'recovery.snapshot_exported',snapshotId,record.caseId).run();
 let cursor=-1;
 const stream=new ReadableStream({async pull(controller){
  try{
   if(cursor===-1){controller.enqueue(new TextEncoder().encode(JSON.stringify({type:'manifest',manifest,sha256:record.sha256})+'\n'));cursor=0;return;}
   if(cursor===manifest.objects.length){controller.close();return;}
   const file=manifest.objects[cursor++],object=await env.BUCKET.get(file.copy);if(!object)throw new Error('Snapshot file unavailable.');
   const data=await object.arrayBuffer();if(await sha(data)!==file.sha256)throw new Error('Snapshot PDF failed integrity check.');
   let binary='';const array=new Uint8Array(data);for(let n=0;n<array.length;n+=32768)binary+=String.fromCharCode(...array.subarray(n,n+32768));
   controller.enqueue(new TextEncoder().encode(JSON.stringify({type:'object',documentId:file.documentId,data:btoa(binary)})+'\n'));
  }catch(e){controller.error(e);}
 }});
 return new Response(stream,{headers:{'Content-Type':'application/x-ndjson','Content-Disposition':`attachment; filename="CasePilot-recovery-${snapshotId}.ndjson"`,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
}

export async function readinessReport(env:Env,a:Actor){
 const ai=aiSettings(env);
 const worker=await operation(env,a.tenant,'worker'),snapshot=await one<State>(env,"SELECT key,body,updated FROM operation_state WHERE tenant=? AND key LIKE 'snapshot:%' ORDER BY updated DESC LIMIT 1",a.tenant);
 const checks=[
  {key:'staffAccess',label:'Individual staff access',ready:authConfigured(env),detail:'Configuration check; actual administrator and attorney sign-in must also be tested.'},
  {key:'ai',label:'Live AI',ready:ai.ready,detail:ai.provider==='grok'?'Grok selected. Review live job results to verify xAI availability.':env.GEMINI_RELAY_URL?'Signed Singapore gateway configured; review actual job results.':'Review actual provider jobs; a key alone does not prove availability.'},
  {key:'worker',label:'Unattended processing',ready:!!worker&&Date.now()-Date.parse(worker.updated)<180000&&worker.status==='ok',detail:worker?'Last successful request: '+worker.updated:'No authenticated background-worker heartbeat yet.'},
  {key:'recovery',label:'Matter recovery snapshots',ready:!!snapshot,detail:snapshot?'Latest snapshot: '+snapshot.updated+'. Same-bucket copy; independent disaster backup still required.':'No completed snapshot yet.'},
  {key:'scanner',label:'Upload malware scanning',ready:!!(env.PDF_SCANNER_URL&&env.PDF_SCANNER_TOKEN),detail:'An approved scanning service is required for production uploads; configuration alone is not a scan result.'},
  {key:'firm',label:'Firm data-processing approval',ready:env.FIRM_DATA_APPROVED==='true',detail:'A responsible firm administrator must approve hosting, AI terms, retention and incident ownership before real client use.'},
 ];
 const dead=await one<{n:number}>(env,"SELECT count(*) n FROM jobs WHERE tenant=? AND status='dead'",a.tenant);
 const overdue=await one<{n:number}>(env,"SELECT count(*) n FROM jobs WHERE tenant=? AND status IN ('queued','retry') AND due<?",a.tenant,Date.now()-300000);
 return {productionReady:false,mode:env.APP_MODE||'demo',checks,worker,alerts:{deadJobs:dead?.n||0,overdueJobs:overdue?.n||0},limits:['Scanned PDFs require reviewed OCR.','Legal sources require independent attorney checks.','Snapshot exports omit staff identities, sessions and unsubmitted intake; external Auth and full database disaster recovery need separate procedures.','External alert delivery and independent security review remain required.']};
}

export async function operationsApi(request:Request,env:Env,a:Actor,path:string[]){
 if(path[1]==='readiness'&&request.method==='GET')return Response.json(await readinessReport(env,a),{headers:{'Cache-Control':'no-store'}});
 requireRole(a,'admin');
 if(path[1]==='snapshots'){
  if(path.length===2&&request.method==='GET')return Response.json({snapshots:(await all<State>(env,"SELECT key,body,updated FROM operation_state WHERE tenant=? AND key LIKE 'snapshot:%' ORDER BY updated DESC LIMIT 30",a.tenant)).map(row=>{const {key:_,...record}=JSON.parse(row.body);return record;})},{headers:{'Cache-Control':'no-store'}});
  if(path.length===2&&request.method==='POST'){const body=z.object({caseId:z.string().uuid()}).strict().parse(await parseJson(request));return Response.json(await createSnapshot(env,a,body.caseId),{status:201,headers:{'Cache-Control':'no-store'}});}
  if(path[3]==='export'&&request.method==='GET')return exportSnapshot(env,a,z.string().uuid().parse(path[2]));
 }
 if(path[1]==='hold'&&request.method==='POST'){
  const body=z.object({caseId:z.string().uuid(),hold:z.boolean(),note:z.string().min(5).max(1000)}).strict().parse(await parseJson(request));await getCase(env,a,body.caseId);
  await saveOperation(env,a.tenant,'hold:'+body.caseId,{hold:body.hold,note:body.note,actor:a.id});await auditStmt(env,a,'retention.hold_changed',body.caseId,body.caseId,{hold:body.hold,note:body.note}).run();return Response.json({saved:true});
 }
 if(path[1]==='retention'&&request.method==='GET'){
  const days=Number(env.RETENTION_DAYS||0);const holds=await all<State>(env,"SELECT key,body,updated FROM operation_state WHERE tenant=? AND key LIKE 'hold:%'",a.tenant);
  const matters=days>0?await all<Case>(env,'SELECT * FROM cases WHERE tenant=? AND updated<?',a.tenant,new Date(Date.now()-days*86400000).toISOString()):[];
  return Response.json({dryRun:true,days:days||null,deletionEnabled:false,candidates:matters.filter(c=>!holds.some(h=>h.key==='hold:'+c.id&&JSON.parse(h.body).hold)).map(c=>({caseId:c.id,updated:c.updated})),holds:holds.map(h=>({caseId:h.key.slice(5),...JSON.parse(h.body)}))},{headers:{'Cache-Control':'no-store'}});
 }
 fail(404,'not_found','Operations endpoint not found.');
}

export async function serviceWorker(request:Request,env:Env){
 if(request.method!=='POST')fail(405,'method','POST required.');
 if(!env.OPERATIONS_SECRET||env.OPERATIONS_SECRET.length<32||!env.STAFF_TENANT)fail(503,'worker_unconfigured','Background processing is not configured.');
 const supplied=request.headers.get('authorization')||'';if(await sha(supplied)!==await sha('Bearer '+env.OPERATIONS_SECRET))fail(401,'service_auth','Background-worker authentication required.');
 if(env.APP_MODE==='production'&&env.FIRM_DATA_APPROVED!=='true')fail(503,'firm_approval_required','Production data handling has not been approved by the firm.');
 const body=z.object({action:z.enum(['tick','snapshot','monitor']).default('tick')}).strict().parse(await parseJson(request,1000));
 const a:Actor={id:'service:worker',tenant:env.STAFF_TENANT,role:'staff',demo:env.APP_MODE!=='production',requestId:id()};
 try{
  if(body.action==='tick'){
   const result=await tick(env,a,true);
   const chatUpdated=!result.processed&&!('awaitingEmployee' in result)&&await processMatterChatUpdate(env,a);
   const processed=result.processed||chatUpdated;
   await saveOperation(env,a.tenant,'worker',{status:'ok',processed,result:'status' in result?result.status:chatUpdated?'matter_chat_updated':'idle'});
   return Response.json({ok:true,processed},{headers:{'Cache-Control':'no-store'}});
  }
  if(body.action==='snapshot'){
   const candidate=await one<{id:string}>(env,"SELECT c.id FROM cases c LEFT JOIN operation_state s ON s.tenant=c.tenant AND s.key='case-snapshot:'||c.id WHERE c.tenant=? AND (s.updated IS NULL OR s.updated<?) ORDER BY coalesce(s.updated,''),c.created LIMIT 1",a.tenant,new Date(Date.now()-86400000).toISOString());
   if(candidate)await createSnapshot(env,a,candidate.id);
   return Response.json({ok:true,captured:!!candidate},{headers:{'Cache-Control':'no-store'}});
  }
  const report=await readinessReport(env,a);await saveOperation(env,a.tenant,'monitor',{checkedAt:now(),...report.alerts});return Response.json({ok:true,...report.alerts},{headers:{'Cache-Control':'no-store'}});
 }catch(e){await saveOperation(env,a.tenant,'worker-error',{status:'error',at:now()});throw e;}
}
