import { EventBrief } from "@/components/EventUI";
import { Action, Breadcrumb } from "@/components/UI";
import { entry, ist } from "@/lib/eventDisplay";
import { publicEvent } from "@/lib/publicEvents";
import { getSession } from "@/lib/auth";
import { dbOne, dbSelect } from "@/lib/supabase-db";
import type { AnnouncementRow, RegistrationRow } from "@/lib/db-types";
import Link from "next/link";
import { notFound } from "next/navigation";
import RegisterButton from "./RegisterButton";
import { checkoutMode } from "@/lib/razorpay";

type Props = { params: Promise<{ id: string }> };

export default async function HackathonDetailPage({ params }: Props) {
  const { id } = await params;
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) notFound();
  const [session, hackathonBase, announcementRows] = await Promise.all([
    getSession(),
    publicEvent(id),
    dbSelect<AnnouncementRow>("announcements", { select: "*", hackathonId: `eq.${id}`, order: "createdAt.desc" }),
  ]);
  const hackathon = hackathonBase ? { ...hackathonBase, announcements: announcementRows } : null;

  if (!hackathon) notFound();

  // Check if user is registered
  let registration = null;
  if (session) {
    registration = await dbOne<RegistrationRow>("registrations", { userId: session.sub, hackathonId: id }, "id,submission:submissions(id)");
  }



  const path="/hackathons/"+id;
  return <main id="main" tabIndex={-1} className="wrap page">
    <Breadcrumb href={"/hackathons?event="+id}>All hackathons</Breadcrumb>
    <div className="split event-detail">
      <aside className="panel inset">
        <h1>{hackathon.title}</h1>
        <dl className="facts">
          <div><dt>Starts</dt><dd>{ist(hackathon.startAt)}</dd></div>
          <div><dt>Submission deadline</dt><dd>{ist(hackathon.endAt)}</dd></div>
          <div><dt>Format</dt><dd>Individual · {entry(hackathon)}</dd></div>
        </dl>
        {registration?<div className="stack">
          <strong className="success">{registration.submission?"Submission received":"Registered"}</strong>
          {hackathon.status==="LIVE"&&<Action href={path+"/submit"}>{registration.submission?"Replace submission":"Submit project"}</Action>}
          {hackathon.resultsPublished&&<Action href={path+"/leaderboard"}>My result</Action>}
          {hackathon.status==="UPCOMING"&&<p>Submit your project once the event opens.</p>}
          <Link className="text-link" href="/dashboard#hackathons">My hackathons</Link>
        </div>:session?.role==="ADMIN"?<Action href={"/admin"+path}>Manage event</Action>:
          hackathon.status==="ENDED"?<p>Registration closed</p>:session?
          <RegisterButton hackathonId={id} status={hackathon.status} registrationFeePaise={hackathon.registrationFeePaise} paymentMode={checkoutMode()}/>:
          <Action href={"/login?redirect="+encodeURIComponent(path)}>Sign in to register</Action>}
      </aside>
      <div className="stack">
        {hackathon.announcements.length>0&&<section className="panel inset stack"><h2>Announcements</h2>
          {hackathon.announcements.map(a=><article key={a.id}><h3>{a.title}</h3><small>{ist(a.createdAt)}</small><p className="whitespace-pre-wrap">{a.body}</p></article>)}
        </section>}
        <EventBrief event={hackathon}/>
      </div>
    </div>
  </main>;
}
