# Security Audit

## Scope and approach

Reviewed all tracked application, library, Prisma, Supabase SQL, and project configuration files in the repository. Focused on OWASP Top 10, API Security Top 10, and relevant OWASP ASVS Level 2 areas: authentication/session management, access control, input handling, file handling, sensitive data, security configuration, and dependencies/CI. Manual source review and the security regression tests were run locally. No production or staging system was contacted.

## Architecture and controls observed

- Next.js 16.4.6, TypeScript, React 19, Prisma 6, PostgreSQL on Supabase, Supabase Auth and private Storage; AWS S3 remains in compatibility code for legacy files.
- Auth uses Supabase access/refresh tokens in `HttpOnly`, `SameSite=Strict` cookies and optional `Secure`; `lib/auth.ts` validates tokens with Supabase and reads the current role from PostgreSQL.
- API schemas use Zod. Admin handlers perform DB-backed `ADMIN` checks. Participant submission lookups are scoped by user and hackathon. Registration has a unique `(userId, hackathonId)` constraint.
- Uploads use server-side storage credentials, a private bucket, a 50 MiB selected-file limit, `.zip` extension and ZIP central-directory checks that reject traversal paths, symlinks, encryption, unsupported compression, ZIP64, and suspicious expansion. Upload rate limiting uses an atomic Postgres counter and HMAC-keyed request identity.
- `supabase/secure.sql` enables RLS and makes the submissions bucket private. The server Prisma connection is intentionally privileged; the setup SQL additionally grants `CREATEDB`.
- No external URL-fetching functionality, archive extraction, shell execution, client database SDK, CI workflow, or dependency update configuration was present at review start.

## Findings

| ID | Severity | Finding and evidence | Remediation/status | Verification |
|---|---|---|---|---|
| SA-01 | Medium | `prisma/seed.ts` printed `ADMIN_PASSWORD` to console. Seed and CI/deployment logs could disclose an admin credential. | Removed password output. **Fixed in source.** Rotate any real password previously present in retained logs. | Source inspection; lint; no credential printed by updated line. Full seed was not run because it writes database state. |
| SA-02 | Low | `app/login/page.tsx` used raw `redirect` query value in `router.push`, enabling external navigation after successful sign-in. | Added `lib/safeRedirect.ts` restricting navigation to same-origin paths. **Fixed and unit-tested.** | Three local tests cover allowed route, external/protocol-relative URL, malformed forms. |
| SA-03 | Medium | `app/api/hackathons/[id]/register/route.ts` counted and created in a transaction without locking the capacity row; concurrent distinct users could exceed `maxRealParticipants`. | Lock hackathon row with `FOR UPDATE` during the check/create transaction. **Fixed in source; database concurrency behavior needs isolated PostgreSQL verification.** | Source review only; no test DB configured. |
| SA-04 | Medium | `app/api/hackathons/[id]/submit/route.ts` deleted an existing ZIP before writing its replacement and DB reference; storage or DB failure could lose the valid submission. | Upload and commit replacement first, then delete prior ZIP; cleanup the new object if DB update fails. **Fixed in source.** | Source review; external storage/DB fault-injection not run. |
| SA-05 | Medium | `proxy.ts` relied on `SameSite=Strict` without checking request Origin. A hostile sibling subdomain is same-site and can submit a simple form request to the multipart upload API with the victim's cookies. | Added exact same-origin validation for unsafe `/api/` requests, including rejecting absent/opaque/malformed Origin values. **Fixed in source and unit-tested.** | Tests exercise safe methods, same-origin mutation, and absent/null/malformed/sibling origins; no browser or staging test. |
| SA-06 | Medium | `supabase/prisma-role.sql` creates the app DB user with `BYPASSRLS CREATEDB`. `CREATEDB` is not least privilege for application runtime. | Documented for operator review. Existing role grants are not changed because the SQL script is a manual live-database setup operation and production changes are out of scope. **Open.** | SQL source inspection; actual deployed grants unknown. |
| SA-07 | Medium | `app/api/hackathons/[id]/submit/route.ts` calls `req.formData()` before checking the selected file size; an oversized multipart body can consume memory before the 50 MiB check. `Content-Length` is not a substitute for an upstream-enforced body limit. | Configure strict host request-size/concurrency limits and verify framework/platform buffering behavior; consider streaming multipart parsing if supported. **Open, deployment-dependent.** | No staging host/body-limit configuration available. |
| SA-08 | Medium | Login, registration, and upload rate limits use forwarding headers (`x-real-ip` / `x-forwarded-for`) whose trust depends on proxy sanitization. | Configure the trusted edge to overwrite inbound client-IP headers and test rate limiting through that edge. **Open, conditional.** | Host and proxy configuration unavailable; no external rate test run. |
| SA-09 | Informational | No CI/security workflow or automated dependency-update configuration existed initially. A clean `npm ci` initially failed because `package-lock.json` omitted a package required by the manifest resolution. | Reconciled lock and added security workflow and Dependabot configuration. **Fixed in repository; pipeline activation and result review are pending.** | `npm audit --audit-level=high` returned 0 vulnerabilities after patch and transitive updates. |
| SA-10 | Low | Public list `status` is cast directly to a Prisma enum and some text fields have no upper bound; malformed values can cause 500 responses or oversized persisted content if exposed to admin-authenticated requests. | Rank assignment arrays now cap at 10,000; add enum query validation and text limits in follow-up. **Open, low confidence/impact.** | Manual review only. No direct injection sink identified. |
| SA-11 | Medium | Legacy local file reads/deletes constructed paths directly from stored `zipPath` without enforcing an uploads-directory boundary. Exploitation requires a manipulated database value; normal routes create these paths server-side. | Added canonical path validation under `uploads/` and regression tests. **Fixed in source.** | Tests verify in-root paths and reject traversal/root paths; no filesystem integration test. |
| SA-12 | Informational | Semgrep's Trail of Bits/Elttam rules flagged `app/api/auth/register/route.ts:27` as possible Prisma operator injection. | **False positive after source review.** `registerSchema` validates `email` as a string, code normalizes it, and Prisma uses explicit `equals`; attacker-controlled object operators cannot reach the query. No code change needed. | Reviewed the schema and query at source; Semgrep rerun still reports this low-confidence pattern. |
| SA-13 | Low | Semgrep flagged both Dependabot ecosystems for lacking an explicit update cooldown. GitHub currently applies a default 3-day cooldown for version updates, but an explicit longer policy was absent. | Added `cooldown.default-days: 7` to npm and GitHub Actions update entries. **Fixed and rescanned.** GitHub documents that cooldown does not delay security updates. | Full Semgrep rerun no longer reports `.github/dependabot.yml`; see `static_analysis_semgrep_1/scans.json`. |

