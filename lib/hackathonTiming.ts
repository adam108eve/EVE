export type Schedule = { status: string; startAt: string; endAt: string };

export function registrationClosed(event: Pick<Schedule, "status" | "endAt">, now = Date.now()) {
  return event.status === "ENDED" || !(Date.parse(event.endAt) > now);
}

export function eventStatus(event: Schedule, now = Date.now()): "LIVE" | "UPCOMING" | "ENDED" {
  if (registrationClosed(event, now)) return "ENDED";
  if ((event.status === "LIVE" || event.status === "UPCOMING") && Date.parse(event.startAt) <= now) return "LIVE";
  return "UPCOMING";
}

// Fixed zone so server rendering and browser edits agree.
export function indiaTime(instant: string) {
  return new Date(Date.parse(instant) + 330 * 60_000).toISOString().slice(0, 16);
}

export function toInstant(field: string, original?: string) {
  if (original && indiaTime(original) === field) return new Date(original).toISOString();
  return new Date(field + "+05:30").toISOString();
}
