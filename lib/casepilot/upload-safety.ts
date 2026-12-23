import {type Env,AppError,sha,readBounded} from './base';

// A production upload must pass the firm's configured scanner. A successful PDF
// parse or a filename is never treated as a malware verdict.
export async function scanUpload(env:Env,bytes:ArrayBuffer,contentType='application/pdf'){
 if(env.APP_MODE!=='production'&&!env.PDF_SCANNER_URL)return {status:'demo-unscanned'};
 if(!env.PDF_SCANNER_URL||!env.PDF_SCANNER_TOKEN)throw new AppError(503,'scanner_required','Production uploads require the approved malware scanning service.');
 const url=new URL(env.PDF_SCANNER_URL);
 if(url.protocol!=='https:'||url.username||url.password||url.hash||url.search||url.hostname==='localhost'||url.hostname.endsWith('.localhost'))throw new AppError(503,'scanner_config','The upload scanner is not configured correctly.');
 const hash=await sha(bytes);let response:Response;
 try{response=await fetch(url,{method:'POST',redirect:'manual',signal:AbortSignal.timeout(20000),headers:{'Content-Type':contentType,'Authorization':'Bearer '+env.PDF_SCANNER_TOKEN,'x-content-sha256':hash},body:bytes});}catch{throw new AppError(503,'scanner_unavailable','The upload scanner is unavailable. No document was stored.');}
 if(!response.ok)throw new AppError(503,'scanner_unavailable','The upload scanner could not verify this document. No document was stored.');
 let result;try{result=JSON.parse(await readBounded(new Request('https://scanner-result.invalid',{method:'POST',body:response.body,duplex:'half'} as RequestInit),4096));}catch{throw new AppError(503,'scanner_invalid','The upload scanner returned an invalid verdict.');}
 if(result.clean!==true||result.sha256!==hash)throw new AppError(422,'upload_quarantined','This document did not pass its malware scan. No document was stored.');
 return {status:'clean',sha256:hash,at:new Date().toISOString()};
}
