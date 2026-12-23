import {z} from 'zod';
import {type Env,type Actor,fail,id,parseJson,rateLimit,auditStmt} from './base';
import {seedDemoWorkspace} from './demo-data';

export const demoAccounts = [
  {role:'staff',name:'Maya Chen',email:'maya.chen@example.test',title:'Intake specialist',description:'Review inquiries, coordinate evidence, and follow up with clients.'},
  {role:'attorney',name:'Elliot Brooks',email:'elliot.brooks@example.test',title:'Reviewing attorney',description:'Review work product, approve drafts, and reverse decisions.'},
  {role:'admin',name:'Alex Morgan',email:'alex.morgan@example.test',title:'Firm administrator',description:'Manage automation policies and oversee the complete demo.'},
] as const;
const demoLifetime=7*86400;
const cookieName='casepilot_mock_staff';
const enabled=(env:Env)=>env.APP_MODE!=='production'&&env.PUBLIC_DEMO==='true'&&(env.DEMO_SESSION_SECRET?.length||0)>=32;
async function key(env:Env){return crypto.subtle.importKey('raw',new TextEncoder().encode(env.DEMO_SESSION_SECRET),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);}
const hex=(value:ArrayBuffer)=>Array.from(new Uint8Array(value)).map(n=>n.toString(16).padStart(2,'0')).join('');
function cookie(request:Request,value:string,age=demoLifetime){return `${cookieName}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${new URL(request.url).protocol==='https:'?'; Secure':''}`;}
export async function mockActor(request:Request,env:Env):Promise<Actor|null>{
  if(!enabled(env))return null;
  const raw=request.headers.get('cookie')?.match(/(?:^|;\s*)casepilot_mock_staff=([^;]+)/)?.[1]||'';
  const parts=raw.match(/^([a-f0-9-]{36})\.(staff|attorney|admin)\.(\d{10})\.([a-f0-9]{64})$/);
  if(!parts||Number(parts[3])<=Date.now()/1000||Number(parts[3])>Date.now()/1000+demoLifetime)return null;
  const signature=Uint8Array.from(parts[4].match(/../g)!,s=>parseInt(s,16));
  if(!await crypto.subtle.verify('HMAC',await key(env),signature,new TextEncoder().encode(parts.slice(1,4).join('.'))))return null;
  const account=demoAccounts.find(a=>a.role===parts[2])!;
  return {id:`mock:${parts[1]}:${account.role}`,tenant:`mock-demo:${parts[1]}`,role:account.role,name:account.name,email:account.email,demo:true,mock:true,requestId:id()};
}
export async function demoAuth(request:Request,env:Env){
  const current=await mockActor(request,env);
  const json=(data:unknown,status=200,setCookie?:string)=>Response.json(data,{status,headers:{'Cache-Control':'no-store',...(setCookie?{'Set-Cookie':setCookie}:{})}});
  if(request.method==='GET')return json({enabled:enabled(env),accounts:enabled(env)?demoAccounts:[],member:current?{name:current.name,email:current.email,role:current.role}:null});
  if(!enabled(env))fail(404,'demo_disabled','Mock sign-in is unavailable.');
  if(request.method!=='POST')fail(405,'method','Use POST.');
  if(request.headers.get('origin')!==new URL(request.url).origin||request.headers.get('x-casepilot-action')!=='1')fail(403,'csrf','Use this website to sign in.');
  const input=z.object({action:z.enum(['login','logout']),role:z.enum(['staff','attorney','admin']).optional()}).strict().parse(await parseJson(request,2048));
  if(input.action==='logout')return json({signedOut:true},200,cookie(request,'',0));
  if(!input.role)fail(422,'role_required','Choose a demo account.');
  await rateLimit(env,'mock-login:'+(request.headers.get('cf-connecting-ip')||'local'),30);
  // A separate browser-scoped workspace survives account switches without sharing
  // a real staff tenant. Its ID and role are both covered by the signature.
  const workspace=current?.tenant.slice('mock-demo:'.length)||id();
  const payload=`${workspace}.${input.role}.${Math.floor(Date.now()/1000)+demoLifetime}`;
  const value=payload+'.'+hex(await crypto.subtle.sign('HMAC',await key(env),new TextEncoder().encode(payload)));
  const signed=cookie(request,value);
  const actor=(await mockActor(new Request(request.url,{headers:{cookie:`${cookieName}=${value}`}}),env))!;
  await seedDemoWorkspace(env,actor);
  await auditStmt(env,actor,'demo.signed_in',actor.id,null,{name:actor.name,role:actor.role,synthetic:true}).run();
  return json({signedIn:true,role:actor.role},200,signed);
}
