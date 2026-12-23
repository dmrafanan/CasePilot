'use client';

import {useEffect,useRef,useState} from 'react';
import {ChevronLeft,ChevronRight,Download,LoaderCircle,X} from 'lucide-react';
import type {PDFDocumentLoadingTask,PDFDocumentProxy,RenderTask} from 'unpdf/pdfjs';

export type EvidencePreview={path:string;name:string};
type View={kind:'image';url:string}|{kind:'pdf';document:PDFDocumentProxy};
const imageTypes=new Set(['image/jpeg','image/png','image/webp']);

export default function EvidenceViewer({file,employee,role,onClose,onDownload}:{
 file:EvidencePreview;employee:boolean;role:string;onClose:()=>void;onDownload:()=>Promise<void>;
}){
 const dialog=useRef<HTMLDialogElement>(null);
 const canvas=useRef<HTMLCanvasElement>(null);
 const scrollArea=useRef<HTMLDivElement>(null);
 const [view,setView]=useState<View>();
 const [page,setPage]=useState(1);
 const [renderedPage,setRenderedPage]=useState(0);
 const [error,setError]=useState('');
 const [downloadState,setDownloadState]=useState<'idle'|'working'|'failed'>('idle');

 useEffect(()=>{
  const modal=dialog.current;
  const previous=document.activeElement;
  modal?.showModal();
  return()=>{modal?.close();if(previous instanceof HTMLElement&&previous.isConnected)previous.focus({preventScroll:true});};
 },[]);

 useEffect(()=>{
  const controller=new AbortController();
  let objectUrl:string|undefined;
  let loadingTask:PDFDocumentLoadingTask|undefined;
  async function load(){
   try{
    const url=(employee?'/api/employee':'/api')+file.path;
    const response=await fetch(url+'?preview=1',{headers:{'x-demo-role':role},signal:controller.signal,cache:'no-store'});
    if(!response.ok)throw new Error('File unavailable');
    const type=response.headers.get('content-type')?.split(';',1)[0];
    if(type&&imageTypes.has(type)){
     const blob=await response.blob();
     if(controller.signal.aborted)return;
     objectUrl=URL.createObjectURL(blob);
     setView({kind:'image',url:objectUrl});
     return;
    }
    if(type!=='application/pdf')throw new Error('Unsupported file type');
    const [bytes,pdf]=await Promise.all([response.arrayBuffer(),import('unpdf')]);
    const {getDocument}=await pdf.getResolvedPDFJS();
    if(controller.signal.aborted)return;
    pdf.registerImageDecoders();
    loadingTask=getDocument({data:new Uint8Array(bytes),stopAtErrors:true,enableXfa:false,useSystemFonts:true,maxImageSize:16_000_000});
    const document=await loadingTask.promise;
    if(!controller.signal.aborted)setView({kind:'pdf',document});
   }catch{
    if(!controller.signal.aborted)setError('This file couldn’t be previewed. You can still download the original.');
   }
  }
  void load();
  return()=>{
   controller.abort();
   if(objectUrl)URL.revokeObjectURL(objectUrl);
   void loadingTask?.destroy().catch(()=>{});
  };
 },[employee,file.path,role]);

 useEffect(()=>{
  if(view?.kind!=='pdf'||!canvas.current)return;
  const target=canvas.current;
  let cancelled=false;
  let rendering:RenderTask|undefined;
  async function render(document:PDFDocumentProxy){
   try{
    const pdfPage=await document.getPage(page);
    if(cancelled)return;
    const original=pdfPage.getViewport({scale:1});
    const viewport=pdfPage.getViewport({scale:1600/Math.max(original.width,original.height)});
    target.width=Math.ceil(viewport.width);
    target.height=Math.ceil(viewport.height);
    rendering=pdfPage.render({canvas:target,viewport});
    await rendering.promise;
    if(!cancelled){setRenderedPage(page);scrollArea.current?.scrollTo(0,0);}
   }catch{
    if(!cancelled)setError('This PDF page couldn’t be displayed. Try another page or download the original.');
   }
  }
  void render(view.document);
  return()=>{cancelled=true;rendering?.cancel();};
 },[view,page]);

 const loading=!view||view.kind==='pdf'&&renderedPage!==page;
 function moveTo(next:number){setError('');setPage(next);}
 async function download(){
  setDownloadState('working');
  try{await onDownload();setDownloadState('idle');}catch{setDownloadState('failed');}
 }
 return <dialog ref={dialog} className="evidence-viewer" aria-labelledby="evidence-viewer-title" onCancel={event=>{event.preventDefault();onClose();}}>
  <header className="evidence-viewer-header">
   <h2 id="evidence-viewer-title">{file.name}</h2>
   <button type="button" className="text-button" disabled={downloadState==='working'} onClick={download}><Download size={16}/> {downloadState==='working'?'Downloading…':'Download original'}</button>
   <button type="button" className="icon-button" onClick={onClose} aria-label="Close file preview"><X size={20}/></button>
  </header>
  {downloadState==='failed'&&<p role="alert" className="warning-text evidence-viewer-error">The file couldn’t be downloaded. Try again.</p>}
  {view?.kind==='pdf'&&<nav className="evidence-viewer-pages" aria-label="PDF pages">
   <button type="button" className="secondary small" disabled={page<=1} onClick={()=>moveTo(page-1)}><ChevronLeft size={16}/> Previous</button>
   <span aria-live="polite">Page {page} of {view.document.numPages}</span>
   <button type="button" className="secondary small" disabled={page>=view.document.numPages} onClick={()=>moveTo(page+1)}>Next <ChevronRight size={16}/></button>
  </nav>}
  <div className="evidence-viewer-content" ref={scrollArea} tabIndex={0} aria-label="File preview">
   {error?<p role="alert" className="warning-text">{error}</p>:loading&&<p role="status" className="evidence-viewer-loading"><LoaderCircle size={16} className="spin"/> Loading preview…</p>}
   {view?.kind==='pdf'&&<canvas ref={canvas} role="img" aria-label={file.name+', page '+page} hidden={loading||!!error}/>}
   {view?.kind==='image'&&!error&&<img src={view.url} alt={file.name} onError={()=>setError('This image couldn’t be displayed. You can still download the original.')}/>}
  </div>
 </dialog>;
}
