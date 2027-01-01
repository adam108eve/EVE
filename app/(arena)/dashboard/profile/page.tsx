import { getDashboard } from "@/lib/auth";
import { redirect } from "next/navigation";
import { Action } from "@/components/UI";
import { ist } from "@/lib/eventDisplay";
import Link from "next/link";

export default async function Profile(){
  const data=await getDashboard();
  if(!data)redirect("/login?redirect=/dashboard/profile");
  const {profile}=data;
  const projects=profile.registrations.filter(r=>r.submission);
  return <main id="main" tabIndex={-1} className="wrap page">
    <header className="identity">
      <span className="monogram" aria-hidden>{profile.name.trim().slice(0,1).toUpperCase()}</span>
      <div><h1>{profile.name}</h1><p>{profile.role==="ADMIN"?"Platform administrator":"Individual developer"}</p></div>
    </header>
    <div className="split">
      <aside className="panel inset event-summary"><div className="print-art" data-scene="lookout" aria-hidden/><h2>Private profile</h2>
        <dl className="facts"><div><dt>Email</dt><dd>{profile.email}</dd></div>
        {profile.college&&<div><dt>Institution</dt><dd>{profile.college}</dd></div>}
        <div><dt>Events joined</dt><dd>{profile.registrations.length}</dd></div></dl>
        <p>Profile publishing and share links are unavailable. Your submissions stay private.</p>
      </aside>
      <section className="panel inset"><h2>My projects</h2>
        {projects.map(({id,submission,hackathon})=><Link key={id} className="joined" href={"/hackathons/"+hackathon.id}>
          <strong>{submission!.title}</strong><span>{hackathon.title}</span><small>{ist(submission!.submittedAt)}</small>
        </Link>)}
        {!projects.length&&<p>Your confirmed submissions will appear here.</p>}
        <div className="cluster mt-5"><Action href="/dashboard/results">Results &amp; certificates</Action><Action href="/hackathons" secondary>Find a challenge</Action></div>
      </section>
    </div>
  </main>;
}