## Areas reviewed without confirmed findings

- SQL: Prisma parameterization and tagged `$queryRaw` usage; no string-concatenated SQL found.
- XSS: React renders database strings as text; no `dangerouslySetInnerHTML` found. A CSP and response headers were added. CSP still allows inline script/style for compatibility, reducing XSS mitigation strength.
- CSRF: session cookies use `SameSite=Strict` and unsafe API methods require a matching Origin. Requests without Origin are rejected. Verify that the production host exposes the canonical request origin consistently.
- Authorization/IDOR: API mutations check current session and admin role; participant submission GET is scoped to authenticated user; ZIP download is admin-only.
- SSRF/path traversal: no server-side fetch of participant-supplied URLs; repository URL is rendered as a link. ZIP paths are server-generated for new uploads; legacy local paths are constrained under `uploads/`.
- Auth: registration checks duplicate addresses and identity linking; enumeration via registration conflict is possible. Login responses are generic. Legacy bcrypt migration uses bcrypt verification and Supabase Auth.
- Secrets: `.env*` is ignored except `.env.example`; example values are placeholders. Local secret scanning was not run, so history and ignored local files are not attested.

## Verification limits

- `npm run test:security`: passed, 7 tests.
- `npm run lint`: passed with no warnings after removing the unused `PutObjectCommand` import.
- `npm run build`: passed with Next.js 16.4.6 and generated Prisma Client.
- `npm audit --audit-level=moderate`: last successful run returned 0 known vulnerabilities after Next.js/Zod updates and compatible Prisma config overrides. A final rerun was blocked because this environment could not resolve `registry.npmjs.org`; rerun in network-enabled CI.
- Semgrep 1.187.0 OSS run-all completed: 11 scans succeeded, 0 failed, 0 skipped, 0 partial; merged SARIF contains 2 unique low-confidence Prisma query findings manually reviewed as false positives. `p/nextjs` covered no files; GitHub Actions was the only unscoped language ruleset. Results and raw scans are in `static_analysis_semgrep_1/`. Pro was unavailable because login/token credentials were not configured. CI is configured for CodeQL and Gitleaks, but this local run did not execute GitHub workflows.
- No auth/provider/DB/storage integration, browser UX, staging, role matrix, ZIP malware, or disaster-recovery tests were run.
