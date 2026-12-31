import assert from "node:assert/strict";
import test from "node:test";
import { safeRedirectPath } from "../../lib/safeRedirect.ts";

test("allows same-origin protected page redirects", () => {
  assert.equal(safeRedirectPath("/admin?tab=users#top"), "/admin?tab=users#top");
});

test("defaults when redirect is missing or points to another origin", () => {
  assert.equal(safeRedirectPath(null), "/dashboard");
  assert.equal(safeRedirectPath("https://attacker.example/collect"), "/dashboard");
  assert.equal(safeRedirectPath("//attacker.example/collect"), "/dashboard");
});

test("rejects protocol-relative and malformed external redirect forms", () => {
  assert.equal(safeRedirectPath("\\\\attacker.example\\collect"), "/dashboard");
  assert.equal(safeRedirectPath("javascript:alert(1)"), "/dashboard");
});

test("preserves the chosen event and rejects paths that normalize to a network path", () => {
  assert.equal(safeRedirectPath("/hackathons/example/submit"), "/hackathons/example/submit");
  assert.equal(safeRedirectPath("/a/..//other.invalid"), "/dashboard");
  assert.equal(safeRedirectPath("https://internal.invalid//other.invalid"), "/dashboard");
});
