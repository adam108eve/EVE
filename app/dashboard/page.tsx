import Notifications from "@/components/Notifications";
import { loadPlatform, publicPlatform } from "@/lib/platformStore";
import { dashboardAwards } from "@/lib/awards";
import { rupees } from "@/lib/platform";
import { eventStatus } from "@/lib/hackathonTiming";
import { getSession } from "@/lib/auth";
import { dbSelect } from "@/lib/supabase-db";
import type { HackathonRow, RegistrationRow, SubmissionRow, UserRow } from "@/lib/db-types";
import { Fragment, Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import LogoutButton from "./LogoutButton";

type DashboardRegistration = Omit<RegistrationRow, "hackathon" | "submission"> & {
  hackathon: HackathonRow;
  submission: SubmissionRow | null;
  history?: { submittedAt: string }[];
};

type DashboardUser = Omit<UserRow, "registrations"> & { registrations: DashboardRegistration[] };

function Icon({ name, className = "" }: { name: "home" | "layers" | "trophy" | "upload" | "arrow" | "spark" | "calendar" | "check" | "clock"; className?: string }) {
  const paths: Record<typeof name, React.ReactNode> = {
    home: <><path d="m3 10 9-7 9 7" /><path d="M5 9v11h14V9M9 20v-6h6v6" /></>,
    layers: <><path d="m12 3 9 5-9 5-9-5 9-5Z" /><path d="m3 12 9 5 9-5M3 16l9 5 9-5" /></>,
    trophy: <><path d="M8 21h8m-4-4v4M7 4h10v5a5 5 0 0 1-10 0V4Z" /><path d="M7 6H4v2a4 4 0 0 0 4 4m9-6h3v2a4 4 0 0 1-4 4" /></>,
    upload: <><path d="M12 16V4m-5 5 5-5 5 5" /><path d="M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4" /></>,
    arrow: <><path d="M5 12h14m-6-6 6 6-6 6" /></>,
    spark: <><path d="m12 3 1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2L12 3Z" /><path d="m19 14 1 2.5 2.5 1-2.5 1-1 2.5-1-2.5-2.5-1 2.5-1 1-2.5Z" /></>,
    calendar: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 10h18" /></>,
    check: <><path d="m5 12 4 4L19 6" /></>,
    clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  };
  return <svg aria-hidden="true" className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}

function formatDate(value: string) {
  return new Date(value).toLocaleDateString("en", { month: "short", day: "numeric", year: "numeric" });
}

function activityColor(count: number | null) {
  if (count === null) return "bg-transparent";
  if (count === 0) return "bg-gray-800";
  if (count === 1) return "bg-amber-950";
  if (count === 2) return "bg-amber-800";
  if (count <= 4) return "bg-amber-600";
  return "bg-amber-400";
}

function statusStyle(status: HackathonRow["status"]) {
  if (status === "LIVE") return "border-emerald-400/20 bg-emerald-400/10 text-emerald-300";
  if (status === "UPCOMING") return "border-sky-300/20 bg-sky-300/10 text-sky-200";
  return "border-gray-700 bg-gray-800/70 text-gray-400";
}

export default async function DashboardPage() {
  const [session, { site }] = await Promise.all([getSession(), publicPlatform()]);
  if (!session) redirect("/login");

  const loadProfile = (history: boolean) => dbSelect<DashboardUser>("users", {
    select: "name,email,college,registrations:registrations(*,hackathon:hackathons(*),submission:submissions(*)" +
      (history ? ",history:submission_history(submittedAt)" : "") + ")",
    id: "eq." + session.sub, "registrations.order": "createdAt.desc", limit: "1",
  });
  const [user] = await loadProfile(true).catch((error: unknown) => {
    // During a rolling upgrade the history relationship may not be in PostgREST yet.
    if (error && typeof error === "object" && "code" in error &&
        ["PGRST200", "PGRST205", "42P01"].includes(String(error.code))) return loadProfile(false);
    throw error;
  });

  const profile = user ?? { name: session.name, email: session.email, college: null, registrations: [] };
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
  const gridStart = new Date(firstDay);
  gridStart.setUTCDate(gridStart.getUTCDate() - ((gridStart.getUTCDay() + 6) % 7));
  const weeks: Array<Array<{ date: string; count: number | null }>> = [];
  const monthLabels: string[] = [];
  let priorMonthKey = "";
  for (let week = 0; ; week += 1) {
    const weekStart = new Date(gridStart);
    weekStart.setUTCDate(gridStart.getUTCDate() + week * 7);
    if (weekStart > today) break;
    const days = Array.from({ length: 7 }, (_, dayIndex) => {
      const date = new Date(weekStart);
      date.setUTCDate(weekStart.getUTCDate() + dayIndex);
      const key = dateKey(date);
      const inRange = date >= firstDay && date <= today;
      return { date: key, count: inRange ? activityCounts.get(key) ?? 0 : null };
    });
    weeks.push(days);
    const firstInRange = days.find((day) => day.count !== null);
    const monthKey = firstInRange?.date.slice(0, 7) ?? "";
    monthLabels.push(monthKey && monthKey !== priorMonthKey
      ? new Date(`${monthKey}-01T00:00:00Z`).toLocaleDateString("en", { month: "short", timeZone: "UTC" })
      : "");
    if (monthKey) priorMonthKey = monthKey;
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
    <div className="min-h-screen bg-gray-950 text-gray-100 lg:flex">
      <aside className="flex shrink-0 flex-col border-b border-gray-800 bg-gray-900 lg:sticky lg:top-0 lg:h-screen lg:w-[248px] lg:border-b-0 lg:border-r">
        <div className="flex items-center justify-between px-5 py-4 lg:px-6">
          <Link href="/dashboard" className="flex items-center gap-3" aria-label={site.name + " home"}>
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-amber-500 font-bold text-stone-950">{site.name.charAt(0).toUpperCase()}</span>
            <span className="text-base font-semibold tracking-tight text-white">{site.name} <span className="text-gray-400">/</span> Arena</span>
          </Link>
          <span className="hidden text-xs text-gray-500 lg:block">BETA</span>
        </div>

        <Link href="/hackathons" className="mx-4 mb-4 flex items-center justify-center gap-2 rounded-lg bg-amber-500 px-4 py-2.5 text-sm font-semibold text-stone-950 transition-colors hover:bg-amber-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300">
          <Icon name="spark" className="h-4 w-4" /> Find a hackathon
        </Link>

        <nav aria-label="Main navigation" className="flex gap-1 overflow-x-auto px-3 pb-3 lg:flex-col lg:overflow-visible">
          <Link href="/dashboard" aria-current="page" className="flex shrink-0 items-center gap-3 rounded-lg bg-gray-800 px-3 py-2.5 text-sm font-medium text-white">
            <Icon name="home" className="h-[18px] w-[18px] text-amber-400" /> Home
          </Link>
          <Link href="#hackathons" className="flex shrink-0 items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-gray-400 transition-colors hover:bg-gray-800 hover:text-white">
            <Icon name="layers" className="h-[18px] w-[18px]" /> Your quests
          </Link>
          <Link href="#submissions" className="flex shrink-0 items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-gray-400 transition-colors hover:bg-gray-800 hover:text-white">
            <Icon name="upload" className="h-[18px] w-[18px]" /> Submissions
          </Link>
          <Link href="/hackathons" className="flex shrink-0 items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-gray-400 transition-colors hover:bg-gray-800 hover:text-white">
            <Icon name="trophy" className="h-[18px] w-[18px]" /> Hackathons
          </Link>
          {session.role === "ADMIN" && <Link href="/admin" className="flex shrink-0 items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-gray-400 transition-colors hover:bg-gray-800 hover:text-white"><Icon name="layers" className="h-[18px] w-[18px]" /> Admin panel</Link>}
        </nav>

        <div className="mt-auto hidden border-t border-gray-800 p-4 lg:block">
          <div className="flex items-center gap-3 rounded-lg px-2 py-2">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-amber-400/20 bg-amber-400/10 text-sm font-semibold text-amber-200">{initials}</span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-gray-100">{profile.name}</p>
              <p className="truncate text-xs text-gray-500">{session.role === "ADMIN" ? "Platform admin" : "Participant"}</p>
            </div>
            <LogoutButton />
          </div>
        </div>
        <div className="px-5 pb-4 lg:hidden"><LogoutButton /></div>
      </aside>

      <div className="min-w-0 flex-1">
        <header className="flex h-[60px] items-center justify-between border-b border-gray-800/90 px-5 sm:px-8">
          <div className="flex items-center gap-3 text-sm text-gray-400"><Icon name="home" className="h-4 w-4" /><span className="text-gray-600">/</span><span className="text-gray-100">Home</span></div>
          <div className="ml-auto mr-3"><Notifications events={registrations.map(r => r.hackathon)} /></div>
          <Link href="/hackathons" className="inline-flex items-center gap-2 text-sm text-amber-400 transition-colors hover:text-amber-300">Explore challenges <Icon name="arrow" className="h-4 w-4" /></Link>
        </header>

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
                  <div className="min-w-[650px]">
                    <div className="relative mb-2 ml-[33px] h-4 text-[10px] leading-4 text-gray-500" aria-hidden="true">
                      {monthLabels.map((month, index) => month ? <span key={`month-${index}`} className="absolute top-0 whitespace-nowrap" style={{ left: `${(index / weeks.length) * 100}%` }}>{month}</span> : null)}
                    </div>
                    <div className="grid gap-x-[3px] gap-y-[3px] text-[10px] text-gray-500" style={{ gridTemplateColumns: `30px repeat(${weeks.length}, minmax(8px, 1fr))` }}>
                    {["Mon", "", "Wed", "", "Fri", "", ""].map((label, rowIndex) => <Fragment key={`day-row-${rowIndex}`}>
                      <span className="h-[10px] pr-1 leading-[10px]">{label}</span>
                      {weeks.map((week, weekIndex) => {
                        const day = week[rowIndex];
                        const count = day.count ?? 0;
                        const dateLabel = new Date(`${day.date}T00:00:00Z`).toLocaleDateString("en", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
                        return <span key={`${weekIndex}-${day.date}`} aria-hidden="true" title={day.count === null ? undefined : `${dateLabel}: ${count} ${count === 1 ? "contribution" : "contributions"}`} className={`aspect-square min-w-2 rounded-[3px] ${activityColor(day.count)}`} />;
                      })}
                    </Fragment>)}
                    </div>
                  </div>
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
      </div>
    </div>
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
