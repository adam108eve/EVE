import { createHmac, randomUUID } from "node:crypto";
import { checkoutMode, getRazorpayConfig } from "../../lib/razorpay.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { readFile } from "node:fs/promises";
import bcrypt from "bcryptjs";
import { hackathonSchema } from "../../lib/validations.ts";
import { eventStatus, indiaTime, toInstant } from "../../lib/hackathonTiming.ts";
import { canUseIdentity } from "../../lib/supabase-auth.ts";

// Next normally resolves this build-time marker for server code.
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "server-only") return next("next/dist/compiled/server-only/empty.js", context);
    return next(specifier, context);
  },
});
const { POST: register } = await import("../../app/api/auth/register/route.ts");
const { POST: login } = await import("../../app/api/auth/login/route.ts");
const { POST: submit } = await import("../../app/api/hackathons/[id]/submit/route.ts");
const { POST: order } = await import("../../app/api/hackathons/[id]/payment-order/route.ts");
const { stagedKey } = await import("../../lib/storage.ts");
const { POST: verify } = await import("../../app/api/hackathons/[id]/verify-payment/route.ts");
const { POST: webhook } = await import("../../app/api/webhooks/razorpay/route.ts");
const { PUT: savePlatform } = await import("../../app/api/admin/platform/route.ts");
const { defaults, awardFor, platformSchema } = await import("../../lib/platform.ts");
const { certificateFor, dashboardAwards } = await import("../../lib/awards.ts");
const { resolveDashboard } = await import("../../lib/auth.ts");
const { reconcileOrder, reconcilePayments } = await import("../../lib/reconcilePayments.ts");
const { completePaidRegistration } = await import("../../lib/registrationPayments.ts");
const { GET: cron, POST: reconcile } = await import("../../app/api/admin/reconcile-payments/route.ts");
const { recordAlert, readAlerts } = await import("../../lib/alerts.ts");
hooks.deregister();

const email = "participant@example.test";
const input = { name: "Test Participant", email, password: "example-password" };
const user = { id: "identity", email, app_metadata: { test_signup: true } };
const session = { user, access_token: "access", refresh_token: "refresh" };
const profile = { id: "profile", email, role: "USER", authUserId: user.id };
const request = () => new Request("https://app.invalid/", { method: "POST", body: JSON.stringify(input) });
const params = { params: Promise.resolve({ id: "event" }) };
const authenticated = () => Object.assign(request(), { cookies: { get: () => ({ value: "access" }) } });

function mockProvider(t, responses, identity = user) {
  Object.assign(process.env, {
    SUPABASE_URL: "https://mock.invalid", SUPABASE_ANON_KEY: "anon-placeholder",
    SUPABASE_SERVICE_ROLE_KEY: "x".repeat(40), ADMIN_EMAIL: "admin@example.test", TEST_SIGNUPS: "true",
  });
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, init = {}) => {
    const path = new URL(url).pathname;
    calls.push({ refundKey: init.headers?.["X-Refund-Idempotency"], path, query: new URL(url).searchParams, body: init.body && JSON.parse(init.body), method: init.method });
    if (path === "/rest/v1/rpc/consume_rate_limit") return Response.json(1);
    if (path === "/auth/v1/user") return Response.json(identity);
    const next = responses.shift();
    assert.ok(next, "unexpected request to " + path);
    assert.equal(path, next[0]);
    return next[1] instanceof Response ? next[1] : Response.json(next[1]);
  });
  t.after(() => assert.equal(responses.length, 0));
  return calls;
}

test("test signup skips email, only creates USER and issues cookies after password sign-in", async (t) => {
  const calls = mockProvider(t, [
    ["/rest/v1/users", []], ["/auth/v1/admin/users", user], ["/auth/v1/token", session], ["/rest/v1/users", [profile]],
  ]);
  const res = await register(request());
  assert.equal(res.status, 201);
  assert.ok(res.cookies.has("session"));
  assert.equal(calls[2].body.email_confirm, true);
  assert.equal(calls[2].body.app_metadata.test_signup, true);
  assert.equal(calls[4].body.role, "USER");
  assert.equal(canUseIdentity(user, "ADMIN"), false);
  process.env.TEST_SIGNUPS = "false";
  assert.equal(canUseIdentity(user, "USER"), false);
  assert.equal(canUseIdentity({ id: "normal" }, "USER"), true);
});

