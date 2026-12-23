'use client';

import {useEffect,useRef,useState} from 'react';
import {FileText,Upload} from 'lucide-react';

type UploadRecord={id:string;name:string;created:string;pages:number};
type Api=(path:string,method?:string,body?:unknown)=>Promise<any>;

export default function LawLibraryUploads({api,role,employee}:{api:Api;role:string;employee:boolean}){
 const [files,setFiles]=useState<UploadRecord[]>([]);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [message,setMessage]=useState('');
 const input=useRef<HTMLInputElement>(null);

 useEffect(()=>{
  let active=true;
  api('/legal/uploads').then(result=>{if(active)setFiles(result.uploads);})
   .catch(cause=>{if(active)setError(cause.message);});
  return ()=>{active=false;};
 },[api]);

 async function submit(event:React.FormEvent){
  event.preventDefault();
  const file=input.current?.files?.[0];
  if(!file||busy)return;
  setBusy(true);
  setError('');
  setMessage('');
  try{
   const form=new FormData();
   form.set('file',file);
   const result=await api('/legal/uploads','POST',form);
   setFiles((await api('/legal/uploads')).uploads);
   if(input.current)input.current.value='';
   setMessage(result.duplicate?'This PDF is already in the Law Library.':'PDF indexed for Matter AI chat.');
  }catch(cause){
   setError((cause as Error).message);
  }finally{
   setBusy(false);
  }
 }

 return <section className="card law-upload-list" aria-labelledby="law-uploads-title">
  <div className="section-title"><FileText size={18}/><h3 id="law-uploads-title">Uploaded law sources</h3><span className="counter">{files.length}</span></div>
  <p className="muted">These PDFs are searchable in Matter AI chat across this firm’s workspace. Verify jurisdiction, applicability, and current treatment before relying on them.</p>
  {['attorney','admin'].includes(role)&&<form className="law-upload-form" onSubmit={submit}>
   <label>Text-readable PDF<input type="file" ref={input} accept=".pdf,application/pdf" required/></label>
   <button className="secondary" disabled={busy}><Upload size={15}/>{busy?'Indexing…':'Upload source'}</button>
  </form>}
  {error&&<p className="warning-text" role="alert">{error}</p>}
  {message&&<p className="success-line" role="status">{message}</p>}
  {files.length>0&&<ul>{files.map(file=><li key={file.id}>
   <a className="citation" href={`${employee?'/api/employee':'/api'}/legal/uploads/${file.id}`} target="_blank" rel="noreferrer">{file.name}</a>
   <span className="muted tiny">{file.pages} pages</span>
  </li>)}</ul>}
 </section>;
}
