import {interventionJson,interventionPrompt,modelInterventionZ,resolveIntervention} from './intervention';
import {type Env,type Case} from './base';
import {generate,offlineUsage,type Mode} from './ai';
import {intakeAnalysisZ,intakeRecordSources,intakeWorkflow,intakeQuotes,resolveIntakeAnalysis,type TraceSource} from './traceability';

export async function analyzeIntake(env:Env,c:Case,mode:Mode,clientSources:TraceSource[]=[]){
 const sources=[...intakeRecordSources(c),...clientSources,intakeWorkflow],quotes=intakeQuotes(sources);
 if(mode==='offline'){
  const refs=(suffix:string)=>quotes.filter(q=>q.sourceId===`intake:${c.id}:${suffix}`).map(q=>q.quoteId).slice(0,8);
  const workflow=quotes.find(q=>q.sourceId===intakeWorkflow.id)!.quoteId;
  return {result:resolveIntakeAnalysis({summary:[{text:`The intake record reports an incident on ${c.incident}.`,basis:'Client-reported intake information; not independently verified.',quoteIds:refs('incident')},{text:c.description.slice(0,1900),basis:'Original intake account; allegations remain unverified.',quoteIds:refs('description')}],missing:[{text:'Confirm adverse parties, representation status and contact preferences.',basis:'Standard intake checks still require staff verification.',quoteIds:[workflow]}],nextSteps:[{text:'Review intake, complete the conflict check, and assign an evidence worklist.',basis:'Suggested workflow for an unverified inquiry; staff decides what applies.',quoteIds:[workflow]},{text:'Request authorized medical records if appropriate.',basis:'Suggested evidence collection, not a finding that treatment occurred.',quoteIds:[workflow]}]},sources,quotes),usage:offlineUsage,intervention:undefined};
 }
 const point={type:'object',properties:{text:{type:'string'},basis:{type:'string'},quoteIds:{type:'array',items:{type:'string',enum:quotes.map(q=>q.quoteId)}}},required:['text','basis','quoteIds'],additionalProperties:false};
 const schema={type:'object',properties:{summary:{type:'array',items:point},missing:{type:'array',items:point},nextSteps:{type:'array',items:point},interventions:interventionJson(quotes.map(q=>q.quoteId))},required:['summary','missing','nextSteps','interventions'],additionalProperties:false};
 const generated=await generate(env,'Summarize unverified intake reports as separate factual claims. Each claim, question and suggestion requires quoteIds from quoteCandidates and a short explanation of its basis. Summary claims must cite intake records or client messages, never workflow guidance. Label allegations as reports, not verified facts. Questions express uncertainty, not established absence. Suggested next steps may cite the supplied workflow but must not assert unsupported client facts in either text or basis. Do not score or decide representation, infer sensitive traits, or give legal advice. Never invent source IDs or quotations. '+interventionPrompt,{sources,quoteCandidates:quotes},schema,intakeAnalysisZ.extend({interventions:modelInterventionZ}));
 const {interventions,...analysis}=generated.result;
 return {result:resolveIntakeAnalysis(analysis,sources,quotes),usage:generated.usage,intervention:resolveIntervention(interventions,quotes,sources)};
}
