// Adapted from Atlas src/atlas/retrieval/lexical.py. Atlas remains a separate project.
export type Source={id:string;documentId:string;name:string;page:number;text:string};
const stop=new Set('a an and are do does for how i in is of on or our the to what when which who many much should under'.split(' '));
export function tokenize(text:string){return (text.toLowerCase().match(/[a-z0-9]+/g)||[]).filter(x=>!stop.has(x)).map(x=>x.length>4&&x.endsWith('s')?x.slice(0,-1):x);}
export function search<T extends Source>(sources:T[],query:string,limit=6){
 const tokens=tokenize(query);
 const frequency=new Map<string,number>();
 const docs=sources.map(source=>{
  const words=tokenize(source.name+' '+source.text),counts=new Map<string,number>();
  for(const word of words)counts.set(word,(counts.get(word)||0)+1);
  for(const word of counts.keys())frequency.set(word,(frequency.get(word)||0)+1);
  return {counts,length:words.length};
 });
 const avg=docs.reduce((sum,doc)=>sum+doc.length,0)/Math.max(1,docs.length);
 return sources.map((source,i)=>{
  const {counts,length}=docs[i];
  let score=0;
  for(const token of tokens){
   const tf=counts.get(token);
   if(!tf)continue;
   const df=frequency.get(token)!;
   score+=Math.log(1+(docs.length-df+0.5)/(df+0.5))*(tf*2.5)/(tf+1.5*(0.25+0.75*length/Math.max(1,avg)));
  }
  return {...source,score};
 }).filter(source=>source.score>0).sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id)).slice(0,limit);
}
export type Citation={sourceId:string;quote:string};
export function validateCitations(citations:Citation[],sources:Source[]){if(!citations.length)throw new Error('A factual statement must cite evidence.');for(const c of citations){const source=sources.find(s=>s.id===c.sourceId);const norm=(x:string)=>x.replace(/\s+/g,' ').trim();if(!source||c.quote.trim().length<8||!norm(source.text).includes(norm(c.quote)))throw new Error('A citation does not match the case evidence.');}return true;}
