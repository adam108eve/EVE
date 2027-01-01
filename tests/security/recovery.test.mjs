import test from "node:test";
import assert from "node:assert/strict";
import { snapshot, verify } from "../../scripts/recovery.mjs";

const env = { SUPABASE_URL: "https://khjuentytrxaxrjkeybp.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "fixture" };
const authUserId = "00000000-1111-2222-3333-444444444444";
const email = "example@example.invalid";
function fixture(options = {}) {
  let reads = 0;
  return async (url, init) => {
    assert.equal(init.redirect, "error");
    const { pathname } = new URL(url);
    if (pathname.startsWith("/auth/")) return Response.json({
      id: authUserId, email: options.email ?? email, app_metadata: {test_signup: true},
      user_metadata: {secret: "omit-me"}, access_token: "omit-me", encrypted_password: "omit-me",
      identities: [{provider: "email", identity_data: {private: "omit-me"}}],
    });
    if (pathname.startsWith("/storage/")) {
      assert.equal(pathname, "/storage/v1/object/submissions/event/test.zip");
      return new Response(options.bytes ?? "abcd");
    }
    const table = pathname.split("/").pop();
    let rows = [];
    if (table === "users") rows = [{id:"user", authUserId, email, name:options.drift ? ++reads : 1}];
    if (table === "submissions") rows = [{id:"sub", registrationId:"r", zipPath:options.path ?? "supabase:event/test.zip",zipSize:4}];
    if (table === "registrations") rows = [{id:"r", userId:"user", hackathonId:"event"}];
    if (table === "hackathons") rows = [{id:"event"}];
    return Response.json(rows,{headers:{"content-range":"0-0/"+(options.partial ? 20 : rows.length)}});
  };
}
test("backup retains test-only identity and exact private bytes without auth secrets",async()=>{
  const data=await snapshot(env,fixture());
  assert.ok(!JSON.stringify(data).includes("omit-me"));
  assert.equal(data.identities[0].testOnly,true);
  assert.equal(Buffer.from(data.files[0].content,"base64").toString(),"abcd");
  data.files[0].content="YWJjZQ==";
  assert.throws(()=>verify(data));
});
for(const [name,opts] of Object.entries({mismatch:{email:"other@example.invalid"},short:{bytes:"x"},
  oversized:{bytes:"abcde"},traversal:{path:"supabase:event/../bad.zip"},partial:{partial:true},drift:{drift:true}})){
  test("reject inconsistent backup "+name,async()=>assert.rejects(snapshot(env,fixture(opts)),/inconsistent snapshot/));
}
