# Threat Model

## Executive summary

This is an internet-facing hackathon service. Its highest-value assets are Supabase Auth credentials and refresh tokens, the PostgreSQL data and server-side service credentials, participant ZIPs, and administrator-controlled scoring and publication state. Server-side role checks, owner-scoped submission queries, private storage, strict cookies, same-origin mutation checks, Zod schemas, and atomic rate-limit buckets are present. The review found and fixed an external post-login redirect, admin-password logging, a registration-cap race, unsafe replacement ordering, and missing same-origin checks; remaining exposure depends on host proxy/body limits and production configuration.

## Scope and assumptions

- In scope: the full repository, including Next.js routes and pages, Prisma schema and scripts, Supabase SQL, storage compatibility code, and dependency/build configuration.
- Assumed deployment: public HTTPS Node.js hosting with Supabase Postgres, Auth, and private Storage. README says a Node host is required; the actual host, edge/WAF, DNS, backup settings, and CI provider are not present here.
- Assumed data: account email/name/institution, authentication tokens, submitted source archives and repository URLs, judge feedback, scores, registrations, and admin configuration.
- Not performed: production or staging probing, live Supabase access, infrastructure review, credential rotation, or dependency vulnerability database lookups.
- Open questions: what trusted reverse proxy supplies client IP headers? What request-body limits and WAF/rate controls exist at the host? Are database backups encrypted and restore-tested? Is email confirmation required in production?

## System model

### Primary components

- Next.js 16 App Router pages and route handlers, TypeScript/React; `proxy.ts` refreshes Supabase sessions and redirects unauthenticated protected-page requests.
- `lib/auth.ts` validates access tokens by calling Supabase Auth and resolves the local PostgreSQL profile and current role.
- Prisma/PostgreSQL stores users, hackathons, registrations, submissions, scores, announcements, and rate-limit buckets.
- Supabase Auth manages identities and sessions. Supabase Storage contains private ZIPs. AWS S3 is a legacy read/delete integration for older submissions.
- GitHub Actions, dependency update automation, and configured hosting were absent before this change; see CI configuration added in `.github/`.

### Data flows and trust boundaries

- Browser → Next.js pages/API (HTTPS): credentials, cookies, JSON, query parameters, and multipart ZIP uploads. Unsafe API methods require a matching Origin; schemas validate many JSON fields; upload checks a 50 MiB file size and ZIP signature; authentication is server validated. Rate limits depend on host-provided IP headers.
- Next.js → Supabase Auth (HTTPS): password sign-in/sign-up, refresh tokens, user validation, admin identity migration/rollback. Secrets are server environment variables; requests disable caching.
- Next.js/Prisma → PostgreSQL (database TLS/URL depends on host configuration): account records, roles, registrations, evaluations, submissions metadata, and hashed rate-limit keys. App routes enforce roles and ownership. SQL enables RLS, while the dedicated Prisma role has `BYPASSRLS` in the setup script.
- Next.js → Supabase Storage (HTTPS): ZIP object writes, reads, and deletes with a server-side service key. The bucket is private and accepts ZIP MIME metadata up to 50 MiB; file content is not extracted by this app.
- Next.js → legacy local/S3 storage: compatibility reads/deletes for old submission paths. Historical data and filesystem/credential configuration are outside this repository.
- GitHub workflow → npm registry and GitHub action repositories: locked dependency install and security jobs; workflow permissions are read-only.

### Diagram

```mermaid
flowchart LR
  Browser["Participant or admin browser"] --> Web["Next.js app and API"]
  Web --> Auth["Supabase Auth"]
  Web --> DB["PostgreSQL via Prisma"]
  Web --> Store["Private Supabase Storage"]
  Web --> Legacy["Legacy S3 or local files"]
  CI["GitHub Actions"] --> Repo["Repository and lockfile"]
  CI --> Registry["npm registry"]
```

## Assets and security objectives

| Asset | Why it matters | Security objective |
|---|---|---|
| Supabase service key, DB URLs, AWS credentials | Broad control of auth/storage/database resources | Confidentiality, integrity |
| Session and refresh cookies | Account impersonation and privilege misuse | Confidentiality, integrity |
| User identity/profile and email | Privacy and account recovery | Confidentiality, integrity |
| Submission ZIPs and repository links | Participant intellectual property and malware exposure to judges | Confidentiality, integrity |
| Admin role, evaluations, rankings, publication flags | Competition integrity and trust | Integrity, availability |
| Registration slots and rate-limit table | Fair access and service availability | Integrity, availability |
| Source, lockfile, CI workflow and deployed build | Software supply-chain integrity | Integrity, availability |

## Attacker model

### Capabilities

- An unauthenticated internet user can call public pages and APIs, submit credentials, and attempt registration.
- An authenticated participant can manipulate their own requests and upload content, but should not read other participants' records or administer the platform.
- A compromised participant account can act as that participant. A stolen admin session or server secret can exercise the corresponding broad privilege.
- A malicious dependency or compromised CI credential could alter build artifacts or expose CI-accessible secrets.

