import "server-only";
import { dbOne, dbSelect } from "./supabase-db";
import { eventStatus } from "./hackathonTiming";
import type { HackathonRow } from "./db-types";

// Avoid returning attendance, capacity or aggregate prize amounts. The latter
// could disclose the number of winners when compared with a private award.
const select = "id,title,description,rules,startAt,endAt,status,registrationFeePaise,prizePoolPaise,resultsPublished";
function project(row: HackathonRow) {
  const { id, title, description, rules, startAt, endAt, registrationFeePaise, resultsPublished } = row;
  return { id, title, description, rules, startAt, endAt, registrationFeePaise, resultsPublished,
    status: eventStatus(row), hasPrizes: row.prizePoolPaise > 0 };
}

export async function publicEvents() {
  return (await dbSelect<HackathonRow>("hackathons", { select, order: "startAt.asc" })).map(project);
}

export async function publicEvent(id: string) {
  const row = await dbOne<HackathonRow>("hackathons", { id }, select);
  return row && project(row);
}
