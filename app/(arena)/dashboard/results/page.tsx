import { getDashboard } from "@/lib/auth";
import { redirect } from "next/navigation";
import { Action, PageTitle } from "@/components/UI";
import { dashboardAwards } from "@/lib/awards";
import { loadPlatform } from "@/lib/platformStore";
import { rupees } from "@/lib/platform";
import Link from "next/link";
import TestOrders from "@/components/TestOrders";

export default async function Results(){
  const data=await getDashboard();
  if(!data)redirect("/login?redirect=/dashboard/results");
  const entries=data.profile.registrations.filter(r=>r.submission);
  const [{site},calculate]=await Promise.all([loadPlatform(),dashboardAwards(entries)]);
  const awards=calculate(site);
  const scores=entries.flatMap(r=>awards.find(a=>a.id===r.id)?.award&&r.submission?.score!=null?[r.submission.score]:[]);
  return <main id="main" tabIndex={-1} className="awards wrap page stack">
    <PageTitle title="Results and awards" subtitle="Private human reviews. Only published results are shown."/>
    <section className="panel inset">
      <div className="spread"><h2>Evaluation history</h2>{scores.length>0&&<strong>Personal best · {Math.max(...scores)}/100</strong>}</div>
      {!entries.length&&<p>No submitted projects yet. <Link className="text-link" href="/hackathons">Find a hackathon</Link></p>}
      {entries.map(({id,submission,hackathon})=>{
        const award=awards.find(a=>a.id===id)?.award;
        const score=award?submission?.score:null;
        return <article key={id} className="evaluation">
          <div className="spread"><h3>{submission?.title}</h3><Link className="text-link" href={"/hackathons/"+hackathon.id}>{hackathon.title}</Link></div>
          {score!=null&&award?<><div className="cluster"><progress max={100} value={score} aria-label={hackathon.title+" score out of 100"}/><strong>{score}/100</strong></div>
            {submission?.adminFeedback&&<p className="whitespace-pre-wrap">Judge feedback · {submission.adminFeedback}</p>}
            <p>{award.earned?site.badge+" · Test prize "+rupees(award.amount):"No test prize awarded"}</p>
            {award.earned&&site.certificates&&<Action href={"/dashboard/certificates/"+id} secondary>View certificate</Action>}
          </>:<p>{hackathon.resultsPublished?"No verified result available.":"Awaiting publication."}</p>}
        </article>;
      })}
      <p>Test prizes have no cash value. Full rankings are private. Global standings, points, leagues and appeals are unavailable in this pilot.</p>
    </section>
    <TestOrders/>
  </main>;
}
