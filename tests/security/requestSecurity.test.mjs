import assert from "node:assert/strict";
import test from "node:test";
import { isSameOriginRequest } from "../../lib/requestSecurity.ts";

const url = "https://platform.example/api/hackathons/1/submit";

test("allows safe methods and same-origin mutations", () => {
  assert.equal(isSameOriginRequest("GET", null, url), true);
  assert.equal(isSameOriginRequest("POST", "https://platform.example", url), true);
});

test("rejects missing, null, malformed, and sibling origins for mutations", () => {
  assert.equal(isSameOriginRequest("POST", null, url), false);
  assert.equal(isSameOriginRequest("POST", "null", url), false);
  assert.equal(isSameOriginRequest("POST", "not a URL", url), false);
  assert.equal(isSameOriginRequest("POST", "https://evil.platform.example", url), false);
});
