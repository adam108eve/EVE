"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import Icon from "./ArenaIcon";

function subscribe(listener:()=>void) {
  window.addEventListener("online", listener);
  window.addEventListener("offline", listener);
  return () => {
    window.removeEventListener("online", listener);
    window.removeEventListener("offline", listener);
  };
}
export function ConnectionNotice() {
  const online = useSyncExternalStore(subscribe, ()=>navigator.onLine, ()=>true);
  return online ? null : <div className="notice" role="status">You’re offline. Reconnect before submitting or registering.</div>;
}

export function ThemeToggle() {
  return <button className="icon-btn appearance" type="button" aria-label="Switch light or dark theme" title="Switch theme" onClick={()=>{
    const root=document.documentElement;
    const next=root.dataset.theme==="light"?"dark":"light";
    root.dataset.theme=next;
    document.cookie="appearance="+next+"; Path=/; Max-Age=31536000; SameSite=Lax"+(location.protocol==="https:"?"; Secure":"");
  }}><Icon name="sun" className="size-5"/><Icon name="moon" className="size-5"/></button>;
}

export function Search({value,onChange,label}:{value:string;onChange:(value:string)=>void;label:string}) {
  return <label className="find"><Icon name="search" className="size-4"/>
    <input type="search" aria-label={label} placeholder={label} value={value} onChange={e=>onChange(e.target.value)}/></label>;
}

export function Options({value,options,label,onChange}:{value:string;options:string[];label:string;onChange:(value:string)=>void}){
  return <select className="options" aria-label={label} value={value} onChange={e=>onChange(e.target.value)}>
    {options.map(text=><option key={text}>{text}</option>)}</select>;
}

export function Pages({page,count,onPage}:{page:number;count:number;onPage:(page:number)=>void}) {
  if(count<=1)return null;
  return <nav aria-label="Pagination" className="spread pager">
    <button disabled={page===1} onClick={()=>onPage(page-1)}>Previous</button>
    <span>Page {page} of {count}</span>
    <button disabled={page===count} onClick={()=>onPage(page+1)}>Next</button>
  </nav>;
}

export function CommandMenu({links}:{links:readonly (readonly [string,string,...unknown[]])[]}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const [term,setTerm]=useState("");
  useEffect(()=>{
    function key(e:KeyboardEvent){
      if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==="k"&&!document.querySelector("[data-checkout-busy]")){
        e.preventDefault();
        dialog.current?.showModal();
      }
    }
    window.addEventListener("keydown",key);
    return ()=>window.removeEventListener("keydown",key);
  },[]);
  const matches=links.filter(([,label])=>label.toLowerCase().includes(term.trim().toLowerCase()));
  return <>
    <button className="icon-btn" aria-label="Find a page" aria-keyshortcuts="Control+k Meta+k" title="Find a page (Ctrl or ⌘ K)" onClick={()=>dialog.current?.showModal()}><Icon name="search" className="size-5"/></button>
    <dialog ref={dialog} className="commands panel" aria-label="Find a page" onClose={()=>setTerm("")}>
      <Search label="Find a page" value={term} onChange={setTerm}/>
      {matches.map(([url,label])=><Link key={url} href={url} onClick={()=>dialog.current?.close()}>{label}</Link>)}
      {!matches.length&&<p role="status">No matching pages. Try another search.</p>}
      <button onClick={()=>dialog.current?.close()}>Close</button>
    </dialog>
  </>;
}
