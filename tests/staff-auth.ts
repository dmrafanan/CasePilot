import {describe,test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {sqliteFixture} from './sqlite-fixture';
import {Miniflare} from 'miniflare';
import {handleApi} from '../lib/casepilot/api';
import type {Env} from '../lib/casepilot/base';
import {memberFor, tokenHash} from '../lib/staff/access';
import {startSession} from '../lib/staff/session';

describe('individual staff accounts',()=>{
 let fixture:{dispose:()=>void|Promise<void>},env:Env,adminCookie='',staffCookie='',attorneyCookie='',inviteToken='';
 const users=new Map<string,{id:string;email:string;password:string;email_confirmed_at:string}>();
 const tokens=new Map<string,string>();let original:typeof fetch;
 const password='a private test passphrase 2026';
 const providerUser=(id:string,email:string)=>({id,email,password,email_confirmed_at:new Date().toISOString()});
 const session=(email:string,expiry=3600)=>{const access=crypto.randomUUID(),refresh=crypto.randomUUID();tokens.set(access,email);tokens.set(refresh,email);return {access_token:access,refresh_token:refresh,expires_in:expiry};};
 async function call(path:string,body?:unknown,cookie='',extra:Record<string,string>={}){
  const r=await handleApi(new Request('https://casepilot.test/api'+path,{method:body?'POST':'GET',headers:{origin:'https://casepilot.test','Content-Type':'application/json','x-casepilot-action':'1',cookie,...extra},body:body?JSON.stringify(body):undefined}),env);
  return {status:r.status,data:await r.json() as any,cookie:r.headers.get('set-cookie')?.split(';')[0]||''};
 }
 before(async()=>{
  let bindings:Pick<Env,'DB'|'BUCKET'>;
  if(process.env.CASEPILOT_SQLITE_TESTS==='1'){const local=sqliteFixture();fixture=local;bindings=local as unknown as typeof bindings;}else{const mf=new Miniflare({modules:true,script:'export default {fetch(){return new Response("ok")}}',compatibilityDate:'2026-05-15',compatibilityFlags:['nodejs_compat'],d1Databases:['DB'],r2Buckets:['BUCKET']});fixture=mf;bindings={DB:await mf.getD1Database('DB') as any,BUCKET:await mf.getR2Bucket('BUCKET') as any};}
  env={...bindings,APP_MODE:'demo',PUBLIC_DEMO:'true',DEMO_SESSION_SECRET:'demo-only-secret-that-is-long-enough',STAFF_TENANT:'casepilot:team',STAFF_ADMIN_EMAIL:'admin@example.test',STAFF_SITE_ORIGIN:'https://casepilot.test',SUPABASE_URL:'https://provider.test',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_test',SUPABASE_SECRET_KEY:'sb_secret_test',STAFF_SESSION_SECRET:'separate-session-secret-with-32-characters'};
  for(const file of ['0000_empty_revanche','0001_worried_tyrannus','0002_sharp_micromax','0003_amazing_ma_gnuci']) for(const sql of (await readFile('drizzle/'+file+'.sql','utf8')).split('--> statement-breakpoint').map(s=>s.trim()).filter(Boolean))await env.DB.prepare(sql).run();
  users.set('admin@example.test',providerUser('admin-id','admin@example.test'));original=globalThis.fetch;
  globalThis.fetch=async(input,options)=>{
   const u=new URL(String(input));assert.equal(u.origin,'https://provider.test');const h=new Headers(options?.headers);const body=options?.body?JSON.parse(options.body as string):{};
   if(u.pathname.endsWith('/token')){
    const email=u.searchParams.get('grant_type')==='refresh_token'?tokens.get(body.refresh_token):body.email,user=users.get(email);
    if(!user||(u.searchParams.get('grant_type')==='password'&&user.password!==body.password))return Response.json({error:'invalid'}, {status:400});
    return Response.json(session(email));
   }
   if(u.pathname.endsWith('/admin/users')){assert.equal(h.get('apikey'),'sb_secret_test');if(users.has(body.email))return Response.json({error:'exists'},{status:422});const user=providerUser(crypto.randomUUID(),body.email);user.password=body.password;users.set(body.email,user);return Response.json(user);}
   if(u.pathname.endsWith('/user')){const email=tokens.get(h.get('authorization')?.replace('Bearer ','')||''),user=email?users.get(email):undefined;if(!user)return Response.json({error:'invalid'},{status:401});if(options?.method==='PUT')user.password=body.password;return Response.json({id:user.id,email:user.email,email_confirmed_at:user.email_confirmed_at,user_metadata:{role:'admin'}});}
   if(u.pathname.endsWith('/recover')||u.pathname.endsWith('/logout'))return new Response(null,{status:204});
   throw new Error('Unexpected fake-provider endpoint '+u.pathname);
  };
 });
 after(async()=>{globalThis.fetch=original;await fixture.dispose();});
 test('anonymous demo and forged role or platform headers cannot enter employee APIs',async()=>{
  const demo=await call('/me');assert.equal(demo.status,200);
  const denied=await call('/employee/cases',undefined,demo.cookie,{'oai-authenticated-user-id':'admin-id','x-demo-role':'admin'});assert.equal(denied.status,401);
  assert.equal((await call('/staff/team',undefined,demo.cookie)).status,403);
 });
 test('verified admin login bootstraps once and stores encrypted, opaque sessions',async()=>{
  const bad=await call('/staff/auth',{action:'login',email:'admin@example.test',password:'wrong'});assert.equal(bad.status,401);
  const r=await call('/staff/auth',{action:'login',email:'admin@example.test',password});assert.equal(r.status,200);adminCookie=r.cookie;assert.match(adminCookie,/^__Host-casepilot_staff=[a-f0-9]{64}$/);
  const raw=adminCookie.split('=')[1],row=await env.DB.prepare('SELECT * FROM staff_auth_sessions WHERE id=?').bind(await tokenHash(raw)).first<any>();assert.ok(row);assert.ok(!row.payload.includes('access_token'));assert.ok(!row.payload.includes(password));
  const me=await call('/employee/me',undefined,adminCookie,{'x-demo-role':'attorney'});assert.equal(me.data.role,'admin');assert.equal(me.data.employee,true);
 });
 test('auth mutations reject cross-origin, missing action headers, and oversized requests',async()=>{
  const body={action:'login',email:'admin@example.test',password};assert.equal((await call('/staff/auth',body,'',{origin:'https://evil.test'})).status,403);assert.equal((await call('/staff/auth',body,'',{'x-casepilot-action':''})).status,403);
  assert.equal((await call('/staff/auth',{...body,noise:'x'.repeat(9000)})).status,413);
 });
 test('private invitations are hashed, bound to email, and single use',async()=>{
  const invited=await call('/staff/team',{action:'invite',email:'staff@example.test',role:'staff'},adminCookie);assert.equal(invited.status,201);inviteToken=new URL(invited.data.url).hash.slice('#invite='.length);
  const rows=(await env.DB.prepare('SELECT * FROM staff_invites').all<any>()).results;assert.equal(rows[0].token_hash,await tokenHash(inviteToken));assert.ok(!JSON.stringify(rows).includes(inviteToken));
  assert.equal((await call('/staff/auth',{action:'accept',email:'wrong@example.test',password,name:'Wrong recipient',token:inviteToken})).status,410);
  const accepted=await call('/staff/auth',{action:'accept',email:'staff@example.test',password,name:'Test Paralegal',token:inviteToken});assert.equal(accepted.status,200);staffCookie=accepted.cookie;
  assert.equal((await call('/staff/auth',{action:'accept',email:'staff@example.test',password,name:'Test Paralegal',token:inviteToken})).status,410);
 });
 test('real roles ignore metadata and selectors; staff cannot manage team or approve drafts',async()=>{
  const me=await call('/employee/me',undefined,staffCookie,{'x-demo-role':'admin'});assert.equal(me.data.role,'staff');assert.equal(me.data.name,'Test Paralegal');assert.equal((await call('/staff/team',undefined,staffCookie)).status,403);
  const lead=await call('/employee/demo/seed',{mode:'offline'},staffCookie);assert.equal(lead.status,201);
  assert.equal((await call('/employee/cases/'+lead.data.caseId+'/drafts/fake/review',{version:1,decision:'approved',note:'A review note'},staffCookie,{'x-demo-role':'attorney'})).status,403);
 });
 test('separate employees share the firm workspace while public visitors cannot read it',async()=>{
  const staffCases=await call('/employee/cases',undefined,staffCookie),adminCases=await call('/employee/cases',undefined,adminCookie);assert.equal(staffCases.data.cases.length,1);assert.equal(adminCases.data.cases[0].id,staffCases.data.cases[0].id);
  const demo=await call('/me');assert.equal((await call('/cases/'+staffCases.data.cases[0].id,undefined,demo.cookie)).status,404);
  const i=await call('/staff/team',{action:'invite',email:'lawyer@example.test',role:'attorney'},adminCookie),token=new URL(i.data.url).hash.slice(8);
  const accepted=await call('/staff/auth',{action:'accept',email:'lawyer@example.test',password,name:'Test Attorney',token});assert.equal(accepted.status,200);attorneyCookie=accepted.cookie;
  assert.equal((await call('/employee/me',undefined,attorneyCookie,{'x-demo-role':'admin'})).data.role,'attorney');
 });
 test('replacement and cancellation invalidate older invitations; existing passwords are never overwritten',async()=>{
  const body={action:'invite',email:'new@example.test',role:'staff'};
  const a=await call('/staff/team',body,adminCookie),b=await call('/staff/team',body,adminCookie);
  assert.equal((await call('/staff/auth',{action:'accept',email:body.email,password,name:'New person',token:new URL(a.data.url).hash.slice(8)})).status,410);
  const team=await call('/staff/team',undefined,adminCookie),pending=team.data.invites.find((i:any)=>i.email===body.email&&!i.revoked_at);await call('/staff/team',{action:'cancel',id:pending.id},adminCookie);
  assert.equal((await call('/staff/auth',{action:'accept',email:body.email,password,name:'New person',token:new URL(b.data.url).hash.slice(8)})).status,410);
  const existing=providerUser('existing-id','existing@example.test');users.set(existing.email,existing);const c=await call('/staff/team',{...body,email:existing.email},adminCookie);
  assert.equal((await call('/staff/auth',{action:'accept',email:existing.email,password:'different long passphrase',name:'Existing person',token:new URL(c.data.url).hash.slice(8)})).status,401);assert.equal(users.get(existing.email)?.password,password);
 });
 test('approvals retain the signed-in reviewer name and account ID',async()=>{
  const matter=(await call('/employee/cases',undefined,staffCookie)).data.cases[0],base='/employee/cases/'+matter.id;
  assert.equal((await call(base+'/decision',{version:matter.version,decision:'accepted',note:'Reviewed fictional contact and conflicts.',conflictsReviewed:true},staffCookie)).status,200);
  await call('/employee/jobs/tick',{},staffCookie);
  assert.equal((await call('/employee/demo/documents',{caseId:matter.id,mode:'offline'},staffCookie)).status,201);
  await call('/employee/jobs/tick',{},staffCookie);await call('/employee/jobs/tick',{},staffCookie);
  let detail=(await call(base,undefined,staffCookie)).data;
  for(const doc of detail.items.filter((i:any)=>i.kind==='document'))assert.equal((await call(base+'/documents/'+doc.id+'/review',{version:doc.version,note:'Compared the fictional source pages.',verified:true},staffCookie)).status,200);
  assert.equal((await call(base+'/drafts',{eventId:crypto.randomUUID(),mode:'offline',notes:'Prepare a cited fictional working draft.'},staffCookie)).status,202);await call('/employee/jobs/tick',{},staffCookie);
  detail=(await call(base,undefined,staffCookie)).data;const draft=detail.items.find((i:any)=>i.kind==='draft');assert.ok(draft);
  assert.equal((await call(base+'/drafts/'+draft.id+'/review',{version:draft.version,decision:'approved',note:'Compared every citation and reviewed open issues.'},attorneyCookie)).status,200);
  detail=(await call(base,undefined,staffCookie)).data;const reviewed=detail.items.find((i:any)=>i.id===draft.id).body.review;assert.equal(reviewed.actorName,'Test Attorney');assert.equal(reviewed.actorEmail,'lawyer@example.test');assert.ok(reviewed.actor.startsWith('supabase:'));
 });
 test('password updates reject forged tokens and revoke previous application sessions',async()=>{
  const changed='a newly chosen private passphrase';
  assert.equal((await call('/staff/auth',{action:'reset',password:changed,accessToken:'forged-access-token-123',refreshToken:'forged-refresh-token'})).status,401);
  const recovery=session('lawyer@example.test');const reset=await call('/staff/auth',{action:'reset',password:changed,accessToken:recovery.access_token,refreshToken:recovery.refresh_token,name:'Reviewed Attorney'});assert.equal(reset.status,200);
  assert.equal((await call('/employee/me',undefined,attorneyCookie)).status,401);attorneyCookie=reset.cookie;assert.equal((await call('/employee/me',undefined,attorneyCookie)).data.name,'Reviewed Attorney');
  const outsider=providerUser('outsider-id','outsider@example.test');users.set(outsider.email,outsider);assert.equal((await call('/staff/auth',{action:'login',email:outsider.email,password})).status,401);
 });
 test('revocation immediately invalidates sessions and bootstrap cannot revive a revoked admin',async()=>{
  assert.equal((await call('/staff/team',{action:'revoke',userId:'supabase:admin-id'},adminCookie)).status,400);
  const team=await call('/staff/team',undefined,adminCookie),user=team.data.members.find((m:any)=>m.email==='staff@example.test');assert.equal((await call('/staff/team',{action:'revoke',userId:user.user_id},adminCookie)).status,200);
  assert.equal((await call('/employee/cases',undefined,staffCookie)).status,401);assert.equal((await call('/staff/auth',{action:'login',email:user.email,password})).status,401);
  await env.DB.prepare("UPDATE staff_members SET status='revoked' WHERE user_id='supabase:admin-id'").run();assert.equal(await memberFor(env.DB,{userId:'supabase:admin-id',email:'admin@example.test',provider:'supabase'},env),null);await env.DB.prepare("UPDATE staff_members SET status='active' WHERE user_id='supabase:admin-id'").run();
 });
 test('tampered and expired cookies fail closed; logout removes the server session',async()=>{
  assert.equal((await call('/employee/me',undefined,adminCookie+'bad')).status,401);
  const identity={userId:'supabase:admin-id',email:'admin@example.test',provider:'supabase' as const};const fresh=await startSession(env.DB,env,new Request('https://casepilot.test'),session(identity.email,1),identity);const c=fresh.split(';')[0];assert.equal((await call('/employee/me',undefined,c)).status,200);
  const out=await call('/staff/auth',{action:'logout'},c);assert.equal(out.status,200);assert.equal((await call('/employee/me',undefined,c)).status,401);
  const hash=await tokenHash(adminCookie.split('=')[1]);await env.DB.prepare('UPDATE staff_auth_sessions SET expires_at=0 WHERE id=?').bind(hash).run();assert.equal((await call('/employee/me',undefined,adminCookie)).status,401);
 });
});
