import {type Actor,type Env,type Item,auditStmt,fail,getItem,id,itemStmt,now,one,sha,stmt} from './base';
import {scanUpload} from './upload-safety';

const maxBytes=8*1024*1024;
const formats=[
 {contentType:'application/pdf',extension:'pdf',signature:[0x25,0x50,0x44,0x46,0x2d]},
 {contentType:'image/jpeg',extension:'jpg',signature:[0xff,0xd8,0xff]},
 {contentType:'image/png',extension:'png',signature:[0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]},
];

export async function attachEvidence(env:Env,a:Actor,task:Item,file:File){
 if(file.size>maxBytes)fail(413,'too_large','Evidence attachments are limited to 8 MB per file.');
 const bytes=await file.arrayBuffer(),header=new Uint8Array(bytes,0,Math.min(bytes.byteLength,12));
 const format=formats.find(({signature})=>signature.every((value,index)=>header[index]===value))
  ?? (String.fromCharCode(...header.slice(0,4))==='RIFF'&&String.fromCharCode(...header.slice(8,12))==='WEBP'
   ? {contentType:'image/webp',extension:'webp'} : undefined);
 if(!format)fail(422,'evidence_file_type','Choose a valid PDF, JPG, PNG, or WebP file.');

 const caseId=task.case_id,hash=await sha(bytes),dedupe=task.id+':'+hash;
 const findAttachment=()=>one<Item>(env,"SELECT * FROM items WHERE tenant=? AND case_id=? AND kind='evidence_attachment' AND dedupe=?",a.tenant,caseId,dedupe);
 const existing=await findAttachment();
 if(existing)return {attachmentId:existing.id,duplicate:true};

 const scan=await scanUpload(env,bytes,format.contentType);
 const attachmentId=id(),key=`${await sha(a.tenant)}/${caseId}/evidence/${attachmentId}.${format.extension}`;
 const baseName=file.name.replace(/\.[^.]*$/,'').replace(/[^a-zA-Z0-9 ._-]/g,'_').trim().slice(0,130)||'Evidence';
 const metadata={taskId:task.id,name:baseName+'.'+format.extension,contentType:format.contentType,extension:format.extension,key,bytes:file.size,sha:hash,scan};
 await env.BUCKET.put(key,bytes,{httpMetadata:{contentType:format.contentType}});
 let result;
 try{
  result=await env.DB.batch([
   itemStmt(env,a,caseId,'evidence_attachment',dedupe,'stored',metadata,attachmentId),
   stmt(env,'UPDATE cases SET revision=revision+1,updated=? WHERE id=? AND tenant=? AND EXISTS(SELECT 1 FROM items WHERE id=?)',now(),caseId,a.tenant,attachmentId),
   stmt(env,'INSERT INTO audit (id,tenant,case_id,actor,role,action,resource,detail,request_id,created) SELECT ?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM items WHERE id=?)',
    id(),a.tenant,caseId,a.id,a.role,'evidence.attachment_uploaded',attachmentId,JSON.stringify({taskId:task.id,sha:hash,actorName:a.name}),a.requestId,now(),attachmentId),
  ]);
 }catch(error){
  await env.BUCKET.delete(key);
  throw error;
 }
 if(result[0].meta.changes)return {attachmentId,duplicate:false};
 await env.BUCKET.delete(key);
 const duplicate=await findAttachment();
 if(!duplicate)fail(409,'conflict','The attachment could not be saved. Please try again.');
 return {attachmentId:duplicate.id,duplicate:true};
}

export async function downloadEvidence(env:Env,a:Actor,task:Item,attachmentId:string,preview=false){
 const attachment=await getItem(env,a,task.case_id,attachmentId,'evidence_attachment');
 const {taskId,name,key,contentType}=JSON.parse(attachment.body);
 if(taskId!==task.id)fail(404,'not_found','Attachment not found for this task.');
 const file=await env.BUCKET.get(key);
 if(!file)fail(404,'file_missing','File unavailable.');
 await auditStmt(env,a,preview?'evidence.attachment_previewed':'evidence.attachment_downloaded',attachment.id,task.case_id,{taskId}).run();
 return new Response(file.body,{headers:{
  'Content-Type':contentType,'Content-Disposition':`attachment; filename="${name}"`,
  'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':'sandbox',
 }});
}
