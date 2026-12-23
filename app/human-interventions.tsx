'use client';

import {useId,useState} from 'react';
import {BellRing} from 'lucide-react';
import type {InterventionBody} from '../lib/casepilot/intervention';
import type {InterventionAlert} from '../lib/casepilot/intervention-records';
import {CitationScope,References} from './assistance-references';

export type InterventionRecord={
 id:string;status:'pending'|'resolved';version:number;created:string;body:InterventionBody;
};
const workflowLabel={intake:'Intake analysis',medical:'Medical extraction',draft:'Draft preparation',chat:'Matter AI'};
const countLabel=(count:number)=>count===1?'1 request':count+' requests';

export function InterventionQueue({alerts,onOpen}:{alerts:InterventionAlert[];onOpen:(caseId:string)=>void}){
 if(!alerts.length)return null;
 return <section className="card intervention-queue" aria-label="Cases waiting for human review">
  <div className="section-title"><BellRing size={19} aria-hidden="true"/><h3>Waiting for human review</h3></div>
  <ul>{alerts.map(alert=><li key={alert.caseId}>
   <strong>{alert.name}</strong>
   <button type="button" className="secondary small" onClick={()=>onOpen(alert.caseId)}>
    Open {countLabel(alert.openCount)}<span className="sr-only"> for {alert.name}</span>
   </button>
  </li>)}</ul>
 </section>;
}

type Decision={version:number;option:number|null;note:string};

function InterventionCard({item,casePath,apiRoot,canResolve,busy,onResolve}:{
 item:InterventionRecord;casePath:string;apiRoot:string;canResolve:boolean;busy:boolean;
 onResolve:(id:string,input:Decision)=>void;
}){
 const {body}=item;
 const controlId=useId();
 const [choice,setChoice]=useState<number|'own'>();
 const [note,setNote]=useState('');
 const options=body.options.map((option,index)=>({option,index})).sort((a,b)=>b.option.preference-a.option.preference);
 const sources=body.sources.map(source=>{
  if(source.url?.startsWith('/'))return {...source,url:apiRoot+source.url};
  if(!source.url&&source.documentId&&source.page&&(!source.kind||source.kind==='case_document')){
   return {...source,kind:'case_document',url:casePath+'/documents/'+encodeURIComponent(source.documentId)+'/file#page='+source.page};
  }
  return source;
 });
 const resolved=body.resolution;
 return <article className="intervention-card">
  <div className="intervention-meta"><strong>{workflowLabel[body.workflow]}</strong><time dateTime={item.created}>{new Date(item.created).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'})}</time></div>
  <h3>{body.question}</h3>
  {body.trigger&&<p className="intervention-trigger">{body.trigger}</p>}
  <CitationScope citations={body.citations} sources={sources}>
   <p>{body.context}<References citations={body.citations} sources={sources}/></p>
  </CitationScope>
  <p className="intervention-score-note">AI preference is an estimate of how suitable each next step is based on the available evidence. Higher scores indicate stronger preference.</p>
  <ul className="intervention-options">{options.map(({option,index})=><li key={index}>
   <div className="intervention-option-title"><h4>{option.title}</h4><span aria-label={option.preference+' percent AI preference'}>{option.preference}% AI preference</span></div>
   <div className="intervention-tradeoffs">
    <div><strong>Pros</strong><ul>{option.pros.map((pro,i)=><li key={i}>{pro}</li>)}</ul></div>
    <div><strong>Cons</strong><ul>{option.cons.map((con,i)=><li key={i}>{con}</li>)}</ul></div>
   </div>
  </li>)}</ul>
  {resolved?<div className="intervention-receipt">
   <strong>{resolved.option===null?'Reviewer’s own decision':body.options[resolved.option]?.title}</strong>
   <p>{resolved.note}</p>
   <small>{resolved.actorName||resolved.actor} · {new Date(resolved.at).toLocaleString()}</small>
  </div>:canResolve?<form className="intervention-decision" onSubmit={event=>{
   event.preventDefault();
   if(choice!==undefined&&note.trim().length>=10)onResolve(item.id,{version:item.version,option:choice==='own'?null:choice,note});
  }}>
   <fieldset disabled={busy}>
    <legend>Choose the next step</legend>
    {options.map(({option,index})=><label key={index}><input type="radio" name={controlId} checked={choice===index} onChange={()=>setChoice(index)}/>{option.title}</label>)}
    <label><input type="radio" name={controlId} checked={choice==='own'} onChange={()=>setChoice('own')}/>Record my own decision</label>
   </fieldset>
   <label htmlFor={controlId+'-note'}>{choice==='own'?'Your decision and reasoning':'Decision note'}</label>
   <textarea id={controlId+'-note'} value={note} onChange={event=>setNote(event.target.value)} rows={3} minLength={10} maxLength={2000} required disabled={busy}/>
   <button className="primary" type="submit" disabled={busy||choice===undefined||note.trim().length<10}>Record decision</button>
   <small>CasePilot records your decision. Carry out the chosen next step through the case workflow.</small>
  </form>:<p className="intervention-receipt">An attorney must record the decision for draft preparation.</p>}
 </article>;
}

export function HumanInterventions({records,caseId,employee,role,busy,onResolve}:{
 records:InterventionRecord[];caseId:string;employee:boolean;role:string;busy:boolean;
 onResolve:(id:string,input:Decision)=>void;
}){
 if(!records.length)return null;
 const apiRoot=employee?'/api/employee':'/api';
 const casePath=apiRoot+'/cases/'+caseId;
 const pending=records.filter(item=>item.status==='pending');
 const resolved=records.filter(item=>item.status==='resolved');
 const render=(item:InterventionRecord)=><InterventionCard key={item.id} item={item} casePath={casePath} apiRoot={apiRoot}
  canResolve={item.body.workflow!=='draft'||role==='attorney'} busy={busy} onResolve={onResolve}/>;
 return <section className="card human-interventions" id="case-human-review" aria-labelledby="case-human-review-title">
  <div className="section-title"><BellRing size={20} aria-hidden="true"/><h2 id="case-human-review-title">Human review</h2>
   {!!pending.length&&<span className="intervention-count">{countLabel(pending.length)} pending</span>}
  </div>
  {pending.map(render)}
  {!!resolved.length&&<details className="intervention-history"><summary>Recorded decisions ({resolved.length})</summary>{resolved.map(render)}</details>}
 </section>;
}
