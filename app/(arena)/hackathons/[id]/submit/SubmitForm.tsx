"use client";
import { useEffect, useRef, useState } from "react";
import { INLINE_LIMIT, ZIP_LIMIT } from "@/lib/submissionUpload";
import { eventScene } from "@/components/eventScene";
import { ist } from "@/lib/eventDisplay";
import { Action, Breadcrumb, Button, Empty, PageTitle } from "@/components/UI";
import Icon from "@/components/ArenaIcon";
import Link from "next/link";

type Props={id:string; title:string; endAt:string; previous:{title:string;submittedAt:string}|null};

export default function SubmitForm({id,title,endAt,previous}:Props){
  const [form, setForm] = useState({ title: "", description: "", repoUrl: "" });
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [expired,setExpired]=useState(false);
  const [review,setReview]=useState(false);
  const [receipt,setReceipt]=useState("");
  const [remaining,setRemaining]=useState<number|null>(null);
  const heading=useRef<HTMLHeadingElement>(null);
  const busy=useRef(false);
  const path="/hackathons/"+id;
  useEffect(()=>{
    const tick=()=>setRemaining(Math.max(0,Math.ceil((Date.parse(endAt)-Date.now())/60000)));
    tick();
    const timer=setInterval(tick,15000);
    return ()=>clearInterval(timer);
  },[endAt]);
  useEffect(()=>{if(review||receipt)heading.current?.focus()},[review,receipt]);

  function check(e:React.FormEvent){
    e.preventDefault();
    if(form.title.trim().length<3||form.description.trim().length<10){setError("Enter at least 3 characters for the title and 10 for the description.");return}
    if(!file||!file.name.toLowerCase().endsWith(".zip")||!file.size||file.size>ZIP_LIMIT){
      setError("Choose a nonempty ZIP up to 50 MB.");return;
    }
    setError("");setReview(true);
  }

  async function upload(){
    if(!file||busy.current||!review||receipt)return;
    busy.current=true;
    setLoading(true);
    setError("");
    try {
      const fd = new FormData();
      fd.append("title", form.title);
      fd.append("description", form.description);
      fd.append("repoUrl", form.repoUrl);
      const endpoint = "/api/hackathons/" + encodeURIComponent(id) + "/submit";
      if (file.size > INLINE_LIMIT) {
        fd.set("action", "prepare");
        const prepare = await fetch(endpoint, { method: "POST", body: fd });
        const ticket = await prepare.json().catch(() => null);
        if (prepare.status===401){setExpired(true);return;}
        if (!prepare.ok || !ticket?.uploadUrl || !ticket?.uploadId) {
          setError(typeof ticket?.error === "string" ? ticket.error : "Check the project details and retry.");
          return;
        }
        const upload = await fetch(ticket.uploadUrl, {
          method: "PUT", body: file, credentials: "omit", redirect: "error",
          headers: { "Content-Type": "application/zip" },
        });
        if (!upload.ok) { setError("Storage rejected the ZIP. Check the file size and retry."); return; }
        fd.delete("action");
        fd.set("uploadId", ticket.uploadId);
      } else {
        fd.append("file", file);
      }

      const res = await fetch(endpoint, { method: "POST", body: fd });
      if(res.status===401){setExpired(true);return;}
      if (res.status === 413) { setError("Upload too large. Max size is 50 MB."); return; }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (typeof data.error === "string") {
          setError(data.error);
        } else if (data.error && typeof data.error === "object") {
          // Zod field errors, e.g. { description: ["String must contain at least 10 character(s)"] }
          const msgs = Object.entries(data.error as Record<string, string[]>)
            .map(([field, m]) => `${field}: ${m.join(", ")}`);
          setError(msgs.join(" · ") || "Submission failed.");
        } else {
          setError("Submission failed.");
        }
      } else if(res.status===201 && typeof data?.[0]?.id==="string" && typeof data[0].submittedAt==="string" && Number.isFinite(Date.parse(data[0].submittedAt))){
        setReceipt(data[0].submittedAt);
      } else {
        setError("We couldn’t confirm the upload. Check your dashboard before trying again.");
      }
    } catch {
      setError("Connection interrupted. Check your dashboard before sending the project again.");
    } finally {
      busy.current=false;
      setLoading(false);
    }
  }

  if(receipt)return <main id="main" tabIndex={-1} className="wrap page compact">
    <section className="panel inset stack">
      <Icon name="check" className="size-9 success"/>
      <h1 ref={heading} tabIndex={-1}>Submission received</h1>
      <p role="status">{title} · {ist(receipt)}</p>
      <dl className="facts"><div><dt>Project</dt><dd>{form.title}</dd></div><div><dt>Archive</dt><dd>{file?.name}</dd></div></dl>
      <p>Judges will review the latest confirmed version. You can replace it before {ist(endAt)}.</p>
      <div className="cluster"><Action href="/dashboard#submissions">My submissions</Action><Action href={path} secondary>Back to event</Action></div>
    </section>
  </main>;

  return <main id="main" tabIndex={-1} className="wrap page">
    <Breadcrumb href={path}>{title}</Breadcrumb>
    <PageTitle title={previous?"Replace your submission":"Submit your project"} subtitle="Review your project and file before uploading."/>
    {expired?<Empty title="Sign in again"><p>Your session expired. Copy your project details before leaving this page.</p><Action href={"/login?redirect="+encodeURIComponent(path+"/submit")}>Sign in</Action></Empty>:null}
    <div className="split upload-layout">
      <aside className="panel inset event-summary">
        <div className="print-art" data-scene={eventScene(id)} aria-hidden/>
        <h2>{title}</h2><dl className="facts"><div><dt>Submission deadline</dt><dd>{ist(endAt)}</dd></div></dl>
        {remaining!==null&&<strong>{remaining===0?"Scheduled deadline reached":Math.floor(remaining/60)+"h "+remaining%60+"m remaining"}</strong>}
        <p>The server checks the deadline when your upload finishes.</p>
        {previous&&<p>Last confirmed version: {previous.title} · {ist(previous.submittedAt)}. It remains in place until a replacement succeeds.</p>}
        <details className="mt-4"><summary>Submission checklist</summary>
          <ul className="list-disc pl-5 muted text-sm space-y-2">
            <li>Explain your technology stack and any demo link in the description.</li>
            <li>Include documentation and setup steps in your ZIP.</li>
            <li>Remove secrets and personal data before uploading.</li>
          </ul>
        </details>
      </aside>
      <div className="stack">
        <form className="stack" hidden={review} onSubmit={check}>
          <label className="field">Project title
            <input required minLength={3} maxLength={200} value={form.title} onChange={e=>setForm({...form,title:e.target.value})}/></label>
          <label className="field">Description
            <textarea required minLength={10} maxLength={20000} rows={6} placeholder="What did you build and how can judges evaluate it?" value={form.description} onChange={e=>setForm({...form,description:e.target.value})}/></label>
          <label className="field">Repository URL (optional)
            <input type="url" pattern="[Hh][Tt][Tt][Pp][Ss]?://.+" maxLength={2048} placeholder="https://github.com/…" value={form.repoUrl} onChange={e=>setForm({...form,repoUrl:e.target.value})}/></label>
          <label className="field">Project ZIP
            <input className="file-picker" type="file" accept=".zip" required onChange={e=>{setFile(e.target.files?.[0]??null);setError("")}}/>
            <small>ZIP only · Maximum 50 MB</small>
          </label>
          <Button type="submit" disabled={expired}>Review submission</Button>
        </form>
        {review && file && <section className="panel inset">
          <h2 tabIndex={-1} ref={heading}>Review submission</h2>
          <dl className="facts">
            <div><dt>Project</dt><dd>{form.title}</dd></div>
            <div><dt>Description</dt><dd className="whitespace-pre-wrap">{form.description}</dd></div>
            {form.repoUrl&&<div><dt>Repository</dt><dd>{form.repoUrl}</dd></div>}
            <div><dt>Private ZIP</dt><dd>{file.name} · {(file.size/1048576).toFixed(2)} MB</dd></div>
          </dl>
          <div className="cluster">
            <Button type="button" onClick={upload} busy={loading} disabled={expired}>{loading?"Uploading…":previous?"Confirm replacement":"Confirm submission"}</Button>
            <Button type="button" className="secondary" onClick={()=>{setReview(false);setError("")}} disabled={loading}>Edit details</Button>
          </div>
          {loading&&<progress aria-label="Uploading project" className="mt-4 w-full"/>}
        </section>}
        {error&&<p role="alert" className="text-red-400">{error} <Link href="/dashboard#submissions" className="underline">Check submissions</Link></p>}
      </div>
    </div>
  </main>;
}
