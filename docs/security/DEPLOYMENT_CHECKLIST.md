# Deployment Security Checklist

## Before deployment

- [ ] Use supported Node.js LTS and a clean `npm ci` from committed `package-lock.json`.
- [ ] Pass lint, security regression tests, production build, CodeQL, Gitleaks, and dependency audit. Resolve all high/critical advisories or document an approved exception.
- [ ] Configure `DATABASE_URL`, `DIRECT_URL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` as server-side secrets. Never use `NEXT_PUBLIC_` for privileged values.
- [ ] For paid registration, configure separate Razorpay API and webhook secrets, allow the checkout domains required by CSP, and verify captured payment, duplicate webhook, full-capacity refund, and webhook recovery behavior in Test Mode.
- [ ] Use a dedicated database runtime role, TLS connections, least privilege, and restrict network access. Review the `BYPASSRLS` and `CREATEDB` grants in `supabase/prisma-role.sql`; do not expose migration credentials to the runtime unnecessarily.
- [ ] Run reviewed schema migrations through a controlled change process with a verified backup. Avoid `prisma db push` against production without review.
- [ ] Enable RLS on all application tables and verify the `submissions` bucket is private with the intended size/type constraints. Verify no public read/list policy exists.
- [ ] Enable Supabase Auth email delivery, production site URL and redirect allowlist, suitable password policy, abuse controls, and account recovery protections.
- [ ] Serve the site only over HTTPS. Confirm production `Secure` cookies and one-year HSTS behavior through the actual host. Confirm redirects preserve the canonical host.
- [ ] Configure the edge/WAF to reject oversized request bodies with a limit slightly above 50 MiB multipart payload, bound upload concurrency and timeouts, and apply bot/DDoS controls.
- [ ] Configure the trusted reverse proxy to strip and replace `x-real-ip`/`x-forwarded-for`; verify rate-limit behavior from an isolated staging client.
- [ ] Review response headers and CSP against actual production pages. CSP currently permits inline script/style for Next.js compatibility; assess a nonce policy with measured caching/performance impact before tightening.
- [ ] Confirm admin bootstrap credentials are unique, stored only in secret management, and never copied into CI or host logs. Remove or rotate any values exposed in prior logs.
- [ ] Scope any legacy AWS IAM identity to required objects and actions; migrate old files, validate downloads, then revoke obsolete AWS credentials.
- [ ] Configure encrypted, access-controlled database and object backups, retention, and successful restore tests with documented RPO/RTO.
- [ ] Enable GitHub Actions, repository code scanning where supported, Dependabot security updates, branch protection, required review, and required security workflow checks.

## After deployment

- [ ] Verify headers, cookie flags, public/private route behavior, admin authorization, registration limits, and upload errors against authorized staging only.
- [ ] Verify monitor alerts for login failures, rate limits, upload/storage failures, admin changes, DB errors, and unusually high ZIP download volume.
- [ ] Confirm logs redact secrets and user content and retention is limited.
- [ ] Re-test backup restore and review dependency/security alerts on a regular schedule.
- [ ] Do not deploy, rotate production credentials, or alter live infrastructure through this repository change without explicit approval.
