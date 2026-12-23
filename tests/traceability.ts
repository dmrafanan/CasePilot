import {test} from 'node:test';
import assert from 'node:assert/strict';
import {analyzeIntake} from '../lib/casepilot/intake-analysis';
import {type Case,type Env} from '../lib/casepilot/base';
import {intakeRecordSources,intakeWorkflow,intakeQuotes,resolveIntakeAnalysis,validateTraceCitations,confirmationMessage,confirmedFieldSources,validateFieldSources,normalizeMessages} from '../lib/casepilot/traceability';
import {extractMedical} from '../lib/casepilot/medical';
import {adviceQuotes,reviewPolicy,validateAdvice,workflowAdvice} from '../lib/casepilot/advice';
import {renderToStaticMarkup} from 'react-dom/server';
import {createElement} from 'react';
import {AssistanceStatements,FieldReference,ReferenceDetails} from '../app/assistance-references';

const matter={id:'trace-case',name:'Alex Fictional',kind:'car',incident:'2026-11-10',description:'A vehicle struck my car while I was stopped at a light.',email:'fictional@example.test',phone:'225-555-0191'} as Case;
const fakeEnv={GEMINI_API_KEY:'test-not-real'} as Env;
const response=(result:unknown)=>new Response(JSON.stringify({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify(result)}]}}]}),{status:200});

