import assert from 'node:assert/strict';
import {writeFile,mkdtemp} from 'node:fs/promises';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {fixturePdf,demoLead} from '../lib/casepilot/fixtures.ts';
import {restoreSnapshot} from './restore-snapshot.mjs';
const base=process.env.CASEPILOT_URL||'http://127.0.0.1:5180';
if(!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(base)&&base!=='https://ccia-casepilot.frutos3.chatgpt.site')throw Error('Use the local server or the existing CCIA demo.');
const login=await fetch(base+'/api/me');assert.equal(login.status,200);const cookie=login.headers.getSetCookie().map(x=>x.split(';')[0]).join('; ');assert.ok(cookie.includes('casepilot_demo='));
async function call(p,method='GET',body,role='admin'){const form=body instanceof FormData;const r=await fetch(base+'/api'+p,{method,headers:{Cookie:cookie,'x-casepilot-action':'1','x-demo-role':role,...(body&&!form?{'Content-Type':'application/json'}:{})},body:body?(form?body:JSON.stringify(body)):undefined});assert.ok(r.ok,`${r.status} ${p}`);return r.headers.get('content-type')?.includes('application/json')?r.json():r.text();}
const lead=await call('/leads','POST',{...demoLead,eventId:'recovery-'+crypto.randomUUID(),email:'recovery.'+Date.now()+'@example.test',mode:'offline'}),cid=lead.caseId;
let d=await call('/cases/'+cid);await call('/cases/'+cid+'/decision','POST',{version:d.case.version,decision:'accepted',note:'Fictional recovery verification only.',conflictsReviewed:true});
const form=new FormData();form.set('file',new File([await fixturePdf(1)],'Fictional recovery.pdf',{type:'application/pdf'}));form.set('mode','offline');await call('/cases/'+cid+'/documents','POST',form);
const snapshot=await call('/ops/snapshots','POST',{caseId:cid});const text=await call('/ops/snapshots/'+snapshot.id+'/export');
const folder=await mkdtemp(path.join(tmpdir(),'casepilot-hosted-recovery-')),input=path.join(folder,'recovery.ndjson');await writeFile(input,text,{mode:0o600});const report=await restoreSnapshot(input,path.join(folder,'restored'));
await call('/ops/hold','POST',{caseId:cid,hold:true,note:'Fictional preservation-hold smoke test.'});const preview=await call('/ops/retention');assert.equal(preview.deletionEnabled,false);assert.ok(preview.holds.some(h=>h.caseId===cid&&h.hold));
console.log(JSON.stringify({passed:true,base,caseId:cid,snapshotId:snapshot.id,documentsVerified:report.documentsVerified,offlineRecovery:folder,readiness:(await call('/ops/readiness')).productionReady}));
