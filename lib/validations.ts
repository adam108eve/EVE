import { z } from "zod";

export const registerSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().toLowerCase().max(254).email(),
  password: z.string().min(8).max(100),
  college: z.string().trim().max(200).optional(),
});

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().max(254).email(),
  password: z.string().min(1).max(1024),
});

export const hackathonSchema = z.object({
  title: z.string().min(3).max(200),
  description: z.string().min(10).max(20000),
  rules: z.string().min(10).max(20000),
  startAt: z.string().datetime(),
  endAt: z.string().datetime(),
  status: z.enum(["UPCOMING", "LIVE", "ENDED"]),
  totalSlots: z.number().int().min(1).max(10000).default(100),
  maxRealParticipants: z.number().int().min(1).max(100).default(5),
  prizePoolPaise: z.number().int().min(0).max(100_000_000).optional(),
  registrationFeePaise: z.number().int().min(0).max(100_000_000)
    .refine((fee) => fee === 0 || fee >= 100, "Enter 0 for free registration or at least 1 rupee.").default(0),
}).refine((event) => Date.parse(event.endAt) > Date.parse(event.startAt), {
  path: ["endAt"], message: "End time must be after start time.",
});

export const submissionSchema = z.object({
  title: z.string().min(3).max(200),
  description: z.string().min(10).max(20000),
  repoUrl: z.string().max(2048).url().regex(/^https?:\/\//i, "Use an HTTP or HTTPS repository URL.").optional().or(z.literal("")),
});

export const evaluationSchema = z.object({
  submittedAt: z.iso.datetime({ offset: true }),
  score: z.number().min(0).max(100),
  adminFeedback: z.string().max(2000).optional(),
});

export const announcementSchema = z.object({
  title: z.string().min(3).max(200),
  body: z.string().min(5).max(10000),
  hackathonId: z.string().regex(/^[A-Za-z0-9_-]{0,128}$/).optional(),
});

// Both create and edit must supply the test pool explicitly.
export const competitionSchema = hackathonSchema.refine(
  event => event.prizePoolPaise !== undefined &&
    (event.prizePoolPaise === 0 ? event.registrationFeePaise === 0 : event.prizePoolPaise >= 100),
  { path: ["prizePoolPaise"], message: "Set a test prize pool of at least ₹1 for paid competitions." },
);
