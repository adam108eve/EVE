import { Action, PageTitle, Status } from "@/components/UI";
import { ist, timing, priority } from "@/lib/eventDisplay";
import { publicEvents } from "@/lib/publicEvents";
import Icon from "@/components/ArenaIcon";
import { loadPlatform } from "@/lib/platformStore";
import { dashboardAwards } from "@/lib/awards";
import { rupees } from "@/lib/platform";
import { eventStatus } from "@/lib/hackathonTiming";
import { getDashboard } from "@/lib/auth";
import ActivityGrid from "./ActivityGrid";
import { activityColor } from "./activityColor";
import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";



function formatDate(value: string) {
  return new Date(value).toLocaleDateString("en", { month: "short", day: "numeric", year: "numeric", timeZone:"Asia/Kolkata" });
}


export default async function DashboardPage() {
  const dashboard = await getDashboard();
  if (!dashboard) redirect("/login");
  const { profile } = dashboard;
  const registrations = (profile.registrations ?? []).map((registration) => ({
    ...registration, hackathon: { ...registration.hackathon, status: eventStatus(registration.hackathon) },
  }));
  const published = registrations.filter(r => r.hackathon.resultsPublished);
  const activeRegistration = registrations.filter(r=>r.hackathon.status==="LIVE")
    .sort((a,b)=>Number(!!a.submission)-Number(!!b.submission)||Date.parse(a.hackathon.endAt)-Date.parse(b.hackathon.endAt))[0];
  const next = activeRegistration ?? registrations.filter(r=>r.hackathon.status==="UPCOMING")
    .sort((a,b)=>Date.parse(a.hackathon.startAt)-Date.parse(b.hackathon.startAt))[0];
  const submissions = registrations.flatMap((registration) => registration.submission ? [{ registration, submission: registration.submission }] : []);
  const [settings, calculate] = published.length ? await Promise.all([loadPlatform(),dashboardAwards(published)]) : [null,null];
  const awards = settings && calculate ? calculate(settings.site) : [];
  const verified = new Set(awards.filter(item=>item.award).map(item=>item.id));
  const reviews = submissions.flatMap(({registration:r, submission:s})=>
    verified.has(r.id) && s.score != null
      ? [{id:r.id, event:r.hackathon, score:s.score, feedback:s.adminFeedback}]
      : []
  ).sort((a,b)=>Date.parse(b.event.endAt)-Date.parse(a.event.endAt));
  const reviewedCount = reviews.length;
  const latest = reviews[0];
  const profileFields = [profile.name,profile.email,profile.college].filter(value=>value?.trim()).length;
  const timeline = registrations.flatMap(({hackathon:h,submission})=>{
    if(h.status==="ENDED")return [];
    const deadline={event:h, time:h.endAt, label:submission?"Replacements close":"Submit by"};
    return h.status==="UPCOMING" ? [{event:h,time:h.startAt,label:"Starts"},deadline] : [deadline];
  }).sort((a,b)=>Date.parse(a.time)-Date.parse(b.time));

  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const firstDay = new Date(today);
  firstDay.setUTCDate(firstDay.getUTCDate() - 364);
  const dateKey = (date: Date) => date.toISOString().slice(0, 10);
  const activityCounts = new Map<string, number>();
  const addActivity = (value: string) => {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return;
    const key = dateKey(date);
    activityCounts.set(key, (activityCounts.get(key) ?? 0) + 1);
  };
  for (const registration of registrations) {
    addActivity(registration.createdAt);
    for (const prior of registration.history ?? []) addActivity(prior.submittedAt);
    if (registration.submission) addActivity(registration.submission.submittedAt);
  }
  let currentStreak = 0;
  let longestStreak = 0;
  for (let date = new Date(firstDay); date <= today; date.setUTCDate(date.getUTCDate() + 1)) {
    if ((activityCounts.get(dateKey(date)) ?? 0) > 0) {
      currentStreak += 1;
      longestStreak = Math.max(longestStreak, currentStreak);
    } else {
      currentStreak = 0;
    }
  }
  const yearAgoKey = dateKey(firstDay);
  const contributionCountInYear = [...activityCounts.entries()].reduce((total, [key, count]) => total + (key >= yearAgoKey && key <= dateKey(today) ? count : 0), 0);
  const activity = registrations.flatMap((registration) => {
    const items: Array<{ label: string; date: string; kind: "joined" | "submitted" }> = [{ label: `Joined ${registration.hackathon.title}`, date: registration.createdAt, kind: "joined" }];
    if (registration.submission) items.push({ label: `Submitted ${registration.submission.title}`, date: registration.submission.submittedAt, kind: "submitted" });
    for (const prior of registration.history ?? []) {
      items.push({ label: "Submitted to " + registration.hackathon.title, date: prior.submittedAt, kind: "submitted" });
    }
    return items;
  }).sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()).slice(0, 4);

  return (
    <main id="main" tabIndex={-1} className="wrap page">
      <PageTitle title={(registrations.length?"Welcome back, ":"Welcome, ")+profile.name.trim().split(" ")[0]} subtitle={!registrations.length?"Choose your first solo challenge. Your work and feedback stay private.":registrations.length+" joined · "+submissions.length+" submitted · "+reviewedCount+(reviewedCount===1?" published review":" published reviews")}>
        <nav className="cluster" aria-label="Quick actions">
          <Link href="/hackathons" className="text-link">Find events</Link>
          <Action href="/dashboard/results" secondary>Results</Action>
          <Action href="/dashboard/profile" secondary>My profile</Action>
        </nav>
      </PageTitle>
      {next?<section className="ridge focus-event"><div>
        <div className="cluster"><h2>{next.hackathon.title}</h2><Status status={next.hackathon.status}/></div>
        <p>{timing(next.hackathon)}{next.submission&&<span className="block success">Submission received</span>}</p>
        <ol className="milestones" aria-label="Competition progress">
          <li aria-current={next.hackathon.status==="UPCOMING"?"step":undefined} data-done="true">Joined</li>
          <li aria-current={next.hackathon.status==="LIVE"&&!next.submission?"step":undefined} data-done={next.hackathon.status==="LIVE"}>Build</li>
          <li aria-current={next.submission?"step":undefined} data-done={!!next.submission}>{next.submission?"Submitted":"Submit"}</li>
          <li>Review</li>
        </ol>
        <Action href={"/hackathons/"+next.hackathon.id+(next.hackathon.status==="LIVE"?"/submit":"")}>
          {next.hackathon.status==="UPCOMING"?"Read the brief":next.submission?"Replace submission":"Submit project"}
        </Action>
      </div></section>:<section id={registrations.length?undefined:"hackathons"} className="ridge focus-event"><div><h2>{registrations.length?"Find your next hackathon":"Start with a brief"}</h2>
        <p>Compare deadlines and entry terms, then register. Your submission checklist will be available when the event opens.</p>
        <Action href="/hackathons">Explore hackathons</Action></div></section>}
      <div className="split dashboard">
        <aside className="stack">
          {timeline.length>0&&<section className="panel inset deadlines">
            <h2>Coming up</h2>
            <ol className="rail">{timeline.slice(0,4).map(({event,time,label})=>
              <li key={event.id+label}><Link href={"/hackathons/"+event.id}>
                <strong>{event.title}</strong><small className="block muted">{label} · {ist(time)}</small>
              </Link></li>)}</ol>
          </section>}
          {registrations.length>0&&<section id="hackathons" className="panel inset">
            <h2>My hackathons</h2>
            {registrations.map(({id,hackathon:h,submission})=><Link className="joined" href={"/hackathons/"+h.id} key={id}>
              <strong>{h.title}</strong><Status status={h.status}/><small>{timing(h)}</small>
              <small>{submission?"Submission received":h.status==="ENDED"?"No submission":"Registered"}</small></Link>)}
          </section>}
          <Suspense fallback={<p role="status">Finding events…</p>}>
            <Suggestions joined={registrations.map(r=>r.hackathon.id)} busyUntil={next?.hackathon.endAt}/>
          </Suspense>
          <section className="panel inset">
            <div className="spread"><h2>Private profile</h2><small>{profileFields}/3</small></div>
            <progress className="w-full" max={3} value={profileFields} aria-label="Profile fields supplied"/>
            <p>Name, email and optional institution. Your profile is visible only to you and authorized staff.</p>
            <Link className="text-link" href="/dashboard/profile">View profile →</Link>
          </section>
          <Action href="/dashboard/results" secondary>Results &amp; test payments</Action>
        </aside>
        <div className="min-w-0">
          {!registrations.length&&<section id="submissions" className="panel inset">
            <h2>Your first submission</h2>
            <ol className="rail">
              <li><strong>Join an event</strong><p>Read the rules and note the closing time in IST.</p></li>
              <li><strong>Package your project</strong><p>Prepare a ZIP up to 50 MB with a README. A repository link is optional.</p></li>
              <li><strong>Check your receipt</strong><p>Review your files before sending. Look for the confirmed time here.</p></li>
            </ol>
            <Link className="text-link" href="/#evaluation">How judging works →</Link>
          </section>}
          {latest&&<section className="panel inset scores">
            <div className="spread"><h2>Performance history</h2><strong>Best · {Math.max(...reviews.map(r=>r.score))}/100</strong></div>
            <p>Published scores by event closing date, newest first</p>
            {reviews.slice(0,6).map(review=><div className="score-row" key={review.id}>
              <Link href={"/hackathons/"+review.event.id+"/leaderboard"}>{review.event.title}</Link>
              <progress max={100} value={review.score} aria-label={review.event.title+" score"}/>
              <strong>{review.score}/100</strong>
            </div>)}
            <h3>Latest review · {latest.event.title}</h3>
            <p className="whitespace-pre-wrap">{latest.feedback||"The judge published a score without written feedback."}</p>
            <Link className="text-link" href="/dashboard/results">All results →</Link>
          </section>}
          {settings&&verified.size>0&&<Rewards awards={awards.filter(a=>a.award)} site={settings.site}/>}
          {registrations.length>0&&<>
          <section aria-labelledby="activity-calendar-heading" className="overflow-hidden rounded-2xl border border-gray-800 bg-gray-900">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-800 px-5 py-4 sm:px-6">
              <h2 id="activity-calendar-heading" className="text-sm font-semibold text-white">Activity</h2>
              <span className="text-xs text-gray-400">{contributionCountInYear} contributions in the last year</span>
            </div>
            <div tabIndex={0} className="overflow-x-auto px-4 py-4 sm:px-6" role="img" aria-label={`Activity calendar: ${contributionCountInYear} contributions in the last year. Longest streak: ${longestStreak} days.`}>
              <ActivityGrid end={dateKey(today)} counts={Object.fromEntries(activityCounts)} />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 pb-4 text-xs text-gray-400 sm:px-6">
              <p>Longest streak <span className="font-medium text-gray-200">{longestStreak} days</span></p>
              <div className="flex items-center gap-1.5" aria-label="Activity intensity scale">
                <span className="mr-1 text-gray-500">Less</span>
                {[0, 1, 2, 3, 5].map((count) => <span key={count} aria-hidden="true" className={`h-3 w-3 rounded-[3px] ${activityColor(count)}`} />)}
                <span className="ml-1 text-gray-500">More</span>
              </div>
            </div>
            <p className="sr-only">Contributions count completed hackathon registrations and submitted projects.</p>
          </section>

          <section aria-labelledby="activity-heading" className="overflow-hidden rounded-2xl border border-gray-800 bg-gray-900">
            <div className="flex items-center justify-between border-b border-gray-800 px-5 py-4 sm:px-6">
              <h2 id="activity-heading" className="text-sm font-semibold text-white">Recent activity</h2>
              <span className="text-xs text-gray-500">Latest activity</span>
            </div>
            {activity.length ? <ol className="divide-y divide-gray-800/80">
              {activity.map((item, index) => <li key={`${item.kind}-${item.date}-${index}`} className="flex items-center gap-3 px-5 py-3.5 sm:px-6">
                <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full ${item.kind === "submitted" ? "bg-amber-400/10 text-amber-300" : "bg-gray-800 text-gray-400"}`}><Icon name={item.kind === "submitted" ? "upload" : "layers"} className="h-4 w-4" /></span>
                <span className="min-w-0 flex-1 truncate text-sm text-gray-200">{item.label}</span>
                <time dateTime={item.date} className="shrink-0 text-xs text-gray-500">{formatDate(item.date)}</time>
              </li>)}</ol> : <div className="px-5 py-8 text-center sm:px-6">
              <span className="mx-auto grid h-10 w-10 place-items-center rounded-full bg-gray-800 text-amber-300"><Icon name="spark" className="h-5 w-5" /></span>
              <p className="mt-3 text-sm font-medium text-gray-200">Your next milestone starts with a challenge.</p>
              <p className="mt-1 text-xs text-gray-500">Join a hackathon and your progress will show up here.</p>
              <Link href="/hackathons" className="mt-4 inline-flex items-center gap-2 text-sm font-medium text-amber-400 hover:text-amber-300">Explore hackathons <Icon name="arrow" className="h-4 w-4" /></Link>
            </div>}
          </section>

          <section id="submissions" aria-labelledby="submissions-heading" className="overflow-hidden rounded-2xl border border-gray-800 bg-gray-900 scroll-mt-5">
            <div className="flex items-center justify-between border-b border-gray-800 px-5 py-4 sm:px-6">
              <h2 id="submissions-heading" className="text-lg font-semibold text-white">Your submissions</h2>
              <span className="text-xs text-gray-500">{submissions.length} total</span>
            </div>
            {submissions.length ? <div className="divide-y divide-gray-800/80">
              {submissions.map(({ registration, submission }) => <article key={submission.id} className="flex flex-wrap items-center gap-3 px-5 py-4 sm:px-6">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-amber-400/10 text-amber-300"><Icon name="upload" className="h-[18px] w-[18px]" /></span>
                <div className="submission-name min-w-0 flex-1"><h3 className="text-sm font-medium text-gray-100">{submission.title}</h3><p className="mt-0.5 text-xs text-gray-500">{registration.hackathon.title} · Submitted {ist(submission.submittedAt)}</p></div>
                {verified.has(registration.id) && submission.score !== null ? <span className="rounded-full border border-emerald-400/20 bg-emerald-400/10 px-2.5 py-1 text-xs text-emerald-300">Reviewed · {submission.score}/100</span> : <span className="rounded-full border border-gray-700 px-2.5 py-1 text-xs text-gray-400">{registration.hackathon.status==="LIVE"?"Received":registration.hackathon.resultsPublished?"No published score":"Awaiting publication"}</span>}
                {verified.has(registration.id) && registration.id!==latest?.id && submission.adminFeedback &&
                  <p className="w-full whitespace-pre-wrap break-words text-sm text-gray-300">Judge feedback · {submission.adminFeedback}</p>}
                {!!registration.history?.length&&<details className="w-full text-sm"><summary>Previous versions</summary>
                  <ul>{registration.history.map((item,index)=><li key={index}>{ist(item.submittedAt)}</li>)}</ul></details>}
                <Link href={`/hackathons/${registration.hackathon.id}`} className="text-sm text-amber-400 hover:text-amber-300">Details</Link>
              </article>)}</div> : <div className="px-5 py-8 text-center sm:px-6">
                <p className="text-sm text-gray-400">No submissions yet. Your next idea could be the first.</p>
                <Link href={activeRegistration ? `/hackathons/${activeRegistration.hackathon.id}/submit` : "/hackathons"} className="mt-3 inline-flex items-center gap-2 text-sm font-medium text-amber-400 hover:text-amber-300">{activeRegistration ? "Start a submission" : "Browse hackathons"}<Icon name="arrow" className="h-4 w-4" /></Link>
              </div>}
          </section>
          </>}
        </div>


      </div>
    </main>
  );
}

function Rewards({awards,site}: {
  awards: ReturnType<Awaited<ReturnType<typeof dashboardAwards>>>;
  site: Awaited<ReturnType<typeof loadPlatform>>["site"];
}) {
  return <section className="mb-5 rounded-2xl border border-amber-400/25 bg-amber-400/5 p-5">
    <div className="spread"><h2 className="font-semibold text-amber-300">Achievements &amp; rewards</h2>
      <strong>{rupees(awards.reduce((sum,item)=>sum+Math.round((item.award?.amount??0)*100),0)/100)} in test prizes</strong>
    </div><p className="text-sm muted mt-2">Test prizes have no cash value and cannot be withdrawn.</p>
    {awards.map(({ id, event, award }) => <div key={id} className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-amber-400/15 pt-3 text-sm">
      <div><Link className="text-white hover:text-amber-300" href={"/hackathons/" + event.id + "/leaderboard"}>{event.title} →</Link>
        {award && <p className="mt-1 text-gray-300">{award.earned ? site.badge : "Reviewed"}
          {award.amount > 0 && " · Test prize " + rupees(award.amount)}{award.reward && " · " + award.reward}</p>}
      </div>
      {award?.earned && site.certificates && <Link className="rounded-lg bg-amber-400 px-4 py-2 text-black" href={"/dashboard/certificates/" + id}>View certificate</Link>}
    </div>)}
  </section>;
}

async function Suggestions({joined,busyUntil}:{joined:string[];busyUntil?:string}){
  const events=await publicEvents().catch(()=>null);
  if(!events)return <Link href="/hackathons" className="text-link">Retry event discovery →</Link>;
  const after = (e:typeof events[number])=>busyUntil && Date.parse(e.startAt)>=Date.parse(busyUntil);
  const picks=events.filter(e=>e.status!=="ENDED"&&!joined.includes(e.id))
    .sort((a,b)=>Number(!!after(b))-Number(!!after(a))||priority(a,b)).slice(0,2);
  if(!picks.length)return null;
  return <section className="panel inset picks"><h2>For your schedule</h2>
    <p>{after(picks[0])?"Prioritizing events that start after your featured challenge ends.":"Unjoined events, with live deadlines first."}</p>
    {picks.map(e=><Link className="joined" key={e.id} href={"/hackathons/"+e.id}><strong>{e.title}</strong><small>{timing(e)}</small></Link>)}
  </section>;
}
