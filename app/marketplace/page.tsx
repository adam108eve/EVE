import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import { Action, Empty, FAQ, PageTitle } from "@/components/UI";
import { publicPlatform } from "@/lib/platformStore";
export const metadata={title:"Software marketplace"};
export default async function Marketplace(){
  const {site}=await publicPlatform();
  return <><Navbar/><main id="main" tabIndex={-1} className="wrap page">
    <PageTitle title="Software marketplace" subtitle="Licensing and purchases are currently unavailable."/>
    <Empty title="No approved listings available">
      <p>Hackathon submissions stay private. This directory can only feature software authorized for commercial use.</p>
      <Action href="/business">Prepare a software brief</Action>
    </Empty>
    <section className="columns mt-8">
      <div><h2>For developers</h2><p>Entering a competition does not publish a product. Selling software would require explicit consent, evidence of ownership and a licensing agreement.</p></div>
      <div><h2>For buyers</h2><FAQ items={[
        ["Can I buy or compare solutions?", "The catalog is unavailable. There are no orders, invoices or refunds to manage here."],
        ["What should I verify before licensing?", "Check the rights granted, third-party dependencies, deployment requirements, support period, update policy, price, refunds and maintenance responsibilities."],
        ["Are projects security certified?", "No. A competition score is a human evaluation. It does not certify software security or commercial readiness."],
      ]}/></div>
    </section>
  </main><Footer name={site.footer}/></>;
}