test("existing profiles cannot be replaced by test signups", async (t) => {
  const calls = mockProvider(t, [["/rest/v1/users", [profile]]]);
  assert.equal((await register(request())).status, 409);
  assert.equal(calls.length, 2);
});

test("a mismatched test session cannot create a profile or set cookies", async (t) => {
  mockProvider(t, [["/rest/v1/users", []], ["/auth/v1/admin/users", user],
    ["/auth/v1/token", { ...session, user: { ...user, id: "other" } }]]);
  const res = await register(request());
  assert.equal(res.status, 503);
  assert.equal(res.cookies.has("session"), false);
});

test("normal confirmation responses wait for a real session before creating profiles", async (t) => {
  const calls = mockProvider(t, [["/rest/v1/users", []], ["/auth/v1/signup", { id: "pending", email }]]);
  process.env.TEST_SIGNUPS = "false";
  const res = await register(request());
  assert.equal(res.status, 202);
  assert.equal((await res.json()).confirmationRequired, true);
  assert.equal(res.cookies.has("session"), false);
  assert.equal(calls.length, 3);
});

test("email rate limits remain 429 with a useful retry hint", async (t) => {
  mockProvider(t, [["/rest/v1/users", []], ["/auth/v1/signup",
    Response.json({ error_code: "over_email_send_rate_limit" }, { status: 429 })]]);
  process.env.TEST_SIGNUPS = "false";
  const res = await register(request());
  assert.equal(res.status, 429);
  assert.equal(res.headers.get("Retry-After"), "3600");
});

test("an email match with the wrong legacy password never links an administrator", async (t) => {
  const legacy = { ...profile, role: "ADMIN", authUserId: null, passwordHash: await bcrypt.hash("original-password", 4) };
  const calls = mockProvider(t, [["/auth/v1/token", { ...session, user: { id: user.id, email } }], ["/rest/v1/users", [legacy]]]);
  assert.equal((await login(request())).status, 401);
  assert.equal(calls.some((call) => call.method === "PATCH"), false);
});

const event = { title: "Example", description: "description", rules: "rules for testing", status: "LIVE",
  startAt: "2026-05-02T12:00:00.000Z", endAt: "2026-05-03T12:00:00.000Z" };

test("only live events accept submissions, with an exclusive deadline and stable IST edits", () => {
  const start = Date.parse(event.startAt);
  assert.equal(eventStatus(event, start - 1), "UPCOMING");
  assert.equal(eventStatus(event, start), "LIVE");
  assert.equal(eventStatus({ ...event, status: "ENDED" }, start), "ENDED");
  assert.equal(eventStatus(event, Date.parse(event.endAt)), "ENDED");
  assert.equal(indiaTime(event.startAt), "2026-05-02T17:30");
  assert.equal(toInstant(indiaTime(event.startAt)), event.startAt);
  assert.equal(hackathonSchema.safeParse({ ...event, endAt: event.startAt }).success, false);
  for (const fee of [0, 1, 99, 100]) {
    assert.equal(hackathonSchema.safeParse({ ...event, registrationFeePaise: fee }).success, fee === 0 || fee >= 100);
  }
});

test("closed submissions are refused before handling any ZIP or signing an upload", async (t) => {
  mockProvider(t, [["/rest/v1/users", [profile]], ["/rest/v1/registrations", [{ id: "registration", hackathon: { ...event, status: "ENDED" } }]]]);
  assert.equal((await submit(authenticated(), params)).status, 400);
  const id = "00000000-0000-4000-8000-000000000000";
  assert.notEqual(stagedKey("registration", id), stagedKey("other", id));
  assert.throws(() => stagedKey("registration", "../file.zip"));
});

test("a full event never offers a cached payment order", async (t) => {
  const calls = mockProvider(t, [
    ["/rest/v1/users", [profile]],
    ["/rest/v1/hackathons", [{ ...event, endAt: "2099-01-01T00:00:00Z", registrationFeePaise: 100, maxRealParticipants: 1 }]],
    ["/rest/v1/registrations", []], ["/rest/v1/registrations", Response.json([], { headers: { "Content-Range": "0-0/1" } })],
  ]);
  assert.equal((await order(authenticated(), params)).status, 409);
  assert.equal(calls.some((call) => call.path.includes("payment_orders")), false);
});

