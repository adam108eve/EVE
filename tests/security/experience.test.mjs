import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { priority, timing, entry, ist } from "../../lib/eventDisplay.ts";

test("discovery puts the nearest live deadline first and closed events last",()=>{
  const rows = ["ENDED","UPCOMING","LIVE","LIVE"].map((status,i)=>({
    status, startAt:"2026-01-01T00:00:00Z", endAt:"2026-01-0"+(7-i)+"T18:30:00Z",
  })).sort(priority);
  assert.equal(rows[0].endAt,"2026-01-04T18:30:00Z");
  assert.deepEqual(rows.map(e=>e.status),["LIVE","LIVE","UPCOMING","ENDED"]);
  assert.match(timing(rows[0]),/^Submit by .*IST$/);
  assert.match(timing(rows[2]),/^Starts .*IST$/);
  assert.equal(timing(rows[3]),"Closed");
  assert.match(ist("2026-01-04T18:30:00Z"),/^5 Jan 2026/);
  assert.equal(entry({registrationFeePaise:1250}),"₹12.5 test entry");
});

test("private order history scopes each request and excludes provider identifiers",async()=>{
  const code=await readFile("lib/testOrders.ts","utf8");
  assert.match(code,/await getSession\(\)/);
  assert.match(code,/session\.role\s*!==\s*"ADMIN"/);
  assert.match(code,/userId:\s*"eq\."\s*\+\s*session\.sub/);
  assert.match(code,/paymentMode:\s*"eq\.test"/);
  assert.doesNotMatch(code,/orderId|paymentId|signature|select:\s*"\*"/);
});

test("the submission page checks event membership before rendering a private previous version",async()=>{
  const code=await readFile("app/(arena)/hackathons/[id]/submit/page.tsx","utf8");
  assert.match(code,/userId:\s*session\.sub,\s*hackathonId:\s*id/);
  assert.doesNotMatch(code,/zipPath|adminFeedback|score/);
  assert.match(code,/!registration\s*\|\|\s*event\.status\s*!==\s*"LIVE"/);
});
