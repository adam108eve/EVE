import { z } from "zod";

const line = (max = 100) => z.string().trim().min(1).max(max);
const prize = z.object({
  eventId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
  amounts: z.array(z.number().int().min(0).max(10000000)).length(3),
  reward: z.string().trim().max(120),
}).strict();

export const platformSchema = z.object({
  name: line(32), label: line(), headline: line(), accent: line(), intro: line(450),
  explore: line(50), signup: line(50), recognition: line(), badge: line(60),
  goal: line(), tagline: line(), footer: line(),
  threshold: z.number().int().min(1).max(100),
  certificates: z.boolean(), notifications: z.boolean(),
  refresh: z.number().int().min(5).max(120),
  highlights: z.array(z.object({ number: line(4), title: line(), desc: line(250) })).length(3),
  prizes: z.array(prize).max(300).refine(rows => new Set(rows.map(r => r.eventId)).size === rows.length),
}).strict();

export type Platform = z.infer<typeof platformSchema>;
const highlights = [
  { number: "01", title: "Find your league", desc: "Browse upcoming and live events, and register for a problem worth solving." },
  { number: "02", title: "Build and submit", desc: "Work on your project, and send in your final build." },
  { number: "03", title: "See where you stand", desc: "Follow judging, compete and check public results when they are released." },
];

export const defaults: Platform = {
  name: "ADAM", label: "Hackathon Platform", headline: "Ideas deserve", accent: "to be built.",
  intro: "A place to take on real challenges, make something with other people, and put your work in front of judges.",
  explore: "Explore hackathons", signup: "Create an account", recognition: "The recognition",
  badge: "Builder distinction", goal: "Build better than the rest", tagline: "Big ideas deserve to be seen.",
  footer: "ADAM Hackathon Platform", threshold: 20, certificates: true, notifications: true,
  refresh: 15, highlights, prizes: [],
};

export function prizeFor(site: Platform, eventId: string) {
  return site.prizes.find(p => p.eventId === eventId) ?? { eventId, amounts: [0, 0, 0], reward: "" };
}

export function rupees(n: number) {
  return "₹" + n.toLocaleString("en-IN");
}

type Entry = { registrationId: string | null; rank: number; score: number; isPlaceholder: boolean };
export function awardFor(site: Platform, event: { id: string; resultsPublished: boolean }, id: string, entries: Entry[]) {
  if (!event.resultsPublished) return null;
  const real = entries.filter(e => e.registrationId && !e.isPlaceholder);
  const own = real.find(e => e.registrationId === id);
  if (!own) return null;
  const beaten = real.filter(e => e.score < own.score).length;
  const percent = real.length > 1 ? Math.floor(100 * beaten / (real.length - 1)) : 0;
  const prize = prizeFor(site, event.id);
  return { rank: own.rank, percent, earned: percent >= site.threshold,
    amount: prize.amounts[own.rank - 1] ?? 0, reward: own.rank === 1 ? prize.reward : "" };
}
