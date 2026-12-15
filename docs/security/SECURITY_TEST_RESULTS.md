# Security Test Results

> The results below were recorded before the December 15, 2026 Supabase-only database migration. They do not verify the new PostgREST client, SQL migration, or updated lockfile. Rerun the listed checks before release; no production project was contacted for the migration.

**Run date:** 2026-11-28 (Asia/Calcutta)  
**Target:** repository source on the current working branch  
**Environment:** local Windows workspace; no configured staging or production credentials used.

## Automated checks

| Check | Result | Evidence and limits |
|---|---|---|
| Security regressions | PASS | `npm run test:security`: 7 tests passed for redirect validation, same-origin mutation checks, and legacy storage path boundaries. |
| ESLint | PASS | `npm run lint`: 0 errors or warnings. |
| Next.js production build | PASS | `npm run build` succeeded with Next.js 16.4.6 and generated Prisma Client. |
| Clean dependency install | PASS | After repairing the lockfile, `npm ci` completed and ran Prisma Client generation; npm reported 0 vulnerabilities. |
| Dependency advisory scan | PASS (last successful run) | `npm audit --audit-level=moderate` returned 0 vulnerabilities after updating Next.js/Zod and applying compatible `@prisma/config` dependency overrides. A final rerun was blocked because this environment could not resolve `registry.npmjs.org`; rerun in network-enabled CI before release. |
| CodeQL / Gitleaks workflows | NOT RUN | Workflow is configured but only executes on GitHub. GitHub runner, repository code-scanning settings, and secrets were unavailable locally. |
| Semgrep run-all | PASS WITH REVIEW ITEMS | Semgrep 1.187.0 OSS: 11 scans succeeded, 0 failed, 0 skipped, 0 partial. Merged SARIF has 2 unique low-confidence Prisma operator-injection alerts at `app/api/auth/register/route.ts:27`; manual review confirmed string validation and explicit Prisma `equals`, so these are false positives. The earlier two Dependabot cooldown alerts disappeared after adding explicit 7-day cooldowns and rerunning. `p/nextjs` covered zero files and is a coverage gap. Pro was not available (authentication required). |

## Manual verification

- Reviewed every tracked route handler, auth helper, storage function, Prisma schema/seeds/migration, Supabase SQL, and framework/dependency configuration.
- Verified admin role checks and participant-scoped submission lookups by source inspection.
- Verified the updated seed no longer interpolates `ADMIN_PASSWORD` into console output.
- Verified redirect, Origin validation, and safe legacy path tests locally.
- Verified upload replacement ordering and registration row lock by source inspection; these were not exercised against a database or storage provider.
- Semgrep scanned the approved baseline, TypeScript/React/Node.js/Next.js, GitHub Actions and Trail of Bits/Elttam/Apiiro rulesets; all outputs were merged and validated as SARIF. `scans.json` records `coveredNothing: ["javascript/p/nextjs"]`, `maxTargetBytes: 0` (no file-size cap), and output exclusion pattern `static_analysis_semgrep_1`.
- No repository `.semgrepignore` was present; Semgrep built-in defaults plus `.gitignore` controlled ignored paths. The output directory was excluded by name (`static_analysis_semgrep_1`), so any other directory with that same name under the target would also be excluded.
- No active network security tests, production probing, or destructive actions were performed.

## Release gates

- Obtain a clean successful `npm ci`, `npm run lint`, `npm run test:security`, and `npm run build` on a supported CI runner.
- Re-run `npm audit` in CI and review future advisories before production release.
- Run CodeQL/Gitleaks in the connected repository and review results. Review Semgrep's two low-confidence Prisma alerts when changing registration/query code; investigate why `p/nextjs` matched no files before claiming Next.js-specific Semgrep coverage.
- Verify rate-limit identity behind the actual trusted proxy, enforce body-size controls, inspect real database grants, and perform isolated PostgreSQL concurrency and storage fault-injection tests.
