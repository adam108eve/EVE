"use client";
import { useState } from "react";
import { Button } from "@/components/UI";

export default function Brief(){
  const [ready,setReady]=useState(false);
  function download(e:React.FormEvent<HTMLFormElement>){
    e.preventDefault();
    const values=new FormData(e.currentTarget);
    const text=Array.from(values,([key,value])=>key+"\n"+value).join("\n\n");
    const link=document.createElement("a");
    link.href=URL.createObjectURL(new Blob([text],{type:"text/plain;charset=utf-8"}));
    link.download="project-brief.txt";
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),1000);
    setReady(true);
  }
  return <form className="panel inset stack" onSubmit={download} onChange={()=>setReady(false)}>
    <div><h2>Project brief</h2><p>This draft stays in your browser until you leave. Use non-confidential examples.</p></div>
    <label className="field">Business goal<select name="Goal">
      {["Commission custom software","Sponsor a hackathon","Publish a challenge","Request a demo","Evaluate enterprise licensing","Find developer talent"].map(goal=><option key={goal}>{goal}</option>)}
    </select></label>
    <label className="field">Project name<input required name="Project" maxLength={150}/></label>
    <label className="field">Problem and audience<textarea name="Problem" rows={4} required maxLength={4000}/></label>
    <label className="field">Acceptance criteria<textarea name="Acceptance criteria" rows={3} required maxLength={4000}/></label>
    <fieldset className="stack"><legend className="mb-2">Delivery preference</legend>
      <div className="cluster">{["Hosted","Self-hosted","Undecided"].map(item=><label key={item}><input type="radio" name="Delivery" defaultChecked={item==="Undecided"} value={item}/> {item}</label>)}</div>
      <label><input type="checkbox" name="Documentation required" value="Yes"/> Include deployment documentation</label>
    </fieldset>
    <label className="field">Licensing and support needs (optional)<textarea name="Terms to discuss" maxLength={2000}/></label>
    <Button type="submit">Download brief (.txt)</Button>
    {ready&&<p role="status">Download requested. No request was sent to sales.</p>}
  </form>;
}
