import { Suspense } from "react";
import { getSession, type JWTPayload } from "@/lib/auth";
import { presentationSettings, siteId } from "@/lib/platformStore";
import { dbSelect, dbIn } from "@/lib/supabase-db";
import type { AnnouncementRow, HackathonRow } from "@/lib/db-types";
import { eventStatus } from "@/lib/hackathonTiming";
import Inbox, { type Notice } from "./Inbox";

type NoticeEvent = Pick<HackathonRow, "id" | "title" | "status" | "startAt" | "endAt" | "updatedAt" | "resultsPublished">;
type Props = { viewer?: JWTPayload; events?: NoticeEvent[] };

export default function Notifications(props: Props) {
  return <Suspense fallback={null}><OptionalInbox {...props} /></Suspense>;
}

async function OptionalInbox({ events, viewer }: Props) {
  const data = await loadInbox(events, viewer).catch(() => {
    console.warn("Notification feed unavailable");
    return null;
  });
  return data ? <Inbox {...data} /> : null;
}

async function loadInbox(ownedEvents?: NoticeEvent[], viewer?: JWTPayload) {
  const { site } = await presentationSettings();
  if (!site.notifications) return null;
  const user = viewer ?? await getSession();
  if (!user) return null;
  const events = ownedEvents?.slice(0, 50) ?? (await dbSelect<{ event: HackathonRow }>("registrations", {
    select: "event:hackathons(id,title,status,startAt,endAt,updatedAt,resultsPublished)",
    userId: "eq." + user.sub, order: "createdAt.desc", limit: "50",
  })).map(r => r.event);
  const announcements = await dbSelect<AnnouncementRow>("announcements", {
    id: "neq." + siteId, order: "createdAt.desc", limit: "20",
    ...(events.length ? { or: "(hackathonId.is.null,hackathonId." + dbIn(events.map(e => e.id)) + ")" } : { hackathonId: "is.null" }),
  });
  const notices: Notice[] = announcements.map(a => ({
    key: a.id, title: a.title, body: a.body, at: a.createdAt,
    href: a.hackathonId ? "/hackathons/" + a.hackathonId : "/dashboard",
  }));
  for (const e of events) {
    const status = eventStatus(e);
    const href = "/hackathons/" + e.id;
    if (e.resultsPublished) notices.push({ key: e.id + ":results:" + e.updatedAt, title: "Results published",
      body: e.title, href: href + "/leaderboard", at: e.updatedAt });
    if (status !== "UPCOMING") notices.push({ key: e.id + ":" + status + ":" + e.startAt,
      title: status === "LIVE" ? "Submissions are open" : "Hackathon ended", body: e.title, href,
      at: status === "LIVE" ? e.startAt : e.status === "ENDED" && Date.parse(e.updatedAt) < Date.parse(e.endAt) ? e.updatedAt : e.endAt });
  }
  notices.sort((a,b) => Date.parse(b.at) - Date.parse(a.at));
  return { userId: user.sub, items: notices.slice(0,20) };
}
