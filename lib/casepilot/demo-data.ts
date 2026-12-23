import {type Env,type Actor,type Item,id,now,stmt,one,all,itemStmt,auditStmt,sha,getCase,fail} from './base';
import {intake,decideCase} from './intake';
import {getPolicy} from './automation';
import {confirmationMessage,confirmedFieldSources} from './traceability';
import {caseInsuranceFiles,caseMedicalFiles,demoLead,fixtureIncidentReport} from './fixtures';
import {attachEvidence} from './evidence-attachments';
import {intakeEvidenceTitles} from './intake-assessment';
import {enqueue,jobStmt,tick} from './jobs';
import {bicycleAccount,bicycleQuestion} from './demo-questions';
import {seedMatterDemoChat,type DemoTurn} from './matter-chat';

import {demoDay as dateOffset} from './demo-calendar';
const scenarios=[
 {name:'Jordan Avery',email:demoLead.email,kind:'pedestrian',description:demoLead.description,status:'accepted',stage:'demand_preparation',action:'Attorney review of the medical evidence summary',treatment:'Urgent care followed by physical therapy.',location:'Baton Rouge, Louisiana'},
 {name:'Sofia Bennett',email:'sofia.bennett@example.test',kind:'car',description:'Fictional demo: my vehicle was rear-ended at a red light. I have photographs and the incident report number. I visited a clinic for neck discomfort.',status:'pending',stage:'intake',action:'Complete conflict and representation checks',treatment:'One clinic visit; records requested.',location:'Lafayette, Louisiana'},
 {name:'Noah Ellis',email:'noah.ellis@example.test',kind:'truck',description:'Fictional demo: a delivery truck changed lanes and damaged my vehicle. I have dashcam footage and have started physical therapy for shoulder discomfort.',status:'accepted',stage:'investigation',action:'Request carrier identity and preserve dashcam footage',treatment:'Physical therapy underway.',location:'New Orleans, Louisiana'},
 {name:'Amara Hayes',email:'amara.hayes@example.test',kind:'rideshare',description:'Fictional demo: I was a rideshare passenger in a minor collision. I am seeking help understanding what records to gather. No physical injury was reported.',status:'declined',stage:'closed',action:'Declined after simulated scope review; no notice sent',treatment:'None reported.',location:'Baton Rouge, Louisiana'},
 {name:'Leo Parker',email:'leo.parker@example.test',kind:'motorcycle',description:'Fictional demo: I contacted the firm after a motorcycle collision. My inquiry and records were reviewed. The demonstration matter is now administratively complete.',status:'accepted',stage:'closed',action:'Completed demo matter; retention review remains separate',treatment:'Completed reported treatment.',location:'Shreveport, Louisiana'},
];

const bicycleScenario={
 name:'Riley Torres',email:'riley.torres@example.test',kind:'pedestrian',
 description:bicycleAccount+' I took photos and a bystander gave me their number. I’m unsure whether the signal was working.',
 status:'pending',stage:'intake',action:'Preserve crossing photos and verify signal status with the witness',
 treatment:'Urgent care the following morning; records requested.',location:'Baton Rouge, Louisiana',
};
const sampleTurns:DemoTurn[][]=[
 [
  {question:'Which Louisiana law should we look at for the pedestrian collision?',answer:'Start with the Louisiana roadway due-care provision. Compare the intake account with the incident report, signal timing, and sight lines before counsel assesses whether the rule applies.',laws:['la-rs32-214']},
  {question:'What should I cross-check before reviewing the demand?',answer:'Compare the incident report with the intake description. Then review the urgent-care and physical therapy records for chronology and check the related billing statements.',citeMedical:true},
 ],
 [
  {question:'What do we know about the rear-end collision?',answer:'The client reports being stopped at a red light before impact and says photos and a report number are available. Verify that sequence against the report and scene evidence.'},
  {question:'What would connect the reported neck symptoms to the crash?',answer:'Request the first clinic note and compare the stated onset and symptoms with the incident timeline. The intake account provides a lead for that check.'},
 ],
 [
  {question:'Could the delivery company be relevant to this truck case?',answer:'Louisiana’s employer-liability provision is a research lead. Verify the carrier, the driver’s relationship to it, and whether the driver was making a delivery at the time.',laws:['la-cc2320']},
  {question:'What should we preserve first?',answer:'The client reports having dashcam footage. Save the original and use its timing and angles to verify the reported lane change.'},
 ],
 [
  {question:'What did the rideshare passenger report?',answer:'The passenger reported a minor collision and no physical injury. Confirm whether the intake record is complete before routing any new information.'},
  {question:'Which records could clarify how the trip was booked?',answer:'If staff need to verify the trip, request the app receipt and trip ID. The current intake identifies the client as a passenger and gives staff a starting point.'},
 ],
 [
  {question:'What should go into the motorcycle case handoff?',answer:'Record the reported motorcycle collision, the inquiry and records reviewed, and the administrative completion described in the intake account.'},
  {question:'What should staff verify before archiving?',answer:'Check the closure documentation and any outstanding record requests. The intake account describes the file as administratively complete.'},
 ],
 [
  {question:bicycleQuestion,answer:'Research La. R.S. 32:194 for how vehicle-driver duties can apply to cyclists on a highway, and La. R.S. 32:212 for crosswalk right-of-way when signals are absent or out of operation. The roadway due-care rule in La. R.S. 32:214 is another lead. Verify the crossing, signal status, and applicable rules with counsel.',laws:['la-rs32-194','la-rs32-212','la-rs32-214']},
  {question:'Would it matter if the signal was working?',answer:'Yes. The cited crosswalk provision addresses absent or inoperative signals. This intake leaves the signal status open, so ask the witness and check for signal records or footage before assessing right-of-way.',laws:['la-rs32-212']},
  {question:'Which evidence should we request first?',answer:'Preserve the reported crossing photos and contact the bystander. Check whether either can establish the signal status, where the pedestrian entered, and the direction the bicycle approached from.'},
 ],
];