test("migration protects both registration paths, archives timestamps and clears grades", async () => {
  const sql = await readFile(new URL("../../supabase/migrations/20261222000100_event_windows_and_submission_history.sql", import.meta.url), "utf8");
  assert.equal(sql.match(/event_row\."endAt" <= clock_timestamp\(\)/g)?.length, 3);
  assert.match(sql, /submission_history ENABLE ROW LEVEL SECURITY/);
  assert.match(sql, /FROM PUBLIC, anon, authenticated/);
  assert.match(sql, /OLD\."submittedAt"/);
  assert.match(sql, /NEW.score := NULL/);
  assert.match(sql, /NEW."adminFeedback" := NULL/);
});

function paymentSetup(t, responses) {
  const calls = mockProvider(t, responses);
  process.env.RAZORPAY_KEY_ID = "rzp_test_example";
  process.env.RAZORPAY_KEY_SECRET = randomUUID();
  process.env.RAZORPAY_WEBHOOK_SECRET = randomUUID();
  return calls;
}

const paidEvent = { ...event, endAt: "2099-01-01T00:00:00Z", registrationFeePaise: 5000, maxRealParticipants: 5 };
const payment = { id: "pay_example", order_id: "order_example", amount: 5000, currency: "INR", status: "captured" };
const attempt = { paymentMode: "test", orderId: payment.order_id, amountPaise: 5000, currency: "INR", event: paidEvent, status: "CREATED" };
const signature = (body, key) => createHmac("sha256", key).update(body).digest("hex");

test("checkout requires distinct secrets and refuses live keys during signup testing", (t) => {
  paymentSetup(t, []);
  assert.equal(checkoutMode(), "test");
  process.env.RAZORPAY_KEY_ID = "rzp_live_example";
  assert.throws(getRazorpayConfig);
  process.env.RAZORPAY_KEY_ID = "rzp_test_example";
  process.env.RAZORPAY_WEBHOOK_SECRET = process.env.RAZORPAY_KEY_SECRET;
  assert.equal(checkoutMode(), null);
});

test("checkout creates an INR order at the stored fee and never returns the secret", async (t) => {
  const calls = paymentSetup(t, [
    ["/rest/v1/users", [profile]], ["/rest/v1/hackathons", [paidEvent]], ["/rest/v1/registrations", []],
    ["/rest/v1/registrations", Response.json([], { headers: { "Content-Range": "*/0" } })],
    ["/rest/v1/registration_payment_orders", []], ["/v1/orders", { id: payment.order_id }],
    ["/rest/v1/registration_payment_orders", [attempt]],
  ]);
  const res = await order(authenticated(), params);
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.orderId, payment.order_id);
  const insert = calls.find(c => c.method === "POST" && c.path === "/rest/v1/registration_payment_orders");
  assert.ok(insert?.body.updatedAt, "Live payment orders require updatedAt without a database default");
  assert.equal(new Date(insert.body.updatedAt).toISOString(), insert.body.updatedAt);
  assert.equal(calls.find((call) => call.path === "/v1/orders").body.amount, paidEvent.registrationFeePaise);
  assert.equal(data.currency, "INR");
  assert.equal(JSON.stringify(data).includes(process.env.RAZORPAY_KEY_SECRET), false);
});

test("a signed checkout registers only after Razorpay confirms capture", async (t) => {
  paymentSetup(t, [
    ["/rest/v1/users", [profile]], ["/rest/v1/registration_payment_orders", [attempt]],
    ["/v1/payments/pay_example", payment], ["/rest/v1/registration_payment_orders", [attempt]],
    ["/rest/v1/rpc/complete_paid_registration", { ok: true, registration: { id: "seat" } }],
  ]);
  const req = authenticated();
  req.json = async () => ({
    razorpay_order_id: payment.order_id, razorpay_payment_id: payment.id,
    razorpay_signature: signature(payment.order_id + "|" + payment.id, process.env.RAZORPAY_KEY_SECRET),
  });
  const response = await verify(req, params);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).registration.id, "seat");
});

