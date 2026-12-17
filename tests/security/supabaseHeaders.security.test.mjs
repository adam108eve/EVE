import test from "node:test";
import assert from "node:assert/strict";
import { supabaseHeaders } from "../../lib/supabase-headers.ts";

test("Supabase opaque keys only go in the apikey header", () => {
  for (const apikey of ["sb_publishable_example", "sb_secret_example"]) {
    assert.deepEqual(supabaseHeaders(apikey), { apikey });
    assert.deepEqual(supabaseHeaders(` "${apikey}" `), { apikey });
  }
});

test("legacy keys retain bearer compatibility and user sessions take precedence", () => {
  const legacy = "eyJexample.payload.signature";
  assert.deepEqual(supabaseHeaders(legacy), { apikey: legacy, Authorization: "Bearer " + legacy });
  for (const apikey of [legacy, "sb_publishable_example"]) {
    assert.deepEqual(supabaseHeaders(apikey, "user-token"), { apikey, Authorization: "Bearer user-token" });
    assert.throws(() => supabaseHeaders(apikey, ""));
  }
});

test("malformed keys fail without including secrets in the error", () => {
  for (const value of ["", "example\nheader", "example\\"]) {
    assert.throws(() => supabaseHeaders(value), { message: "Invalid Supabase API key format." });
  }
});
