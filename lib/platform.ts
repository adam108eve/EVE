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
  { number: "01", title: "Choose a challenge", desc: "Browse upcoming and live events, and register for a problem worth solving." },
  { number: "02", title: "Build and submit", desc: "Work on your project, and send in your final build." },
  { number: "03", title: "Get your result", desc: "Read your private result and any judge feedback after publication." },
];

export const defaults: Platform = {
  name: "ADAM", label: "Hackathon Platform", headline: "Build for a", accent: "real challenge.",
  intro: "Enter a solo hackathon, build working software and submit it for human review. Get your result privately.",
  explore: "Explore hackathons", signup: "Create an account", recognition: "Recognition",
  badge: "Builder distinction", goal: "Submit a working project for human review.", tagline: "Ready to enter your first hackathon?",
  footer: "ADAM Hackathon Platform", threshold: 20, certificates: true, notifications: true,
  refresh: 15, highlights, prizes: [],
};

export function prizeFor(site: Platform, eventId: string) {
  return site.prizes.find(p => p.eventId === eventId) ?? { eventId, amounts: [0, 0, 0], reward: "" };
}

export function rupees(n: number) {
  return "₹" + n.toLocaleString("en-IN");
}

type Entry = { registrationId: string | null; rank: number; score: number; isPlaceholder: boolean; place?: number; prizePaise?: number };
export function awardFor(site: Platform, event: { id: string; resultsPublished: boolean }, id: string, entries: Entry[]) {
  if (!event.resultsPublished) return null;
  const real = entries.filter(e => e.registrationId && !e.isPlaceholder);
  const own = real.find(e => e.registrationId === id);
  if (!own) return null;
  const beaten = real.filter(e => e.score < own.score).length;
  const percent = real.length > 1 ? Math.floor(100 * beaten / (real.length - 1)) : 0;
  // Finalized results carry their allocation, independent of mutable homepage settings.
  if (own.prizePaise !== undefined && own.place !== undefined) {
    return { rank: own.place, percent, earned: own.prizePaise > 0, amount: own.prizePaise / 100, reward: "" };
  }
  // Compatibility for pre-migration records only. Live queries exclude these.
  const prize = prizeFor(site, event.id);
  return { rank: own.rank, percent, earned: percent >= site.threshold,
    amount: prize.amounts[own.rank - 1] ?? 0, reward: own.rank === 1 ? prize.reward : "" };
}