### Non-capabilities

- The attacker is not assumed to control Supabase, the hosting provider, GitHub organization settings, or an administrator's workstation.
- No SQL injection, arbitrary file extraction, or SSRF was confirmed from the reviewed code. ZIP archives are stored and downloaded, not extracted or parsed by application code.
- No production/staging environment or real credentials were supplied for live validation.

## Entry points and attack surfaces

| Surface | How reached | Trust boundary | Notes | Evidence |
|---|---|---|---|---|
| Login and registration | Public POST requests | Browser → app → Auth/DB | Password schemas and DB-backed rate limit; registration error reveals duplicate email | `app/api/auth/*/route.ts`, `lib/rateLimit.ts` |
| Session refresh and protected pages | Cookies on normal requests | Browser → proxy → Auth | HttpOnly/SameSite strict cookies; proxy refreshes nearing-expiry tokens; page/API helpers revalidate with Auth | `proxy.ts`, `lib/auth.ts` |
| Public browse APIs | GET plus query parameters | Browser → app → DB | Public hackathon, announcement, leaderboard reads | `app/api/hackathons/**`, `app/api/announcements/route.ts` |
| Registration | Authenticated POST/GET | Participant → app → DB | Unique per-user registration and per-hackathon capacity | `app/api/hackathons/[id]/register/route.ts` |
| Submission upload/read | Authenticated multipart/GET | Participant → app → private storage/DB | Registration ownership, size, extension/signature checks | `app/api/hackathons/[id]/submit/route.ts`, `lib/storage.ts` |
| Admin operations | Authenticated admin routes | Session/DB role → privileged DB actions | Hackathon edits, evaluations, rankings, publication, download | `app/api/admin/**`, `app/api/hackathons/**/route.ts` |
| ZIP download | Admin GET | Admin → app → private/legacy storage | Requires live database role, but content is not malware-scanned | `app/api/admin/hackathons/[id]/submissions/[submissionId]/download/route.ts` |
| Seed and migration scripts | Operator command | Operator environment → Auth/DB/storage | Seeding and legacy file migration use powerful server credentials | `prisma/seed.ts`, `prisma/migrate-submissions.ts` |
| CI and dependency updates | Push, PR, schedule | GitHub → runner → npm/actions | Workflows use read-only token permissions and action pins | `.github/workflows/security.yml`, `.github/dependabot.yml` |

## Top abuse paths

1. Attacker crafts `login?redirect=https://attacker`; after valid login, browser leaves the app for a phishing site. Fixed by restricting destinations to same-origin paths.
2. Someone with CI/terminal log access reads an admin password printed by seeding and uses it to sign in. Password logging is removed; rotate any credential previously exposed in logs.
3. Multiple participants concurrently read a free slot and register, exceeding the configured cap. Registration now locks the hackathon row while checking/creating.
4. A participant uploads a replacement; the old file is deleted before the new upload or DB write succeeds, losing their valid submission. The route now switches metadata first and cleans the old object afterward.
5. A participant sends repeated large multipart requests to consume app memory/storage. App caps the selected file at 50 MiB and rate limits by IP key, but host-level request-body, concurrency, and proxy trust settings remain unverified.
6. An attacker obtains a server DB URL and uses its broad Prisma role to alter data, create a database, or bypass RLS. The setup SQL grants `BYPASSRLS` and `CREATEDB`; keep credentials private and reduce privileges where operationally possible.
7. A user probes resource IDs against submission/admin endpoints. Current route handlers resolve the current role and query participant submissions by current user ID; continue requiring equivalent checks for new routes.
8. An attacker controlling a sibling subdomain submits an authenticated simple form POST to the upload route. `SameSite=Strict` can still send cookies for a same-site origin; unsafe API calls now require a matching Origin.

## Threat model table