test("signed capture webhook recovers a closed browser and ignores duplicate delivery", async (t) => {
  const calls = paymentSetup(t, [
    ["/rest/v1/razorpay_webhook_events", []], ["/rest/v1/registration_payment_orders", [attempt]],
    ["/rest/v1/registration_payment_orders", [attempt]],
    ["/rest/v1/rpc/complete_paid_registration", { ok: true, registration: { id: "seat" } }],
    ["/rest/v1/razorpay_webhook_events", [{ eventId: "webhook" }]],
    ["/rest/v1/razorpay_webhook_events", [{ eventId: "webhook" }]],
  ]);
  const body = JSON.stringify({ event: "payment.captured", payload: { payment: { entity: payment } } });
  const deliver = (key) => webhook(new Request("https://app.invalid/", { method: "POST", body,
    headers: { "x-razorpay-event-id": "webhook", "x-razorpay-signature": signature(body, key) },
  }));
  assert.ok((await deliver(process.env.RAZORPAY_KEY_SECRET)).status >= 400);
  assert.equal(calls.length, 0);
  assert.equal((await deliver(process.env.RAZORPAY_WEBHOOK_SECRET)).status, 200);
  assert.equal((await (await deliver(process.env.RAZORPAY_WEBHOOK_SECRET)).json()).duplicate, true);
  assert.equal(calls.filter((call) => call.path.endsWith("complete_paid_registration")).length, 1);
});

const siteRequest = (revision = null) => Object.assign(authenticated(), { json: async () => ({ site: defaults, revision }) });
const adminRow = ["/rest/v1/users", [{ ...profile, role: "ADMIN" }]];

test("platform settings reject ordinary accounts and test identities with elevated profiles", async t => {
  mockProvider(t, [["/rest/v1/users", [profile]], adminRow]);
  assert.equal((await savePlatform(siteRequest())).status, 403);
  assert.equal((await savePlatform(siteRequest())).status, 403);
});

test("admin can initialize settings but stale edits cannot overwrite another revision", async t => {
  const calls = mockProvider(t, [adminRow, ["/rest/v1/announcements", [{}]], adminRow, ["/rest/v1/announcements", []]], { id: user.id, email });
  const res = await savePlatform(siteRequest());
  assert.equal(res.status, 200);
  assert.deepEqual(JSON.parse(calls.at(-1).body.body), defaults);
  assert.equal((await savePlatform(siteRequest(randomUUID()))).status, 409);
});

test("settings enforce bounded refresh, nonnegative prizes and strict fields", () => {
  for (const edit of [{refresh: 0}, {role: "ADMIN"}, {prizes: [{eventId:"event", amounts:[-1,0,0], reward:""}]}]) {
    assert.equal(platformSchema.safeParse({...defaults,...edit}).success, false);
  }
});

test("only published real entries earn awards and ties do not count as beaten", () => {
  const site = {...defaults, prizes: [{eventId:"event", amounts:[500,100,0], reward:"Medal"}]};
  const event = {id:"event", resultsPublished:true};
  const entries = [10,10,5,1].map((score,i) => ({registrationId:String(i), rank:i+1, score, isPlaceholder:i===3}));
  assert.equal(awardFor(site, {...event,resultsPublished:false}, "0", entries), null);
  assert.equal(awardFor(site,event,"3",entries), null);
  assert.deepEqual(awardFor(site,event,"0",entries), {rank:1,percent:50,earned:true,amount:500,reward:"Medal"});
  assert.equal(awardFor(site,event,"2",entries).earned, false);
});

test("scheduled events open automatically and respect early closure", () => {
  const event = {status:"UPCOMING", startAt:"2026-01-01T00:00:00Z", endAt:"2026-01-02T00:00:00Z"};
  assert.equal(eventStatus(event,Date.parse(event.startAt)), "LIVE");
  assert.equal(eventStatus({...event,status:"ENDED"},Date.parse(event.startAt)), "ENDED");
});

test("certificate requires ownership, enabled issuance and published results", async t => {
  const calls = mockProvider(t, [["/rest/v1/registrations", []],
    ["/rest/v1/registrations", [{event:{id:"event",resultsPublished:false}}]]]);
  assert.equal(await certificateFor({...defaults,certificates:false},profile.id,"own"),null);
  assert.equal(await certificateFor(defaults,profile.id,"someone-else"),null);
  assert.equal(calls[0].query.get("userId"),"eq." + profile.id);
  assert.equal(calls[0].query.get("id"),"eq.someone-else");
  assert.equal(await certificateFor(defaults,profile.id,"own"),null);
});

