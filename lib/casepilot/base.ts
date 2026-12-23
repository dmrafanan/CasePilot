import { z } from 'zod';
import type {AuthConfig} from '../staff/supabase';
import type {StaffConfig} from '../staff/access';
export type Env=AuthConfig & StaffConfig & {DB:D1Database;BUCKET:R2Bucket;APP_MODE?:string;PUBLIC_INTAKE?:string;CLIENT_INTAKE_TENANT?:string;INTAKE_SESSION_SECRET?:string;XAI_API_KEY?:string;GEMINI_API_KEY?:string;GEMINI_RELAY_URL?:string;GEMINI_RELAY_SECRET?:string;OPERATIONS_SECRET?:string;PDF_SCANNER_URL?:string;PDF_SCANNER_TOKEN?:string;FIRM_DATA_APPROVED?:string;RETENTION_DAYS?:string;AI_MODEL?:string;WEBHOOK_SECRET?:string;WEBHOOK_TENANT?:string;PUBLIC_DEMO?:string;DEMO_SESSION_SECRET?:string};
export type Actor={id:string;tenant:string;role:'staff'|'attorney'|'admin';demo:boolean;requestId:string;publicDemo?:boolean;sessionCookie?:string;employee?:boolean;name?:string;email?:string;mock?:boolean};
export class AppError extends Error { status:number; code:string; constructor(status:number,code:string,message:string){super(message);this.status=status;this.code=code;} }
export function fail(status:number,code:string,message:string):never{throw new AppError(status,code,message);}
export const id=()=>crypto.randomUUID();
export const now=()=>new Date().toISOString();
export const sha=async(value:string|ArrayBuffer)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',typeof value==='string'?new TextEncoder().encode(value):value))).map(x=>x.toString(16).padStart(2,'0')).join('');
export const stmt=(env:Env,sql:string,...args:unknown[])=>env.DB.prepare(sql).bind(...args);
export const all=async<T=Record<string,unknown>>(env:Env,sql:string,...args:unknown[])=> (await stmt(env,sql,...args).all<T>()).results;
export const one=async<T=Record<string,unknown>>(env:Env,sql:string,...args:unknown[])=>stmt(env,sql,...args).first<T>();
export function auditStmt(env:Env,a:Actor,action:string,resource:string,caseId:string|null=null,detail:unknown={}){
 return stmt(env,'INSERT INTO audit (id,tenant,case_id,actor,role,action,resource,detail,request_id,created) VALUES (?,?,?,?,?,?,?,?,?,?)',id(),a.tenant,caseId,a.id,a.role,action,resource,JSON.stringify({...detail as object,...((a.employee||a.mock)?{actorName:a.name,actorEmail:a.email,identity:a.mock?'mock-staff-login':'staff-login'}:{})}),a.requestId,now());
}
export const requireRole=(a:Actor,...roles:string[])=>{if(!roles.includes(a.role))fail(403,'forbidden','This action requires '+roles.join(' or ')+' access.');};
export type Case={id:string;tenant:string;name:string;email:string;phone:string;contact_key:string;kind:string;incident:string;description:string;source:string;status:string;revision:number;version:number;created:string;updated:string;token:string};
export type Item={id:string;tenant:string;case_id:string;kind:string;dedupe:string;status:string;body:string;version:number;created:string;token:string};
export async function getCase(env:Env,a:Actor,caseId:string){return await one<Case>(env,'SELECT * FROM cases WHERE id=? AND tenant=?',caseId,a.tenant)??fail(404,'not_found','Case not found.');}
export async function getItem(env:Env,a:Actor,caseId:string,itemId:string,kind?:string){await getCase(env,a,caseId);const item=await one<Item>(env,'SELECT * FROM items WHERE id=? AND case_id=? AND tenant=?',itemId,caseId,a.tenant);if(!item||(kind&&item.kind!==kind))return fail(404,'not_found','Record not found.');return item;}
export const itemView=(x:Item)=>({...x,body:JSON.parse(x.body)});
export function itemStmt(env:Env,a:Actor,caseId:string,kind:string,dedupe:string,status:string,body:unknown,itemId=id()) {return stmt(env,'INSERT INTO items (id,tenant,case_id,kind,dedupe,status,body,created,token) VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(case_id,kind,dedupe) DO NOTHING',itemId,a.tenant,caseId,kind,dedupe,status,JSON.stringify(body),now(),id());}
export const kinds=['car','truck','pedestrian','rideshare','motorcycle','wrongful_death','other'] as const;
const date=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(x=>!Number.isNaN(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x,'Use a valid date.');
export const leadSchema=z.object({eventId:z.string().min(1).max(100),source:z.enum(['consultation','check_my_case','staff']),name:z.string().trim().min(2).max(120),email:z.string().email().max(180),phone:z.string().min(7).max(30),kind:z.enum(kinds),incident:date.refine(x=>x<=now().slice(0,10),'Incident cannot be in the future.'),description:z.string().trim().min(20).max(5000),consent:z.literal(true)}).strict();
export const versionSchema=z.object({version:z.number().int().positive()});
export async function readBounded(request:Request,max=100000){const reader=request.body?.getReader();if(!reader)return '';const decoder=new TextDecoder();let text='',length=0;while(true){const part=await reader.read();if(part.done)break;length+=part.value.byteLength;if(length>max){await reader.cancel();fail(413,'too_large','Request exceeds the size limit.');}text+=decoder.decode(part.value,{stream:true});}return text+decoder.decode();}
export async function parseJson(request:Request,max=100000){const text=await readBounded(request,max);try{return JSON.parse(text);}catch{return fail(400,'invalid_json','Enter valid JSON.');}}
export async function actorFor(request:Request,env:Env):Promise<Actor>{
 const mock=await (await import('./demo-session')).mockActor(request,env);if(mock)return mock;
 if(env.PUBLIC_DEMO==='true'&&env.APP_MODE!=='production')return publicDemoActor(request,env);
 const user=request.headers.get('oai-authenticated-user-id');if(!user) return fail(401,'sign_in','Sign in with ChatGPT to open your workspace.');
 const demo=env.APP_MODE!=='production'; let tenant='demo:'+user,role:Actor['role']='staff';
 if(demo){const r=request.headers.get('x-demo-role');if(r&&['staff','attorney','admin'].includes(r))role=r as Actor['role'];}
 else {const member=await one<{tenant:string;role:Actor['role']}>(env,'SELECT tenant,role FROM members WHERE id=? AND active=1',user);if(!member)return fail(403,'membership_required','Your account needs a staff membership.');tenant=member.tenant;role=member.role;}
 return {id:user,tenant,role,demo,requestId:id()};
}
export async function rateLimit(env:Env,key:string,max=120){const window=Math.floor(Date.now()/60000);const r=await stmt(env,'INSERT INTO rate_limits(id,count,expires) VALUES (?,1,?) ON CONFLICT(id) DO UPDATE SET count=count+1 RETURNING count',key+':'+window,Date.now()+120000).first<{count:number}>();if((r?.count??0)>max)fail(429,'rate_limited','Too many requests. Please wait a minute.');}

// Anonymous visitors receive independent, signed demo workspaces. No identity or
// tenant supplied by the browser is accepted without verifying the cookie.
const demoCookie='casepilot_demo';
async function demoKey(env:Env){
 if(!env.DEMO_SESSION_SECRET||env.DEMO_SESSION_SECRET.length<32)fail(503,'demo_unconfigured','The public demo is temporarily unavailable.');
 return crypto.subtle.importKey('raw',new TextEncoder().encode(env.DEMO_SESSION_SECRET),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
}
async function publicDemoActor(request:Request,env:Env):Promise<Actor>{
 const key=await demoKey(env),seconds=Math.floor(Date.now()/1000),lifetime=7*86400;
 const raw=request.headers.get('cookie')?.split(';').map(x=>x.trim()).find(x=>x.startsWith(demoCookie+'='))?.slice(demoCookie.length+1)||'';
 const parts=raw.match(/^([a-f0-9-]{36})\.(\d{10})\.([a-f0-9]{64})$/);
 let visitor='',expires=0,sessionCookie:string|undefined;
 if(parts){const signature=new Uint8Array(parts[3].match(/../g)!.map(x=>parseInt(x,16)));if(Number(parts[2])>seconds&&Number(parts[2])<=seconds+lifetime&&await crypto.subtle.verify('HMAC',key,signature,new TextEncoder().encode(parts[1]+'.'+parts[2]))){visitor=parts[1];expires=Number(parts[2]);}}
 if(!visitor){visitor=id();expires=seconds+lifetime;const payload=visitor+'.'+expires,signature=Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(payload)))).map(x=>x.toString(16).padStart(2,'0')).join('');sessionCookie=demoCookie+'='+payload+'.'+signature+'; Path=/; HttpOnly; SameSite=Lax; Max-Age='+lifetime+(new URL(request.url).protocol==='https:'?'; Secure':'');}
 const requestedRole=request.headers.get('x-demo-role'),role:Actor['role']=requestedRole==='attorney'||requestedRole==='admin'?requestedRole:'staff';
 return {id:'visitor:'+visitor,tenant:'public-demo:'+visitor,role,demo:true,publicDemo:true,requestId:id(),sessionCookie};
}
// Counts every provider attempt, including retries, across all public visitors.
export async function publicAiBudget(env:Env){
 if(env.PUBLIC_DEMO!=='true'||env.APP_MODE==='production')return;
 const day=Math.floor(Date.now()/86400000),key='public-ai:'+day;
 const r=await stmt(env,'INSERT INTO rate_limits(id,count,expires) VALUES (?,1,?) ON CONFLICT(id) DO UPDATE SET count=count+1 RETURNING count',key,(day+2)*86400000).first<{count:number}>();
 if((r?.count??0)>100)fail(429,'demo_ai_limit','The public demo has reached its daily live AI limit. Offline samples remain available.');
}
