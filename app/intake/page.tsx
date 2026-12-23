'use client';
import {demoIntakePreview} from '../../lib/casepilot/demo-questions';
import {FieldReference} from '../assistance-references';
import {incidentLabels as names, incidentQuestion} from '../../lib/casepilot/intake-choices';
import {interview,interviewSkip} from '../../lib/casepilot/intake-interview';
import type {FieldTrace} from '../../lib/casepilot/traceability';
import {useEffect,useRef,useState} from 'react';
import {ArrowRight,ArrowUpRight,Check,CheckCircle2,MessageSquare,Scale,Send,ShieldCheck,LoaderCircle} from 'lucide-react';
type Chat={id:string;version:number;fields:Record<string,string>;callbackSaved:boolean;fieldSources:Record<string,FieldTrace>;messages:{id?:string;role:string;text:string;kind?:string}[];next:{key:string|null;text:string};submitted:boolean;awaitingReview:boolean;reviewRejected:boolean;locked:boolean;reference:string|null;mode:string};
const labels:Record<string,string>={description:'What happened',kind:'Incident type',incident:'Incident date',location:'City and state',treatment:'Medical care',name:'Full name',email:'Email address',phone:'Phone number',...Object.fromEntries(Object.entries(interview).map(([key,detail])=>[key,detail.label]))};
const samples:Record<string,string>={description:'A driver rear-ended my car while I was stopped at a red light.',kind:'car',incident:'2026-11-10',location:'Baton Rouge, Louisiana',treatment:'I visited urgent care for neck discomfort.',name:'Taylor Morgan',email:'taylor.morgan@example.test',phone:'225-555-0184',injuredPerson:'This inquiry is about my own injury.',parties:'The other driver was Jordan Sample.',representation:'I have not worked with a lawyer on this.',injuries:'My neck started hurting that evening.',careDetails:'I went to urgent care the next morning and have a follow-up appointment.',impact:'I missed two days of work.',evidence:'I have photos and the police report number.',coverage:'The other driver gave me their insurance information. No one has made an offer.',urgency:'I haven’t received any paperwork with a deadline.'};
type IncidentKind = keyof typeof names;
const treatmentChoices = [
 {label:'Yes', answer:'Medical care was received.'},
 {label:'No, not yet', answer:'No medical care yet.'},
 {label:'Prefer to discuss with staff', answer:'I prefer to discuss medical care with staff.'},
];
const intakeKey='casepilot-intake';
const pendingStartKey='casepilot-intake-start';
const unavailable='We couldn’t reach the intake assistant. Please try again.';
class IntakeError extends Error {
 constructor(message:string,readonly status:number){super(message);}
}
export default function IntakePage(){
 const [aiConsent,setAiConsent]=useState(false);
 const [callbackPhone,setCallbackPhone]=useState(''),[allowCallback,setAllowCallback]=useState(false),[skippedCallback,setSkippedCallback]=useState(''),[callbackOpen,setCallbackOpen]=useState(false);
 const [incidentKind, setIncidentKind] = useState<IncidentKind | ''>('');
 const [config,setConfig]=useState<any>(null),[chat,setChat]=useState<Chat|null>(null),[text,setText]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[consent,setConsent]=useState(false),[edit,setEdit]=useState<Record<string,string>>({});const messages=useRef<HTMLDivElement>(null), composeHeading=useRef<HTMLElement>(null), focusCompose=useRef(false),pending=useRef<{requestId:string;text:string}|null>(null);
 async function api(path:string,method='GET',body?:unknown){
  let response:Response,data:any;
  try{
   response=await fetch('/api/client'+path,{method,headers:{'Content-Type':'application/json','x-casepilot-action':'1'},body:body?JSON.stringify(body):undefined});
   data=await response.json();
  }catch{throw new IntakeError(unavailable,0);}
  if(!response.ok)throw new IntakeError(data?.error?.code==='validation'?'Please check your answer and try again.':data?.error?.message||unavailable,response.status);
  return data;
 }
 useEffect(()=>{
  let active=true;
  async function restore(){
   try{
    const c=await api('/config');
    const saved=localStorage.getItem(intakeKey)||sessionStorage.getItem(intakeKey)||sessionStorage.getItem(pendingStartKey);
    let restored:Chat|null=null;
    if(saved){
     try{restored=await api('/conversations/'+saved);}
     catch(error){
      if(!(error instanceof IntakeError)||error.status!==404)throw error;
      localStorage.removeItem(intakeKey);
      sessionStorage.removeItem(intakeKey);
     }
    }
    if(!restored)restored=await api('/conversations');
    if(!active)return;
    if(restored){
     localStorage.setItem(intakeKey,restored.id);
     sessionStorage.removeItem(pendingStartKey);
     setChat(restored);
     setEdit(restored.fields);
    }
    setConfig(c);
   }catch(error){if(active)setError(error instanceof IntakeError?error.message:unavailable);}
  }
  void restore();
  return ()=>{active=false;};
 },[]);
 useEffect(() => {
  const list = messages.current;
  if (list) list.scrollTop = list.scrollHeight;
 }, [chat?.messages.length]);
 useEffect(() => {
  if (focusCompose.current && composeHeading.current) {
   composeHeading.current.focus();
   focusCompose.current = false;
  }
 }, [chat?.id, chat?.next.key, chat?.version, skippedCallback, callbackOpen]);
 const inFlight=useRef(false);
 async function run(fn:()=>Promise<void>){
  if(inFlight.current)return;
  inFlight.current=true;setBusy(true);setError('');
  try{await fn();}
  catch(error){setError(error instanceof IntakeError?error.message:unavailable);}
  finally{inFlight.current=false;setBusy(false);}
 }
 const phase=!chat?0:chat.next.key?1:2;
 const showCallback=chat&&!chat.locked&&!chat.callbackSaved&&(callbackOpen||(!chat.fields.phone&&skippedCallback!==chat.id&&chat.next.key==='description'));
 const optionalQuestion=!!chat?.next.key&&Object.hasOwn(interview,chat.next.key);
 const inputType=chat?.next.key==='incident'?'date':chat?.next.key==='email'?'email':chat?.next.key==='phone'?'tel':chat?.next.key==='name'?'text':null;
 const start = (kind?: IncidentKind) => run(async () => {
  const cid = sessionStorage.getItem(pendingStartKey) || crypto.randomUUID();
  sessionStorage.setItem(pendingStartKey, cid);
  const d = await api('/conversations', 'POST', {id: cid, mode: aiConsent&&config.live?'live':'offline', aiConsent, kind});
  localStorage.setItem(intakeKey, d.id);
  sessionStorage.removeItem(intakeKey);
  sessionStorage.removeItem(pendingStartKey);
  focusCompose.current = true;
  setChat(d);
  setEdit(d.fields);
  setCallbackPhone('');
  setAllowCallback(false);
  setCallbackOpen(false);
 });
 const saveCallback=()=>run(async()=>{
  if(!chat||!allowCallback)return;
  const d=await api('/conversations/'+chat.id+'/callback','POST',{version:chat.version,phone:callbackPhone,consent:allowCallback});
  focusCompose.current=true;
  setChat(d);
  setEdit(d.fields);
  setCallbackPhone('');
  setAllowCallback(false);
  setCallbackOpen(false);
 });
 const send = (value = text, quickReply = false) => run(async () => {
  if (!chat || !value.trim()) return;
  const event = pending.current?.text === value ? pending.current : {requestId: crypto.randomUUID(), text: value};
  pending.current = event;
  const d = await api('/conversations/' + chat.id + '/messages', 'POST', {version: chat.version, ...event});
  focusCompose.current = quickReply;
  setChat(d);
  setEdit(d.fields);
  setText('');
  pending.current = null;
 });
 const reload=()=>run(async()=>{
  if(!chat){window.location.reload();return;}
  const d=await api('/conversations/'+chat.id);
  if(pending.current&&d.messages.some((m:Chat['messages'][number])=>m.id===chat.id+':'+pending.current?.requestId)){
   pending.current=null;
   setText('');
  }
  setChat(d);setEdit(d.fields);
 });
 const submit=()=>run(async()=>{if(!chat)return;const d=await api('/conversations/'+chat.id+'/confirm','POST',{version:chat.version,fields:edit,consent:chat.locked||consent});setChat(d);});
 return <div className="client-site"><div className="client-demo">{config?.demo?'Independent portfolio demonstration · Use fictional details only':'Online intake · Staff review required'}<a href="/">Demo staff workspace <ArrowUpRight size={12}/></a></div><header className="client-header"><a className="client-brand" href="/intake"><span><Scale size={23}/></span><div>CasePilot<span>PERSONAL INJURY INTAKE</span></div></a><a className="client-header-link" href="#conversation">Start an inquiry <ArrowRight size={15}/></a></header><main className="client-main"><section className="client-intro"><h1>Start an injury inquiry</h1><p>Answer one question at a time. You can check and edit your answers before sending them to staff.</p><div className="client-scope"><strong>Before you begin</strong><p>This assistant collects information. It does not provide legal advice, determine eligibility, or create an attorney-client relationship. Do not use this form for emergencies or time-sensitive legal deadlines.</p>{config?.demo&&<p>This independent demo is not operated by or connected to Chris Corzo Injury Attorneys. No one at the firm receives these inquiries.</p>}</div></section><section className="client-chat" id="conversation" aria-labelledby="intake-heading" tabIndex={-1}><div className="chat-heading"><span className="chat-avatar"><MessageSquare size={21}/></span><div><h2 id="intake-heading">Intake assistant</h2><p>{chat?.submitted?'Inquiry recorded':chat?.awaitingReview?'Employee review pending':chat?'Your inquiry':'Start with one quick question'}</p></div><span className="chat-status"><i/> {chat?.submitted?'Complete':'Ready'}</span></div><ol className="client-progress" aria-label="Intake progress">{['Get started','Your story',chat?.submitted||chat?.awaitingReview?'Submitted':'Review'].map((step,i)=><li key={i} className={i<phase?'done':i===phase?'current':''} aria-current={i===phase?'step':undefined}><span>{i<phase?<Check size={12}/>:i+1}</span>{step}</li>)}</ol>{error&&<div className="chat-error" role="alert">{error}<button onClick={reload} disabled={busy}>{chat?'Reload saved progress':'Try again'}</button></div>}{!chat ? (
  <>
  <form className="chat-welcome intake-starter" aria-busy={busy} onSubmit={e => {
   e.preventDefault();
   if (incidentKind) void start(incidentKind);
  }}>
   <fieldset disabled={busy || !config} aria-describedby="intake-starter-help">
    <legend>{incidentQuestion}</legend>
    <p id="intake-starter-help">Choose the closest match. You can change it when you review your inquiry.</p>
    <div className="intake-starter-options">
     {Object.entries(names).map(([value, label]) => (
      <label key={value}>
       <input type="radio" name="incident-kind" value={value} checked={incidentKind === value}
        onChange={() => setIncidentKind(value as IncidentKind)} />
       <span>{label}</span>
      </label>
     ))}
    </div>
    {config?.live&&<label className="checkbox"><input type="checkbox" checked={aiConsent} onChange={event=>setAiConsent(event.target.checked)}/><span>Allow the AI assistant to read my answers and help identify missing details.</span></label>}
   <div className="intake-starter-actions">
     <button type="submit" className="primary" disabled={!incidentKind}>Continue</button>
     <button type="button" className="secondary" onClick={() => void start()}>Skip this question</button>
    </div>
   </fieldset>
   {busy && <p role="status">Opening your inquiry…</p>}
   <small>Progress is saved on the server. Access from this browser expires after seven days.</small>
  </form>
  {config?.demo&&<section className="chat-welcome" aria-labelledby="intake-preview-heading">
   <h3 id="intake-preview-heading">Sample intake conversation</h3>
   <div className="intake-demo-transcript">
    {demoIntakePreview.map((message,index)=><div key={index} className={`chat-bubble ${message.role}`}>
     <small>{message.role==='user'?'Sample client':'Intake assistant'}</small><p>{message.text}</p>
    </div>)}
   </div>
  </section>}
  </>
 ):showCallback?<form className="chat-welcome intake-starter" aria-busy={busy} onSubmit={e=>{e.preventDefault();void saveCallback();}}>
  <fieldset disabled={busy}>
   <legend>Would you like intake staff to call you?</legend>
   <p>Leave a number now and staff can follow up about your inquiry even if you stop here.</p>
   <label>Phone number<input type="tel" autoComplete="tel" maxLength={30} value={callbackPhone} required onChange={e=>setCallbackPhone(e.target.value)}/></label>
   <label className="checkbox"><input type="checkbox" checked={allowCallback} required onChange={e=>setAllowCallback(e.target.checked)}/><span>Intake staff may call this number about my inquiry.</span></label>
   <div className="intake-starter-actions">
    <button className="primary" disabled={!callbackPhone.trim()||!allowCallback}>Save number &amp; continue</button>
    <button type="button" className="secondary" onClick={()=>{focusCompose.current=true;setSkippedCallback(chat.id);setCallbackOpen(false);}}>Continue without a callback</button>
   </div>
  </fieldset>
 </form>:(chat.submitted||chat.awaitingReview||chat.reviewRejected)?<div className="chat-success"><CheckCircle2 size={45}/><div className="eyebrow">{chat.awaitingReview?'AWAITING EMPLOYEE REVIEW':chat.reviewRejected?'REVIEW COMPLETED':'INQUIRY RECEIVED'}</div><h3>{chat.awaitingReview?'Your details are ready for review.':chat.reviewRejected?'Please contact staff directly.':'Your story has a next step.'}</h3><p>{chat.awaitingReview?'An employee must review your confirmed inquiry before a ticket is created. This does not mean your case has been accepted.':chat.reviewRejected?'Staff did not approve automatic ticket creation. This is not a representation decision.':'Your intake ticket is awaiting staff review. This confirmation does not mean your case has been accepted.'}</p>{chat.reference&&<div className="ticket-reference"><small>YOUR REFERENCE</small><strong>{chat.reference}</strong></div>}{config?.demo&&<a href="/" className="primary">See it in the staff workspace <ArrowUpRight size={16}/></a>}<button className="text-button" onClick={()=>{localStorage.removeItem(intakeKey);sessionStorage.removeItem(intakeKey);setAiConsent(false);setChat(null);setEdit({});setConsent(false);setIncidentKind('');}}>Start another inquiry</button></div>:<><div className="chat-messages" ref={messages} aria-live="polite" aria-relevant="additions">{chat.messages.map((m, i) => <div key={m.id ?? i} className={'chat-bubble ' + m.role}>{m.role === 'assistant' && <small>INTAKE ASSISTANT</small>}<p id={i === chat.messages.length - 1 && m.role === 'assistant' ? 'current-intake-question' : undefined}>{m.text}</p></div>)}{busy&&<div className="chat-bubble assistant"><LoaderCircle size={17} className="spin"/><span> Saving your progress…</span></div>}</div>{chat.next.key&&!chat.locked?<div className="chat-compose"><div className="chat-detail-progress"><strong tabIndex={-1} ref={composeHeading} aria-describedby="current-intake-question">{labels[chat.next.key]||'Your answer'}</strong>{optionalQuestion&&<span>Optional</span>}</div>{chat.next.key==='kind'?<div className="incident-options">{Object.entries(names).map(([k,v])=><button className="secondary small" disabled={busy} key={k} onClick={()=>send(k, true)}>{v}</button>)}</div>:<>
 {chat.next.key === 'treatment' && (
  <div className="incident-options treatment-options" role="group" aria-label="Has the injured person received medical care?">
   {treatmentChoices.map(({label, answer}) => (
    <button type="button" className="secondary" key={label} disabled={busy} onClick={() => void send(answer, true)}>{label}</button>
   ))}
  </div>
 )}
 <form onSubmit={e=>{e.preventDefault();void send();}}><label className="sr-only" htmlFor="client-message">{chat.next.text}</label>{inputType?<input id="client-message" type={inputType} autoComplete={chat.next.key==='name'?'name':chat.next.key==='email'?'email':chat.next.key==='phone'?'tel':'off'} placeholder={chat.next.key==='email'?'you@example.test':chat.next.key==='phone'?'Phone number':chat.next.key==='name'?'Your full name':undefined} max={inputType==='date'?new Date().toISOString().slice(0,10):undefined} maxLength={chat.next.key==='phone'?30:180} value={text} onChange={e=>setText(e.target.value)} required disabled={busy}/>:<textarea id="client-message" rows={2} value={text} maxLength={optionalQuestion?600:3000} onChange={e=>setText(e.target.value)} placeholder={chat.next.key==='treatment'?'Or add medical care details…':'Type your answer…'} disabled={busy} required/>}<button className="primary" aria-label="Send answer" disabled={busy||!text.trim()}><Send size={18}/></button></form></>}<div className="chat-answer-help">{!chat.callbackSaved&&<button type="button" className="text-button" disabled={busy} onClick={()=>{setCallbackPhone(chat.fields.phone||'');setCallbackOpen(true);}}>Request a callback</button>}{optionalQuestion&&<button type="button" className="text-button" disabled={busy} onClick={()=>void send(interviewSkip,true)}>Discuss with staff instead</button>}{config?.demo&&chat.next.key&&<button className="text-button" disabled={busy} onClick={()=>send(samples[chat.next.key!], true)}>Use a fictional sample answer <ArrowRight size={12}/></button>}</div><p>{chat.mode==='live'?'AI can make mistakes. Review every detail.':'You can edit all details before submission.'}</p></div>:<form className="chat-review" onSubmit={e=>{e.preventDefault();void submit();}}><div className="section-title"><ShieldCheck size={19}/><h3 tabIndex={-1} ref={heading => {composeHeading.current = heading;}}>Review your inquiry</h3></div><div className="form-grid">{Object.entries(labels).filter(([k])=>Object.hasOwn(chat.fields,k)).map(([k,label])=><div key={k} className={['description','treatment','location'].includes(k)||Object.hasOwn(interview,k)?'full':''}><label>{label}{k==='kind'?<select value={edit[k]||''} disabled={chat.locked||busy} onChange={e=>setEdit({...edit,[k]:e.target.value})}>{Object.entries(names).map(([v,n])=><option key={v} value={v}>{n}</option>)}</select>:(['description','treatment'].includes(k)||Object.hasOwn(interview,k))?<textarea value={edit[k]||''} maxLength={k==='description'?3500:k==='treatment'?1000:600} required disabled={chat.locked||busy} onChange={e=>setEdit({...edit,[k]:e.target.value})}/>:<input value={edit[k]||''} type={k==='incident'?'date':k==='email'?'email':k==='phone'?'tel':'text'} required maxLength={k==='email'?180:k==='phone'?30:180} disabled={chat.locked||busy} max={k==='incident'?new Date().toISOString().slice(0,10):undefined} onChange={e=>setEdit({...edit,[k]:e.target.value})}/>}</label><FieldReference value={edit[k]||''} trace={chat.fieldSources?.[k]} messages={chat.messages}/></div>)}</div><label className="checkbox"><input type="checkbox" checked={chat.locked||consent} onChange={e=>setConsent(e.target.checked)} disabled={chat.locked||busy} required/><span>I confirm these details and give permission for staff to contact me about this inquiry. I understand this is not case acceptance.</span></label><button className="primary" disabled={busy||(!chat.locked&&!consent)}>{busy?<LoaderCircle size={16} className="spin"/>:<><Check size={16}/> {chat.locked?'Retry submission':'Confirm & submit inquiry'}</>}</button></form>}</>}<div className="chat-footnote"><ShieldCheck size={12}/> {config?.demo?'Fictional demo · no inquiry is sent to a law firm':'Saved details are available to authorized intake staff'}</div></section></main><footer className="client-footer"><span>CasePilot · Thoughtful intake. Human judgment.</span><a href="/">Employee workspace <ArrowUpRight size={13}/></a></footer></div>;
}
