import type { publicEvents } from "./publicEvents";
export type EventSummary = Awaited<ReturnType<typeof publicEvents>>[number];
const time = new Intl.DateTimeFormat("en-IN", {
  timeZone:"Asia/Kolkata", day:"numeric",month:"short",year:"numeric",hour:"numeric",minute:"2-digit",hour12:true,
});
export function ist(value:string) {
  return time.format(new Date(value))+" IST";
}
export function timing(e:Pick<EventSummary,"status"|"startAt"|"endAt">) {
  if(e.status==="UPCOMING")return "Starts "+ist(e.startAt);
  if(e.status==="ENDED")return "Closed";
  return "Submit by "+ist(e.endAt);
}
export function entry(e:Pick<EventSummary,"registrationFeePaise">) {
  return e.registrationFeePaise ? "₹"+(e.registrationFeePaise/100).toLocaleString("en-IN",{maximumFractionDigits:2})+" test entry" : "Free entry";
}
export function priority(a:EventSummary,b:EventSummary){
  const weight = {LIVE:0,UPCOMING:1,ENDED:2};
  return weight[a.status]-weight[b.status] || (
    a.status==="UPCOMING"? Date.parse(a.startAt)-Date.parse(b.startAt) :
    (a.status==="LIVE"?1:-1)*(Date.parse(a.endAt)-Date.parse(b.endAt))
  );
}