test("dashboard batches published events and keeps scores isolated by event", async t => {
  const calls = mockProvider(t, [["/rest/v1/leaderboard_entries", [
    {hackathonId:"one",registrationId:"a",rank:1,score:10,isPlaceholder:false},
    {hackathonId:"two",registrationId:"b",rank:1,score:5,isPlaceholder:false},
  ]]]);
  const calculate = await dashboardAwards(["one","two","hidden"].map((id,i) => ({
    id:["a","b","c"][i],hackathon:{id,title:id,resultsPublished:id!=="hidden"},
  })));
  assert.equal(calls.length,1);
  assert.equal(calls[0].query.get("hackathonId"),'in.("one","two")');
  assert.deepEqual(calculate(defaults).map(r=>r.award.percent),[0,0]);
});

test("dashboard uses the verified identity for a single scoped profile and role lookup", async t => {
  const calls = mockProvider(t, [["/rest/v1/users", [profile]]]);
  const result = await resolveDashboard("test");
  assert.equal(result.session.sub, profile.id);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].query.get("authUserId"), "eq." + user.id);
  assert.doesNotMatch(calls[1].query.get("select"), /passwordHash|zipPath|\*/);
});

test("dashboard rejects elevated test accounts and unknown roles", async t => {
  mockProvider(t, [adminRow, ["/rest/v1/users", [{...profile,role:"OTHER"}]]]);
  assert.equal(await resolveDashboard("test"),null);
  assert.equal(await resolveDashboard("test"),null);
});

const oldOrder = { ...attempt, paymentMode: "test", paymentId: null, createdAt: "2020-01-01T00:00:00Z", updatedAt: "2020-01-01T00:00:00Z" };
const ledger = "/rest/v1/registration_payment_orders";
const providerOrder = { id: payment.order_id, amount: 5000, currency: "INR", amount_paid: 0, status: "created" };
const refundRow = { ...oldOrder, status: "REFUND_REQUIRED", paymentId: payment.id };
const captured = { ...payment, amount_refunded: 0, refund_status: null };
const refund = { payment_id: payment.id, amount: 5000, currency: "INR", status: "processed" };

test("reject missing payment details and live orders before making any requests", async t => {
  const calls = paymentSetup(t, []);
  for (const key of ["amount","currency","id","order_id"]) {
    await assert.rejects(completePaidRegistration({ ...payment, [key]: null }), /INVALID_PAYMENT/);
  }
  assert.equal(await reconcileOrder({ ...oldOrder, paymentMode: "live" }), "review");
  process.env.TEST_SIGNUPS = "false";
  process.env.RAZORPAY_KEY_ID = "rzp_live_example";
  assert.equal(checkoutMode(), null);
  assert.equal(calls.length, 0);
});

test("only cron or a verified admin can reconcile", async t => {
  paymentSetup(t, [["/rest/v1/users", [profile]]]);
  assert.equal((await cron(request())).status, 403);
  assert.equal((await reconcile(authenticated())).status, 403);
});

test("close a stale attempt only after confirming no payment and claiming the unchanged row", async t => {
  const calls = paymentSetup(t, [
    ["/v1/orders/order_example", providerOrder], ["/v1/orders/order_example/payments", { count: 0, items: [] }],
    [ledger, [{}]],
  ]);
  assert.equal(await reconcileOrder(oldOrder), "closedUnpaid");
  const update = calls.at(-1);
  assert.equal(update.query.get("paymentMode"), "eq.test");
  assert.equal(update.query.get("paymentId"), "is.null");
  assert.equal(update.query.get("updatedAt"), "eq." + oldOrder.updatedAt);
  assert.equal(update.body.status, "FAILED");
});

test("an authorized payment is never closed as unpaid", async t => {
  const calls = paymentSetup(t, [
    ["/v1/orders/order_example", providerOrder],
    ["/v1/orders/order_example/payments", { count: 1, items: [{ ...payment, status: "authorized" }] }],
  ]);
  assert.equal(await reconcileOrder(oldOrder), "review");
  assert.equal(calls.length, 2);
});

