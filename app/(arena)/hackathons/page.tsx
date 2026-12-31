import { getSession } from "@/lib/auth";
import { dbSelect } from "@/lib/supabase-db";
import { publicEvents } from "@/lib/publicEvents";
import { priority } from "@/lib/eventDisplay";
import { Action, Empty, PageTitle } from "@/components/UI";
import Discovery from "./Discovery";

export const metadata = { title: "Hackathons" };

export default async function HackathonsPage() {
  const [events, viewer] = await Promise.all([publicEvents(),getSession()]);
  const joined = viewer ? await dbSelect<{hackathonId:string}>("registrations",{
    userId:"eq."+viewer.sub, select:"hackathonId",
  }) : [];
  return <main id="main" tabIndex={-1} className="wrap page">
    <PageTitle title="Hackathons" subtitle="Compare solo challenges, deadlines and entry terms. All times are in IST."/>
    {events.length?<Discovery events={events.sort(priority)} joined={joined.map(row=>row.hackathonId)}/>:
      <Empty title="No hackathons published yet"><p>Check back for the next challenge.</p><Action href="/">Back home</Action></Empty>}
  </main>;
}