export async function attachDemoCaseFiles(env:Env,a:Actor,caseId:string,includeMedical=true){
 const tasks=await all<Item>(env,"SELECT * FROM items WHERE tenant=? AND case_id=? AND kind='task'",a.tenant,caseId);
 const byTitle=new Map(tasks.map(task=>[JSON.parse(task.body).title,task]));
 const filesByTask=[
  [intakeEvidenceTitles.incident,[{name:'Fictional incident report.pdf',create:fixtureIncidentReport}]],
  [intakeEvidenceTitles.coverage,caseInsuranceFiles],
  [intakeEvidenceTitles.medical,includeMedical?caseMedicalFiles:[]],
 ] as const;
 for(const [title,files] of filesByTask){
  const task=byTitle.get(title);
  if(!task)continue;
  for(const {name,create} of files){
   const bytes=await create();
   const buffer=bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength) as ArrayBuffer;
   await attachEvidence(env,a,task,new File([buffer],name,{type:'application/pdf'}));
  }
 }
}

export async function seedDemoWorkspace(env:Env,a:Actor){
 if(!a.demo||a.employee||env.APP_MODE==='production')fail(403,'demo_only','Sample conversations are available in the demo workspace.');
 const instant=Date.now(),day=dateOffset(0,instant);
 const done=()=>one(env,"SELECT 1 FROM operation_state WHERE tenant=? AND key='mock-calendar-v1' AND json_extract(body,'$.day')>=?",a.tenant,day);
 if(await done())return;
 const token=id();
 const lease=await stmt(env,`INSERT INTO operation_state (tenant,key,body,updated) VALUES (?,'mock-seed-lease',?,?)
  ON CONFLICT(tenant,key) DO UPDATE SET body=excluded.body,updated=excluded.updated WHERE operation_state.updated<?`,
  a.tenant,token,new Date(Date.now()+120_000).toISOString(),now()).run();
 if(!lease.meta.changes)fail(409,'demo_seed_pending','The demo is loading in another tab. Try again in a moment.');
 try{
  if(await done())return;
  if(!await one(env,"SELECT 1 FROM operation_state WHERE tenant=? AND key='mock-chat-workload-v1'",a.tenant)){
   await seedDemoWorkload(env,a);
   await seedScenario(env,a,bicycleScenario,scenarios.length);
   for(const [index,turns] of sampleTurns.entries()){
    const lead=await one<{case_id:string}>(env,'SELECT case_id FROM leads WHERE tenant=? AND event=?',a.tenant,'mock-workload-v1:'+index);
    if(lead)await seedMatterDemoChat(env,a,await getCase(env,a,lead.case_id),turns);
   }
   await stmt(env,"INSERT INTO operation_state(tenant,key,body,updated) VALUES(?,'mock-chat-workload-v1','{}',?) ON CONFLICT(tenant,key) DO NOTHING",a.tenant,now()).run();
  }
  await refreshDemoCalendar(env,a,instant);
 }finally{
  await stmt(env,"DELETE FROM operation_state WHERE tenant=? AND key='mock-seed-lease' AND body=?",a.tenant,token).run();
 }
}

