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
hooks.deregister();

const email = "participant@example.test";
const input = { name: "Test Participant", email, password: "example-password" };
const user = { id: "identity", email, app_metadata: { test_signup: true } };
const session = { user, access_token: "access", refresh_token: "refresh" };
const profile = { id: "profile", email, role: "USER", authUserId: user.id };
const request = () => new Request("https://app.invalid/", { method: "POST", body: JSON.stringify(input) });
const params = { params: Promise.resolve({ id: "event" }) };
const authenticated = () => Object.assign(request(), { cookies: { get: () => ({ value: "access" }) } });

function mockProvider(t, responses) {
  Object.assign(process.env, {
    SUPABASE_URL: "https://mock.invalid", SUPABASE_ANON_KEY: "anon-placeholder",
    SUPABASE_SERVICE_ROLE_KEY: "x".repeat(40), ADMIN_EMAIL: "admin@example.test", TEST_SIGNUPS: "true",
  });
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, init = {}) => {
    const path = new URL(url).pathname;
    calls.push({ path, body: init.body && JSON.parse(init.body), method: init.method });
    if (path === "/rest/v1/rpc/consume_rate_limit") return Response.json(1);
    if (path === "/auth/v1/user") return Response.json(user);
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