for (const status of ["pending", "processed"]) {
  test("interrupted refund with provider status " + status + " is never resubmitted", async t => {
    const calls = paymentSetup(t, [
      ["/v1/payments/pay_example", { ...payment, status: "refunded", amount_refunded: 5000, refund_status: "full" }],
      ["/v1/payments/pay_example/refunds", { count: 1, items: [{ ...refund, status }] }], [ledger, [{}]],
    ]);
    assert.equal(await reconcileOrder(refundRow), status === "pending" ? "pending" : "refunded");
    assert.equal(calls.at(-1).body.status, status === "pending" ? "REFUNDING" : "REFUNDED");
    assert.ok(!calls.some(c => c.method === "POST"));
  });
}
for (const claimed of [true, false]) {
  test("retry interrupted refund only with exclusive claim " + claimed, async t => {
    const calls = paymentSetup(t, [
      ["/v1/payments/pay_example", captured], ["/v1/payments/pay_example/refunds", { count: 0, items: [] }],
      [ledger, claimed ? [{}] : []], ...(claimed ? [["/v1/payments/pay_example/refund", refund], [ledger, [{}]]] : []),
    ]);
    assert.equal(await reconcileOrder(refundRow), claimed ? "refunded" : "changed");
    assert.equal(calls.filter(c => c.method === "POST").length, Number(claimed));
  });
}

test("a missing payment mode fails closed", async t => {
  const calls = paymentSetup(t, []);
  assert.equal(await reconcileOrder({ ...oldOrder, paymentMode: undefined }), "review");
  assert.equal(calls.length, 0);
});

test("an unmatched signed capture is retried without recording delivery", async t => {
  const calls = paymentSetup(t, [["/rest/v1/razorpay_webhook_events", []], [ledger, []]]);
  const body = JSON.stringify({ event: "payment.captured", payload: { payment: { entity: payment } } });
  const res = await webhook(new Request("https://app.invalid/", { method: "POST", body, headers: {
    "x-razorpay-event-id": "unknown", "x-razorpay-signature": signature(body, process.env.RAZORPAY_WEBHOOK_SECRET),
  } }));
  assert.equal(res.status, 503);
  assert.ok(!calls.some(c => c.method === "POST"));
});

test("refund POST timeout after acceptance recovers without issuing a second refund", async t => {
  const calls = paymentSetup(t, [
    ["/v1/payments/pay_example", captured], ["/v1/payments/pay_example/refunds", { count: 0, items: [] }],
    [ledger, [{}]], ["/v1/payments/pay_example/refund", new Response(null,{ status: 504 })],
    ["/v1/payments/pay_example", { ...payment, status: "refunded", amount_refunded: 5000, refund_status: "full" }],
    ["/v1/payments/pay_example/refunds", { count: 1, items: [refund] }], [ledger, [{}]],
  ]);
  assert.equal(await reconcileOrder(refundRow), "review");
  assert.equal(await reconcileOrder(refundRow), "refunded");
  assert.deepEqual(calls.filter(c=>c.method==="POST").map(c=>c.refundKey), ["registration-pay_example"]);
});

test("a provider outage cannot start a refund or mark one processed", async t => {
  const calls = paymentSetup(t, [["/v1/payments/pay_example", new Response(null, {status:503})]]);
  await assert.rejects(reconcileOrder(refundRow), /Razorpay request failed/);
  assert.equal(calls.length, 1);
});

test("failed provider refunds stay available for review without resubmission", async t => {
  const calls = paymentSetup(t, [
    ["/v1/payments/pay_example", captured],
    ["/v1/payments/pay_example/refunds", { count: 1, items: [{...refund,status:"failed"}] }],
  ]);
  assert.equal(await reconcileOrder(refundRow), "review");
  assert.ok(!calls.some(c=>c.method==="POST"));
});

test("scheduled reconciliation reports provider errors and rotates the unresolved row", async t => {
  const calls = paymentSetup(t, [[ledger, []], [ledger, [{ ...refundRow, status: "REFUNDING" }]],
    ["/v1/payments/pay_example", new Response(null,{status:400})], [ledger,[{}]], [ledger,[]]]);
  assert.deepEqual(await reconcilePayments(), { providerHttp400: 1, error: 1 });
  assert.equal(calls[3].body.status, "REFUNDING");
  assert.equal(calls[3].query.get("updatedAt"), "eq." + refundRow.updatedAt);
  assert.equal(calls[1].query.get("paymentMode"), "eq.test");
  assert.ok(!calls.some(c=>c.method==="POST"));
});

