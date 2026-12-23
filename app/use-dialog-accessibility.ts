'use client';
import {useEffect,useRef} from 'react';

/** Traps dialog focus, handles Escape, and returns keyboard focus to the trigger. */
export function useDialogAccessibility(open:boolean,onClose:()=>void){
 const trigger=useRef<HTMLElement|null>(null);
 useEffect(()=>{
  if(open)return;
  const remember=(event:Event)=>{const target=(event.target as Element)?.closest<HTMLElement>('button,a[href],input,select,textarea,[tabindex]');if(target)trigger.current=target;};
  document.addEventListener('pointerdown',remember,true);
  document.addEventListener('focusin',remember,true);
  return()=>{document.removeEventListener('pointerdown',remember,true);document.removeEventListener('focusin',remember,true);};
 },[open]);
 useEffect(()=>{
  if(!open)return;
  const active=document.activeElement as HTMLElement|null;
  // Safari does not focus buttons on pointer clicks; retain the trigger explicitly.
  const dialog=document.querySelector<HTMLElement>('[role="dialog"]');
  if(!dialog)return;
  const previous=active&&active!==document.body&&!dialog.contains(active)?active:trigger.current;
  const focusable=()=>Array.from(dialog.querySelectorAll<HTMLElement>('button:not(:disabled),a[href],input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex="0"]')).filter(el=>el.getClientRects().length>0);
  const priorOverflow=document.body.style.overflow;
  document.body.style.overflow='hidden';
  (dialog.querySelector<HTMLElement>('[autofocus]')||focusable()[0])?.focus();
  function keydown(e:KeyboardEvent){
   if(e.key==='Escape'){e.preventDefault();onClose();}
   if(e.key==='Tab'){
    const nodes=focusable(),first=nodes[0],last=nodes.at(-1);
    if(!first){e.preventDefault();return;}
    if(e.shiftKey&&(document.activeElement===first||!dialog!.contains(document.activeElement))){e.preventDefault();last?.focus();}
    else if(!e.shiftKey&&(document.activeElement===last||!dialog!.contains(document.activeElement))){e.preventDefault();first.focus();}
   }
  }
  document.addEventListener('keydown',keydown);
  return()=>{document.removeEventListener('keydown',keydown);document.body.style.overflow=priorOverflow;if(previous?.isConnected)previous.focus({preventScroll:true});};
 },[open,onClose]);
}
