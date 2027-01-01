import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import { Action, FAQ, PageTitle } from "@/components/UI";
import { publicPlatform } from "@/lib/platformStore";
import Brief from "./Brief";

export const metadata={title:"For business"};
export default async function Business(){
  const {site}=await publicPlatform();
  return <><Navbar/><main id="main" tabIndex={-1} className="wrap page">
    <PageTitle title="Plan a software challenge" subtitle="Define the problem, the people it affects and how you’ll judge a working solution."/>
    <div className="split">
      <aside>
        <div className="print-art rounded-xl"/>
        <h2 className="mt-5">Before you publish</h2>
        <p className="muted mt-3">Business submissions and sales intake are currently closed. Prepare a draft for your team without sending it to {site.name}.</p>
        <FAQ items={[
          ["Who can publish an event?", "Only platform administrators. Creating a draft does not publish a challenge or reserve sponsorship."],
          ["Can I license a project?", "Only with authorization from the rights holders and agreed licensing, deployment, support and maintenance terms. No project is offered here."],
          ["Can I contact a developer?", "Participant profiles and submissions are private. Talent search and introductions are unavailable."],
        ]}/>
        <Action href="/marketplace" secondary>Marketplace status</Action>
      </aside>
      <Brief/>
    </div>
  </main><Footer name={site.footer}/></>;
}
