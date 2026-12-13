<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Security requirements

- Treat this internet-facing app as security-sensitive. Follow OWASP ASVS Level 2 controls where applicable and the project security guidance in `SECURITY.md` and `docs/security/`.
- Validate all client input on the server with Zod or an equivalent schema. Re-read the current database role for privileged actions; never trust roles or ownership asserted by the browser.
- Keep Supabase service keys, database connection strings, admin credentials, and AWS credentials server-side. Never print passwords, tokens, or authorization headers to logs.
- Keep submission storage private. Enforce per-user ownership and admin authorization at each route that accesses submissions.
- Review authentication, authorization, API, database, upload, and infrastructure changes for security impacts. Add focused regression coverage for confirmed security fixes.
- Do not add dependencies without reviewing maintenance, licensing, and known vulnerability risk. Prefer lockfile-preserving installs and run dependency checks when available.
- Do not run active tests against production, deploy changes, rotate production credentials, or change live infrastructure without explicit approval. Use local or authorized staging systems only.
- Do not weaken existing controls or tests to make builds pass. Report unverified checks and residual risks accurately.
