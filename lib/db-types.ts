export type HackathonRow = {
  id: string;
  title: string;
  description: string;
  rules: string;
  startAt: string;
  endAt: string;
  status: "UPCOMING" | "LIVE" | "ENDED";
  isPilot: boolean;
  totalSlots: number;
  maxRealParticipants: number;
  prizePoolPaise: number;
  registrationFeePaise: number;
  resultsPublished: boolean;
  createdAt: string;
  updatedAt: string;
  _count?: { registrations: number };
};

export type SubmissionRow = {
  id: string;
  registrationId: string;
  title: string;
  description: string;
  repoUrl: string | null;
  zipPath: string;
  zipSize: number;
  submittedAt: string;
  score: number | null;
  adminFeedback: string | null;
};

export type RegistrationRow = {
  id: string;
  userId: string;
  hackathonId: string;
  createdAt: string;
  hackathon?: HackathonRow;
  submission?: SubmissionRow | null;
  user?: { id: string; name: string; email: string; college: string | null };
};

export type AnnouncementRow = {
  id: string;
  hackathonId: string | null;
  title: string;
  body: string;
  createdAt: string;
};

export type LeaderboardRow = {
  id: string;
  hackathonId: string;
  rank: number;
  place: number;
  prizePaise: number;
  registrationId: string | null;
  displayName: string;
  score: number;
  isPlaceholder: boolean;
  registration?: { user?: { name: string; email: string } } | null;
};

export type UserRow = {
  id: string;
  authUserId: string | null;
  name: string;
  email: string;
  passwordHash: string | null;
  role: "USER" | "ADMIN";
  college: string | null;
  createdAt: string;
  registrations?: RegistrationRow[];
};
