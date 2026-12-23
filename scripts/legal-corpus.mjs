// Deterministic, offline compilation of reviewed official-source captures.
// Network refresh is deliberately separate: never silently replace a vetted snapshot.
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const hash=value=>createHash('sha256').update(value).digest('hex');
const captured=JSON.parse(await readFile('data/legal/snapshots.json','utf8'));
const allowed=new Set(['legis.la.gov','www.legis.la.gov','www.lasc.org','tile.loc.gov']);
const authorities=[],passages=[];
for(const source of captured.records){
 const url=new URL(source.url);if(url.protocol!=='https:'||!allowed.has(url.hostname))throw Error('Unapproved legal source host: '+source.id);
 if(!['statute','case','act'].includes(source.type)||!['louisiana','federal'].includes(source.jurisdiction))throw Error('Invalid legal source metadata: '+source.id);
 const pages=source.pages.map(p=>({...p,text:p.text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'').replace(/\s+/g,' ').trim()}));
 if(pages.some(p=>p.text.length<40||source.type==='case'&&p.opinionPart!=='majority'))throw Error('Unvetted source/opinion part: '+source.id);
 const {pages:original,fetchLines,...metadata}=source;
 const {capturedOn,captureMethod,...stable}=metadata;
 const sourceHash=hash(JSON.stringify({...stable,pages}));
 const authority={...metadata,sourceHash,version:sourceHash.slice(0,16),passageCount:0,sourceStatus:'Snapshot captured; current treatment not checked'};
 for(const page of pages){let start=0,index=1;while(start<page.text.length){let end=Math.min(page.text.length,start+1400);if(end<page.text.length){const space=page.text.lastIndexOf(' ',end);if(space>start+800)end=space;}const text=page.text.slice(start,end).trim();const offset=page.text.indexOf(text,start);passages.push({id:`legal:${source.id}:${sourceHash.slice(0,16)}:${page.page??0}:${index}`,authorityId:source.id,sourceHash,text,page:page.page,locator:page.locator+(page.text.length>1400?` · excerpt ${index}`:''),opinionPart:page.opinionPart,startOffset:offset,endOffset:offset+text.length,contentHash:hash(text)});authority.passageCount++;if(end===page.text.length)break;start=Math.max(start+1,end-180);while(start>0&&page.text[start-1]!==' ')start--;index++;}
 }
 authorities.push(authority);
}
if(new Set(authorities.map(a=>a.id)).size!==authorities.length||new Set(passages.map(p=>p.id)).size!==passages.length)throw Error('Duplicate legal identifiers');
const version=hash(JSON.stringify({authorities,passages})).slice(0,20);
const result={version,releaseDate:'2026-11-13',coverage:'Focused Louisiana personal-injury statutes and selected Louisiana/U.S. Supreme Court majority-opinion excerpts. Not comprehensive; no citator connection.',authorities,passages};
const output=JSON.stringify(result,null,2)+'\n';
if(process.argv.includes('--check')){const existing=await readFile('data/legal/corpus.json','utf8');if(existing!==output)throw Error('Legal corpus must be regenerated from its vetted snapshots.');}else await writeFile('data/legal/corpus.json',output);
console.log(JSON.stringify({version,authorities:authorities.length,passages:passages.length,check:process.argv.includes('--check')}));
