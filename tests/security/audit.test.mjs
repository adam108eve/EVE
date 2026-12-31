import { test } from "node:test";
import assert from "node:assert/strict";
import { clientIp, boundedBody, reserveUpload } from "../../lib/limits.ts";
import { policy } from "../../lib/policy.ts";
import { offsite } from "../../scripts/offsite.mjs";
import { requestRecovery, changeRecoveredPassword } from "../../lib/supabase-auth.ts";

test("only a single edge-assigned address selects a rate bucket", () => {
  const h = new Headers({"x-forwarded-for":"192.0.2.1","x-real-ip":"192.0.2.1"});
  assert.equal(clientIp(h,true),"unknown");
  h.set("x-vercel-forwarded-for","192.0.2.2, 192.0.2.1");
  assert.equal(clientIp(h,true),"unknown");
  h.set("x-vercel-forwarded-for","192.0.2.2");
  assert.equal(clientIp(h,true),"192.0.2.2");
  assert.equal(clientIp(h,false),"unknown");
});

test("script policy requires fresh nonces for inline execution", () => {
  const directive = policy("unique").split(";")[1];
  assert.match(directive,/'nonce-unique'/);
  assert.doesNotMatch(directive,/unsafe-inline/);
  assert.notEqual(policy("other"),policy("unique"));
});

test("bounded streaming rejects oversize and stalled inputs, and upload slots can be reused", async () => {
  await assert.rejects(boundedBody(new Response("123"),2),{status:413});
  await assert.rejects(boundedBody(new Response(new ReadableStream()),2,5),{status:408});
  assert.equal((await boundedBody(new Response("ab"),2)).toString(),"ab");
  const first=reserveUpload("a"), second=reserveUpload("b");
  assert.equal(reserveUpload("a"),null);
  assert.equal(reserveUpload("c"),null);
  first(); second(); reserveUpload("c")();
});

test("recovery exchanges PKCE server-side and signs out after password change", async t => {
  process.env.SUPABASE_URL="https://example.test";
  process.env.SUPABASE_ANON_KEY="mock";
  process.env.SUPABASE_SERVICE_ROLE_KEY="private";
  const calls=[];
  t.mock.method(globalThis,"fetch",async (url,init)=>{
    assert.equal(init.headers.apikey,"mock");
    calls.push([url,init]);
    return Response.json({user:{id:"fake"},access_token:"session"});
  });
  await requestRecovery("example@example.test","challenge");
  await changeRecoveredPassword("code","verifier","example-password");
  assert.equal(new URL(calls[0][0]).searchParams.get("redirect_to"),"https://eve-snowy.vercel.app/login");
  assert.equal(JSON.parse(calls[0][1].body).code_challenge_method,"s256");
  assert.equal(JSON.parse(calls[1][1].body).code_verifier,"verifier");
  assert.equal(calls[2][1].method,"PUT");
  assert.equal(calls[2][1].headers.Authorization,"Bearer session");
  assert.match(calls[3][0],/logout$/);
});

test("encrypted copy checks bucket privacy, round trip and scoped retention", async () => {
  const env={EVE_STAGING_KEY:"sb_secret_"+"mock"};
  const name="eve-20261220-000000-0000000.dpapi";
  const old="eve-20250101-000000-0000000.dpapi.0";
  const objects=new Map();
  let deleted, isPublic=true;
  const request=async (url,init)=>{
    assert.equal(new URL(url).hostname,"lrwzfqwigfhyazevycao.supabase.co");
    if(url.includes("/bucket/")) return Response.json({public:isPublic});
    if(url.includes("/list/")) return Response.json([old,"foreign"].map(name=>({name,created_at:"2025-01-01"})));
    if(init.method==="DELETE") deleted=JSON.parse(init.body).prefixes;
    if(init.method==="POST") objects.set(url,init.body);
    return new Response(objects.get(url));
  };
  const bytes=Buffer.alloc(4200000,1);
  await assert.rejects(offsite(env,name,bytes,request),/Private/);
  assert.equal(objects.size,0);
  isPublic=false;
  await offsite(env,name,bytes,request);
  assert.deepEqual(deleted,[old]);
  assert.deepEqual(await offsite(env,name,undefined,request),bytes);
  objects.set([...objects.keys()][0],Buffer.from("bad"));
  await assert.rejects(offsite(env,name,undefined,request),/verification/);
});

test("login callback forwards only the one-time code to local recovery", async () => {
  const { proxy } = await import("../../proxy.ts");
  const { NextRequest } = await import("next/server");
  const code="sample-recovery-code-123";
  const res=await proxy(new NextRequest("https://example.test/login?code="+code+"&redirect=https://foreign.test"));
  assert.equal(res.headers.get("location"),"https://example.test/recover?code="+code);
  assert.equal(res.headers.get("cache-control"),"no-store");
});