test('intake claims, questions and suggestions retain canonical references and distinct labels',async()=>{
 const {result}=await analyzeIntake({} as Env,matter,'offline');assert.equal(result.traceabilityVersion,1);
 for(const point of [...result.summary,...result.missing,...result.nextSteps]){assert.ok(point.basis);validateTraceCitations(point.citations,result.sources);}
 assert.ok(result.summary.every(p=>p.kind==='client_reported'&&p.citations.every(c=>c.sourceId.startsWith('intake:trace-case:'))));
 assert.ok(result.nextSteps.every(p=>p.kind==='suggestion'));assert.ok(result.missing.every(p=>p.kind==='uncertainty'));
 const long=await analyzeIntake({} as Env,{...matter,description:'A long client report. '.repeat(230)},'offline');assert.ok(long.result.summary[1].text.length<=2000);
});
test('intake references reject missing quotes, invented IDs, altered text and workflow-backed factual summaries',()=>{
 const sources=[...intakeRecordSources(matter),intakeWorkflow],quotes=intakeQuotes(sources),point={text:'The client reported a car incident.',basis:'Unverified intake account.',quoteIds:[quotes[0].quoteId]};
 assert.throws(()=>resolveIntakeAnalysis({summary:[{...point,quoteIds:[]}],missing:[],nextSteps:[]},sources,quotes));
 assert.throws(()=>resolveIntakeAnalysis({summary:[{...point,quoteIds:['FORGED']}],missing:[],nextSteps:[]},sources,quotes),/not supplied/);
 assert.throws(()=>resolveIntakeAnalysis({summary:[{...point,quoteIds:[quotes.at(-1)!.quoteId]}],missing:[],nextSteps:[]},sources,quotes),/client information/);
 assert.throws(()=>validateTraceCitations([{sourceId:sources[0].id,quote:'Invented client text'}],sources),/does not match/);
});
test('live intake summaries restore canonical quotes rather than accepting model-written references',async()=>{
 const original=globalThis.fetch;
 try{globalThis.fetch=async(_url,init)=>{const request=JSON.parse(String(init?.body)),input=JSON.parse(request.contents[0].parts[0].text),quote=input.quoteCandidates.find((q:any)=>q.sourceId.endsWith(':description'));
  assert.ok(request.generationConfig.responseJsonSchema.properties.summary.items.properties.quoteIds.items.enum.includes(quote.quoteId));
  return response({summary:[{text:'The client reports a vehicle striking their stopped car.',basis:'Unverified original intake report.',quoteIds:[quote.quoteId]}],missing:[],nextSteps:[],interventions:[]});};
  const r=await analyzeIntake(fakeEnv,matter,'live');assert.equal(r.result.summary[0].citations[0].quote,matter.description);
  globalThis.fetch=async()=>response({summary:[{text:'An invented claim with no valid reference.',basis:'Unverified.',quoteIds:['OTHER_CASE']}],missing:[],nextSteps:[],interventions:[]});await assert.rejects(()=>analyzeIntake(fakeEnv,matter,'live'),/not supplied/);
 }finally{globalThis.fetch=original;}
});
test('confirmation creates field-specific sources and rejects stale values or references to assistant questions',()=>{
 const message=confirmationMessage('chat',3,{name:'Corrected Client',kind:'car'}),traces=confirmedFieldSources(message);validateFieldSources(message.fields!,traces,[message]);
 assert.equal(traces.kind.citations[0].quote,'kind: car');assert.equal(traces.name.kind,'client_confirmed');
 assert.throws(()=>validateFieldSources({name:'A different name'},traces,[message]),/matching client reference/);
 assert.throws(()=>validateFieldSources({name:'Corrected Client'},{name:{value:'Corrected Client',kind:'ai_interpreted',citations:[{sourceId:'question',quote:'Corrected Client'}]}},[{id:'question',role:'assistant',text:'Corrected Client'}]),/does not match/);
 const legacy=normalizeMessages('old-chat',[{role:'user',text:'car'}]);assert.equal(legacy[0].id,'old-chat:m0');
});
test('medical warnings require exact evidence or review-guidance references and preserve their basis',async()=>{
 const pages=[{id:'doc:p1',documentId:'doc',name:'Fictional.pdf',page:1,text:'The report describes shoulder pain after a vehicle incident.'}],original=globalThis.fetch;
 try{globalThis.fetch=async(_url,init)=>{const req=JSON.parse(String(init?.body)),input=JSON.parse(req.contents[0].parts[0].text),quote=input.quoteCandidates.find((q:any)=>q.sourceId==='doc:p1');return response({events:[],bills:[],interventions:[],warnings:[{text:'Ask staff to verify the reported symptom.',basis:'The page reports a symptom; independent review remains necessary.',quoteIds:[quote.quoteId]}]});};
  const r=await extractMedical(fakeEnv,pages,'live');assert.equal(r.result.warningDetails[0].kind,'uncertainty');assert.equal(r.result.warningDetails[0].citations[0].quote,pages[0].text);validateAdvice(r.result.warningDetails,r.result.warnings,pages);
  globalThis.fetch=async()=>response({events:[],bills:[],interventions:[],warnings:[{text:'A warning with an invented reference.',basis:'Requires review.',quoteIds:['FORGED']}]});await assert.rejects(()=>extractMedical(fakeEnv,pages,'live'),/not supplied/);
 }finally{globalThis.fetch=original;}
});
test('open issues cannot lose their references or change after generation',()=>{
 const d=workflowAdvice('Verify causation with a qualified reviewer.');validateAdvice([d],[d.text],[]);
 assert.throws(()=>validateAdvice(undefined,[d.text],[]),/Regenerate/);
 assert.throws(()=>validateAdvice([d],['A substituted issue without matching support.'],[]),/no longer matches/);
 assert.throws(()=>validateAdvice([{...d,citations:[{sourceId:'other-case',quote:reviewPolicy.text}]}],[d.text],[]),/no longer matches/);
 const quotes=adviceQuotes([reviewPolicy]);assert.ok(quotes.every(q=>reviewPolicy.text.includes(q.quote)));
});
test('reference UI exposes quotations and uncertainty labels without presenting workflow guidance as evidence',async()=>{
 const {result}=await analyzeIntake({} as Env,matter,'offline');const html=renderToStaticMarkup(createElement(AssistanceStatements,{statements:result.nextSteps,sources:result.sources}));
 assert.match(html,/Suggested next step/);assert.match(html,/Basis:/);assert.match(html,/<sup class="inline-references">/);assert.match(html,/aria-haspopup="dialog"/);
 const guidance=result.sources.find(s=>s.kind==='workflow')!;const details=renderToStaticMarkup(createElement(ReferenceDetails,{source:guidance,quotes:[guidance.text]}));assert.match(details,/<blockquote>/);assert.match(details,/not case evidence or legal authority/);
 const changed=renderToStaticMarkup(createElement(FieldReference,{value:'Edited name',trace:{value:'Original name',kind:'client_reported',citations:[{sourceId:'m',quote:'Original name'}]},messages:[{id:'m',role:'user',text:'Original name'}]}));assert.match(changed,/Edited detail/);assert.ok(!changed.includes('<blockquote>'));
});
