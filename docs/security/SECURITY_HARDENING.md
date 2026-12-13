# Security Hardening

## Implemented in this change

- Same-origin login redirect allowlist and regression coverage in `lib/safeRedirect.ts` and `tests/security/safeRedirect.test.ts`.
- Origin enforcement on unsafe API requests to prevent CSRF from hostile sibling subdomains, with regression coverage in `tests/security/requestSecurity.test.mjs`.
- Legacy local-file path confinement under `uploads/` with regression coverage in `tests/security/localStoragePath.test.mjs`.
- Removed admin password from seed logs in `prisma/seed.ts`.
- Serialize per-hackathon registration capacity checks with a row lock in `app/api/hackathons/[id]/register/route.ts`.
- Preserve existing submission ZIP until the replacement upload and DB update succeed in `app/api/hackathons/[id]/submit/route.ts`.
- Added Content Security Policy and defensive response headers; disabled `X-Powered-By` in `next.config.ts`.
- Reconciled the npm lockfile, added security tests, GitHub security workflow, Dependabot updates, repository disclosure policy, and persistent agent requirements.
- Set explicit 7-day Dependabot version-update cooldowns for npm and GitHub Actions after Semgrep identified missing explicit cooldown configuration. GitHub documents a default 3-day cooldown for version updates; the explicit setting defines project policy, and cooldowns do not delay security updates ([GitHub Dependabot options](https://docs.github.com/en/code-security/reference/supply-chain-security/dependabot-options-reference#cooldown)).
- Updated Next.js and Zod to patched releases and pinned patched Prisma config transitive dependencies; clean install and npm audit report no known vulnerabilities.

## Findings requiring operator action

1. Review actual PostgreSQL privileges for the `prisma` runtime identity. `supabase/prisma-role.sql` currently grants `BYPASSRLS` and `CREATEDB` and broad rights in `public`. Remove unnecessary database creation privileges after checking Prisma's migration/setup requirements. Keep migration credentials separated from runtime credentials where the host allows it. Do not run SQL grant changes against production without approval and a backup.
2. Enforce an edge request-body limit just above 50 MiB plus multipart overhead, with bounded concurrency and request timeouts. The application parses `formData()` before checking the selected file size; verify the actual deployed adapter's buffering limits.
3. Ensure the trusted proxy strips client-provided forwarding headers and supplies a canonical client IP. Otherwise an attacker can bypass IP-keyed login/upload limits or cause unrelated users to share a bucket.
4. Enable private bucket settings and confirm service-role keys have no browser exposure. Review legacy S3 IAM policies for read/delete only where feasible and remove old credentials after migration.
5. Establish encrypted database/object backups, retention, periodic restore tests, and a documented RPO/RTO. The repository contains no backup infrastructure.

## Browser and API defenses

- Current CSP allows `'unsafe-inline'` for scripts and styles so the existing Next.js App Router application remains compatible with static rendering and hydration. This is defense in depth, not a strict XSS policy. Next.js 16's nonce guidance requires dynamic rendering and disables static optimization/CDN caching for pages; measure that performance impact before moving to a nonce CSP. Start with report-only if changing policy and validate production pages and API responses.
- No cross-origin access is configured. Keep CORS absent unless a concrete external browser client is approved; if introduced, use a fixed origin allowlist and credential-aware CSRF protections.
- `SameSite=Strict`, `HttpOnly`, and production `Secure` cookies are present. Unsafe `/api/` methods also require an exact same-origin `Origin`; validate the deployed host's canonical origin and proxy behavior before release.
- Validate content types, body size, enums, identifiers, and maximum text lengths on every route. Return generic errors to clients and avoid logging request bodies, tokens, or files.
- Keep participant ownership and admin authorization checks in API handlers; page redirects are not access control.

## Runtime, monitoring, and recovery

- Use dedicated, least-privilege secrets for application runtime and migrations. Keep secrets in the host secret manager, restrict access, audit reads, and rotate after any exposure.
- Alert on failed authentication spikes, 401/403 bursts, rate-limit rejections, upload/storage failures, database errors, admin score/rank/publish changes, and unusual download volume. Avoid logging passwords, tokens, raw IPs beyond approved retention, or ZIP contents.
- Enable provider WAF/bot and DDoS protections with upload-specific size/concurrency rules. Rate limiting in Postgres is not a volumetric DDoS control.
- Restrict outbound egress to required Supabase Auth/Storage and database endpoints where the host supports it. Continue to avoid fetching user-supplied URLs server-side.
- Treat ZIP files as untrusted. Do not execute or extract them in the web process. If judging requires extraction or automated inspection, use an isolated scanner/sandbox with archive-bomb limits and no network/credentials.

## Dependency and source controls

- Require the repository security workflow to pass before merge; enable the CodeQL code-scanning feature if repository visibility/plan requires it.
- Review and remediate npm audit findings by direct/transitive dependency, preserving compatible versions and testing functionality. Do not use `npm audit fix --force` blindly.
- Review Dependabot PRs and action SHA updates; retain full SHA pins and read-only workflow permissions.
- The Semgrep run returned two low-confidence Prisma `where` alerts for the registration email lookup; review the string validation and explicit `equals` if that query changes. Its Next.js ruleset covered zero files and should be treated as a coverage gap.
- Require review for changes to auth, admin authorization, storage, DB grants/schema, CI, and secrets/configuration. Review each high-risk diff independently.
- Run Semgrep with the approved ruleset plan and inspect all failed/skipped scans before describing coverage as complete.
