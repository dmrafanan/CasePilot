'use client';
import {createContext,useContext,useId,type ReactNode} from 'react';
import {Popover} from 'radix-ui';
import {X} from 'lucide-react';
import type {FieldTrace,TraceCitation,TraceStatement,IntakeMessage} from '../lib/casepilot/traceability';
export type DisplaySource={id:string;label?:string;name?:string;text:string;kind?:string;page?:number;locator?:string;url?:string;version?:string;qualification?:string};
const CitationNumbers=createContext<Map<string,number>|null>(null);
const supported=(citation:TraceCitation,sources:DisplaySource[])=>sources.some(source=>source.id===citation.sourceId&&!!citation.quote&&source.text.includes(citation.quote));
/** Source IDs identify the existing page/passage/message target; quotations stay local to each point. */
export function citationNumbers(citations:TraceCitation[],sources:DisplaySource[]){
 const numbers=new Map<string,number>();
 for(const citation of citations)if(supported(citation,sources)&&!numbers.has(citation.sourceId))numbers.set(citation.sourceId,numbers.size+1);
 return numbers;
}
export function CitationScope({citations,sources,children}:{citations:TraceCitation[];sources:DisplaySource[];children:ReactNode}){
 const parent=useContext(CitationNumbers);
 return <CitationNumbers.Provider value={parent??citationNumbers(citations,sources)}>{children}</CitationNumbers.Provider>;
}
const sourceLabel=(source:DisplaySource)=>[source.label||source.name||'Source',source.locator||(source.page?`p. ${source.page}`:null),source.kind==='workflow'?'Workflow guidance':null].filter(Boolean).join(' · ');

export function ReferenceDetails({source,quotes}:{source:DisplaySource;quotes:string[]}){
 return <>
  {quotes.map(quote=><blockquote key={quote}>{quote}</blockquote>)}
  {source.kind==='client_message'||source.kind==='client_confirmation'||source.kind==='intake_record'?<p className="muted tiny">Client-reported information; this reference does not independently verify it.</p>:source.kind==='workflow'?<p className="muted tiny">Application review guidance; this is not case evidence or legal authority.</p>:null}
  {(source.qualification||source.version)&&<p className="muted tiny">{[source.qualification,source.version&&`Source version ${source.version}`].filter(Boolean).join(' · ')}</p>}
  {source.url&&<a className="citation" href={source.url} target="_blank" rel="noreferrer">{source.kind==='case_document'?'Open case document':'Open source document'}{source.page?` · p. ${source.page}`:''}<span className="sr-only"> (opens in a new tab)</span></a>}
 </>;
}
function Reference({number,source,quotes}:{number:number;source:DisplaySource;quotes:string[]}){
 const titleId=useId();
 return <Popover.Root><Popover.Trigger asChild><button type="button" className="inline-citation" aria-label={`Reference ${number}: ${sourceLabel(source)}`} title={sourceLabel(source)}>[{number}]</button></Popover.Trigger>
  <Popover.Portal><Popover.Content className="citation-popover" sideOffset={8} collisionPadding={12} aria-labelledby={titleId}>
   <div className="citation-popover-heading"><h4 id={titleId}>[{number}] {sourceLabel(source)}</h4><Popover.Close className="citation-popover-close" aria-label="Close source details"><X size={16}/></Popover.Close></div>
   <ReferenceDetails source={source} quotes={quotes}/>
  </Popover.Content></Popover.Portal>
 </Popover.Root>;
}
export function References({citations,sources}:{citations:TraceCitation[];sources:DisplaySource[]}){
 const scope=useContext(CitationNumbers),numbers=scope??citationNumbers(citations,sources);
 // Group only identical targets within this point, retaining every distinct supporting excerpt.
 const targets=[...new Set(citations.map(c=>c.sourceId))];
 return <sup className="inline-references">{targets.map(id=>{
  const refs=citations.filter(c=>c.sourceId===id),source=sources.find(s=>s.id===id),number=numbers.get(id);
  if(!source||!number||refs.some(c=>!supported(c,sources)))return <span className="citation-unavailable warning-text" key={id}>Reference unavailable · review required</span>;
  return <Reference key={id} number={number} source={source} quotes={[...new Set(refs.map(c=>c.quote))]}/>;
 })}</sup>;
}
export function AssistanceStatements({statements,sources}:{statements:(TraceStatement|{text:string;kind:'uncertainty';basis:string;citations:TraceCitation[]})[];sources:DisplaySource[]}){
 return <CitationScope citations={statements.flatMap(s=>s.citations)} sources={sources}><div className="assistance-statements">{statements.map((s,i)=><article className="assistance-statement" key={i}><span className={'assistance-kind '+s.kind}>{s.kind==='client_reported'?'Client reported · unverified':s.kind==='suggestion'?'Suggested next step':'Open question / limitation'}</span><p>{s.text}<References citations={s.citations} sources={sources}/></p><p className="assistance-basis"><strong>Basis:</strong> {s.basis}</p></article>)}</div></CitationScope>;
}
export function FieldReference({value,trace,messages}:{value:string;trace?:FieldTrace;messages:(IntakeMessage|{id?:string;role:string;text:string;kind?:string})[]}){
 if(!trace)return <small className="field-source-note">Source not recorded · review this detail</small>;
 if(trace.value!==value)return <small className="field-source-note">Edited detail · your confirmation will record the new source</small>;
 const sources=messages.filter(m=>m.role==='user'&&m.id).map(m=>({id:m.id!,kind:m.kind==='confirmation'?'client_confirmation':'client_message',label:m.kind==='confirmation'?'Client confirmation':'Original client message',text:m.text}));
 return <div className="field-trace"><small>{trace.kind==='client_confirmed'?'Confirmed by client · unverified report':trace.kind==='ai_interpreted'?'AI interpretation · client review required':'Client reported · unverified'}<References citations={trace.citations} sources={sources}/></small></div>;
}
