import {z} from 'zod';
import {AppError} from './base';
import {type Source,validateCitations} from './retrieval';
import {citationZ} from './ai';
import {reviewPolicy} from './review-guidance';
export {reviewPolicy} from './review-guidance';
export type AdviceQuote={quoteId:string;sourceId:string;quote:string};
export const modelAdviceZ=z.object({text:z.string().trim().min(5).max(300),basis:z.string().trim().min(5).max(500),quoteIds:z.array(z.string().min(1).max(30)).min(1).max(8)}).strict();
export const adviceZ=z.object({text:z.string().min(5).max(300),kind:z.literal('uncertainty'),basis:z.string().min(5).max(500),citations:z.array(citationZ).min(1).max(8)}).strict();
export type Advice=z.infer<typeof adviceZ>;
export function adviceJson(ids:string[]){return {type:'object',properties:{text:{type:'string'},basis:{type:'string'},quoteIds:{type:'array',items:{type:'string',enum:ids}}},required:['text','basis','quoteIds'],additionalProperties:false};}
export function adviceQuotes(sources:Source[]):AdviceQuote[]{
 return sources.flatMap((s,i)=>{const quotes:AdviceQuote[]=[];for(let start=0,n=1;start<s.text.length;n++){const end=Math.min(s.text.length,start+500),quote=s.text.slice(start,end).trim();if(quote.length>=8)quotes.push({quoteId:`R${i+1}Q${n}`,sourceId:s.id,quote});if(end===s.text.length)break;start=end-80;}return quotes;});
}
export function resolveAdvice(points:z.infer<typeof modelAdviceZ>[],quotes:AdviceQuote[],sources:Source[]):Advice[]{return points.map(p=>{const citations=p.quoteIds.map(id=>{const q=quotes.find(q=>q.quoteId===id);if(!q)throw new AppError(422,'unknown_quote','An assistance reference was not supplied.');return {sourceId:q.sourceId,quote:q.quote};});validateCitations(citations,sources);return adviceZ.parse({text:p.text,kind:'uncertainty',basis:p.basis,citations});});}
export function workflowAdvice(text:string):Advice{return {text,kind:'uncertainty',basis:'Review guidance; this is an open question or limitation, not an established case fact.',citations:[{sourceId:reviewPolicy.id,quote:reviewPolicy.text}]};}
export function validateAdvice(details:Advice[]|undefined,texts:string[],sources:Source[]){
 if(!details||details.length!==texts.length)throw new AppError(422,'assistance_sources_required','Regenerate this output to attach supporting references to its open issues.');
 details.forEach((d,i)=>{adviceZ.parse(d);if(d.text!==texts[i])throw new AppError(422,'assistance_changed','An open issue no longer matches its supporting record.');try{validateCitations(d.citations,[...sources,reviewPolicy]);}catch{throw new AppError(422,'citation_invalid','An assistance reference no longer matches its source.');}});
}
