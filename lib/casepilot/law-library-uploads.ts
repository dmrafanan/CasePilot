import {all, fail, id, now, one, requireRole, sha, stmt, type Actor, type Env} from './base';
import {pdfPages} from './medical';
import {scanUpload} from './upload-safety';

type Upload = {id:string; name:string; hash:string; created:string; pages:number; object_key:string};

export function lawUploads(env:Env, actor:Actor) {
 return all<Pick<Upload,'id'|'name'|'hash'|'created'|'pages'>>(env,
  'SELECT id,name,hash,created,pages FROM law_uploads WHERE tenant=? ORDER BY created DESC,id DESC',actor.tenant);
}

export function lawUploadPages(env:Env, actor:Actor) {
 return all<{document_id:string;page:number;text:string;name:string;hash:string}>(env,
  'SELECT p.document_id,p.page,p.text,d.name,d.hash FROM law_upload_pages p JOIN law_uploads d ON d.id=p.document_id WHERE d.tenant=? ORDER BY d.id,p.page',actor.tenant);
}

export async function saveLawUpload(env:Env, actor:Actor, file:File) {
 requireRole(actor,'attorney','admin');
 const bytes=await file.arrayBuffer();
 if(bytes.byteLength>8*1024*1024)fail(413,'too_large','Law Library PDFs are limited to 8 MB.');
 if(new TextDecoder().decode(bytes.slice(0,5))!=='%PDF-')fail(422,'pdf_required','Choose a valid PDF.');
 const hash=await sha(bytes);
 const existing=()=>one<{id:string}>(env,'SELECT id FROM law_uploads WHERE tenant=? AND hash=?',actor.tenant,hash);
 const previous=await existing();
 if(previous)return {id:previous.id,duplicate:true};
 await scanUpload(env,bytes);
 const documentId=id();
 const name=file.name.replace(/[^a-zA-Z0-9 ._-]/g,'_').trim().slice(0,140)||'Legal source.pdf';
 const pages=await pdfPages(bytes.slice(0),name,documentId);
 const key=`${await sha(actor.tenant)}/law-library/${documentId}.pdf`;
 await env.BUCKET.put(key,bytes,{httpMetadata:{contentType:'application/pdf'}});
 let result;
 try {
  result=await env.DB.batch([
   stmt(env,'INSERT INTO law_uploads (id,tenant,name,hash,created,pages,object_key) VALUES (?,?,?,?,?,?,?) ON CONFLICT(tenant,hash) DO NOTHING',documentId,actor.tenant,name,hash,now(),pages.length,key),
   ...pages.filter(p=>p.text).map(p=>stmt(env,'INSERT INTO law_upload_pages (document_id,page,text) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM law_uploads WHERE id=?)',documentId,p.page,p.text,documentId)),
  ]);
 } catch(error) {
  await env.BUCKET.delete(key);
  throw error;
 }
 if(result[0].meta.changes)return {id:documentId,duplicate:false};
 await env.BUCKET.delete(key);
 const duplicate=await existing();
 if(!duplicate)fail(409,'conflict','The document could not be saved. Please try again.');
 return {id:duplicate.id,duplicate:true};
}

export async function openLawUpload(env:Env, actor:Actor, documentId:string) {
 const upload=await one<Upload>(env,'SELECT * FROM law_uploads WHERE tenant=? AND id=?',actor.tenant,documentId);
 if(!upload)fail(404,'not_found','Law Library document unavailable.');
 const file=await env.BUCKET.get(upload.object_key);
 if(!file)fail(404,'file_missing','PDF unavailable.');
 return new Response(file.body,{headers:{
  'Content-Type':'application/pdf','Content-Disposition':`inline; filename="${upload.name}"`,
  'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':'sandbox',
 }});
}
