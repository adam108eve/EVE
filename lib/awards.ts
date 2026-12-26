import "server-only";
import { dbOne, dbSelect } from "./supabase-db";
import type { HackathonRow, LeaderboardRow } from "./db-types";
import { awardFor, type Platform } from "./platform";

export async function participantAward(site: Platform, event: { id: string; resultsPublished: boolean }, registrationId: string) {
  if (!event.resultsPublished) return null;
  return awardFor(site, event, registrationId, await rankedParticipants(event.id));
}

export function rankedParticipants(eventId: string) {
  return dbSelect<LeaderboardRow>("leaderboard_entries", {
    select: "registrationId,rank,score,isPlaceholder", hackathonId: "eq." + eventId,
    registrationId: "not.is.null", isPlaceholder: "eq.false",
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
