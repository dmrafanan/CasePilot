import {AppError,type Env,id} from './base';

export function aiSettings(env:Env){
 const model=env.AI_MODEL||'gemini-3.5-flash-lite';
 if(/^grok-[a-zA-Z0-9._-]+$/.test(model))return {model,provider:'grok' as const,ready:!!env.XAI_API_KEY?.trim()};
 if(/^gemini-[a-zA-Z0-9._-]+$/.test(model))return {model,provider:'gemini' as const,ready:!!(env.GEMINI_RELAY_URL?env.GEMINI_RELAY_SECRET:env.GEMINI_API_KEY)};
 return {model,provider:null,ready:false};
}

export function aiConfigured(env:Env){return aiSettings(env).ready;}

export type GrokToolCall={type:'function_call';call_id:string;name:string;arguments:string};
type GrokOutput=GrokToolCall|{type:'message';content:{type:'output_text'|'refusal';text?:string}[]}|{type:'reasoning'};
export type GrokInput=
 | {role:'system'|'user';content:string}
 | GrokOutput
 | {type:'function_call_output';call_id:string;output:string};

export type GrokResponse={
 status?:string;
 output?:GrokOutput[];
 usage?:{input_tokens?:number;output_tokens?:number};
};

export async function grokRequest(env:Env,model:string,payload:Record<string,unknown>,signal:AbortSignal){
 const key=env.XAI_API_KEY?.trim();
 if(!key)throw new AppError(503,'ai_unconfigured','Live AI is not configured.');
 return fetch('https://api.x.ai/v1/responses',{
  method:'POST',redirect:'manual',signal,
  headers:{'Content-Type':'application/json',Authorization:`Bearer ${key}`},
  body:JSON.stringify({...payload,model,store:false})
 });
}

// A fixed regional Gemini gateway; never forward keys, caller URLs or headers.
export async function geminiRequest(env:Env,model:string,payload:unknown,signal:AbortSignal){
 if(!/^gemini-[a-zA-Z0-9._-]+$/.test(model))throw new AppError(503,'ai_model','AI model configuration is invalid.');
 if(env.GEMINI_RELAY_URL){
  const url=new URL(env.GEMINI_RELAY_URL);
  if(url.protocol!=='https:'||! /^[a-z0-9]+\.supabase\.co$/.test(url.hostname)||url.pathname!=='/functions/v1/casepilot-gemini'||url.search||url.hash||url.username||url.password||!env.GEMINI_RELAY_SECRET||env.GEMINI_RELAY_SECRET.length<32)throw new AppError(503,'ai_relay_config','Regional AI is not configured correctly.');
  const body=JSON.stringify({model,payload}),timestamp=String(Math.floor(Date.now()/1000)),nonce=id();
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(env.GEMINI_RELAY_SECRET),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const signature=[...new Uint8Array(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(timestamp+'.'+nonce+'.'+body)))].map(n=>n.toString(16).padStart(2,'0')).join('');
  return fetch(url,{method:'POST',redirect:'manual',signal,headers:{'Content-Type':'application/json','x-region':'ap-southeast-1','x-casepilot-time':timestamp,'x-casepilot-nonce':nonce,'x-casepilot-signature':signature},body});
 }
 if(!env.GEMINI_API_KEY)throw new AppError(503,'ai_unconfigured','Live AI is not configured.');
 return fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,{method:'POST',headers:{'Content-Type':'application/json','x-goog-api-key':env.GEMINI_API_KEY},redirect:'manual',signal,body:JSON.stringify(payload)});
}
