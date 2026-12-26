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


type DashboardRegistration = NonNullable<Awaited<ReturnType<typeof getDashboard>>>["profile"]["registrations"][number];

function formatDate(value: string) {
  return new Date(value).toLocaleDateString("en", { month: "short", day: "numeric", year: "numeric" });
}

function statusStyle(status: ReturnType<typeof eventStatus>) {
  if (status === "LIVE") return "border-emerald-400/20 bg-emerald-400/10 text-emerald-300";
  if (status === "UPCOMING") return "border-sky-300/20 bg-sky-300/10 text-sky-200";
  return "border-gray-700 bg-gray-800/70 text-gray-400";
}

export default async function DashboardPage() {
  const dashboard = await getDashboard();
  if (!dashboard) redirect("/login");
  const { session, profile } = dashboard;
  const registrations = (profile.registrations ?? []).map((registration) => ({
    ...registration, hackathon: { ...registration.hackathon, status: eventStatus(registration.hackathon) },
  }));
  const published = registrations.filter(r => r.hackathon.resultsPublished);
  const activeRegistration = registrations.find(({ hackathon }) => hackathon.status === "LIVE");
  const submissions = registrations.flatMap((registration) => registration.submission ? [{ registration, submission: registration.submission }] : []);
  const reviewedCount = submissions.filter(({ submission }) => submission.score !== null).length;
  const initials = profile.name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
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
    <main className="mx-auto w-full max-w-[1440px] px-5 py-7 sm:px-8 sm:py-9">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-white sm:text-[28px]">Welcome back, {profile.name.split(" ")[0]}</h1>
          <p className="mt-1 text-sm text-gray-400">Pick up where your next big idea begins.</p>
        </div>
        <p className="flex items-center gap-2 text-xs text-gray-500"><Icon name="calendar" className="h-4 w-4" /> Your builder dashboard</p>
      </div>

      {published.length > 0 && <Suspense fallback={<p className="mb-5 text-gray-400">Loading rewards…</p>}>
        <Rewards published={published} />
      </Suspense>}
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 space-y-5">
          <section aria-label="Your profile and progress" className="overflow-hidden rounded-2xl border border-gray-800 bg-gray-900">
            <div className="flex flex-wrap items-center gap-4 px-5 py-5 sm:px-6">
              <span className="grid h-14 w-14 place-items-center rounded-full border border-amber-400/25 bg-amber-400/10 text-lg font-semibold text-amber-200">{initials}</span>
              <div className="min-w-0 flex-1">
                <h2 className="truncate text-lg font-semibold text-white">{profile.name}</h2>
                <p className="mt-0.5 truncate text-sm text-gray-400">{profile.college || profile.email}</p>
              </div>
              <span className="rounded-full border border-amber-400/20 bg-amber-400/10 px-3 py-1.5 text-xs font-medium text-amber-200">{session.role === "ADMIN" ? "Platform admin" : "Participant"}</span>
            </div>
            <div className="grid grid-cols-3 divide-x divide-gray-800 border-t border-gray-800">
              <div className="px-5 py-4 sm:px-6"><p className="text-xs text-gray-500">Quests joined</p><p className="mt-1 text-xl font-semibold text-gray-100">{registrations.length}</p></div>
              <div className="px-5 py-4 sm:px-6"><p className="text-xs text-gray-500">Submissions</p><p className="mt-1 text-xl font-semibold text-gray-100">{submissions.length}</p></div>
              <div className="px-5 py-4 sm:px-6"><p className="text-xs text-gray-500">Reviews</p><p className="mt-1 text-xl font-semibold text-gray-100">{reviewedCount}</p></div>
            </div>
          </section>

          <section aria-labelledby="activity-calendar-heading" className="overflow-hidden rounded-2xl border border-gray-800 bg-gray-900">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-800 px-5 py-4 sm:px-6">
              <h2 id="activity-calendar-heading" className="text-sm font-semibold text-white">Activity</h2>
              <span className="text-xs text-gray-400">{contributionCountInYear} contributions in the last year</span>
            </div>
            <div className="overflow-x-auto px-4 py-4 sm:px-6" role="img" aria-label={`Activity calendar: ${contributionCountInYear} contributions in the last year. Longest streak: ${longestStreak} days.`}>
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
              <h2 id="activity-heading" className="text-sm font-semibold text-white">Your journey</h2>
              <span className="text-xs text-gray-500">Real milestones from your work</span>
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
              <h2 id="submissions-heading" className="text-sm font-semibold text-white">Your submissions</h2>
              <span className="text-xs text-gray-500">{submissions.length} total</span>
            </div>
            {submissions.length ? <div className="divide-y divide-gray-800/80">
              {submissions.map(({ registration, submission }) => <article key={submission.id} className="flex flex-wrap items-center gap-3 px-5 py-4 sm:px-6">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-amber-400/10 text-amber-300"><Icon name="upload" className="h-[18px] w-[18px]" /></span>
                <div className="min-w-0 flex-1"><h3 className="truncate text-sm font-medium text-gray-100">{submission.title}</h3><p className="mt-0.5 truncate text-xs text-gray-500">{registration.hackathon.title} · Submitted {formatDate(submission.submittedAt)}</p></div>
                {submission.score !== null ? <span className="rounded-full border border-emerald-400/20 bg-emerald-400/10 px-2.5 py-1 text-xs text-emerald-300">Reviewed · {submission.score}/100</span> : <span className="rounded-full border border-gray-700 px-2.5 py-1 text-xs text-gray-400">In review</span>}
                <Link href={`/hackathons/${registration.hackathon.id}`} className="text-sm text-amber-400 hover:text-amber-300">Details</Link>
              </article>)}</div> : <div className="px-5 py-8 text-center sm:px-6">
                <p className="text-sm text-gray-400">No submissions yet. Your next idea could be the first.</p>
                <Link href={activeRegistration ? `/hackathons/${activeRegistration.hackathon.id}/submit` : "/hackathons"} className="mt-3 inline-flex items-center gap-2 text-sm font-medium text-amber-400 hover:text-amber-300">{activeRegistration ? "Start a submission" : "Browse hackathons"}<Icon name="arrow" className="h-4 w-4" /></Link>
              </div>}
          </section>
        </div>

        <aside id="hackathons" aria-labelledby="quests-heading" className="scroll-mt-5">
          <section className="overflow-hidden rounded-2xl border border-gray-800 bg-gray-900 xl:sticky xl:top-5">
            <div className="flex items-center justify-between border-b border-gray-800 px-5 py-4">
              <h2 id="quests-heading" className="text-sm font-semibold text-white">Your quests</h2>
              <span className="text-xs text-gray-500">{registrations.length}</span>
            </div>
            {registrations.length ? <div className="divide-y divide-gray-800/80">
              {registrations.slice(0, 5).map(({ id, hackathon, submission }) => <article key={id} className="px-5 py-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0"><Link href={`/hackathons/${hackathon.id}`} className="line-clamp-2 text-sm font-medium text-gray-100 hover:text-amber-300">{hackathon.title}</Link><p className="mt-1 text-xs text-gray-500">{hackathon.status === "LIVE" ? "Challenge in progress" : hackathon.status === "UPCOMING" ? `Starts ${formatDate(hackathon.startAt)}` : "Challenge ended"}</p></div>
                  <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium ${statusStyle(hackathon.status)}`}>{hackathon.status === "LIVE" ? "Live" : hackathon.status === "UPCOMING" ? "Upcoming" : "Ended"}</span>
                </div>
                <div className="mt-3">{submission ? <Link href={`/hackathons/${hackathon.id}`} className="inline-flex items-center gap-1.5 text-xs text-emerald-300"><Icon name="check" className="h-3.5 w-3.5" /> Submission received</Link> : hackathon.status === "LIVE" ? <Link href={`/hackathons/${hackathon.id}/submit`} className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-400 hover:text-amber-300">Continue quest <Icon name="arrow" className="h-3.5 w-3.5" /></Link> : <span className="text-xs text-gray-500">No submission</span>}</div>
              </article>)}</div> : <div className="px-5 py-8 text-center">
              <span className="mx-auto grid h-10 w-10 place-items-center rounded-full bg-gray-800 text-amber-300"><Icon name="layers" className="h-5 w-5" /></span>
              <p className="mt-3 text-sm font-medium text-gray-200">Your quests begin here</p>
              <p className="mt-1 text-xs leading-5 text-gray-500">Join a challenge, build with others, and share what you make.</p>
              <Link href="/hackathons" className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-amber-500 px-3 py-2 text-sm font-semibold text-stone-950 transition-colors hover:bg-amber-400">Browse hackathons <Icon name="arrow" className="h-4 w-4" /></Link>
            </div>}
            {registrations.length > 5 && <Link href="/hackathons" className="block border-t border-gray-800 px-5 py-3 text-center text-xs text-amber-400 hover:text-amber-300">View all {registrations.length} quests</Link>}
          </section>
          <section className="mt-4 rounded-2xl border border-amber-400/15 bg-amber-400/[0.04] p-5">
            <p className="flex items-center gap-2 text-sm font-medium text-amber-200"><Icon name="clock" className="h-4 w-4" /> Make your next move</p>
            <p className="mt-2 text-xs leading-5 text-gray-400">Small experiments become big ideas. Find a challenge that sparks one.</p>
            <Link href="/hackathons" className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-amber-400 hover:text-amber-300">Explore challenges <Icon name="arrow" className="h-3.5 w-3.5" /></Link>
          </section>
        </aside>
      </div>
    </main>
  );
}

async function Rewards({ published }: { published: DashboardRegistration[] }) {
  const [{ site }, calculate] = await Promise.all([loadPlatform(), dashboardAwards(published)]);
  const awards = calculate(site);
  return <section className="mb-5 rounded-2xl border border-amber-400/25 bg-amber-400/5 p-5">
    <h2 className="font-semibold text-amber-300">Achievements &amp; rewards</h2>
    {awards.map(({ id, event, award }) => <div key={id} className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-amber-400/15 pt-3 text-sm">
      <div><Link className="text-white hover:text-amber-300" href={"/hackathons/" + event.id + "/leaderboard"}>{event.title} →</Link>
        {award && <p className="mt-1 text-gray-300">Rank #{award.rank}
          {award.earned && " · " + site.badge + " · Outscored " + award.percent + "% of peers"}
          {award.amount > 0 && " · Prize " + rupees(award.amount)}{award.reward && " · " + award.reward}</p>}
      </div>
      {award?.earned && site.certificates && <Link className="rounded-lg bg-amber-400 px-4 py-2 text-black" href={"/dashboard/certificates/" + id}>View certificate</Link>}
    </div>)}
  </section>;
}