async function seedDemoWorkload(env:Env,a:Actor){
 if(await one(env,"SELECT body FROM operation_state WHERE tenant=? AND key='mock-workload-v1'",a.tenant)){
  if(await one(env,"SELECT key FROM operation_state WHERE tenant=? AND key='mock-case-files-v1'",a.tenant))return;
  const seeded=await one<{case_id:string}>(env,'SELECT case_id FROM leads WHERE tenant=? AND event=?',a.tenant,'mock-workload-v1:0');
  if(seeded)await attachDemoCaseFiles(env,a,seeded.case_id,false);
  await markDemoFilesSeeded(env,a);
  return;
 }
 // Stable intake events and unique item keys make retries non-destructive. Existing
 // demo decisions and notes are never overwritten on a later sign-in.
 for(const [index,scenario] of scenarios.entries())await seedScenario(env,a,scenario,index);
 // Two confirmed exceptions exercise both approval and rejection on first use.
 for(const [i,name] of ['Isla Reed','Oliver Quinn'].entries()){
  const cid=await sha(a.tenant+':mock-approval-v1:'+i);
  if(await one(env,'SELECT id FROM conversations WHERE id=?',cid))continue;
  const fields={name,email:`${name.toLowerCase().replace(' ','.')}@example.test`,phone:'225-555-015'+i,kind:'other',incident:dateOffset(-5),description:'Fictional demo inquiry: I am unsure which type of matter this is and would prefer to discuss the details with staff.',location:'Baton Rouge, Louisiana',treatment:'Prefer to discuss with staff'};
  const confirmation=confirmationMessage(cid,1,fields),policy=await getPolicy(env,a.tenant);
  const state={fields,messages:[{id:cid+':welcome',role:'assistant',kind:'question',text:'Please review these fictional intake details before confirming.'},confirmation],fieldSources:confirmedFieldSources(confirmation),mode:'offline',tools:[],confirmed:{eventId:'chat:'+cid,source:'consultation',name,email:fields.email,phone:fields.phone,kind:'other',incident:fields.incident,description:fields.description+'\nLocation: '+fields.location+'\nMedical care: '+fields.treatment,consent:true},awaitingReview:true,synthetic:true};
  await env.DB.batch([stmt(env,'INSERT INTO conversations(id,tenant,visitor,body,created,updated) VALUES(?,?,?,?,?,?)',cid,a.tenant,'fixture:'+cid,JSON.stringify(state),now(),now()),stmt(env,"INSERT INTO automation_approvals(id,tenant,conversation_id,status,policy_version,reason,created) VALUES(?,?,?,'pending',?,?,?)",id(),a.tenant,cid,policy.version,'Supervised exception: client explicitly requested staff help with uncertain details.',now())]);
 }
 // Run only this isolated synthetic workload. Seed one reviewed evidence bundle
 // and a draft awaiting an attorney, through the existing processing engine.
 for(let i=0;i<12;i++){const r=await tick(env,a);if(!r.processed)break;}
 const jordan=await one<{id:string;revision:number}>(env,'SELECT id,revision FROM cases WHERE tenant=? AND email=?',a.tenant,demoLead.email);
 if(jordan&&!await one(env,"SELECT id FROM items WHERE case_id=? AND kind='draft'",jordan.id)){
  const docs=await all<Item>(env,"SELECT * FROM items WHERE tenant=? AND case_id=? AND kind='document'",a.tenant,jordan.id);
  if(docs.length===2&&docs.every(d=>d.status==='needs_review')){
   for(const doc of docs)await env.DB.batch([stmt(env,"UPDATE items SET status='reviewed',body=?,version=version+1 WHERE id=? AND status='needs_review'",JSON.stringify({...JSON.parse(doc.body),review:{actor:'mock-fixture-reviewer',actorName:'Seeded demo reviewer',note:'Synthetic pre-reviewed fixture for the demo. No real medical verification.',at:now()}}),doc.id),auditStmt(env,a,'demo.medical_review_seeded',doc.id,jordan.id,{synthetic:true}),stmt(env,'UPDATE cases SET revision=revision+1 WHERE id=?',jordan.id)]);
   // Item IDs are global, so each isolated browser needs its own stable draft ID.
   const starterDraftId=await sha(a.tenant+':mock-starter-draft-v1');
   await enqueue(env,a,jordan.id,'draft',starterDraftId,{mode:'offline',notes:'Prepare a factual medical evidence summary for attorney review.'});await tick(env,a);
  }
 }
 await stmt(env,"INSERT INTO operation_state(tenant,key,body,updated) VALUES(?,'mock-workload-v1',?,?) ON CONFLICT(tenant,key) DO NOTHING",a.tenant,JSON.stringify({synthetic:true,completedAt:now()}),now()).run();
 await markDemoFilesSeeded(env,a);
}

