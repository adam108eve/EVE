"use client";

import { eventScene } from "@/components/eventScene";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useRef, useState } from "react";
import { entry, timing, type EventSummary } from "@/lib/eventDisplay";
import { Action, Empty, Status } from "@/components/UI";
import { Options, Search, Pages } from "@/components/Controls";
import { EventBrief, EventMeta } from "@/components/EventUI";
import Icon from "@/components/ArenaIcon";

const filters=["All","Live","Upcoming","Ended"];
const size=8;
export default function Discovery({events,joined}:{events:EventSummary[];joined:string[]}){
  const params=useSearchParams();
  const [query,setQuery]=useState("");
  const [status,setStatus]=useState("All");
  const [fee,setFee]=useState("All entries");
  const [sort,setSort]=useState("Recommended");
  const [page,setPage]=useState(1);
  const preview=useRef<HTMLDivElement>(null);
  const grid=params.get("view")==="grid";
  const found=events.filter(e=>
    (status==="All"||e.status===status.toUpperCase()) &&
    (fee==="All entries" || (fee==="Free"? !e.registrationFeePaise : fee==="Test entry"? e.registrationFeePaise>0 : fee==="Test prizes"? e.hasPrizes : joined.includes(e.id))) &&
    (e.title+" "+e.description).toLowerCase().includes(query.toLowerCase().trim()));
  if(sort==="Title")found.sort((a,b)=>a.title.localeCompare(b.title,"en"));
  if(sort==="Deadline")found.sort((a,b)=>Date.parse(a.endAt)-Date.parse(b.endAt));
  const count=Math.ceil(found.length/size);
  const explicit=found.findIndex(e=>e.id===params.get("event"));
  const current=explicit<0?Math.min(page,count||1):Math.floor(explicit/size)+1;
  const shown=found.slice((current-1)*size,current*size);
  const event=found[explicit]??shown[0];
  function select(id?:string, list=!grid, replace=false){
    const url=new URL(location.href);
    if(id)url.searchParams.set("event",id);
    else url.searchParams.delete("event");
    if(list)url.searchParams.delete("view");
    else url.searchParams.set("view","grid");
    if(replace)window.history.replaceState(null,"",url);
    else window.history.pushState(null,"",url);
  }
  function change(next=1){setPage(next);if(params.has("event"))select(undefined,!grid,true)}
  function clear(){setQuery("");setFee("All entries");setStatus("All");setSort("Recommended");change()}
  return <>
    <div className="spread tools">
      <Search label="Search hackathons" value={query} onChange={term=>{setQuery(term);change()}}/>
      <Options label="Entry and rewards" value={fee} options={["All entries","Free","Test entry","Test prizes",...(joined.length?["Registered"]:[])]} onChange={value=>{setFee(value);change()}}/>
      <Options label="Sort hackathons" value={sort} options={["Recommended","Deadline","Title"]} onChange={value=>{setSort(value);change()}}/>
      <span className="match-count" role="status">{found.length} {found.length===1?"event":"events"}</span>
      <div role="group" aria-label="Layout" className="switches">
        {(["list","grid"] as const).map(view=><button key={view} className="icon-btn" aria-label={view==="grid"?"Grid view":"Split view"} aria-pressed={grid===(view==="grid")} onClick={()=>select(event?.id,view==="list")}><Icon name={view} className="size-4"/></button>)}
      </div>
    </div>
    <div className="spread filter-row">
      <div role="group" aria-label="Event status" className="switches">
        {filters.map(f=><button key={f} aria-pressed={status===f} onClick={()=>{setStatus(f);change()}}>{f}</button>)}
      </div>
    </div>
    {!event?<Empty title="No matching hackathons"><p>Try a different search or status.</p><button className="btn secondary" onClick={clear}>Clear filters</button></Empty>:
    <div className={grid?"":"split"}>
      <div>
        <div className={grid?"catalog":"choices"}>
          {shown.map(e=>grid?<Link href={"/hackathons/"+e.id} key={e.id} className="panel inset">
            <div className="print-art" data-scene={eventScene(e.id)} aria-hidden/>
            <Status status={e.status}/><h2>{e.title}</h2><p className="line-clamp-3">{e.description}</p><EventMeta event={e}/>
            {joined.includes(e.id)&&<strong>Registered</strong>}
          </Link>:<button key={e.id} aria-pressed={event.id===e.id} aria-controls="brief" onClick={()=>{
            if(e.id!==event.id)select(e.id);
            if(matchMedia("(max-width: 840px)").matches)requestAnimationFrame(()=>preview.current?.focus());
          }}>
            <span className="mini-art" data-scene={eventScene(e.id)} aria-hidden/>
            <span className="spread"><strong>{e.title}</strong><Status status={e.status}/></span>
            <span>{timing(e)}</span><span>{entry(e)}{joined.includes(e.id)&&" · Registered"}</span>
          </button>)}
        </div>
        <Pages count={count} page={current} onPage={p=>change(p)}/>
      </div>
      {!grid&&<div id="brief" ref={preview} tabIndex={-1} aria-label="Selected hackathon" role="region">
        <EventBrief key={event.id} event={event}><Action href={"/hackathons/"+event.id}>{joined.includes(event.id)?"Open my hackathon":event.status==="ENDED"?"View event":"View registration"}</Action></EventBrief>
      </div>}
    </div>}
  </>;
}
