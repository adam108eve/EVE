"use client";

import { eventScene } from "./eventScene";
import Link from "next/link";
import { useState } from "react";
import { entry, timing, type EventSummary } from "@/lib/eventDisplay";
import type { Platform } from "@/lib/platform";
import Icon from "./ArenaIcon";
import { Status } from "./UI";

type Spotlight = Pick<EventSummary,"id"|"title"|"description"|"startAt"|"endAt"|"status"|"registrationFeePaise">;

export function Showcase({events}:{events:Spotlight[]}) {
  const [selected,setSelected] = useState("");
  const index = Math.max(0,events.findIndex(event=>event.id===selected));
  const event = events[index];
  function move(delta:number) {
    setSelected(events[(index+delta+events.length)%events.length].id);
  }
  return <section className="poster panel" aria-label="Featured hackathons">
    <div className="print-art" data-scene={event ? eventScene(event.id) : "lookout"} aria-hidden="true"/>
    <div className="poster-content">
      <div className="spread">
        <span className="eyeline">Featured challenge</span>
        {events.length>1 && <div className="cluster">
          <button className="icon-btn" aria-label="Previous challenge" onClick={()=>move(-1)}><Icon name="arrow" className="size-5 rotate-180"/></button>
          <small>{index+1} / {events.length}</small>
          <button className="icon-btn" aria-label="Next challenge" onClick={()=>move(1)}><Icon name="arrow" className="size-5"/></button>
        </div>}
      </div>
      <div aria-live="polite" aria-atomic="true">{event ? <>
        <div className="cluster"><h2>{event.title}</h2><Status status={event.status}/></div>
        <p className="line-clamp-2">{event.description}</p>
        <div className="meta"><span>{timing(event)}</span><span>{entry(event)}</span></div>
        <Link className="text-link" href={"/hackathons/"+event.id}>View challenge <Icon name="arrow" className="size-4"/></Link>
      </> : <><h2>No open events right now</h2><p>Explore previous briefs while you wait for the next challenge.</p>
        <Link className="text-link" href="/hackathons">Browse the directory →</Link></>}</div>
    </div>
  </section>;
}

const guide = [
  {icon:"search",title:"Before registering",items:["Compare start and end times in IST","Check the entry terms and rules","Sign in and confirm your registration"]},
  {icon:"upload",title:"Submission checklist",items:["Project title and description","ZIP up to 50 MB with a README","Optional repository link","Review and check your receipt"]},
  {icon:"trophy",title:"After the deadline",items:["Wait for results to be published","Open your private score and feedback","Check for an eligible award"]},
] as const;

export function Journey({steps}:{steps:Platform["highlights"]}) {
  const [index,setIndex] = useState(0);
  const current = guide[index];
  return <section id="how" className="columns walkthrough">
    <div><h2>How it works</h2>
      {steps.map((step,i)=><button key={i} aria-pressed={i===index} aria-controls="guide-preview" onClick={()=>setIndex(i)}>
        <span>{step.number}</span><strong>{step.title}</strong>
        <Icon name="arrow" className="size-4"/>
      </button>)}
    </div>
    <div className="panel inset" id="guide-preview" aria-live="polite">
      <div className="cluster"><Icon name={current.icon} className="size-5 text-amber-400"/><h3>{current.title}</h3></div>
      <p>{steps[index].desc}</p>
      <ul>{current.items.map(item=><li key={item}><Icon name="layers" className="size-4 shrink-0"/>{item}</li>)}</ul>
    </div>
  </section>;
}

export function PrizeExample(){
  const [count,setCount] = useState(5);
  const [tie,setTie] = useState(false);
  const winners = Math.floor(count*4/5) + Number(tie);
  return <div className="panel inset example">
    <div className="spread"><label htmlFor="sample-size">Example submissions</label><strong>{count}</strong></div>
    <input id="sample-size" type="range" min={2} max={10} value={count} onChange={e=>setCount(Number(e.target.value))}/>
    <label className="cluster"><input type="checkbox" checked={tie} onChange={e=>setTie(e.target.checked)}/>One extra tie at the cutoff</label>
    <div className="places" aria-hidden="true">{Array.from({length:count},(_,i)=>
      <span className={i<winners?"qualifies":""} key={i}>{tie && i===winners-1 ? i : i+1}</span>)}</div>
    <strong aria-live="polite">{winners} of {count} qualify · {winners} shares</strong>
    <p>Numbers show example places. Equal scores share a place. Any extra paise go in score order, then registration ID order. Test prizes have no cash value.</p>
  </div>;
}