async function seedScenario(env:Env,a:Actor,s:typeof scenarios[number],index:number){
 const eventId='mock-workload-v1:'+index;
 const existing=await one<{case_id:string;incident:string}>(env,'SELECT c.id AS case_id,c.incident FROM leads l JOIN cases c ON c.id=l.case_id WHERE l.tenant=? AND l.event=?',a.tenant,eventId);
 const incident=existing?.incident??(index===0?demoLead.incident:dateOffset(-12-index*3));
 const result=existing?{caseId:existing.case_id}:await intake(env,a,{eventId,source:'consultation',name:s.name,email:s.email,phone:'225-555-01'+String(40+index),kind:s.kind,incident,description:s.description,consent:true});
 const cid=await sha(a.tenant+':'+eventId+':conversation');
 const recorded=await one(env,"SELECT 1 FROM items WHERE tenant=? AND case_id=? AND kind='client_conversation' AND json_extract(body,'$.synthetic')=1",a.tenant,result.caseId);
 if(!recorded){
  const fields={name:s.name,email:s.email,phone:'225-555-01'+String(40+index),kind:s.kind,incident,description:s.description,location:s.location,treatment:s.treatment};
  const confirmation=confirmationMessage(cid,1,fields);
  const messages=[{id:cid+':welcome',role:'assistant',kind:'question',text:'Welcome to CCIA’s fictional intake. Please describe what happened. This conversation does not create representation.'},{id:cid+':account',role:'user',text:s.description},{id:cid+':question',role:'assistant',kind:'question',text:'Thank you. Where did this happen, and have you received medical care?'},{id:cid+':care',role:'user',text:s.location+'. '+s.treatment},{id:cid+':review',role:'assistant',kind:'question',text:'Please confirm your contact details and permission for staff to follow up.'},confirmation];
  const staffReplies=[{id:cid+':staff',text:s.action+'.',actor:'fixture:maya',name:'Maya Chen',at:now(),simulated:true}];
  const transcript={fields,messages,staffReplies,fieldSources:confirmedFieldSources(confirmation),collectionSources:{},mode:'offline',tools:['save_intake_progress'],submittedAt:now(),synthetic:true};
  await env.DB.batch([stmt(env,'INSERT INTO conversations(id,tenant,visitor,body,case_id,created,updated) VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING',cid,a.tenant,'fixture:'+cid,JSON.stringify(transcript),result.caseId,now(),now()),itemStmt(env,a,result.caseId,'client_conversation',cid,'submitted',transcript),itemStmt(env,a,result.caseId,'management','matter','active',{owner:index===0?'Elliot Brooks':'Maya Chen',stage:s.stage,priority:index===2?'urgent':'normal',nextContact:s.stage==='closed'?'':dateOffset(index===2?-1:1),nextAction:s.action}),itemStmt(env,a,result.caseId,'note','mock-handoff','recorded',{category:'case_note',text:'FICTIONAL DEMO · '+s.action+'. No real communication, filing, or representation has occurred.',actor:a.id,actorName:'Maya Chen (demo)',at:now()})]);
  const tasks=await all<Item>(env,"SELECT * FROM items WHERE tenant=? AND case_id=? AND kind='task'",a.tenant,result.caseId);
  for(const [taskIndex,task] of tasks.entries()){const body=JSON.parse(task.body);await stmt(env,'UPDATE items SET status=?,body=? WHERE id=? AND tenant=?',s.stage==='closed'?'not_applicable':index===0&&body.title==='Medical records and itemized bills'?'received':'requested',JSON.stringify({...body,owner:'Maya Chen',due:index===2&&taskIndex===0?dateOffset(-1):body.due,notes:s.stage==='closed'?'Synthetic administrative closure; no real evidence collection.':'Fictional evidence coordination; staff follow-up required.'}),task.id,a.tenant).run();}
  const matter=await getCase(env,a,result.caseId);
  if(s.status!=='pending'&&matter.status==='pending'&&matter.version===1)await decideCase(env,a,result.caseId,s.status,matter.version,'Seeded simulated staff review: fictional identity, scope and conflict checks recorded for demonstration only.');
 }
 await jobStmt(env,a,result.caseId,'intake',result.caseId,{mode:'offline'}).run();
 if(index===0){
  for(const {name,create} of caseMedicalFiles){
   const bytes=await create(),documentId=id(),key=`mock/${await sha(a.tenant)}/${documentId}.pdf`;
   const hash=await sha(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength) as ArrayBuffer);
   if(await one(env,"SELECT 1 FROM items WHERE tenant=? AND case_id=? AND kind='document' AND dedupe=?",a.tenant,result.caseId,hash))continue;
   await env.BUCKET.put(key,bytes,{httpMetadata:{contentType:'application/pdf'}});
   await env.DB.batch([itemStmt(env,a,result.caseId,'document',hash,'queued',{name,key,sha:hash,bytes:bytes.length,pages:0,warnings:[],mode:'offline'},documentId),jobStmt(env,a,result.caseId,'medical',documentId,{mode:'offline'}),stmt(env,'UPDATE cases SET revision=revision+1 WHERE id=? AND tenant=?',result.caseId,a.tenant)]);
  }
  await attachDemoCaseFiles(env,a,result.caseId,false);
 }
}

