import {z} from 'zod';
import {AppError,type Case} from './base';

export type TraceSource={id:string;kind:'intake_record'|'client_message'|'client_confirmation'|'workflow';label:string;text:string};
export type TraceCitation={sourceId:string;quote:string};
export type TraceStatement={text:string;kind:'client_reported'|'suggestion'|'uncertainty';basis:string;citations:TraceCitation[]};
export type FieldTrace={value:string;kind:'client_reported'|'ai_interpreted'|'client_confirmed';citations:TraceCitation[]};
export type IntakeMessage={id:string;role:'assistant'|'user';text:string;kind?:'question'|'confirmation';fields?:Record<string,string>};
export const intakeWorkflow:TraceSource={id:'workflow:intake:v1',kind:'workflow',label:'CasePilot intake workflow · v1',text:'Intake records are unverified reports. Staff should confirm identity, contact preferences, representation status and adverse parties, perform a conflict check, decide intake, assign an evidence worklist and request authorized records. These are workflow suggestions, not legal advice or findings about a client.'};
export const traceCitationZ=z.object({sourceId:z.string().min(1).max(250),quote:z.string().min(1).max(3500)}).strict();
export function validateTraceCitations(citations:TraceCitation[],sources:TraceSource[]){
 if(!citations.length)throw new AppError(422,'citation_required','Supporting references are required.');
 for(const c of citations){const source=sources.find(s=>s.id===c.sourceId);if(!source||!c.quote.trim()||!source.text.includes(c.quote))throw new AppError(422,'citation_invalid','A reference does not match the supplied intake source.');}
}
export function intakeRecordSources(c:Case):TraceSource[]{
 return (['name','kind','incident','description','email','phone'] as const).map(field=>({id:`intake:${c.id}:${field}`,kind:'intake_record',label:`Intake record · ${field} (unverified)`,text:c[field]}));
}
// Older conversations receive stable display IDs, never invented evidence links.
export function normalizeMessages(conversationId:string,messages:(Omit<IntakeMessage,'id'>&{id?:string})[]):IntakeMessage[]{return messages.map((m,i)=>({...m,id:m.id||`${conversationId}:m${i}`}));}
export function messageSources(messages:IntakeMessage[]):TraceSource[]{return messages.filter(m=>m.role==='user').map(m=>({id:m.id,kind:m.kind==='confirmation'?'client_confirmation':'client_message',label:m.kind==='confirmation'?'Client confirmation (unverified report)':'Client message (unverified report)',text:m.text}));}
export function confirmationMessage(conversationId:string,version:number,fields:Record<string,string>):IntakeMessage{return {id:`${conversationId}:confirmation:${version}`,role:'user',kind:'confirmation',text:Object.entries(fields).map(([key,value])=>`${key}: ${value}`).join('\n'),fields};}
export function confirmedFieldSources(message:IntakeMessage):Record<string,FieldTrace>{return Object.fromEntries(Object.entries(message.fields||{}).map(([field,value])=>[field,{value,kind:'client_confirmed',citations:[{sourceId:message.id,quote:`${field}: ${value}`}]}]));}
export function validateFieldSources(fields:Record<string,string>,traces:Record<string,FieldTrace>,messages:IntakeMessage[]){
 const sources=messageSources(messages);
 for(const [field,value] of Object.entries(fields)){const trace=traces[field];if(!trace||trace.value!==value)throw new AppError(422,'field_source_required','Every collected detail needs a matching client reference.');validateTraceCitations(trace.citations,sources);}
}

export type IntakeQuote={quoteId:string;sourceId:string;quote:string};
export function intakeQuotes(sources:TraceSource[]):IntakeQuote[]{
 const quotes:IntakeQuote[]=[];
 for(const [i,source] of sources.entries()){let start=0,index=1;while(start<source.text.length){let end=Math.min(source.text.length,start+600);if(end<source.text.length){const space=source.text.lastIndexOf(' ',end);if(space>start+350)end=space;}const quote=source.text.slice(start,end).trim();if(quote)quotes.push({quoteId:`I${i+1}Q${index++}`,sourceId:source.id,quote});if(end===source.text.length)break;start=Math.max(start+1,end-80);}}
 return quotes;
}
export const intakePointZ=z.object({text:z.string().trim().min(5).max(2000),basis:z.string().trim().min(5).max(500),quoteIds:z.array(z.string().min(1).max(30)).min(1).max(8)}).strict();
export const intakeAnalysisZ=z.object({summary:z.array(intakePointZ).min(1).max(10),missing:z.array(intakePointZ).max(15),nextSteps:z.array(intakePointZ).max(15)}).strict();
export function resolveIntakeAnalysis(input:z.infer<typeof intakeAnalysisZ>,sources:TraceSource[],quotes:IntakeQuote[]){
 const data=intakeAnalysisZ.parse(input);
 const resolve=(point:z.infer<typeof intakePointZ>,kind:TraceStatement['kind']):TraceStatement=>{const citations=point.quoteIds.map(id=>{const q=quotes.find(q=>q.quoteId===id);if(!q)throw new AppError(422,'unknown_quote','The assistant selected an intake quotation that was not supplied.');return {sourceId:q.sourceId,quote:q.quote};});validateTraceCitations(citations,sources);if(kind==='client_reported'&&citations.some(c=>sources.find(s=>s.id===c.sourceId)?.kind==='workflow'))throw new AppError(422,'citation_type','An intake summary must cite client information, not workflow guidance.');return {text:point.text,basis:point.basis,kind,citations};};
 return {traceabilityVersion:1,sources,summary:data.summary.map(p=>resolve(p,'client_reported')),missing:data.missing.map(p=>resolve(p,'uncertainty')),nextSteps:data.nextSteps.map(p=>resolve(p,'suggestion'))};
}
