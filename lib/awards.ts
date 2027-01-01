import "server-only";
import { dbIn, dbOne, dbSelect } from "./supabase-db";
import type { HackathonRow, LeaderboardRow } from "./db-types";
import { awardFor, type Platform } from "./platform";

export async function participantAward(site: Platform, event: { id: string; resultsPublished: boolean }, registrationId: string) {
  if (!event.resultsPublished) return null;
  return awardFor(site, event, registrationId, await rankedParticipants(event.id, registrationId));
}

export function rankedParticipants(eventId: string, ownId?: string) {
  return dbSelect<LeaderboardRow>("leaderboard_entries", {
    select: "registrationId,rank,place,prizePaise,score,isPlaceholder", hackathonId: "eq." + eventId,
    prizePaise: "not.is.null", registrationId: ownId ? "eq." + ownId : "not.is.null", isPlaceholder: "eq.false",
  });
}

export async function certificateFor(site: Platform, userId: string, id: string) {
  if (!site.certificates) return null;
  const row = await dbOne<{ event: Pick<HackathonRow, "id" | "title" | "resultsPublished"> }>(
    "registrations", { id, userId }, "event:hackathons(id,title,resultsPublished)");
  if (!row?.event?.resultsPublished) return null;
  const award = await participantAward(site, row.event, id);
  return award?.earned ? { event: row.event, award } : null;
}

type RankedRegistration = { id: string; hackathon: Pick<HackathonRow, "id" | "title" | "resultsPublished"> };

export async function dashboardAwards(registrations: RankedRegistration[]) {
  const published = registrations.filter(r => r.hackathon.resultsPublished);
  // At most 100 participants per event. Stay below PostgREST's 1000-row page limit.
  const batches = [];
  for (let i = 0; i < published.length; i += 8) {
    batches.push(dbSelect<LeaderboardRow>("leaderboard_entries", {
      select: "hackathonId,registrationId,rank,place,prizePaise,score,isPlaceholder",
      hackathonId: dbIn(published.slice(i, i + 8).map(r => r.hackathon.id)),
      prizePaise: "not.is.null", registrationId: dbIn(published.slice(i, i + 8).map(r => r.id)), isPlaceholder: "eq.false",
    }));
  }
  const rows = (await Promise.all(batches)).flat();
  return (site: Platform) => published.map(({ id, hackathon: event }) => ({
    id, event, award: awardFor(site, event, id, rows.filter(row => row.hackathonId === event.id)),
  }));
}
