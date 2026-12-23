import {test} from 'node:test';
import assert from 'node:assert/strict';
import {renderToStaticMarkup} from 'react-dom/server';
import {CitationScope,References,ReferenceDetails,citationNumbers,type DisplaySource} from '../app/assistance-references';

const sources:DisplaySource[]=[
 {id:'doc:p1',name:'Original record.pdf',page:1,text:'First passage. Second passage.',url:'/api/employee/cases/case/documents/doc/file#page=1',qualification:'Extraction awaiting review',version:'original-version'},
 {id:'doc:p2',name:'Original record.pdf',page:2,text:'Different page.',url:'/api/employee/cases/case/documents/doc/file#page=2'},
];
const first={sourceId:'doc:p1',quote:'First passage.'},second={sourceId:'doc:p1',quote:'Second passage.'},other={sourceId:'doc:p2',quote:'Different page.'};
test('inline references reuse page targets across sections, distinguish pages, and restart for each response',()=>{
 const markup=()=>renderToStaticMarkup(<CitationScope citations={[first,second,other]} sources={sources}>
  <p>Key point<References citations={[first]} sources={sources}/></p>
  <p>Case summary<References citations={[second,other]} sources={sources}/></p>
 </CitationScope>);
 const html=markup();
 assert.deepEqual([...citationNumbers([first,second,other],sources)],[['doc:p1',1],['doc:p2',2]]);
 assert.equal((html.match(/>\[1\]<\/button>/g)||[]).length,2);
 assert.equal((html.match(/>\[2\]<\/button>/g)||[]).length,1);
 assert.match(html,/<p>Key point<sup/);
 assert.match(html,/Reference 2: Original record.pdf · p. 2/);
 assert.match(html,/aria-haspopup="dialog"/);
 assert.match(html,/aria-expanded="false"/);
 assert.ok(!html.includes('assistance-reference'));
 assert.deepEqual([...citationNumbers([other],sources)],[['doc:p2',1]]);
 assert.equal((markup().match(/>\[1\]<\/button>/g)||[]).length,2);
});
test('repeated target within a point uses one control while source details retain every exact excerpt and metadata',()=>{
 const html=renderToStaticMarkup(<References citations={[first,second,first]} sources={sources}/>);
 assert.equal((html.match(/>\[1\]<\/button>/g)||[]).length,1);
 const details=renderToStaticMarkup(<ReferenceDetails source={sources[0]} quotes={[first.quote,second.quote]}/>);
 assert.match(details,/<blockquote>First passage\.<\/blockquote>/);
 assert.match(details,/<blockquote>Second passage\.<\/blockquote>/);
 assert.match(details,/Extraction awaiting review/);
 assert.match(details,/Source version original-version/);
 assert.match(details,/href="\/api\/employee\/cases\/case\/documents\/doc\/file#page=1"/);
});
test('missing and altered references fail visibly without exposing a forged excerpt or source link',()=>{
 for(const ref of [{sourceId:'other-case',quote:first.quote},{sourceId:first.sourceId,quote:'Invented quotation.'}]){
  const html=renderToStaticMarkup(<References citations={[ref]} sources={sources}/>);
  assert.match(html,/Reference unavailable · review required/);
  assert.ok(!html.includes('inline-citation"'));
  assert.ok(!html.includes('href='));
  assert.ok(!html.includes(ref.quote));
 }
});
test('source details preserve client-report and workflow qualifications',()=>{
 const client=renderToStaticMarkup(<ReferenceDetails source={{id:'client',text:'Client account',kind:'client_message'}} quotes={['Client account']}/>);
 assert.match(client,/Client-reported information/);
 assert.match(client,/does not independently verify/);
 const workflow=renderToStaticMarkup(<ReferenceDetails source={{id:'guidance',text:'Review the record',kind:'workflow'}} quotes={['Review the record']}/>);
 assert.match(workflow,/not case evidence or legal authority/);
});
