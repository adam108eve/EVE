import { recentTestOrders } from "@/lib/testOrders";
import { ist } from "@/lib/eventDisplay";
import { rupees } from "@/lib/platform";

const labels:Record<string,string>={CREATED:"Awaiting confirmation",PAID:"Test payment confirmed",FAILED:"Failed",REFUND_REQUIRED:"Refund required",REFUNDING:"Refund in progress",REFUNDED:"Refunded"};
export default async function TestOrders({admin=false}:{admin?:boolean}){
  const orders=await recentTestOrders(admin?"admin":"own").catch(()=>null);
  return <section className="panel inset">
    <h2>Recent test payments</h2>
    <p>Latest 20 attempts · No real charges, payouts or withdrawals. Check registration separately before retrying.</p>
    {!orders?<p role="status">Payment history is unavailable. Refresh to check again.</p>:!orders.length?<p>No test orders.</p>:
      <table className="records"><caption className="sr-only">Test payment history</caption>
        <thead><tr><th scope="col">Event and order date</th><th scope="col">Test entry</th><th scope="col">Status</th></tr></thead>
        <tbody>{orders.map((order,i)=><tr key={i}>
          <th scope="row">{order.event?.title??"Event unavailable"}<small>{ist(order.createdAt)}</small></th>
          <td>{rupees(order.amountPaise/100)}</td><td>{Object.hasOwn(labels,order.status)?labels[order.status]:"Under review"}</td>
        </tr>)}</tbody>
      </table>}
  </section>;
}
