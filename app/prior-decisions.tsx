'use client';

import {useEffect,useState,type FormEvent} from 'react';
import {BookOpen,Search} from 'lucide-react';
import type {PriorDecision,PriorDecisionPanel,PriorDecisionSearch} from '../lib/casepilot/prior-decisions';

type Api=(path:string,method?:string,body?:unknown)=>Promise<any>;
const labels:Record<string,string>={
 'case.accepted':'Intake accepted','case.declined':'Intake declined','case.corrected':'Matter corrected',
 pending:'Awaiting review',approved:'Approved for reuse',withdrawn:'Withdrawn',superseded:'Source decision superseded',
};
const date=(value:string)=>new Date(value).toLocaleDateString();
const matterLink=(caseId:string,entryId:string)=>`?view=cases&case=${encodeURIComponent(caseId)}&tab=prior-decisions#prior-decision-${entryId}`;

export default function PriorDecisions({caseId,activity,api,live}:{
 caseId:string;activity:string;api:Api;live:boolean;
}){
 const endpoint='/cases/'+caseId+'/prior-decisions';
 const [panel,setPanel]=useState<PriorDecisionPanel>();
 const [result,setResult]=useState<PriorDecisionSearch>();
 const [query,setQuery]=useState(''),[searched,setSearched]=useState('');
 const [error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState('');
 const [sourceType,setSourceType]=useState<'case'|'archive'>('case');
 const [form,setForm]=useState(false);
 const [target,setTarget]=useState('');
 const [reviewing,setReviewing]=useState<{entry:PriorDecision;action:'approve'|'withdraw'}>();
 useEffect(()=>{
  let active=true;
  const load=async()=>{
   try{
    const next:PriorDecisionPanel=await api(endpoint);
    if(!active)return;
    setPanel(next);
    if(!next.sourceDecision)setSourceType('archive');
    const matches=await api(endpoint+'/search','POST',{query:''});
    if(active)setResult(previous=>previous??matches);
   }catch(e){if(active)setError((e as Error).message);}
  };
  void load();
  return()=>{active=false;};
 },[api,endpoint,activity]);
 useEffect(()=>{setTarget(window.location.hash.slice(1));},[]);
 useEffect(()=>{
  if(target&&panel)document.getElementById(target)?.scrollIntoView({block:'start'});
 },[panel,target]);

 async function run(label:string,operation:()=>Promise<void>){
  setError('');setNotice('');setBusy(label);
  try{await operation();}catch(e){setError((e as Error).message);}
  finally{setBusy('');}
 }
 async function find(explain:boolean){
  const text=query.trim();
  await run(explain?'Comparing decisions…':'Searching…',async()=>{
   const matches:PriorDecisionSearch=await api(endpoint+'/search','POST',{query:text});
   setResult(matches);setSearched(text);
   if(explain&&matches.matches.length){
    const comparison:PriorDecisionSearch=await api(endpoint+'/search','POST',{query:text,explain:true});
    setResult(comparison);
    if(!comparison.suggestions.length)setNotice('The AI found no example it could confidently apply to the current account.');
   }
  });
 }
 function propose(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  const data=new FormData(event.currentTarget),get=(key:string)=>String(data.get(key)??'');
  const source=sourceType==='case'?{type:'case',id:panel?.sourceDecision?.id,messageIds:data.getAll('message')}:
   {type:'archive',reference:get('reference'),record:get('record'),transcript:get('transcript')};
  void run('Submitting…',async()=>{
   await api(endpoint,'POST',{requestId:crypto.randomUUID(),source,title:get('title'),topics:get('topics'),
    decision:get('decision'),reasoning:get('reasoning'),exceptions:get('exceptions')});
   setPanel(await api(endpoint));setForm(false);setNotice('Decision submitted for review.');
  });
 }
 function review(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(!reviewing)return;
  const {entry,action}=reviewing,note=String(new FormData(event.currentTarget).get('note')??'');
  void run(action==='approve'?'Approving…':'Withdrawing…',async()=>{
   await api(endpoint+'/'+entry.id,'PATCH',{version:entry.version,action,note,...(action==='approve'?{sourcesReviewed:true}:{})});
   setPanel(await api(endpoint));setReviewing(undefined);
   setNotice(action==='approve'?'Decision approved for reuse.':'Decision withdrawn from search.');
  });
 }

 return <section className="prior-decisions" aria-label="Prior decisions">
  <div className="section-heading"><div><h2>Prior decisions</h2><p>Find approved examples from other matters or submit a decision for reuse.</p></div></div>
  {error&&<p className="notice danger" role="alert">{error}</p>}
  {(busy||notice)&&<p className="muted" role="status">{busy||notice}</p>}
  <section className="card">
   <div className="section-title"><Search size={18}/><h3>Find an approved example</h3></div>
   <form className="prior-decision-form" onSubmit={event=>{event.preventDefault();void find(false);}}>
    <label>Topic or question <input value={query} maxLength={500} onChange={event=>setQuery(event.target.value)}
     placeholder="For example, conflicting treatment dates"/></label>
    <div className="button-row">
     <button className="primary" disabled={!!busy}>Search</button>
     {panel?.canExplain&&live&&<button type="button" className="secondary" disabled={!!busy} onClick={()=>void find(true)}>Compare with AI</button>}
    </div>
   </form>
   {result&&<p className="muted">{result.matches.length} approved {result.matches.length===1?'example':'examples'} {searched?'for “'+searched+'”':'matching the current intake account'}</p>}
   {result?.matches.map(match=><article className="prior-decision-entry" key={match.id}>
    <h4>{match.title}</h4>
    <p className="muted">{match.topics} · Approved {date(match.approvedOn)}</p>
    <dl className="prior-decision-detail">
     <dt>Decision</dt><dd>{match.decision}</dd>
     <dt>Reasoning</dt><dd>{match.reasoning}</dd>
     {match.exceptions&&<><dt>Exceptions</dt><dd>{match.exceptions}</dd></>}
    </dl>
    {result.suggestions.filter(suggestion=>suggestion.decisionId===match.id).map((suggestion,index)=>
     <div className="prior-decision-suggestion" key={index}>
      <h5>AI comparison</h5>
      <dl className="prior-decision-detail">
       <dt>Current intake · client-reported</dt><dd><q>{suggestion.caseQuote}</q></dd>
       <dt>Similarity</dt><dd>{suggestion.similarity}</dd>
       <dt>Difference or open question</dt><dd>{suggestion.difference}</dd>
       <dt>Suggested next step</dt><dd>{suggestion.nextStep}</dd>
      </dl>
     </div>)}
    <a href={matterLink(match.caseId,match.id)} target="_blank" rel="noreferrer">Open source decision and chat excerpts</a>
   </article>)}
  </section>

  <section className="card">
   <div className="section-title"><BookOpen size={18}/><h3>Decisions from this matter</h3></div>
   {panel&&<div className="button-row"><button className="secondary" type="button" aria-expanded={form}
    onClick={()=>setForm(!form)}>{form?'Close form':'Submit a decision'}</button></div>}
   {panel&&form&&<form className="prior-decision-form" onSubmit={propose}>
    <label>Source <select value={sourceType} onChange={event=>setSourceType(event.target.value==='case'?'case':'archive')}>
     <option value="case" disabled={!panel.sourceDecision}>CasePilot decision</option>
     <option value="archive">Archived chat and decision</option>
    </select></label>
    {sourceType==='case'&&panel.sourceDecision&&<>
     <p><strong>{labels[panel.sourceDecision.action]}</strong> · {date(panel.sourceDecision.created)}</p>
     {panel.sourceDecision.note&&<p>{panel.sourceDecision.note}</p>}
     {!!panel.messages.length&&<fieldset><legend>Supporting chat excerpts (up to five)</legend>
      <div className="prior-message-list">{panel.messages.map(message=><label key={message.id}>
       <input type="checkbox" name="message" value={message.id}/><span><strong>{message.label}</strong><br/>{message.text}</span>
      </label>)}</div>
     </fieldset>}
    </>}
    {sourceType==='archive'&&<>
     <label>Original archive or record identifier <input name="reference" required minLength={5} maxLength={300}/></label>
     <label>Original decision or excerpt <textarea name="record" required minLength={10} maxLength={2000} rows={3}/></label>
     <label>Supporting chat transcript or excerpt <textarea name="transcript" maxLength={12000} rows={4}/></label>
    </>}
    <p className="muted">Write the reusable summary without client identifiers. The original material stays with this matter.</p>
    <label>Reusable title <input name="title" required minLength={5} maxLength={120}/></label>
    <label>Search topics <input name="topics" required minLength={2} maxLength={200} placeholder="Treatment dates, conflicting records"/></label>
    <label>What did the team decide? <textarea name="decision" required minLength={10} maxLength={1000} rows={3}/></label>
    <label>Why? <textarea name="reasoning" required minLength={10} maxLength={1600} rows={3}/></label>
    <label>When would it differ? <textarea name="exceptions" maxLength={1000} rows={2}/></label>
    <div className="button-row"><button className="primary" disabled={!!busy}>Submit for review</button></div>
   </form>}
   {panel?.entries.length===0&&<p className="muted">No decisions have been submitted for reuse on this matter.</p>}
   {panel?.entries.map(entry=><article className="prior-decision-entry" key={entry.id} id={'prior-decision-'+entry.id}>
    <h4>{entry.title}</h4><span className="badge">{labels[entry.status]??entry.status}</span>
    <dl className="prior-decision-detail">
     <dt>Submitted by</dt><dd>{entry.proposedBy} · {date(entry.created)}</dd>
     <dt>Topics</dt><dd>{entry.topics}</dd>
     <dt>Decision</dt><dd>{entry.decision}</dd>
     <dt>Reasoning</dt><dd>{entry.reasoning}</dd>
     {entry.exceptions&&<><dt>Exceptions</dt><dd>{entry.exceptions}</dd></>}
     {entry.approval&&<><dt>Approval</dt><dd>{entry.approval.actor} · {date(entry.approval.date)} · {entry.approval.note}</dd></>}
     {entry.withdrawal&&<><dt>Withdrawal</dt><dd>{entry.withdrawal.actor} · {date(entry.withdrawal.date)} · {entry.withdrawal.note}</dd></>}
    </dl>
    <details open={target==='prior-decision-'+entry.id?true:undefined}>
     <summary>Original decision and supporting chat</summary>
     {entry.source.type==='case'?<>
      <p><strong>{labels[entry.source.action]}</strong> · {date(entry.source.date)}</p><p>{entry.source.note}</p>
      {entry.source.messages.map(message=><blockquote key={message.id}><strong>{message.label}</strong><p>{message.text}</p></blockquote>)}
     </>:<>
      <p><strong>Archive reference</strong> {entry.source.reference}</p><blockquote>{entry.source.record}</blockquote>
      {entry.source.transcript&&<blockquote>{entry.source.transcript}</blockquote>}
     </>}
    </details>
    {panel.canReview&&['pending','approved'].includes(entry.status)&&<div className="button-row">
     {entry.status==='pending'&&<button className="primary small" disabled={!!busy}
      onClick={()=>setReviewing({entry,action:'approve'})}>Review for approval</button>}
     <button className="secondary small" disabled={!!busy}
      onClick={()=>setReviewing({entry,action:'withdraw'})}>Withdraw</button>
    </div>}
    {reviewing?.entry.id===entry.id&&<form className="prior-decision-form" onSubmit={review} key={reviewing.action}>
     <label>{reviewing.action==='approve'?'Approval note':'Withdrawal reason'}
      <textarea name="note" required minLength={5} maxLength={500} rows={2}/></label>
     {reviewing.action==='approve'&&<label className="prior-review-confirm">
      <input type="checkbox" required/> I verified the original sources and checked the reusable summary for client identifiers.
     </label>}
     <div className="button-row"><button className="primary" disabled={!!busy}>{reviewing.action==='approve'?'Approve for reuse':'Confirm withdrawal'}</button>
      <button type="button" className="secondary" onClick={()=>setReviewing(undefined)}>Cancel</button></div>
    </form>}
   </article>)}
  </section>
 </section>;
}
