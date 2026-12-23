// Gemini executes in a supported region. Vault and Postgres hold only keys and
// replay/rate-limit metadata; prompts and outputs are never persisted or logged.
import postgres from 'npm:postgres@3.4.7';
const sql=postgres(Deno.env.get('SUPABASE_DB_URL')!,{prepare:false,max:1,idle_timeout:20,connect_timeout:8});
const reply=(status:number,message:string)=>Response.json({error:{message}},{status,headers:{'Cache-Control':'no-store'}});
export async function handle(request:Request){
 if(request.method!=='POST')return reply(405,'POST required');
 if(Deno.env.get('SB_REGION')!=='ap-southeast-1')return reply(503,'Regional execution unavailable');
 const signal=AbortSignal.timeout(40000);
 const timestamp=request.headers.get('x-casepilot-time')||'',nonce=request.headers.get('x-casepilot-nonce')||'',signature=request.headers.get('x-casepilot-signature')||'';
 if(!/^\d{10}$/.test(timestamp)||Math.abs(Date.now()/1000-Number(timestamp))>120||! /^[a-f0-9-]{36}$/.test(nonce)||! /^[a-f0-9]{64}$/.test(signature))return reply(401,'Invalid gateway authentication');
 if(!request.headers.get('content-type')?.startsWith('application/json'))return reply(415,'JSON required');
 const reader=request.body?.getReader();if(!reader)return reply(400,'Body required');
 const chunks:Uint8Array[]=[];let size=0;for(;;){const {value,done}=await reader.read();if(done)break;size+=value.length;if(size>1500000){await reader.cancel();return reply(413,'Request too large');}chunks.push(value);}
 const bytes=new Uint8Array(size);let offset=0;for(const part of chunks){bytes.set(part,offset);offset+=part.length;}const body=new TextDecoder().decode(bytes);
 const rows=await sql`select decrypted_secret from vault.decrypted_secrets where name='casepilot_gemini_gateway'`;
 if(rows.length!==1)return reply(503,'Gateway configuration unavailable');
 const config=JSON.parse(rows[0].decrypted_secret);
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(config.secret),{name:'HMAC',hash:'SHA-256'},false,['verify']);
 if(!await crypto.subtle.verify('HMAC',key,new Uint8Array(signature.match(/../g)!.map(n=>parseInt(n,16))),new TextEncoder().encode(timestamp+'.'+nonce+'.'+body)))return reply(401,'Invalid gateway authentication');
 let input;try{input=JSON.parse(body);}catch{return reply(400,'Invalid JSON');}
 if(input.model!==config.model||!input.payload||typeof input.payload!=='object')return reply(422,'Unsupported request');
 const admitted=await sql.begin(async tx=>{
  await tx`select pg_advisory_xact_lock(72103601)`;
  await tx`delete from casepilot_private.gateway_requests where created_at<now()-interval '2 days'`;
  const count=await tx`select count(*)::int as n from casepilot_private.gateway_requests where created_at>=date_trunc('day',now())`;
  if(count[0].n>=1500)return false;
  const inserted=await tx`insert into casepilot_private.gateway_requests(nonce) values(${nonce}) on conflict do nothing returning nonce`;
  return inserted.length===1;
 });
 if(!admitted)return reply(429,'Gateway replay or daily limit');
 const url=`https://generativelanguage.googleapis.com/v1beta/models/${config.model}:generateContent`;
 const options={method:'POST',redirect:'error' as const,signal,headers:{'Content-Type':'application/json','x-goog-api-key':config.key},body:JSON.stringify(input.payload)};
 let response=await fetch(url,options);
 if(response.status===503&&!signal.aborted){
  await new Promise(resolve=>setTimeout(resolve,750));
  if(!signal.aborted){
   await response.body?.cancel();
   response=await fetch(url,options);
   console.info(JSON.stringify({event:'gemini_unavailable_retry',status:response.status}));
  }
 }
 return new Response(response.body,{status:response.status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','x-casepilot-region':'ap-southeast-1'}});
}
Deno.serve(async request=>{try{return await handle(request);}catch(error){console.warn(JSON.stringify({event:'gemini_relay_failure',type:error instanceof Error?error.name:'unknown'}));return reply(503,'Regional AI temporarily unavailable');}});
