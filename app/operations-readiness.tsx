'use client';
import {useCallback,useEffect,useState} from 'react';
import {ShieldCheck,Download,RefreshCw,CheckCircle2,AlertCircle} from 'lucide-react';
type Props={api:(path:string,method?:string,body?:unknown)=>Promise<any>;admin:boolean;selected:string;busy:boolean;download:(path:string,name:string)=>Promise<void>};
export default function OperationsReadiness({api,admin,selected,busy,download}:Props){
 const [report,setReport]=useState<any>(),[snapshots,setSnapshots]=useState<any[]>([]),[retention,setRetention]=useState<any>(),[error,setError]=useState(''),[working,setWorking]=useState(false),[note,setNote]=useState('');
 const load=useCallback(async()=>{setReport(await api('/ops/readiness'));if(admin){setSnapshots((await api('/ops/snapshots')).snapshots);setRetention(await api('/ops/retention'));}},[api,admin]);
 useEffect(()=>{void load().catch(e=>setError(e.message));},[load]);
 const run=async(fn:()=>Promise<unknown>)=>{setWorking(true);setError('');try{await fn();await load();}catch(e){setError((e as Error).message);}finally{setWorking(false);}};
 const held=retention?.holds?.some((h:any)=>h.caseId===selected&&h.hold);
 return <>
  <section className="card"><div className="section-title"><ShieldCheck size={18}/><h3>Production preparation</h3><button className="secondary small" disabled={working} onClick={()=>run(load)}><RefreshCw size={14}/> Refresh</button></div>
   <p className="body-copy">Use fictional information while onboarding remains incomplete. Configuration checks help identify remaining work; they do not certify legal accuracy or authorize real client data.</p>
   {error&&<p className="warning-text" role="alert">{error}</p>}
   {report?<><div className="integration-grid">{report.checks.map((c:any)=><div key={c.key}><h4>{c.ready?<CheckCircle2 size={15}/>:<AlertCircle size={15}/>} {c.label}</h4><span className={'badge '+(c.ready?'accepted':'needed')}>{c.ready?'Evidence available':'Needs attention'}</span><p>{c.detail}</p></div>)}</div>
    <p className="warning-text">{report.alerts.deadJobs} failed jobs need review · {report.alerts.overdueJobs} jobs have waited more than five minutes.</p>
    <details><summary>Remaining operating limits</summary><ul>{report.limits.map((s:string)=><li key={s}>{s}</li>)}</ul></details></>:<p>Checking preparation…</p>}
  </section>
  {admin&&<section className="card"><div className="section-title"><Download size={18}/><h3>Matter recovery</h3></div>
   <p className="body-copy">Create a recovery copy of the selected matter, including its original PDFs. Download the recovery file and verify it with the offline restore tool. Copies stored alongside originals do not replace independent disaster backups.</p>
   <button className="secondary" disabled={!selected||busy||working} onClick={()=>run(()=>api('/ops/snapshots','POST',{caseId:selected}))}>Create recovery copy{!selected?' — select a matter first':''}</button>
   <div className="audit-list">{snapshots.map(s=><article key={s.id}><div><strong>{new Date(s.capturedAt).toLocaleString()}</strong><p>{s.documents} PDFs · {(s.bytes/1024).toFixed(0)} KB · Matter {s.caseId.slice(0,8)}</p><button className="text-button" disabled={working} onClick={()=>run(()=>download('/ops/snapshots/'+s.id+'/export','CasePilot-recovery-'+s.id+'.ndjson'))}>Download recovery file <Download size={14}/></button></div></article>)}</div>
   {!snapshots.length&&<p className="muted">No completed recovery copies in this workspace.</p>}
  </section>}
  {admin&&<section className="card"><div className="section-title"><ShieldCheck size={18}/><h3>Retention and preservation</h3></div>
   <p className="body-copy">Deletion is disabled. {retention?.days?`The configured ${retention.days}-day review window identifies ${retention.candidates.length} matters for review.`:'The firm has not configured a retention review window.'} A preservation hold excludes a matter from that review list.</p>
   {selected&&<><p>Selected matter: {held?'Preservation hold recorded':'No preservation hold recorded'}</p><label>Reason for changing preservation status<textarea value={note} onChange={e=>setNote(e.target.value)} maxLength={1000}/></label><button className="secondary" disabled={working||note.trim().length<5} onClick={()=>run(()=>api('/ops/hold','POST',{caseId:selected,hold:!held,note}))}>{held?'Release preservation hold':'Record preservation hold'}</button></>}
  </section>}
 </>;
}
