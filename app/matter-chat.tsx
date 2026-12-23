'use client';

import {useCallback,useEffect,useRef,useState} from 'react';
import {ArrowUp,LoaderCircle,MessageSquare,RefreshCw} from 'lucide-react';
import type {MatterChatEntry} from '../lib/casepilot/matter-chat';
import {CitationScope,References} from './assistance-references';

type Api=(path:string,method?:string,body?:unknown)=>Promise<any>;
type Thread={snapshot:string;engine:'live'|'offline';needsUpdate:boolean;recordOverviewAvailable?:boolean;latestUpdateId?:string;briefOutsideHistory?:MatterChatEntry;entries:MatterChatEntry[]};
const headings={key:'Key point',overview:'Matter overview',answer:'Answer',outlook:'Conditional outlook',next:'What to do next',gap:'What needs verification'};
const suggestedQuestions=[
 ['Case in brief','Summarize what the attorney should know, separating documented facts from client reports.'],
 ['What needs verification?','What is the most important fact still to verify, and which record or witness could help?'],
 ['What should we do next?','What are the highest-priority next steps, and what in the file supports each one?'],
 ['Evidence and law','Which facts and legal sources matter most to the outlook, and what could change it?'],
] as const;
const time=new Intl.DateTimeFormat('en-PH',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Manila'});

const responseSections=['answer','key','overview','next','outlook','gap'] as const;
const displaySources=(entry:MatterChatEntry,employee:boolean)=>entry.sources.map(source=>({
 ...source,url:source.url?.startsWith('/')?`${employee?'/api/employee':'/api'}${source.url}`:source.url,
}));

function MatterPoint({point,entry,employee}:{point:MatterChatEntry['points'][number];entry:MatterChatEntry;employee:boolean}){
 return <article><p>{point.text}<References citations={point.citations} sources={displaySources(entry,employee)}/></p></article>;
}

export default function MatterChat({caseId,activity,employee,api}:{caseId:string;activity:string;employee:boolean;api:Api}){
 const [thread,setThread]=useState<Thread>();
 const [question,setQuestion]=useState('');
 const [busy,setBusy]=useState<'checking'|'updating'|'answering'>();
 const [error,setError]=useState('');
 const path=`/cases/${caseId}/chat`;
 const inFlight=useRef(false);
 const request=useRef<{requestId:string;question:string}|null>(null);
 const mounted=useRef(false);
 const questionInput=useRef<HTMLTextAreaElement>(null);
 const failedSnapshot=useRef<string|null>(null);
 const retryAt=useRef(0);

 const sync=useCallback(async(force=false)=>{
  if(inFlight.current)return;
  inFlight.current=true;
  if(force)setBusy('checking');
  let snapshot:string|undefined;
  try{
   const current:Thread=await api(path);
   if(!mounted.current)return;
   setThread(current);
   snapshot=current.snapshot;
   if(current.needsUpdate&&(force||failedSnapshot.current!==snapshot||Date.now()>=retryAt.current)){
    setBusy('updating');
    setError('');
    const next:Thread=await api(path,'POST',{type:'refresh'});
    if(!mounted.current)return;
    setThread(next);
    failedSnapshot.current=next.recordOverviewAvailable?next.snapshot:null;
    if(next.recordOverviewAvailable)retryAt.current=Date.now()+45_000;
   }
  }catch(cause){
   if(!mounted.current)return;
   failedSnapshot.current=snapshot||null;
   retryAt.current=Date.now()+45_000;
   setError((cause as Error).message);
  }finally{
   inFlight.current=false;
   if(mounted.current)setBusy(undefined);
  }
 },[api,path]);

 useEffect(()=>{
  mounted.current=true;
  const interval=window.setInterval(()=>{if(!document.hidden)void sync();},8000);
  const onFocus=()=>void sync();
  window.addEventListener('focus',onFocus);
  return ()=>{
   mounted.current=false;
   window.clearInterval(interval);
   window.removeEventListener('focus',onFocus);
  };
 },[sync]);
 useEffect(()=>{void sync();},[activity,sync]);

 async function send(event:React.FormEvent){
  event.preventDefault();
  const value=question.trim();
  if(value.length<2||inFlight.current||thread?.engine!=='live')return;
  if(request.current?.question!==value)request.current={requestId:crypto.randomUUID(),question:value};
  inFlight.current=true;
  setBusy('answering');
  setError('');
  try{
   const next:Thread=await api(path,'POST',{type:'question',...request.current});
   if(!mounted.current)return;
   setThread(next);
   setQuestion('');
   request.current=null;
  }catch(cause){
   if(mounted.current)setError((cause as Error).message);
  }finally{
   inFlight.current=false;
   if(mounted.current)setBusy(undefined);
  }
 }

 const brief=thread?.entries.find(entry=>entry.id===thread.latestUpdateId)??thread?.briefOutsideHistory;
 const first=(section:MatterChatEntry['points'][number]['section'])=>brief?.points.find(point=>point.section===section);
 const keyPoint=first('key')??first('gap')??first('next')??first('overview')??first('outlook');
 const summary=first('overview'),next=first('next');
 const briefPoints=[keyPoint,summary&&summary.text!==keyPoint?.text?summary:undefined,next&&next.text!==keyPoint?.text&&next.text!==summary?.text?next:undefined].filter((point):point is NonNullable<typeof point>=>!!point);
 const canAsk=thread?.engine==='live'&&busy!=='answering';
 const questions=(thread?.entries??[]).filter(entry=>!!entry.question);
 const visibleQuestion=[...questions].reverse().find(entry=>!entry.synthetic)
  ??questions.find(entry=>entry.sources.filter(source=>source.kind==='law').length>1)
  ??questions.at(-1);

 return <section className="card matter-chat" aria-labelledby="matter-chat-title" aria-describedby="matter-chat-description">
  <div className="section-title">
   <MessageSquare size={18}/>
   <h3 id="matter-chat-title">Matter AI chat</h3>
   <button type="button" className="secondary small" disabled={!!busy} onClick={()=>void sync(true)}>
    <RefreshCw size={14}/> Check for updates
   </button>
  </div>
  <p id="matter-chat-description" className="matter-chat-description">Matter AI uses this case’s uploaded files, evidence, case notes, intake conversations, and relevant Law Library sources. It uses earlier chat messages to understand follow-up questions and cites the sources behind its answers.</p>
  <div className="matter-chat-status" role="status">
   {busy?<><LoaderCircle className="spin" size={15}/>{busy==='answering'?'Preparing a cited answer…':busy==='updating'?'Reviewing the latest records and law…':'Checking for changes…'}</>:
    !thread?'Opening chat…':thread.recordOverviewAvailable?'Live AI is temporarily unavailable. A cited record overview is available.':thread.needsUpdate?'New information is waiting for review.':
    thread.engine==='offline'?'Live AI unavailable · record overview only':'Staff workspace · updates as records change'}
  </div>
  {error&&<p className="warning-text" role="alert">{error}</p>}
  {brief&&keyPoint&&<CitationScope citations={briefPoints.flatMap(point=>point.citations)} sources={displaySources(brief,employee)}><section className="matter-brief" aria-labelledby="matter-brief-title">
   <div className="matter-brief-header"><h4 id="matter-brief-title">Attorney brief</h4>
    {brief.snapshot!==thread?.snapshot?<span className="badge">Earlier records</span>:brief.engine==='offline'?<span className="badge">Record overview</span>:null}
   </div>
   <div className="matter-brief-key"><h5>Key point</h5><MatterPoint point={keyPoint} entry={brief} employee={employee}/></div>
   {summary&&summary.text!==keyPoint.text&&<div><h5>Case summary</h5><MatterPoint point={summary} entry={brief} employee={employee}/></div>}
   {next&&next.text!==keyPoint.text&&next.text!==summary?.text&&<div><h5>Next step</h5><MatterPoint point={next} entry={brief} employee={employee}/></div>}
  </section></CitationScope>}
  <div className="matter-chat-thread" role="log" aria-label="Matter AI conversation" tabIndex={0}>
   {[...(thread?.entries||[])].reverse().map((entry,index)=>{
    const stale=!entry.synthetic&&entry.snapshot!==thread?.snapshot;
    const expanded=entry.id===visibleQuestion?.id||!entry.question&&index===0&&!(keyPoint&&entry.id===brief?.id);
    const label=entry.question?'Staff question':entry.engine==='offline'?'Record overview':entry.changes.length?'Matter update':'Matter overview';
    return <CitationScope key={entry.id} citations={responseSections.flatMap(section=>entry.points.filter(point=>point.section===section).flatMap(point=>point.citations))} sources={displaySources(entry,employee)}><details className="matter-chat-turn" open={expanded}>
     <summary><strong>{entry.question||label}</strong>{entry.synthetic&&<span className="badge">Sample reply</span>}<time dateTime={entry.created}>{time.format(new Date(entry.created))}</time>{stale&&<span className="badge">Earlier records</span>}</summary>
     {!entry.question&&entry.changes.length>0&&<p className="muted tiny">Changes recorded · {[...new Set(entry.changes)].map(change=>change.replaceAll(/[._]/g,' ')).join(', ')}</p>}
     {responseSections.map(section=>{
      const points=entry.points.filter(point=>point.section===section);
      if(!points.length)return null;
      return <div className="matter-chat-section" key={section}><h4>{headings[section]}</h4>
       {points.map((point,n)=><MatterPoint point={point} entry={entry} employee={employee} key={n}/>)}
      </div>;
     })}
     {entry.limits.length>0&&<details className="matter-chat-limits" open={!entry.points.some(point=>point.section==='outlook')}>
      <summary>Limits of this reply</summary><ul>{entry.limits.map((limit,n)=><li key={n}>{limit}</li>)}</ul>
     </details>}
    </details></CitationScope>;
   })}
  </div>
  <form className="matter-chat-form" onSubmit={send}>
   <label htmlFor="matter-chat-question">Ask about this matter</label>
   <div className="matter-chat-suggestions" role="group" aria-label="Suggested questions">{suggestedQuestions.map(([label,prompt])=><button key={label} type="button" className="secondary small" disabled={!canAsk} onClick={()=>{setQuestion(prompt);questionInput.current?.focus();}}>{label}</button>)}</div>
   <div><textarea id="matter-chat-question" ref={questionInput} rows={2} maxLength={2000}
    placeholder="What evidence would change the outlook?"
    value={question} onChange={event=>setQuestion(event.target.value)} disabled={!canAsk}/>
    <button className="primary" disabled={!!busy||thread?.engine!=='live'||question.trim().length<2}><ArrowUp size={15}/> Send</button></div>
  </form>
 </section>;
}
