import { eventScene } from "./eventScene";
import { entry, ist, timing, type EventSummary } from "@/lib/eventDisplay";
import { Action, FAQ, Status } from "./UI";
import Icon from "./ArenaIcon";

export function EventMeta({event}:{event:EventSummary}){
  return <div className="meta"><span><Icon name="clock" className="size-4"/>{timing(event)}</span>
    <span><Icon name="profile" className="size-4"/>Solo · {entry(event)}</span></div>;
}
export function Feature({event, joined=false}:{event:EventSummary;joined?:boolean}) {
  return <article className="ridge"><div>
    <div className="cluster"><h2>{event.title}</h2><Status status={event.status}/></div>
    <p className="line-clamp-3">{event.description}</p><EventMeta event={event}/>
    <Action href={"/hackathons/"+event.id}>{joined?"Open my hackathon":"View hackathon"}</Action>
  </div></article>;
}
export function EventBrief({event:e,children}:{event:EventSummary;children?:React.ReactNode}){
  return <article className="panel brief">
    <div className="print-art" data-scene={eventScene(e.id)} aria-hidden="true"/>
    <div className="inset">
      <div className="spread"><h2>{e.title}</h2><Status status={e.status}/></div>
      <EventMeta event={e}/>
      {children}
      <h3>The challenge</h3><p className="whitespace-pre-wrap">{e.description}</p>
      <h3>Rules and eligibility</h3><p className="whitespace-pre-wrap">{e.rules}</p>
      <h3>Submission requirements</h3>
      <p>Submit individually. Include a project title, description and ZIP up to 50 MB. A repository link is optional. You can replace your work before closing.</p>
      <h3>Evaluation and rewards</h3>
      <p>Human judges score the latest submission out of 100. Only your own result appears in your account after publication. There is no automated code execution.</p>
      {e.hasPrizes && <p>The top 80% of submitters split the test pool. The number of winners rounds down, with at least one winner and all ties at the cutoff included. Extra paise go in score order, then registration ID order. Test prizes have no cash value.</p>}
      <FAQ items={[
        ["When can I enter?",<>Registration may close when capacity is reached. The submission window runs from {ist(e.startAt)} to {ist(e.endAt)}, unless the organizer closes it early.</>],
        ["Can I use AI tools?", "Check the rules above for permitted tools and disclosure requirements. If unclear, confirm with the organizer before using AI."],
        ["Will my project be listed for sale?", "No. Submitting does not create a marketplace listing. Review event rules for intellectual property terms. Commercial use would require separate permission."],
      ]}/>
    </div>
  </article>;
}
