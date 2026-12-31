import { NextRequest, NextResponse } from "next/server";
import { getSessionFromRequest } from "@/lib/auth";
import { checkoutMode, getRazorpayConfig, razorpayRequest } from "@/lib/razorpay";
import { dbOne, dbInsert, dbSelect } from "@/lib/supabase-db";
import { refundIfRequired, type CapturedPayment } from "@/lib/registrationPayments";
import { syncRefund } from "@/lib/reconcilePayments";

const id = "test:recovery:20261231:isolated";
const receipt = "eve_recovery_20261231_one";
type Row = {orderId:string;status:string;amountPaise:number;currency:string;userId:string;paymentMode:string};
function reply(body:object,status=200) {
  return NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
}
export async function POST(req:NextRequest) {
  const actor = await getSessionFromRequest(req);
  if(actor?.role!=="ADMIN" || checkoutMode()!=="test" || Date.now()>Date.parse("2026-12-31T19:00:00Z")) return reply({},403);
  try {
    let row = await dbOne<Row>("registration_payment_orders",{id});
    if(!row) {
      const events = await dbSelect<{id:string;endAt:string}>("hackathons",{select:"id,endAt",limit:"2"});
      if(events.length!==1 || !(Date.parse(events[0].endAt)<Date.now())) return reply({},409);
      const order = await razorpayRequest<{id:string;amount:number;currency:string;receipt:string}>("/orders",{
        method:"POST",body:JSON.stringify({receipt,amount:100,currency:"INR"})});
      if(!/^order_[A-Za-z0-9]+$/.test(order.id)||order.amount!==100||order.currency!=="INR"||order.receipt!==receipt) return reply({},502);
      row = await dbInsert<Row>("registration_payment_orders",{id,userId:actor.sub,hackathonId:events[0].id,
        orderId:order.id,paymentMode:"test",amountPaise:100,currency:"INR",status:"FAILED",updatedAt:new Date().toISOString()});
    }
    if(row.userId!==actor.sub||row.paymentMode!=="test"||row.amountPaise!==100||row.currency!=="INR"||!/^order_[A-Za-z0-9]+$/.test(row.orderId)) return reply({},409);
    const path="/orders/"+row.orderId;
    const order = await razorpayRequest<{receipt:string;id:string;amount:number;currency:string}>(path);
    if(order.receipt!==receipt||order.id!==row.orderId||order.amount!==100||order.currency!=="INR") return reply({},409);
    const payments=await razorpayRequest<{items: (CapturedPayment & {amount_refunded:number})[]}>(path+"/payments");
    const successful=payments.items.filter(p=>p.status!=="failed");
    if(!successful.length && row.status==="FAILED") return reply({orderId:row.orderId,keyId:getRazorpayConfig().keyId,stage:"checkout"});
    const p=successful[0];
    if(successful.length!==1||p.order_id!==row.orderId||p.amount!==100||p.currency!=="INR"||!/^pay_[A-Za-z0-9]+$/.test(p.id))return reply({},409);
    if(p.status==="captured"&&p.amount_refunded===0&&row.status==="FAILED") await refundIfRequired(p);
    await syncRefund(p.id);
    const refunds=await razorpayRequest<{items:{status:string;payment_id:string;amount:number;currency:string}[]}>("/payments/"+p.id+"/refunds");
    const saved=await dbOne<Row>("registration_payment_orders",{id,paymentId:p.id});
    const r=refunds.items[0];
    return reply({stage:"verify",payment:p.status,refunded:p.amount_refunded,ledger:saved?.status,refundCount:refunds.items.length,
      processed:refunds.items.length===1&&r.status==="processed"&&r.payment_id===p.id&&r.amount===100&&r.currency==="INR"});
  } catch { return reply({stage:"unavailable"},502); }
}
