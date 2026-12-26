import { getSession } from "@/lib/auth";
import { loadPlatform, siteId } from "@/lib/platformStore";
import { dbSelect, dbIn } from "@/lib/supabase-db";
import type { AnnouncementRow, HackathonRow } from "@/lib/db-types";
import { eventStatus } from "@/lib/hackathonTiming";
import Inbox, { type Notice } from "./Inbox";

export default async function Notifications() {
  const { site } = await loadPlatform();
  if (!site.notifications) return null;
  const user = await getSession();
  if (!user) return null;
  const registrations = await dbSelect<{ event: HackathonRow }>("registrations", {
    select: "event:hackathons(id,title,status,startAt,endAt,updatedAt,resultsPublished)",
    userId: "eq." + user.sub, order: "createdAt.desc", limit: "50",
  });
  const events = registrations.map(r => r.event);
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
  return <Inbox userId={user.sub} items={notices.slice(0,20)} />;
}
