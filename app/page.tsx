import { Suspense } from "react";
import Link from "next/link";
import { publicPlatform } from "@/lib/platformStore";
import { publicEvents } from "@/lib/publicEvents";
import { priority } from "@/lib/eventDisplay";
import { getSession } from "@/lib/auth";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import { Action, FAQ } from "@/components/UI";
import { Showcase, Journey, PrizeExample } from "@/components/DeveloperTour";

async function Schedule(){
  const events=await publicEvents().catch(()=>null);
  if(!events)return <div className="panel inset">The event schedule is unavailable. <Link className="text-link" href="/hackathons">Retry in discovery</Link></div>;
  const active=events.filter(e=>e.status!=="ENDED").sort(priority);
  return <Showcase events={active.slice(0,5).map(({id,title,description,startAt,endAt,status,registrationFeePaise})=>
    ({id,title,description:description.slice(0,300),startAt,endAt,status,registrationFeePaise}))}/>;
}

export default async function HomePage(){
  const [session,{site}]=await Promise.all([getSession(),publicPlatform()]);
  return <>
    <Navbar user={session}/>
    <main id="main" tabIndex={-1} className="wrap landing">
      <section className="launch">
        <div className="pitch">
          <span className="eyeline">Solo hackathons</span>
          <h1>{site.headline} <span>{site.accent}</span></h1>
          <p>{site.intro}</p>
          <div className="cluster"><Action href="/hackathons">{site.explore}</Action>
            <Action href={session?"/dashboard":"#how"} secondary>{session?"My dashboard":"How it works"}</Action></div>
        </div>
        <Suspense fallback={<div className="panel inset poster" role="status">Loading the schedule…</div>}><Schedule/></Suspense>
      </section>
      <Journey steps={site.highlights}/>
      <section className="columns" id="evaluation">
        <div><span className="eyeline">Human evaluation</span><h2>How judging works</h2>
          <ol className="rail">
            <li><strong>Latest confirmed ZIP</strong><p>Judges review the version on file at closing. Include a README with a walkthrough and known limitations.</p></li>
            <li><strong>One score out of 100</strong><p>A human judge assesses your work against the event brief and rules. There is no automated execution.</p></li>
            <li><strong>Private result</strong><p>After publication, see your score and any feedback in Results. Only admins can see the full standings.</p></li>
          </ol>
        </div>
        <div id="rewards"><span className="eyeline">{site.recognition}</span><h2>How test prizes are split</h2>
          <p>{site.goal} In prize events, the top 80% of eligible submitters share the test pool. Round down to at least one recipient and include ties at the cutoff.</p>
          <PrizeExample/>
          <p>{site.certificates?"Eligible award recipients can print a certificate from their dashboard.":"Certificates are currently disabled."}</p>
        </div>
      </section>
      <section className="columns" id="faq">
        <div><h2>Before you enter</h2><p>Check the event rules for permitted tools, eligibility and submission requirements. All deadlines use IST.</p><Link href="/hackathons" className="text-link">Compare hackathons →</Link></div>
        <div><h2>Common questions</h2><FAQ items={[
          ["Can I compete with a team?","The current format is individual. See each event’s rules for tool and eligibility requirements."],
          ["Can I update my project?","Yes. Submit a new ZIP before the deadline. Judges review the most recent confirmed version."],
          ["Who sees the results?","Participants see their own published result. Only administrators can see the full rankings."],
          ["Do I need a paid account?","You can create an account for free. Some events use a test checkout. No real payments are accepted."],
        ]}/></div>
      </section>
      {!session && <div className="spread closing"><h2>{site.tagline}</h2><Action href="/register">{site.signup}</Action></div>}
    </main><Footer name={site.footer} brand={site.name}/>
  </>;
}
