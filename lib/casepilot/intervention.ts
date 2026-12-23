import {z} from 'zod';
import {AppError} from './base';
import type {AIUsage} from './ai';
import type {TraceCitation} from './traceability';

const optionZ=z.object({
 title:z.string().trim().min(3).max(140),
 pros:z.array(z.string().trim().min(3).max(300)).min(1).max(4),
 cons:z.array(z.string().trim().min(3).max(300)).min(1).max(4),
 preference:z.number().int().min(0).max(100),
}).strict();
const reportZ=z.object({
 question:z.string().trim().min(8).max(280),
 context:z.string().trim().min(15).max(1400),
 quoteIds:z.array(z.string().min(1).max(30)).min(1).max(8),
 options:z.array(optionZ).min(2).max(4),
}).strict();
export const modelInterventionZ=z.array(reportZ).max(1);

export function interventionJson(quoteIds:string[]){
 const {items}=z.toJSONSchema(modelInterventionZ);
 const report=items as Record<string,unknown> & {properties:Record<string,unknown>};
 return {type:'array',maxItems:1,items:{...report,properties:{...report.properties,
  quoteIds:{type:'array',minItems:1,maxItems:8,items:{type:'string',enum:quoteIds}},
 }}};
}

export const interventionPrompt=`Return interventions as an empty array unless a material ambiguity requires a person to choose how to proceed. Escalate conflicting records, consequential missing information, or unclear instructions when choosing the wrong interpretation could materially affect the matter. Routine checks and normal attorney sign-off alone are insufficient. If needed, give one decision question, what triggered it, why it matters, and what is unknown. Cite only the supplied quote IDs. Give two to four distinct, reversible review or evidence-gathering options with concrete upsides and downsides. Give each option an independent integer preference from 0 to 100 based on present evidence, risk and reversibility. These are preferences, not outcome probabilities. Do not recommend intake dispositions, legal determinations, settlement amounts, or external delivery. Omit any conclusions that depend on the unresolved issue.`;

type SourceSnapshot={
 id:string;text:string;name?:string;label?:string;kind?:string;page?:number;
 locator?:string;url?:string;documentId?:string;version?:string;qualification?:string;
};
export type InterventionReport={
 question:string;context:string;options:z.infer<typeof optionZ>[];
 citations:TraceCitation[];sources:SourceSnapshot[];
};
export type InterventionBody=InterventionReport&{
 workflow:'intake'|'medical'|'draft'|'chat';
 usage:Pick<AIUsage,'provider'|'model'>;
 trigger?:string;
 resolution?:{option:number|null;note:string;actor:string;actorName?:string;at:string};
};

export function resolveIntervention(
 reports:z.infer<typeof modelInterventionZ>,
 quotes:{quoteId:string;sourceId:string;quote:string}[],
 sources:SourceSnapshot[],
):InterventionReport|undefined{
 const report=reports[0];
 if(!report)return;
 const {quoteIds,options,...context}=report;
 if(new Set(options.map(option=>option.title.toLowerCase())).size!==options.length)
  throw new AppError(502,'intervention_options','The AI supplied duplicate review options.');
 const byId=new Map(sources.map(source=>[source.id,source]));
 const candidates=new Map(quotes.map(quote=>[quote.quoteId,quote]));
 const citations=[...new Set(quoteIds)].map(quoteId=>{
  const candidate=candidates.get(quoteId);
  if(!candidate||!byId.get(candidate.sourceId)?.text.includes(candidate.quote))
   throw new AppError(502,'intervention_citation','A human review reference could not be verified.');
  return {sourceId:candidate.sourceId,quote:candidate.quote};
 });
 const snapshots=[...new Set(citations.map(citation=>citation.sourceId))].map(sourceId=>{
  const {id,name,label,kind,page,locator,url,documentId,version,qualification}=byId.get(sourceId)!;
  return {id,name,label,kind,page,locator,url,documentId,version,qualification,
   text:citations.filter(citation=>citation.sourceId===sourceId).map(citation=>citation.quote).join('\n\n')};
 });
 return {...context,options,citations,sources:snapshots};
}