async function markDemoFilesSeeded(env:Env,a:Actor){
 await stmt(env,"INSERT INTO operation_state(tenant,key,body,updated) VALUES(?,'mock-case-files-v1','{}',?) ON CONFLICT(tenant,key) DO NOTHING",a.tenant,now()).run();
}

async function refreshDemoCalendar(env:Env,a:Actor,instant:number){
 const rows=await all<{case_id:string,event:string}>(env,
  "SELECT case_id,event FROM leads WHERE tenant=? AND event LIKE 'mock-workload-v1:%'",a.tenant);
 const batch=[];
 for(const [index,scenario] of [...scenarios,bicycleScenario].entries()){
  const caseId=rows.find(row=>row.event==='mock-workload-v1:'+index)?.case_id;
  if(!caseId)continue;
  const owner=index===0?'Elliot Brooks':'Maya Chen';
  if(scenario.stage!=='closed'){
   const due=dateOffset(index===2?-1:index===5?1:0,instant);
   // Any staff save increments version, including edits that clear a date.
   batch.push(stmt(env,`UPDATE items SET body=json_set(body,'$.nextContact',?)
    WHERE tenant=? AND case_id=? AND kind='management' AND dedupe='matter' AND version=1`,due,a.tenant,caseId));
   const eventId='mock-followup-v1';
   batch.push(itemStmt(env,a,caseId,'deadline',eventId,'open',{
    eventId,title:'Demo reminder · '+scenario.action,owner,due,basis:'Fictional internal reminder only',synthetic:true
   }),stmt(env,`UPDATE items SET body=json_set(body,'$.due',?)
    WHERE tenant=? AND case_id=? AND kind='deadline' AND dedupe=? AND status='open' AND version=1`,due,a.tenant,caseId,eventId));
  }
  if(scenario===bicycleScenario){
   const sourceId='demo-crossing-account';
   batch.push(itemStmt(env,a,caseId,'intervention','mock-signal-v1','pending',{
    workflow:'intake',usage:{provider:'offline',model:'demo'},trigger:'Fictional intake review',
    question:'How should staff clarify the crossing signal status?',
    context:'Riley mentions photographs and a witness but is unsure whether the signal worked.',
    sources:[{id:sourceId,name:'Riley Torres · fictional intake',label:'Client account',text:scenario.description}],
    citations:[{sourceId,quote:scenario.description}],
    options:[
     {title:'Request the original crossing photos',preference:65,pros:['May show the signal and capture time.'],cons:['The signal may be outside the frame.']},
     {title:'Ask for a witness account',preference:35,pros:['Adds another perspective.'],cons:['The witness may not recall the signal.']}
    ]
   }));
  }
  batch.push(itemStmt(env,a,caseId,'prior_decision','mock-archive-v1','approved',{
   title:'Demo archive · '+scenario.kind+' intake',topics:scenario.kind+' collision evidence intake follow-up',
   decision:scenario.action+'.',reasoning:scenario.description+' '+scenario.treatment,
   exceptions:'Fictional training example. Review the current facts independently.',
   source:{type:'archive',reference:'Training file '+(index+1),record:scenario.description,transcript:scenario.treatment},
   proposedBy:'Maya Chen (demo)',approval:{actor:'Elliot Brooks (simulated)',date:now(),note:'Synthetic training example only.'}
  }));
 }
 batch.push(stmt(env,`INSERT INTO operation_state(tenant,key,body,updated) VALUES(?,'mock-calendar-v1',?,?)
  ON CONFLICT(tenant,key) DO UPDATE SET body=excluded.body,updated=excluded.updated`,a.tenant,JSON.stringify({day:dateOffset(0,instant)}),now()));
 await env.DB.batch(batch);
}