test("INR 1 test checkout losing the last seat refunds once through a signed processed webhook", async t => {
  const orderRow = { ...oldOrder, amountPaise: 100 };
  const paid = { ...captured, amount: 100 };
  const processing = { ...orderRow, paymentId: paid.id, status: "REFUNDING" };
  const processed = { ...refund, amount: 100 };
  const events = "/rest/v1/razorpay_webhook_events";
  const calls = paymentSetup(t, [
    ["/rest/v1/users", [profile]], [ledger, [orderRow]], ["/v1/payments/pay_example", paid],
    [ledger, [orderRow]], ["/rest/v1/rpc/complete_paid_registration", { ok: false, error: "FULL_REFUND_REQUIRED" }],
    [ledger, [orderRow]], [ledger, [{ ...processing, status: "REFUND_REQUIRED" }]],
    ["/v1/payments/pay_example/refund", { ...processed, status: "pending" }], [ledger, [processing]],
    [events, []], [ledger, [processing]],
    ["/v1/payments/pay_example", { ...paid, status: "refunded", refund_status: "full", amount_refunded: 100 }],
    ["/v1/payments/pay_example/refunds", { count: 1, items: [processed] }],
    [ledger, [{ ...processing, status: "REFUNDED" }]], [events, [{ eventId: "refund-test" }]],
    [events, [{ eventId: "refund-test" }]],
  ]);
  const req = authenticated();
  req.json = async () => ({
    razorpay_order_id: paid.order_id, razorpay_payment_id: paid.id,
    razorpay_signature: signature(paid.order_id + "|" + paid.id, process.env.RAZORPAY_KEY_SECRET),
  });
  const response = await verify(req, params);
  assert.equal(response.status, 409);
  assert.match((await response.json()).error, /refund has been initiated/i);
  const body = JSON.stringify({ event: "refund.processed", payload: { refund: { entity: processed } } });
  const deliver = () => webhook(new Request("https://app.invalid/", { method: "POST", body, headers: {
    "x-razorpay-event-id": "refund-test", "x-razorpay-signature": signature(body, process.env.RAZORPAY_WEBHOOK_SECRET),
  } }));
  assert.equal((await deliver()).status, 200);
  assert.equal((await (await deliver()).json()).duplicate, true);
  assert.deepEqual(calls.filter(c => c.method === "PATCH").map(c => c.body.status),
    ["REFUND_REQUIRED", "REFUNDING", "REFUNDED"]);
  assert.deepEqual(calls.filter(c => c.path.endsWith("/refund")).map(c => c.body.amount), [100]);
});

test("alerts aggregate failures without identities and send one notification at the threshold", async t => {
  Object.assign(process.env, { SUPABASE_URL: "https://mock.invalid", SUPABASE_SERVICE_ROLE_KEY: "x".repeat(40),
    RESEND_API_KEY: "mock", ADMIN_EMAIL: "admin@example.test", SECURITY_ALERT_FROM: "alerts@example.test" });
  let count=0;
  const emails=[];
  t.mock.method(globalThis,"fetch",async (url,init)=>{
    if (url.startsWith("https://api.resend.com/")) {
      emails.push(JSON.parse(init.body));
      return Response.json({});
    }
    if (url.includes("rate_limit_counters")) return Response.json([{key:"monitor:login",count}]);
    assert.equal(JSON.parse(init.body).p_key,"monitor:login");
    return Response.json(++count);
  });
  for (let i=0; i<6; i++) await recordAlert("login");
  assert.equal(emails.length,1);
  assert.deepEqual(emails[0].to,["admin@example.test"]);
  assert.deepEqual(await readAlerts(),["Repeated failed sign-ins (6)"]);
});

test("operations alerts count admin, storage, database and aggregate download events", async t => {
  Object.assign(process.env, { SUPABASE_URL: "https://mock.invalid", SUPABASE_SERVICE_ROLE_KEY: "x".repeat(40),
    RESEND_API_KEY: "mock", ADMIN_EMAIL: "admin@example.test", SECURITY_ALERT_FROM: "alerts@example.test" });
  const counters = new Map();
  const emails = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    if (url.startsWith("https://api.resend.com/")) {
      emails.push(JSON.parse(init.body).subject);
      return Response.json({});
    }
    if (url.includes("rate_limit_counters")) return Response.json([...counters].map(([key,count])=>({key,count})));
    const {p_key:key}=JSON.parse(init.body);
    counters.set(key,(counters.get(key) ?? 0)+1);
    return Response.json(counters.get(key));
  });
  for (const kind of ["admin","storage","database"]) await recordAlert(kind);
  for (let i=0;i<19;i++) await recordAlert("downloads");
  assert.equal(emails.length,3);
  await recordAlert("downloads");
  await recordAlert("downloads");
  assert.equal(emails.length,4);
  assert.equal((await readAlerts()).length,4);
});