| Threat ID | Threat source | Prerequisites | Threat action | Impact | Impacted assets | Existing controls (evidence) | Gaps | Recommended mitigations | Detection ideas | Likelihood | Impact severity | Priority |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| TM-001 | Unauthenticated attacker | Victim completes a login on an attacker-crafted URL | Abuse an open redirect after login | Phishing and user trust loss | User accounts | SameSite cookies; `lib/safeRedirect.ts` rejects external destinations | No live browser test | Keep redirect path same-origin; regression tests cover external forms | Alert on unusual external navigation reports | Medium | Low | low |
| TM-002 | Log reader or CI user | Seed command runs with a real admin password | Read password from process logs and take over the admin account | Admin takeover and competition-state changes | Admin identity, rankings, submissions | Seed output no longer prints credentials | Prior logs may retain old output | Restrict log access/retention; rotate any password exposed in logs | Review CI log access and admin sign-ins | Low | High | medium |
| TM-003 | Multiple authenticated participants | A hackathon has a slot near capacity | Race concurrent count-then-create registration requests | Capacity cap bypass and unfair access | Registration state | Per-user/hackathon unique constraint; row lock added around check/create | Database concurrency fix needs real PostgreSQL integration verification | Retain lock and unique constraint; load-test in isolated DB | Alert on count exceeding configured cap | Medium | Medium | medium |
| TM-004 | Authenticated participant or network fault | User submits a valid existing project and replacement | Trigger failure while replacing a ZIP | Loss of submitted work | Submission archives and metadata | Replacement now uploads/updates before deleting old file | Orphan cleanup is best-effort; no storage fault-injection integration test | Monitor failed uploads/orphan objects; periodically reconcile | Storage 4xx/5xx and DB upsert error metrics | Medium | Medium | medium |
| TM-005 | Remote unauthenticated user | Host accepts large bodies/concurrency without upstream cap | Send multipart requests to exhaust memory or storage | Service degradation and cost | App availability and storage | Auth, per-IP rate buckets, 50 MiB file check | `formData()` parses body before selected file size check; host limits unknown | Configure host body and concurrency caps; test bounded multipart handling; add WAF/DDoS rules | 413 rates, memory, upload traffic, storage growth | Medium | Medium | medium |
| TM-006 | Attacker with server secret | DB connection string or service credentials compromised | Use Prisma DB role and service key to bypass app authorization/RLS | Broad data exposure and tampering | Database, Auth, files | Server-side env; private bucket; route-level role checks | DB role has `BYPASSRLS` and `CREATEDB`; service key bypasses storage RLS | Reduce DB role privileges where Prisma workflow permits; rotate compromised keys; isolate secrets | Provider audit logs and anomalous role/key use | Low | High | medium |
| TM-007 | Malicious participant | Attacker has own normal account | Try IDOR against another submission or admin APIs | Data leak or privileged changes if a new route omits checks | ZIPs, PII, rankings | Admin role checks; participant queries scoped to `session.sub` | Security review must be repeated for every new route; live authorization tests absent | Use route-level ownership checks and 401/403 regression tests | Log repeated forbidden ID probes | Medium | High | medium |
| TM-008 | Supply-chain attacker | Malicious or vulnerable npm package/action enters build | Exploit install/build/runtime or alter artifact | Service compromise | Build, secrets, runtime data | Clean `npm ci`, npm audit with zero findings, pinned actions, and added CI scan workflow | GitHub workflows require repository activation and review | Require CI; review lockfile and action pins; enable Dependabot alerts | Review npm/GitHub alerts and workflow changes | Low | High | medium |
| TM-009 | Attacker controlling a sibling origin | Victim has an active session and attacker can host content on a sibling subdomain | Submit cookie-authenticated unsafe form request | Unauthorized registration or submission changes | Session and submission state | Strict cookies; API mutations require a matching Origin | No live browser test against deployed proxy/origin setup | Retain exact origin check; test all mutation routes in staging | Alert on rejected origins and mutation spikes | Low | Medium | low |

## Criticality calibration

- **Critical:** unauthenticated remote code execution, signing/service credential exposure, or broad cross-user/private ZIP exfiltration. No confirmed example in this review.
- **High:** reproducible admin takeover, cross-account data exposure at scale, or unauthorized alteration of competition results. No confirmed runtime finding remains at this level.
- **Medium:** leak conditional on operator logs, bounded resource exhaustion, capacity race, or excessive DB role privileges. TM-002 through TM-008 cover these conditional/review findings.
- **Low:** phishing redirect or isolated input robustness issues with no direct privilege/data impact. TM-001 is fixed in code and covered by tests.

## Focus paths for security review

| Path | Why it matters | Related Threat IDs |
|---|---|---|
| `proxy.ts`, `lib/auth.ts`, `lib/supabase-auth.ts` | Session validation, refresh, Origin enforcement, and role resolution | TM-006, TM-007, TM-009 |
| `app/api/auth/` | Credential handling, registration, migration, and rate limits | TM-002, TM-006 |
| `app/api/hackathons/[id]/submit/route.ts`, `lib/storage.ts` | Untrusted multipart data and private ZIP lifecycle | TM-004, TM-005, TM-007 |
| `app/api/hackathons/[id]/register/route.ts` | Capacity invariant under concurrent writes | TM-003 |
| `app/api/admin/` | Privileged writes and ZIP downloads | TM-006, TM-007 |
| `supabase/prisma-role.sql`, `supabase/secure.sql`, `prisma/schema.prisma` | DB authority boundaries, RLS and data relations | TM-006 |
| `next.config.ts`, `.github/workflows/`, `package-lock.json` | Browser defenses and supply-chain controls | TM-005, TM-008 |

## Notes on use

This is repository-based risk analysis, not a penetration test or cloud configuration attestation. Validate assumptions about the public host, trusted forwarded headers, Postgres grants, storage policies, backup recovery, and provider log retention before treating conditional threats as closed.
