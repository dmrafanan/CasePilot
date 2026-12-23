'use client';
import {demoDay} from '../lib/casepilot/demo-calendar';
import {useCallback,useEffect,useRef,useState} from 'react';
import {useDialogAccessibility} from './use-dialog-accessibility';
import WorkspaceSettings from './workspace-settings';
import IntakeAssessment from './intake-assessment';
import IntakeTriageSummary from './intake-triage';
import {gradeIntake} from '../lib/casepilot/intake-triage';
import {intakeAssessment,intakeEvidenceTitles} from '../lib/casepilot/intake-assessment';
import {AssistanceStatements,CitationScope,References} from './assistance-references';
import {reviewPolicy} from '../lib/casepilot/review-guidance';
import AutomationSettings from './automation-settings';
import OperationsReadiness from './operations-readiness';
import EvalsDashboard from './evals-dashboard';
import {DailyWorkspace,MatterManagement,MatterNotes} from './staff-workspace';
import LegalResearch from './legal-research';
import ConversationInbox from './conversation-inbox';
import MatterCorrections from './matter-corrections';
import MatterChat from './matter-chat';
import {HumanInterventions,InterventionQueue,type InterventionRecord} from './human-interventions';
import type {InterventionAlert} from '../lib/casepilot/intervention-records';
import PriorDecisions from './prior-decisions';
import EvidenceViewer,{type EvidencePreview} from './evidence-viewer';
import {ArrowUpRight,ArrowRight,Check,CheckCircle2,ChevronRight,ClipboardList,FileText,FolderOpen,LayoutDashboard,Plus,Search,ShieldCheck,Activity,BellRing,Upload,Scale,AlertCircle,RefreshCw,Download,ExternalLink,Eye,X,Play,Users,BookOpen,LoaderCircle,MessageSquare,Menu,Settings2,ClipboardCheck} from 'lucide-react';
type Item={id:string;kind:string;status:string;version:number;created:string;body:Record<string,any>};
type Matter={id:string;name:string;email:string;phone:string;kind:string;incident:string;description:string;source:string;status:string;revision:number;version:number;created:string};
type Detail={case:Matter;interventions:InterventionRecord[];items:Item[];jobs:any[];audit:any[];readiness:{ready:boolean;blockers:string[]}};
const kindName=(s:string)=>s.replaceAll('_',' ').replace(/\b\w/g,x=>x.toUpperCase());
const inquirySources: Partial<Record<string, string>> = {check_my_case:'Check My Case',consultation:'Consultation',staff:'Staff entered'};
const money=(n:number)=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(n/100);
const date=(s:string)=>new Date(s.includes('T')?s:s+'T12:00:00').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'});
function Badge({value}:{value:string}){return <span className={'badge '+value}>{kindName(value)}</span>}
export default function Page({employee=false}:{employee?:boolean}){
 const [me,setMe]=useState<any>(null),[view,setView]=useState('today'),[role,setRole]=useState('staff'),[offlineSample,setOfflineSample]=useState(false),[cases,setCases]=useState<Matter[]>([]),[selected,setSelected]=useState(''),[detail,setDetail]=useState<Detail|null>(null),[tab,setTab]=useState('overview'),[message,setMessage]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(''),[ops,setOps]=useState<any>(null),[filter,setFilter]=useState(''),[results,setResults]=useState<any[]|null>(null),[query,setQuery]=useState(''),[source,setSource]=useState<any>(null),[modal,setModal]=useState<{title:string;description:string;label:string;action:(note:string)=>Promise<unknown>}|null>(null),[note,setNote]=useState(''),[reviewConfirmed,setReviewConfirmed]=useState(false),[initial,setInitial]=useState(true);
 const [navOpen,setNavOpen]=useState(false),[mobile,setMobile]=useState(false),[approvalTarget,setApprovalTarget]=useState(''),[caseStatus,setCaseStatus]=useState('all'),[folder,setFolder]=useState(''),[evidencePreview,setEvidencePreview]=useState<EvidencePreview>();
 const [reviewAlerts,setReviewAlerts]=useState<InterventionAlert[]>([]);
 const lastReviewAlerts=useRef(''),lastActiveJobs=useRef('');
 const openMatterTab=(next:string,taskId='')=>{setTab(next==='medical'?'evidence':next);setFolder(next==='medical'?'medical':next==='evidence'?taskId:'');};
 const signedIn=!!me;
 const aiConfigured=me?.provider==='gemini'||me?.provider==='grok';
 const providerLabel=me?.provider==='grok'||me?.model?.startsWith('grok-')?'Grok':'Gemini';
 const mode=aiConfigured&&!(me?.demo&&offlineSample)?'live':'offline';
 const working=useRef(false),selectedRef=useRef(selected);selectedRef.current=selected;
 const api=useCallback(async(path:string,method='GET',body?:unknown)=>{const form=body instanceof FormData;const r=await fetch((employee?'/api/employee':'/api')+path,{method,headers:{'x-casepilot-action':'1','x-demo-role':role,...(body&&!form?{'Content-Type':'application/json'}:{})},body:body?(form?body:JSON.stringify(body)) as BodyInit:undefined});if(!r.headers.get('content-type')?.includes('application/json'))throw new Error('The workspace could not be reached. Please refresh and try again.');const data:any=await r.json();if(!r.ok)throw new Error(data.error?.message||'Request failed.');return data;},[role,employee]);
 const loadedDay=useRef('');
 const demoBootstrap=useRef<Promise<unknown>|null>(null);
 const refresh=useCallback(async()=>{const m=await api('/me');if(m.demo&&!m.employee){
  if(loadedDay.current!==demoDay()){loadedDay.current=demoDay();demoBootstrap.current=null;}
  demoBootstrap.current??=api('/demo/workspace','POST').catch(error=>{demoBootstrap.current=null;throw error;});
  await demoBootstrap.current;
 }const c=await api('/cases');setCases(c.cases);setMe(m);if(!m.demo||m.employee||m.mock)setRole(m.role);if(selectedRef.current){const caseId=selectedRef.current;const d=await api('/cases/'+caseId);if(selectedRef.current===caseId)setDetail(d);}if(view==='operations')setOps(await api('/ops'));},[api,view]);
 useEffect(()=>{
  if(!me?.demo||me.employee)return;
  const roll=()=>{if(!document.hidden&&loadedDay.current!==demoDay())void refresh().catch(e=>{loadedDay.current='';setError(e.message);});};
  const timer=setInterval(roll,30000);
  document.addEventListener('visibilitychange',roll);
  return()=>{clearInterval(timer);document.removeEventListener('visibilitychange',roll);};
 },[me?.demo,me?.employee,refresh]);
 const action=async(label:string,fn:()=>Promise<unknown>,success='Saved.')=>{setBusy(label);setError('');setMessage('');try{await fn();await refresh();setMessage(success);}catch(e){setError((e as Error).message);}finally{setBusy('');}};
 useEffect(()=>{const params=new URLSearchParams(window.location.search),c=params.get('case'),v=params.get('view'),t=params.get('tab');if(v&&['today','inbox','cases','intake','library','automation','approvals','operations','evals','guide','settings'].includes(v))setView(v);if(c){setSelected(c);if(!v)setView('cases');}if(t&&['overview','notes','evidence','medical','legal','drafts','prior-decisions','activity'].includes(t))openMatterTab(t,params.get('folder')||'');document.documentElement.dataset.density=localStorage.getItem('casepilot-density')||'comfortable';document.documentElement.dataset.motion=localStorage.getItem('casepilot-motion')||'system';},[]);
 useEffect(()=>{setNavOpen(false);},[view,selected]);
 useEffect(()=>{window.scrollTo({top:0,behavior:'instant'});},[view,selected,tab]);
 useEffect(()=>{const media=window.matchMedia('(max-width: 760px)');const update=()=>setMobile(media.matches);update();media.addEventListener('change',update);return()=>media.removeEventListener('change',update);},[]);
 useEffect(()=>{if(!navOpen)return;const close=(e:KeyboardEvent)=>{if(e.key==='Escape'){setNavOpen(false);document.getElementById('navigation-toggle')?.focus();}};document.addEventListener('keydown',close);return()=>document.removeEventListener('keydown',close);},[navOpen]);
 useEffect(()=>{if(initial)return;const url=new URL(window.location.href);if(selected)url.searchParams.set('case',selected);else url.searchParams.delete('case');url.searchParams.set('view',view);if(view==='cases'&&selected)url.searchParams.set('tab',tab);else url.searchParams.delete('tab');if(view==='cases'&&selected&&tab==='evidence'&&folder)url.searchParams.set('folder',folder);else url.searchParams.delete('folder');window.history.replaceState(null,'',url.pathname+url.search);},[selected,view,tab,folder,initial]);
 useEffect(()=>{refresh().then(()=>setInitial(false)).catch(e=>{setError(e.message);setInitial(false);});},[refresh]);
 useEffect(()=>{let active=true;if(signedIn&&selected)api('/cases/'+selected).then(d=>{if(active){setDetail(d);setResults(null);}}).catch(e=>{if(active)setError(e.message);});return()=>{active=false;};},[selected,api,signedIn]);
 useEffect(()=>{
  if(!signedIn)return;
  let active=true;
  async function poll(){
   if(working.current)return;
   working.current=true;
   try{
    const q=await api('/jobs?reviewAlerts=1');
    if(!active)return;
    const alerts:InterventionAlert[]=q.reviewAlerts||[];
    const key=JSON.stringify(alerts);
    const changed=key!==lastReviewAlerts.current;
    lastReviewAlerts.current=key;
    if(changed)setReviewAlerts(alerts);
    const activeJobs=q.jobs.filter((job:{status:string})=>['queued','retry','running'].includes(job.status));
    const jobsKey=JSON.stringify(activeJobs.map((job:{id:string;status:string})=>[job.id,job.status]));
    const jobsChanged=lastActiveJobs.current!==jobsKey;
    lastActiveJobs.current=jobsKey;
    if(activeJobs.length){
     const result=await api('/jobs/tick','POST',{automatic:true});
     if(active&&(result.processed||changed||jobsChanged))await refresh();
    }else if(changed||jobsChanged)await refresh();
   }catch(e){if(active)setError((e as Error).message);}
   finally{working.current=false;}
  }
  const timer=setInterval(poll,3000);
  return ()=>{active=false;clearInterval(timer);};
 },[api,refresh,signedIn]);
 const seed=()=>action('Loading demo',async()=>{const r=await api('/demo/seed','POST',{mode});setSelected(r.caseId);selectedRef.current=r.caseId;setView('cases');openMatterTab('overview');},'Fictional lead and case PDFs loaded. The intake worker will prepare a staff summary.');
 const askReview=(title:string,description:string,label:string,fn:(note:string)=>Promise<unknown>)=>{setNote('');setReviewConfirmed(false);setModal({title,description,label,action:fn});};
 const items=(kind:string)=>detail?.items.filter(i=>i.kind===kind)||[];
 const pending=cases.filter(c=>c.status==='pending').length,accepted=cases.filter(c=>c.status==='accepted').length;
 const activeJobs=detail?.jobs.filter(j=>['queued','retry','running'].includes(j.status))||[];
 const openReviewCase=(caseId:string)=>{
  setSelected(caseId);
  selectedRef.current=caseId;
  openMatterTab('overview');
  setView('cases');
 };
 const reviewCount=reviewAlerts.reduce((total,alert)=>total+alert.openCount,0);
 const currentReviews=detail?.case.id===selected?detail.interventions||[]:[];
 const intakeHeld=currentReviews.some(review=>review.status==='pending'&&review.body.workflow==='intake');
 const selectCase=(c:Matter)=>{setSelected(c.id);openMatterTab('overview');setView('cases');};
 const sourceById=(id:string)=>items('page').find(p=>p.id===id)?.body||(()=>{const r=items('legal_authority').find(i=>i.body.passage.id===id);return r?{...r.body.passage,name:r.body.authority.title,documentId:r.body.authority.id,kind:'legal_authority',url:r.body.authority.url}:undefined;})();
 const showCitation=(citation:any)=>setSource({...sourceById(citation.sourceId),quote:citation.quote});
 const download=async(path:string,name:string)=>{const r=await fetch((employee?'/api/employee':'/api')+path,{headers:{'x-demo-role':role}});if(!r.ok){const e:any=await r.json();throw new Error(e.error.message);}const blob=await r.blob();const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
 const assistanceSources=[...items('page').map(p=>({...p.body,kind:'case_document',url:`${employee?'/api/employee':'/api'}/cases/${selected}/documents/${p.body.documentId}/file#page=${p.body.page}`})),...items('legal_authority').map(i=>({...i.body.passage,name:i.body.authority.title,url:i.body.authority.url})),reviewPolicy];
 const docs=items('document'),bills=items('bill'),drafts=items('draft').sort((a,b)=>b.created.localeCompare(a.created));
 const renderIntakeAssessment = () => {
  if (!detail || detail.case.status === 'declined' || items('management').some(item => item.body.stage === 'closed')) return null;
  const conversation = detail.case.status === 'pending' && items('client_conversation')
   .filter(item => item.status === 'submitted')
   .sort((a,b) => b.created.localeCompare(a.created) || b.id.localeCompare(a.id))[0];
  return <>
   {conversation && <IntakeTriageSummary triage={gradeIntake(conversation.body.fields, true)} phone={conversation.body.fields?.phone}/>}
   <IntakeAssessment
    assessment={intakeAssessment(detail.case.incident, detail.items)}
    matterUrl={`${employee ? '/api/employee' : '/api'}/cases/${detail.case.id}`}
    onMedical={() => openMatterTab('medical')}
    onCitation={showCitation}
   />
  </>;
 };
 const renderOverview=()=> <><div className="case-hero"><div><div className="eyebrow">{kindName(detail!.case.kind)} · {inquirySources[detail!.case.source]||'Intake'}</div><h2>{detail!.case.name}</h2><p>Incident {date(detail!.case.incident)} <span className="dot">•</span> Opened {date(detail!.case.created)}</p></div><Badge value={detail!.case.status}/></div>{renderIntakeAssessment()}<div className="two-col"><section className="card" id="intake-client-account" tabIndex={-1}><div className="section-title"><ClipboardList size={18}/><h3>Client account</h3><span className="muted tiny">Unverified</span></div><p className="body-copy">{detail!.case.description}</p><div className="contact"><div><span>Email</span><p>{detail!.case.email}</p></div><div><span>Phone</span><p>{detail!.case.phone}</p></div></div></section><section className="card"><div className="section-title"><ShieldCheck size={18}/><h3>Human intake review</h3></div><p className="body-copy">Confirm identity, representation status, and adverse parties. Complete the firm’s conflict check before accepting this matter.</p>{detail!.case.status==='pending'?<div className="button-row"><button className="primary" disabled={!!busy||intakeHeld} onClick={()=>askReview('Accept intake','Confirm that a person reviewed this lead, contact information, representation status, and conflicts. This records staff acceptance.','Accept matter',n=>api('/cases/'+selected+'/decision','POST',{version:detail!.case.version,decision:'accepted',note:n,conflictsReviewed:true}))}>Review & accept <ArrowRight size={15}/></button><button className="ghost danger" disabled={!!busy||intakeHeld} onClick={()=>askReview('Decline intake','Record the reason for this human decision. No notice will be sent to the client.','Record decline',n=>api('/cases/'+selected+'/decision','POST',{version:detail!.case.version,decision:'declined',note:n,conflictsReviewed:true}))}>Decline</button></div>:<p className="success-line"><CheckCircle2 size={17}/> Human decision recorded in the audit trail.</p>}</section></div>{items('analysis').sort((a,b)=>b.created.localeCompare(a.created)||b.id.localeCompare(a.id)).slice(0,1).map(i=><section className="card" key={i.id}><div className="section-title"><h3>Intake assistant</h3><button className="secondary small" disabled={!!busy} onClick={()=>action('Refreshing cited summary',()=>api('/cases/'+selected+'/analysis','POST',{eventId:crypto.randomUUID(),mode}),'Cited intake analysis queued. Processing follows the current automation mode.')}>Refresh cited summary</button></div>{i.body.traceabilityVersion===1?<CitationScope citations={[...i.body.summary,...i.body.missing,...i.body.nextSteps].flatMap((s:any)=>s.citations)} sources={i.body.sources}><AssistanceStatements statements={i.body.summary} sources={i.body.sources}/><div className="two-col plain"><div><h4>Questions for staff</h4><AssistanceStatements statements={i.body.missing} sources={i.body.sources}/></div><div><h4>Suggested next steps</h4><AssistanceStatements statements={i.body.nextSteps} sources={i.body.sources}/></div></div></CitationScope>:<p className="warning-text">This older analysis has no recorded source references. Refresh the cited summary before relying on it.</p>}<p className="muted tiny">References verify where text came from, not whether the interpretation is correct. Staff review is required.</p></section>)}<section className="card"><div className="section-title"><FolderOpen size={18}/><h3>Case progress</h3></div><div className="stages">{[['Intake accepted',detail!.case.status==='accepted'],['Evidence folders',items('task').length>0],['Medical reviewed',docs.length>0&&docs.every(d=>d.status==='reviewed')],['Attorney approval',drafts.some(d=>d.status==='approved'&&d.body.evidenceRevision===detail!.case.revision)]].map(([text,done],i)=><div key={String(text)} className={done?'stage done':'stage'}><span>{done?<Check size={15}/>:i+1}</span><p>{text}</p></div>)}</div></section></>;
 const renderEvidence=()=>{
  const tasks=items('task');
  const medicalTask=tasks.find(task=>task.body.title===intakeEvidenceTitles.medical);
  const attachments=items('evidence_attachment');
  const indexedHashes=new Set(docs.map(doc=>doc.body.sha).filter(Boolean));
  const medicalAttachments=attachments.filter(file=>file.body.taskId===medicalTask?.id&&!indexedHashes.has(file.body.sha));
  const folders=[
   ...tasks.filter(task=>task!==medicalTask).map(task=>({
    id:task.id,
    title:task.body.title===intakeEvidenceTitles.coverage?'Insurance & claims':task.body.title,
    task,files:attachments.filter(file=>file.body.taskId===task.id),
   })),
   {id:'medical',title:'Medical records',task:medicalTask,files:medicalAttachments},
  ];
  const order=[intakeEvidenceTitles.incident,'Insurance & claims','Medical records','Client account and witness contacts'];
  const priority=(title:string)=>{const index=order.indexOf(title);return index<0?order.length:index;};
  folders.sort((a,b)=>priority(a.title)-priority(b.title)||a.title.localeCompare(b.title));
  const current=folders.find(entry=>entry.id===folder||entry.task?.id===folder);
  if(!current)return <>
   <div className="section-heading"><div><h2>Evidence</h2><p>Open a folder to view or upload files.</p></div></div>
   <ul className="evidence-folders" aria-label="Evidence folders">{folders.map(entry=>{
    const count=entry.files.length+(entry.id==='medical'?docs.length:0);
    return <li key={entry.id}><button type="button" className="card evidence-folder" onClick={()=>setFolder(entry.id)}>
     <FolderOpen size={22} aria-hidden="true"/><span><strong>{entry.title}</strong><small>{count===1?'1 file':count+' files'}</small></span><ChevronRight size={18} aria-hidden="true"/>
    </button></li>;
   })}</ul>
  </>;
  const task=current.task;
  const medical=current.id==='medical';
  const canProcess=medical&&detail!.case.status==='accepted';
  const casePath='/cases/'+selected;
  const taskPath=task?casePath+'/tasks/'+task.id:'';
  const processDocument=(file:File)=>{
   const body=new FormData();
   body.set('file',file);
   body.set('mode',mode);
   return action('Uploading medical record',()=>api(casePath+'/documents','POST',body),'PDF queued for processing.');
  };
  const upload=(file:File)=>{
   if(canProcess&&(file.type==='application/pdf'||/\.pdf$/i.test(file.name)))return processDocument(file);
   const body=new FormData();
   body.set('file',file);
   return action('Uploading evidence',()=>api(taskPath+'/attachments','POST',body),'Evidence file saved.');
  };
  return <>
   <nav className="evidence-breadcrumb" aria-label="Evidence location"><button type="button" className="text-button" onClick={()=>setFolder('')}>Evidence</button><ChevronRight size={15} aria-hidden="true"/><span aria-current="page">{current.title}</span></nav>
   <div className="section-heading"><div><h2>{current.title}</h2></div><div className="button-row">
    {medical&&me?.demo&&<button type="button" className="secondary" disabled={!!busy||!canProcess} onClick={()=>action('Adding sample PDFs',()=>api('/demo/documents','POST',{caseId:selected,mode}),'Sample PDFs are ready or queued for processing.')}><Plus size={15}/> Sample PDFs</button>}
    {(task||canProcess)&&<label className="primary evidence-upload"><Upload size={15}/> Upload file
     <input aria-label={'Upload file to '+current.title} type="file" accept={task?'.pdf,.jpg,.jpeg,.png,.webp':'application/pdf'} disabled={!!busy} onChange={event=>{
      const file=event.currentTarget.files?.[0];
      event.currentTarget.value='';
      if(file)void upload(file);
     }}/>
    </label>}
   </div></div>
   {medical&&<p className="evidence-upload-note muted">{canProcess?(mode==='live'?`Text PDFs are sent to ${providerLabel} for extraction. Other supported files are stored in the folder.`:'Text PDFs use the offline sample parser. Other supported files are stored in the folder.'):'You can upload records now. PDF processing becomes available after intake is accepted.'}</p>}
   <section className="card evidence-file-list" aria-label={'Files in '+current.title}>
    {current.files.length===0&&(!medical||docs.length===0)?sampleMatter?<article><h3>{current.title} · Demo intake worksheet</h3><p>{detail!.case.name} · {date(detail!.case.incident)}</p><p>{medical?detail!.items.find(i=>i.kind==='client_conversation')?.body.fields?.treatment:detail!.case.description}</p><p>{task?.body.description||task?.body.title}</p><small>Based on the fictional intake. Supporting file still requested.</small></article>:<Empty icon={<FileText/>} title="This folder is empty" text="Upload a file when you have one to add."/>:
     <ul>{current.files.map(file=><li className="evidence-file" key={file.id}>
      <div className="evidence-file-main"><FileText size={19} aria-hidden="true"/><strong>{file.body.name}</strong></div>
      <div className="button-row">
       <button type="button" className="secondary small" onClick={()=>setEvidencePreview({path:taskPath+'/attachments/'+file.id,name:file.body.name})} aria-label={'Preview '+file.body.name}><Eye size={15}/> Preview</button>
       {canProcess&&file.body.contentType==='application/pdf'&&<button type="button" className="secondary small" disabled={!!busy} onClick={()=>action('Queuing medical PDF',()=>api(taskPath+'/attachments/'+file.id+'/process','POST',{mode}),'PDF queued for processing.')}>Process PDF</button>}
       <button type="button" className="text-button" disabled={!!busy} onClick={()=>action('Downloading evidence',()=>download(taskPath+'/attachments/'+file.id,file.body.name),'Download started.')} aria-label={'Download '+file.body.name}><Download size={15}/> Download</button>
      </div>
     </li>)}
     {medical&&docs.map(doc=><li className="evidence-file" key={doc.id}>
      <div className="evidence-file-main"><FileText size={19} aria-hidden="true"/><strong>{doc.body.name}</strong><Badge value={doc.status}/></div>
      <div className="button-row">
       <button type="button" className="secondary small" onClick={()=>setEvidencePreview({path:casePath+'/documents/'+doc.id+'/file',name:doc.body.name})} aria-label={'Preview '+doc.body.name}><Eye size={15}/> Preview</button>
       {doc.status==='needs_review'&&<button type="button" className="secondary small" onClick={()=>askReview('Review medical extraction','Compare every treatment event, invoice amount, patient identity, and source page against the original PDF. Explain any uncertainty in your review note.','Confirm review',note=>api(`${casePath}/documents/${doc.id}/review`,'POST',{version:doc.version,note,verified:true}))}>Review extraction <Check size={14}/></button>}
      </div>
      {(doc.body.warningDetails?.length>0||doc.body.warnings?.length>0)&&<details className="evidence-file-notes">
       <summary>Extraction notes</summary>
       {doc.body.warningDetails?<AssistanceStatements statements={doc.body.warningDetails} sources={assistanceSources}/>:doc.body.warnings.map((warning:string)=><p key={warning} className="warning-text">Review notice (legacy · no reference): {warning}</p>)}
      </details>}
     </li>)}</ul>}
   </section>
   {medical&&docs.length>0&&<details className="card evidence-folder-review">
    <summary>Treatment chronology, itemized bills &amp; search</summary>
    {renderMedicalReview()}
   </details>}
   {task&&<TaskEditor key={task.id+':'+task.version} item={task} disabled={!!busy}
    onSave={body=>action('Saving folder details',()=>api(taskPath,'PATCH',body),'Evidence folder updated.')}/>}
  </>;
 };
 const renderMedicalReview=()=> <><div className="two-col"><section className="card"><div className="section-title"><Activity size={18}/><h3>Treatment chronology</h3><span className="counter">{items('event').length}</span></div><div className="timeline">{items('event').sort((a,b)=>a.body.date.localeCompare(b.body.date)).map(e=><article key={e.id}><time>{date(e.body.date)}</time><h4>{e.body.provider}</h4><p>{e.body.summary}</p><button className="citation" onClick={()=>showCitation(e.body.citation)}>View source · p. {sourceById(e.body.citation.sourceId)?.page} <ArrowUpRight size={12}/></button></article>)}</div></section><section className="card"><div className="section-title"><ClipboardList size={18}/><h3>Itemized medical bills</h3></div><div className="bill-total"><span>Extracted subtotal</span><strong>{money(bills.reduce((s,b)=>s+b.body.amountCents,0))}</strong><small>Not a damages assessment · duplicate invoices excluded</small></div>{bills.map(b=><div className="bill-row" key={b.id}><div><strong>{b.body.provider}</strong><small>{b.body.invoice} · {date(b.body.date)}</small><button className="citation" onClick={()=>showCitation(b.body.citation)}>Source page <ArrowUpRight size={12}/></button></div><strong>{money(b.body.amountCents)}</strong></div>)}</section></div>{items('bill_conflict').filter(c=>c.status==='unresolved').map(c=><section className="notice warning" key={c.id}><AlertCircle/><div><strong>Conflicting invoice requires review</strong><p>Existing amount: {money(bills.find(b=>b.id===c.body.existingId)?.body.amountCents||0)} · Alternative: {money(c.body.alternative.amountCents)}. Compare the source invoices before deciding.</p><div className="button-row"><button className="citation" onClick={()=>showCitation(c.body.alternative.citation)}>Alternative source <ArrowUpRight size={12}/></button><button className="secondary small" onClick={()=>askReview('Use corrected invoice','Compare original and alternative source invoices. This replaces the retained amount with the cited alternative and invalidates previous drafts.','Use alternative amount',n=>api(`/cases/${selected}/conflicts/${c.id}`,'POST',{version:c.version,note:n,decision:'use_alternative'}))}>Use alternative amount</button></div><button className="secondary" onClick={()=>askReview('Resolve invoice conflict','Review both source invoices. This decision retains the existing invoice amount and excludes the conflicting copy.','Retain existing invoice',n=>api(`/cases/${selected}/conflicts/${c.id}`,'POST',{version:c.version,note:n,decision:'retain_existing'}))}>Review conflict</button></div></section>)}<section className="card"><div className="section-title"><Search size={18}/><h3>Search medical records</h3></div><form className="search-form" onSubmit={e=>{e.preventDefault();void action('Searching evidence',async()=>{const r=await api(`/cases/${selected}/search`,'POST',{query});setResults(r.results);},'Search complete.');}}><input aria-label="Evidence search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="e.g. shoulder pain, therapy, imaging" minLength={2} required/><button className="primary" disabled={!!busy}>Search <Search size={15}/></button></form>{results&&<div className="results">{results.length?results.map(r=><button className="result" key={r.id} onClick={()=>setSource(r)}><strong>{r.name} · page {r.page}</strong><p>{r.text.slice(0,250)}…</p><span className="citation">Open source <ArrowUpRight size={12}/></span></button>):<p className="muted">No matching medical records found.</p>}</div>}</section></>;
 const sampleMatter=me?.demo&&!me.employee&&detail?.items.some(i=>i.kind==='client_conversation'&&i.body.synthetic);
 const renderDrafts=()=> <><div className="section-heading"><div><h2>Drafting & attorney review</h2><p>Evidence-grounded working drafts. Approval is tied to the exact evidence revision.</p></div><button className="primary" disabled={!!busy||!detail!.readiness.ready} onClick={()=>askReview('Prepare a working draft','Add drafting instructions or revision notes. The draft will remain pending until an attorney reviews it.','Generate draft',n=>api(`/cases/${selected}/drafts`,'POST',{eventId:crypto.randomUUID(),mode,notes:n}))}><Plus size={16}/> Generate draft</button></div>{!detail!.readiness.ready&&<div className="notice warning"><ShieldCheck size={18}/><div><strong>Preparation gate</strong>{detail!.readiness.blockers.map(b=><p key={b}>{b}</p>)}</div></div>}{drafts.length===0?sampleMatter?<section className="card"><h3>Intake summary · Demo preview</h3><p>{detail!.case.name} · {date(detail!.case.incident)}</p><p>{detail!.case.description}</p><p>Next step — {detail!.items.find(i=>i.kind==='management')?.body.nextAction}</p><small>Client account only. This preview cannot be approved or exported.</small></section>:<Empty icon={<Scale/>} title="Ready when the evidence is" text="Review the medical records to unlock a cited working draft. Only an attorney can approve it."/>:drafts.map(d=>{const stale=d.body.evidenceRevision!==detail!.case.revision;return <CitationScope key={d.id} citations={[...d.body.sections.flatMap((s:any)=>s.citations),...(d.body.gapDetails||[]).flatMap((s:any)=>s.citations)]} sources={assistanceSources}><section className="card draft"><div className="section-title"><h3>{d.body.title}</h3><Badge value={stale?'stale':d.status}/></div><div className="draft-meta"><span>Evidence revision {d.body.evidenceRevision}</span><span>{d.body.usage?.provider} · {d.body.usage?.model}</span><span>{date(d.created)}</span></div><div className="draft-watermark">ATTORNEY WORK PRODUCT · PRELIMINARY</div>{d.body.sections.map((s:any,i:number)=><article className="draft-section" key={i}><span className={'draft-basis '+(s.basis||'facts')}>{s.basis==='law'?'Legal authority':s.basis==='analysis'?'Proposed analysis':'Case evidence'}</span><h4>{s.heading}</h4><p>{s.text}<References citations={s.citations} sources={assistanceSources}/></p></article>)}<div className="open-issues"><h4>Open questions for counsel</h4>{d.body.gapDetails?<AssistanceStatements statements={d.body.gapDetails} sources={assistanceSources}/>:<p className="warning-text">Legacy open issues have no supporting references. Generate a new cited draft before approval or export.</p>}</div>{d.body.review&&<div className="review-record"><ShieldCheck size={16}/><span>{kindName(d.body.review.decision)} by {d.body.review.actorName||d.body.review.actor} · {d.body.review.role} · {date(d.body.review.at)} · {d.body.review.note}</span></div>}<div className="draft-actions">{d.status==='needs_approval'&&!stale&&(role==='attorney'?<><button className="primary" onClick={()=>askReview('Approve this draft','Confirm that you reviewed the cited facts, unresolved issues, wording, and current evidence. Approval unlocks export, never automatic delivery.','Approve draft',n=>api(`/cases/${selected}/drafts/${d.id}/review`,'POST',{version:d.version,decision:'approved',note:n}))}><ShieldCheck size={16}/> Approve</button><button className="secondary danger" onClick={()=>askReview('Reject this draft','Record specific revision requests. Generate a new draft with those notes after rejecting.','Reject draft',n=>api(`/cases/${selected}/drafts/${d.id}/review`,'POST',{version:d.version,decision:'rejected',note:n}))}>Request revision</button></>:<p className="muted tiny"><ShieldCheck size={14}/> Awaiting an attorney. {me?.mock?'Switch to Elliot’s demo account to review.':me?.demo&&!me?.employee?'Use the demo role selector to review.':'An employee with Attorney access must review this draft.'}</p>)}{d.status==='approved'&&!stale&&<button className="primary" onClick={()=>action('Exporting draft',()=>download(`/cases/${selected}/drafts/${d.id}/export`,'CasePilot-approved-work-product.txt'),'Approved work product exported. Delivery remains a human action.')}><Download size={16}/> Export approved draft</button>}{d.status==='approved'&&role==='attorney'&&<button className="secondary danger" disabled={!!busy} onClick={()=>askReview('Withdraw draft approval','Record why this approval is being withdrawn. Export will be blocked; generate a revised draft for a new review.','Withdraw approval',n=>api(`/cases/${selected}/drafts/${d.id}/revoke`,'POST',{version:d.version,reason:n}))}>Withdraw approval</button>}{d.body.revocation&&<p className="warning-text">Approval withdrawn: {d.body.revocation.reason}</p>}{stale&&<p className="warning-text">Evidence changed. Generate a new draft for fresh attorney approval.</p>}</div></section></CitationScope>;})}</>;
 useDialogAccessibility(!!(modal||source||(mobile&&navOpen)),useCallback(()=>{if(!busy){setModal(null);setSource(null);setNavOpen(false);}},[busy]));
 const navigation=[['today','Overview',LayoutDashboard],['inbox','AI inbox',MessageSquare],['cases','Cases & tickets',FolderOpen],['library','Law library',BookOpen],['approvals','Approval queue',ClipboardCheck],['automation','AI automation',ShieldCheck],['operations','Operations',Activity],['settings','Settings',Settings2]] as const;
 const currentSection=view==='evals'?'operations':view;
 const secondaryLabels:Record<string,string>={intake:'New inquiry',evals:'AI evaluations',guide:'Demo guide'};
 const currentLabel=secondaryLabels[view]||navigation.find(n=>n[0]===view)?.[1]||'Workspace';
 const initials=(me?.name||'CasePilot').split(' ').map((n:string)=>n[0]).join('').slice(0,2).toUpperCase();
 return <div className="app-shell"><a className="skip-link" href="#main-content">Skip to content</a>{navOpen&&<button className="nav-backdrop" aria-label="Close navigation" onClick={()=>setNavOpen(false)}/>}
 <aside id="workspace-navigation" inert={mobile&&!navOpen} role={mobile&&navOpen?'dialog':undefined} aria-modal={mobile&&navOpen?true:undefined} aria-label="Workspace navigation" className={'sidebar '+(navOpen?'is-open':'')}><a href={employee?'/staff':'/'} className="brand"><div className="brand-mark"><Scale size={25}/></div><div><strong>CasePilot<span> AI</span></strong><small>CCIA LEGAL WORKSPACE</small></div></a><div className="firm-switch"><span className="firm-monogram">C</span><div><strong>CCIA Law Firm</strong><small>{me?.demo?'Demo workspace':'Firm workspace'}</small></div><ShieldCheck size={15}/></div><div className="workspace-label">WORKSPACE</div><nav aria-label="Workspace">{navigation.map(([v,label,Icon])=><div key={v}>{v==='approvals'&&<div className="workspace-label nav-group-label">MANAGE & OVERSIGHT</div>}<button aria-current={view===v?'page':currentSection===v?'location':undefined} className={currentSection===v?'nav-link active':'nav-link'} onClick={()=>{setView(v);setNavOpen(false);setError('');}}><Icon size={18}/>{label}{v==='cases'&&<span>{cases.length}</span>}</button></div>)}</nav><div className="sidebar-bottom"><div className="sidebar-trust"><ShieldCheck size={18}/><div><strong>Intelligence with integrity.</strong><p>AI assists. Your team decides.</p></div></div><a className="workspace-user" href="/staff?switch=1"><span>{initials}</span><div><strong>{me?.name||'CCIA CasePilot'}</strong><small>{me?.mock?'Demo · ':''}{kindName(me?.role||role)}</small></div><ChevronRight size={14}/></a></div></aside>
 <main inert={mobile&&navOpen}><header className="topbar"><div className="topbar-start"><button id="navigation-toggle" className="icon-button mobile-menu" aria-label={navOpen?'Close navigation':'Open navigation'} aria-expanded={navOpen} aria-controls="workspace-navigation" onClick={()=>setNavOpen(!navOpen)}><Menu size={22}/></button><div className="breadcrumb"><span>Workspace</span><ChevronRight size={13}/><strong>{currentLabel}</strong></div></div><div className="header-controls"><button aria-label="Find a matter" className="global-search" onClick={()=>{setSelected('');setDetail(null);setView('cases');requestAnimationFrame(()=>document.querySelector<HTMLInputElement>('[aria-label="Filter matters"]')?.focus());}}><Search size={16}/><span>Find a matter</span></button><span className="connection"><i/>{mode==='live'?`Live ${providerLabel}`:aiConfigured?'Offline sample':'Offline ready'}</span>{me?.demo&&!me?.employee&&!me?.mock&&<label className="role-select"><span>Demo role</span><select aria-label="Demo role" value={role} onChange={e=>setRole(e.target.value)}><option value="staff">Staff</option><option value="attorney">Attorney</option><option value="admin">Admin</option></select></label>}{me?.mock?<><a className="text-button account-switch" href="/staff?switch=1">Switch account</a><button className="text-button sign-out" onClick={async()=>{await fetch('/api/demo-auth',{method:'POST',headers:{'Content-Type':'application/json','x-casepilot-action':'1'},body:JSON.stringify({action:'logout'})});window.location.assign('/staff');}}>Sign out</button></>:me?.employee?<><a className="text-button" href="/staff/team" hidden={me.role!=='admin'}>Team access</a><button className="text-button" onClick={async()=>{await fetch('/api/staff/auth',{method:'POST',headers:{'Content-Type':'application/json','x-casepilot-action':'1'},body:JSON.stringify({action:'logout'})});window.location.assign('/staff');}}>Sign out</button></>:<a className="text-button" href="/staff">Staff sign in</a>}<a href="/staff?switch=1" className="avatar" aria-label="Account and role">{initials}</a></div></header>
 <div className="demo-banner"><span className="demo-tag">{me?.demo?'DEMO WORKSPACE':'WORKSPACE'}</span><span>{me?.mock?'Fictional clients. Real workflows. No messages or filings are sent.':me?.employee?(me.demo?'Staff evaluation · Use fictional information only.':'Staff workspace · Human approval required.'):me?.demo?'Your private demo workspace · Use fictional details only.':'Private case workspace · Human approval required.'}</span></div>
 <div className="page-content" id="main-content" tabIndex={-1}>{error&&<div className="toast error" role="alert"><AlertCircle size={18}/><span>{error}</span><button aria-label="Dismiss error" onClick={()=>setError('')}><X size={16}/></button></div>}{message&&<div className="toast success" role="status"><CheckCircle2 size={18}/><span>{message}</span><button aria-label="Dismiss notification" onClick={()=>setMessage('')}><X size={16}/></button></div>}{busy&&<div className="busy" role="status"><LoaderCircle size={15} className="spin"/>{busy}…</div>}{initial?<div className="busy" role="status"><LoaderCircle size={15} className="spin"/> Opening workspace…</div>:!me?<section className="card sign-in"><ShieldCheck size={40}/><h1>{employee?'Staff sign-in required':'Open the CasePilot demo'}</h1><p>{employee?'Your staff session could not be verified. Sign in again to continue.':'Your demo workspace could not be opened. Please retry. Browser cookies must be enabled.'}</p>{employee&&<a className="primary" href="/staff">Staff sign in</a>}<button className="primary" onClick={()=>action('Opening demo',refresh)}>Try again <RefreshCw size={16}/></button></section>:<>
 <div role="status" aria-live="polite">
  {!!reviewCount&&view==='today'&&<span className="sr-only">{reviewCount} pending human review {reviewCount===1?'request':'requests'}</span>}
  {!!reviewCount&&view!=='today'&&<div className="notice warning intervention-banner">
   <BellRing size={18} aria-hidden="true"/><strong>{reviewCount===1?'1 case decision needs human review':reviewCount+' case decisions need human review'}</strong>
   <button type="button" className="secondary small" onClick={()=>setView('today')}>View requests</button>
  </div>}
 </div>
 {view==='inbox'&&<ConversationInbox api={api} role={me?.mock?me.role:role} mock={!!me?.mock} onOpen={id=>{setSelected(id);selectedRef.current=id;setView('cases');openMatterTab('overview');}} onApproval={id=>{setApprovalTarget(id||'');setView('approvals');}}/>}
 {(view==='automation'||view==='approvals')&&<AutomationSettings initialApproval={approvalTarget} onChanged={refresh} key={view} approvalsOnly={view==='approvals'} onQueue={()=>setView('approvals')} api={api} onOpen={id=>{setSelected(id);selectedRef.current=id;openMatterTab('overview');setView('cases');}} role={me?.demo&&!me?.employee&&!me?.mock?role:me?.role||role}/>}
 {view==='settings'&&<WorkspaceSettings me={me} role={role} onAutomation={()=>setView('automation')}/>}
 {view==='today'&&<><InterventionQueue alerts={reviewAlerts} onOpen={openReviewCase}/><DailyWorkspace name={me?.name} onCases={()=>{setSelected('');setView('cases');}} api={api} onAutomation={()=>setView('approvals')} onIntake={()=>setView('intake')} onOpen={(id,nextTab,taskId)=>{setSelected(id);selectedRef.current=id;openMatterTab(nextTab,taskId);setView('cases');}}/></>}
 {view==='cases'&&<>{!selected?<><div className="page-heading"><div><div className="eyebrow">CCIA · CASE OPERATIONS</div><h1>Every matter. One clear view.</h1><p>One workspace for the evidence, the work, and the decisions that matter.</p></div><div className="button-row"><button className="secondary" onClick={()=>setView('intake')}><Plus size={16}/> New inquiry</button><button className="primary" disabled={!!busy} onClick={seed}><Play size={15}/> Load demo case</button></div></div><div className="stats"><Stat label="Total matters" value={cases.length} detail="All submissions" icon={<FolderOpen/>}/><Stat label="Needs intake review" value={pending} detail="Human decision required" icon={<ClipboardList/>}/><Stat label="Accepted matters" value={accepted} detail="Ready for evidence work" icon={<CheckCircle2/>}/></div><section className="card case-table"><div className="section-title"><h3>All matters</h3><span className="counter">{cases.length}</span><select className="matter-status-filter" aria-label="Filter matter status" value={caseStatus} onChange={e=>setCaseStatus(e.target.value)}><option value="all">All statuses</option><option value="pending">Needs review</option><option value="accepted">Accepted</option><option value="declined">Declined</option></select><label className="table-search"><Search size={15}/><input aria-label="Filter matters" value={filter} onChange={e=>setFilter(e.target.value)} placeholder="Find a matter…"/></label></div><p className="case-result-count" role="status">{cases.filter(c=>(caseStatus==='all'||c.status===caseStatus)&&(c.name+' '+c.kind).toLowerCase().includes(filter.toLowerCase())).length} of {cases.length} matters</p>{cases.length?<div className="case-table-scroll" tabIndex={0} role="region" aria-label="Matters; scroll horizontally for all columns"><table><thead><tr><th>Client / matter</th><th>Incident</th><th>Source</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr></thead><tbody>{cases.filter(c=>(caseStatus==='all'||c.status===caseStatus)&&(c.name+' '+c.kind).toLowerCase().includes(filter.toLowerCase())).map(c=><tr key={c.id} onClick={()=>selectCase(c)}><td><button className="matter-button" onClick={()=>selectCase(c)}><span className="matter-avatar">{c.name.split(' ').map(n=>n[0]).join('').slice(0,2)}</span><span><strong>{c.name}</strong><small>{kindName(c.kind)}</small></span></button></td><td>{date(c.incident)}</td><td>{c.source==='check_my_case'?'Check My Case':kindName(c.source)}</td><td><Badge value={c.status}/></td><td><button className="icon-button" aria-label={'Open '+c.name} onClick={()=>selectCase(c)}><ChevronRight size={17}/></button></td></tr>)}</tbody></table></div>:<Empty icon={<FolderOpen/>} title="Your case workspace is ready" text="Load the fictional demo case to walk through intake, evidence, medical processing, and attorney approval." action={<button className="primary" disabled={!!busy} onClick={seed}>Load demo case <ArrowRight size={15}/></button>}/>}{cases.length>0&&!cases.some(c=>(caseStatus==='all'||c.status===caseStatus)&&(c.name+' '+c.kind).toLowerCase().includes(filter.toLowerCase()))&&<Empty icon={<Search/>} title="No matching matters" text="Try a different name, incident type, or status." action={<button className="secondary" onClick={()=>{setFilter('');setCaseStatus('all');}}>Clear filters</button>}/>}</section><div className="workflow-strip">{[['01','Intake & evidence','Validated leads and a case-specific plan'],['02','Medical processing','Source pages, chronology, and bills'],['03','Attorney work product','Cited drafting with approval gates']].map(([n,h,p])=><div key={n}><span>{n}</span><div><h4>{h}</h4><p>{p}</p></div></div>)}</div></>:<><button className="back-link" onClick={()=>{setSelected('');setDetail(null);}}>← All matters</button>{detail&&detail.case.id===selected?<><div className="case-top"><div><span className="eyebrow">MATTER {selected.slice(0,8).toUpperCase()}</span><h1>{detail.case.name}</h1></div><div className="case-top-right"><Badge value={detail.case.status}/><span className="muted tiny">Evidence revision {detail.case.revision}</span></div></div><div className="tabs" aria-label="Matter sections">{[['overview','Overview'],['notes','Notes'],['evidence','Evidence'],['legal','Legal research'],['drafts','Drafts & approval'],['prior-decisions','Prior decisions'],['activity','Activity']].map(([v,label])=><button aria-pressed={tab===v} className={tab===v?'active':''} key={v} onClick={()=>openMatterTab(v)}>{label}</button>)}</div>{activeJobs.length>0&&<div className="worker-status"><LoaderCircle size={15} className="spin"/><span>Workflow worker · {activeJobs.length} job{activeJobs.length>1?'s':''} in progress. You can keep reviewing this case.</span></div>}{detail.jobs.filter(j=>j.status==='dead'||j.status==='retry').map(j=><div className="notice warning" key={j.id}><AlertCircle size={17}/><div><strong>{kindName(j.kind)} processing {j.status==='dead'?'needs attention':'will retry'}</strong><p>{j.error}</p></div><button className="secondary small" disabled={!!busy} onClick={()=>action('Retrying job',()=>api('/jobs/'+j.id+'/retry','POST',{}),'Job requeued.')}><RefreshCw size={13}/> Retry</button></div>)}{tab!=='overview'&&currentReviews.some(review=>review.status==='pending')&&<div className="notice warning">
  <BellRing size={18} aria-hidden="true"/><strong>This case is waiting for human review.</strong>
  <button type="button" className="secondary small" onClick={()=>openMatterTab('overview')}>Review options</button>
 </div>}{tab==='overview'&&<><HumanInterventions key={selected} records={currentReviews} caseId={selected} employee={employee}
 role={me?.demo&&!me?.employee&&!me?.mock?role:me?.role||role} busy={!!busy}
 onResolve={(reviewId,input)=>void action('Recording decision',()=>api('/cases/'+selected+'/interventions/'+reviewId,'POST',input),'Human decision recorded.')}/><MatterChat key={selected} caseId={selected} activity={detail.audit[0]?.id||''} employee={employee} api={api}/>{renderOverview()}<MatterCorrections matter={detail.case} role={role} busy={!!busy} api={api} action={action}/><MatterManagement key={selected} caseId={selected} items={detail.items} api={api} action={action} busy={!!busy} role={me?.demo&&!me?.employee&&!me?.mock?role:me?.role||role}/></>}{tab==='notes'&&<MatterNotes key={selected} caseId={selected} items={detail.items} api={api} action={action} busy={!!busy}/>}
 {tab==='evidence'&&renderEvidence()}{tab==='legal'&&<LegalResearch employee={employee} caseId={selected} incident={detail.case.incident} role={me?.demo&&!me?.employee&&!me?.mock?role:me?.role||role} demo={!!sampleMatter} saved={items('legal_authority')} api={api} onAction={action}/>} {tab==='drafts'&&renderDrafts()}{tab==='prior-decisions'&&<PriorDecisions key={selected} caseId={selected} activity={detail.audit[0]?.id||''} api={api} live={mode==='live'}/>}{tab==='activity'&&<section className="card"><div className="section-title"><Activity size={18}/><h3>Case audit history</h3>{['admin','attorney'].includes(role)&&<button className="secondary small" onClick={()=>action('Exporting audit',()=>download(`/cases/${selected}/audit`,'CasePilot-audit.json'))}><Download size={14}/> Export</button>}</div><Audit events={detail.audit} people={me?.people}/></section>}</>:<Empty icon={<LoaderCircle className="spin"/>} title="Opening matter" text="Loading the case and its evidence."/>}</>}</>}
 {view==='library'&&<LegalResearch employee={employee} role={me?.demo&&!me?.employee&&!me?.mock?role:me?.role||role} demo={!!me?.demo} saved={[]} api={api} onAction={action}/>} {view==='intake'&&<StaffInquiryForm busy={!!busy} demo={!!me?.demo} onSubmit={lead=>action('Creating lead',async()=>{const r=await api('/leads','POST',{...lead,mode});setSelected(r.caseId);selectedRef.current=r.caseId;setView('cases');openMatterTab('overview');},'Lead captured. Repeated events and matching client incidents are deduplicated.')}/>}
 {view==='evals'&&<EvalsDashboard onBack={()=>setView('operations')}/>}
 {view==='operations'&&<><div className="page-heading"><div><div className="eyebrow">RELIABILITY & OVERSIGHT</div><h1>Operations</h1><p>Processing status, integration boundaries, and an accountable history.</p></div><div className="button-row"><button className="secondary" onClick={()=>setView('evals')}><ClipboardList size={16}/> AI evaluations</button>{me?.demo&&selected&&<button className="secondary" disabled={!!busy} onClick={()=>action('Queuing failure demo',()=>api('/demo/failure','POST',{caseId:selected}),'A fictional transient failure is queued; watch the worker retry.')}><Play size={15}/> Test retry recovery</button>}<button className="secondary" onClick={()=>action('Running worker',()=>api('/jobs/tick','POST',{}),'Worker checked for due jobs.')}><RefreshCw size={16}/> Run worker</button></div></div>{ops?<><div className="stats">{['succeeded','running','dead'].map(s=><Stat key={s} label={kindName(s)+' jobs'} value={ops.jobs.find((j:any)=>j.status===s)?.count||0} detail={s==='dead'?'Needs operator review':'Durable processing queue'} icon={<Activity/>}/>)}</div><section className="card"><div className="section-title"><ShieldCheck size={18}/><h3>Integration status</h3></div><div className="integration-grid">{Object.entries(ops.checks).map(([k,v])=><div key={k}><span className="eyebrow">{kindName(k)}</span><p>{String(v)}</p></div>)}</div></section><OperationsReadiness api={api} admin={role==='admin'} selected={selected} busy={!!busy} download={download}/><section className="card"><div className="section-title"><Activity size={18}/><h3>Recent audit events</h3></div><Audit events={ops.audit} people={me?.people}/></section></>:<p>Loading operations…</p>}</>}
 {view==='guide'&&<><div className="page-heading"><div><div className="eyebrow">DEMONSTRATION PLAYBOOK</div><h1>From first inquiry<br/><em>to reviewed work product.</em></h1><p>A complete fictional matter, with a visible human decision at every critical step.</p></div><button className="primary" disabled={!!busy} onClick={seed}>Start demo <ArrowRight size={16}/></button></div>{me?.demo&&<section className="card demo-processing"><label>Demo processing mode<select value={mode} onChange={e=>setOfflineSample(e.target.value==='offline')}><option value="live" disabled={!aiConfigured}>Live {providerLabel}</option><option value="offline">Offline sample</option></select></label><p className="muted">{aiConfigured?'Choose Offline sample to walk through intake summaries, medical processing, and drafts with predictable demo results.':`Live ${providerLabel} is unavailable. You can still run offline demo samples.`}</p></section>}<div className="guide-steps">{[['Load the fictional lead','Use “Load demo case.” It simulates CCIA’s Check My Case entry point and attaches fictional incident, insurance, and medical PDFs. Load it again to demonstrate duplicate prevention.'],['Review intake','Open Intake assessment in the matter Overview to see the records on file and open questions. Read the client account, document the intake review and confirm the conflict check before accepting.'],['Track the evidence','Open Evidence and choose a folder to read originals, including the carrier acknowledgment and policy declarations. Assign a task, change its status, or add a preservation note. Every change is audited.'],['Process medical records','After accepting the demo intake, open Evidence → Medical records and select Sample PDFs. In Offline sample mode, the worker extracts three encounters and four unique invoices totaling $3,485, counting the duplicate imaging invoice once.'],['Verify every citation','Open chronology and invoice source links, compare original PDFs, and confirm each document’s extraction review. Search for shoulder pain or therapy.'],['Research relevant law','Open Legal research to find Louisiana statutes and selected Louisiana or U.S. Supreme Court opinion excerpts. Select a relevant passage, switch to the demo Attorney role, and record simulated text, applicability and current-treatment checks before using it in a draft.'],['Prepare and approve a draft','Generate a working draft. In demo mode, switch to Attorney, review the cited evidence and open issues, then approve. Export becomes available.'],['Demonstrate recovery and oversight','Open Activity and Operations. Inspect attempts, provider token use, audit history and integration boundaries. New evidence makes existing drafts stale.']].map(([h,p],i)=><section className="card guide-step" key={h}><span className="step-number">0{i+1}</span><div><h3>{h}</h3><p>{p}</p></div></section>)}</div><div className="notice"><ShieldCheck size={20}/><div><strong>What this demonstrates</strong><p>Durable application state, case isolation, real PDF parsing, source validation, invoice deduplication, live {providerLabel} when selected, and enforced approval gates. Real CCIA website delivery, CRM credentials, production staff membership, OCR and unattended scheduling require separate setup.</p></div></div></>}
 </>}<footer><span>CasePilot AI <span className="dot">·</span> CCIA demonstration</span><span>Prepared with evidence. Approved by people.</span></footer></div></main>{evidencePreview&&<EvidenceViewer key={evidencePreview.path} file={evidencePreview} employee={employee} role={role}
 onClose={()=>setEvidencePreview(undefined)} onDownload={()=>download(evidencePreview.path,evidencePreview.name)}/>}
 {modal&&<div className="overlay" onClick={()=>setModal(null)}><section className="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title" onClick={e=>e.stopPropagation()}><button className="close" aria-label="Close review" onClick={()=>setModal(null)}><X size={19}/></button><div className="modal-symbol"><ShieldCheck size={25}/></div><h2 id="modal-title">{modal.title}</h2><p>{modal.description}</p><label>Review note<textarea autoFocus value={note} onChange={e=>setNote(e.target.value)} minLength={modal.title==='Withdraw draft approval'?10:5} maxLength={2000} placeholder="Record what you verified or what should change…"/></label><label className="checkbox"><input type="checkbox" checked={reviewConfirmed} onChange={e=>setReviewConfirmed(e.target.checked)}/><span>I reviewed the information required for this action.</span></label><div className="button-row"><button className="secondary" onClick={()=>setModal(null)}>Cancel</button><button className="primary" disabled={!!busy||note.trim().length<(modal.title==='Withdraw draft approval'?10:5)||!reviewConfirmed} onClick={()=>{const m=modal;void action(m.title,async()=>{await m.action(note);setModal(null);},'Review decision recorded.');}}>{modal.label}<ArrowRight size={15}/></button></div></section></div>}{source&&<div className="overlay" onClick={()=>setSource(null)}><section className="modal source-modal" role="dialog" aria-modal="true" aria-labelledby="source-title" onClick={e=>e.stopPropagation()}><button className="close" aria-label="Close source" onClick={()=>setSource(null)}><X size={19}/></button><div className="eyebrow">ORIGINAL EVIDENCE</div><h2 id="source-title">{source.name} · {source.locator||'page '+source.page}</h2>{source.quote&&<blockquote>{source.quote}</blockquote>}<pre>{source.text}</pre>{source.kind==='legal_authority'&&<p className="warning-text">Legal research excerpt. Counsel must verify applicability and current treatment against the primary source.</p>}<a className="secondary" href={source.kind==='legal_authority'?source.url+(source.page?'#page='+source.page:''):`${employee?'/api/employee':'/api'}/cases/${selected}/documents/${source.documentId}/file#page=${source.page}`} target="_blank" rel="noreferrer">{source.kind==='legal_authority'?'Open primary source':'Open original PDF'} <ExternalLink size={15}/></a></section></div>}</div>;
}
function Stat({label,value,detail,icon}:{label:string;value:number;detail:string;icon:React.ReactNode}){return <section className="stat"><div><span>{label}</span><strong>{value.toString().padStart(2,'0')}</strong><small>{detail}</small></div><span className="stat-icon">{icon}</span></section>}
function Empty({icon,title,text,action}:{icon:React.ReactNode;title:string;text:string;action?:React.ReactNode}){return <div className="empty"><div className="empty-icon">{icon}</div><h3>{title}</h3><p>{text}</p>{action}</div>}
function Audit({events,people=[]}:{events:any[];people?:any[]}){return <div className="audit-list">{events.map(e=><article key={e.id}><span className="audit-dot"/><div><strong>{e.action.replaceAll('.',' · ')}</strong><small>{e.role} · {(()=>{try{return JSON.parse(e.detail).actorName||people.find(p=>p.user_id===e.actor)?.display_name||e.actor.slice(0,22);}catch{return e.actor.slice(0,22);}})()} · {date(e.created)} {new Date(e.created).toLocaleTimeString('en-US',{hour:'2-digit',minute:'2-digit'})}</small><p>{(()=>{try{const d=JSON.parse(e.detail);return d.note||d.reason||[d.kind,d.code,d.usage?.provider,d.usage?.inputTokens?d.usage.inputTokens+' input tokens':''].filter(Boolean).join(' · ');}catch{return '';}})()}</p></div></article>)}{!events.length&&<p className="muted">Audit events appear as work proceeds.</p>}</div>}
function TaskEditor({item,disabled,onSave}:{item:Item;disabled:boolean;onSave:(body:unknown)=>void}){
 const [status,setStatus]=useState(item.status);
 const [owner,setOwner]=useState<string>(item.body.owner);
 const [due,setDue]=useState<string>(item.body.due);
 const [description,setDescription]=useState<string>(item.body.description??'');
 const [notes,setNotes]=useState<string>(item.body.notes);
 const changed=status!==item.status||owner!==item.body.owner||due!==item.body.due||description.trim()!==(item.body.description??'')||notes!==item.body.notes;
 return <details className="card evidence-folder-details">
  <summary>Folder details <span className="muted">{kindName(item.status)}</span></summary>
  <form onSubmit={event=>{event.preventDefault();if(!disabled&&changed)onSave({version:item.version,status,owner,due,description,notes});}}>
   <div className="task-fields">
    <label>Status<select value={status} onChange={event=>setStatus(event.target.value)}>
     {['needed','requested','received','not_applicable'].map(value=><option key={value} value={value}>{kindName(value)}</option>)}
    </select></label>
    <label>Owner<input value={owner} onChange={event=>setOwner(event.target.value)} maxLength={100}/></label>
    <label>Target date<input type="date" value={due} onChange={event=>setDue(event.target.value)} required/></label>
    <label className="full">Evidence description<textarea value={description} onChange={event=>setDescription(event.target.value)} maxLength={2000}/></label>
    <label className="full">Notes<textarea value={notes} onChange={event=>setNotes(event.target.value)} maxLength={2000}/></label>
   </div>
   {changed&&<div className="task-save"><button className="primary small" disabled={disabled||!due}>Save changes <Check size={14}/></button></div>}
  </form>
 </details>;
}
function StaffInquiryForm({busy,demo,onSubmit}:{busy:boolean;demo:boolean;onSubmit:(lead:any)=>void}){
 const [eventId]=useState(()=>crypto.randomUUID());
 return <>
  <div className="page-heading"><div><h1>New inquiry</h1><p>Record a prospective client’s call, referral, or walk-in for intake review.</p></div></div>
  <form className="card intake-form staff-inquiry-form" onSubmit={e=>{
   e.preventDefault();
   const fields=new FormData(e.currentTarget);
   onSubmit({
    eventId,source:'staff',name:fields.get('name'),email:fields.get('email'),
    phone:fields.get('phone'),kind:fields.get('kind'),incident:fields.get('incident'),
    description:fields.get('description'),consent:fields.get('consent')==='on',
   });
  }}>
   <div className="form-grid">
    <label>Incident type<select name="kind">{['car','truck','pedestrian','rideshare','motorcycle','wrongful_death','other'].map(kind=><option key={kind} value={kind}>{kindName(kind)}</option>)}</select></label>
    <label>Incident date<input name="incident" type="date" required max={new Date().toISOString().slice(0,10)}/></label>
    <label className="full">Full name<input name="name" required minLength={2} maxLength={120} placeholder="Client name"/></label>
    <label>Email<input name="email" type="email" required maxLength={180} placeholder="client@example.test"/></label>
    <label>Phone<input name="phone" type="tel" required minLength={7} maxLength={30} placeholder="225-555-0100"/></label>
    <label className="full">What happened?<textarea name="description" required minLength={20} maxLength={5000} placeholder="Describe the incident and any treatment reported by the client."/></label>
   </div>
   <label className="checkbox"><input name="consent" type="checkbox" required/><span>The client has consented to follow-up about this inquiry.</span></label>
   <div className="form-bottom">
    <button className="primary" disabled={busy}>Create inquiry <ArrowRight size={16}/></button>
    {demo&&<span className="muted tiny">Use fictional information in this demo.</span>}
   </div>
  </form>
 </>;
}
