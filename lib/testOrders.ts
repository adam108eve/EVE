import "server-only";
import { getSession } from "./auth";
import { dbSelect } from "./supabase-db";

type Order = {event:{title:string}|null; createdAt:string; status:string; amountPaise:number};
export async function recentTestOrders(scope:"own"|"admin"){
  const session=await getSession();
  if(!session || (scope==="admin"&&session.role!=="ADMIN"))return null;
  return dbSelect<Order>("registration_payment_orders",{
    select:"createdAt,status,amountPaise,event:hackathons(title)",paymentMode:"eq.test",
    ...(scope==="admin"?{}:{userId:"eq."+session.sub}),order:"createdAt.desc",limit:"20",
  });
}
