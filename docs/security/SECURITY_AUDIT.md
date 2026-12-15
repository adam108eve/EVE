# Security Review

## Scope

Reviewed the Supabase-only data-access change in source. No credentials were printed, and no Supabase production or staging project was contacted. The SQL migration is a local draft and has not been applied to any cloud project.

## Current architecture

- Supabase Auth handles identity and sessions. The server validates the Supabase access token, then reads the current profile and role from Supabase PostgreSQL.
- App data uses the Supabase PostgREST API from a server-only module. `SUPABASE_SERVICE_ROLE_KEY` remains server-side and bypasses RLS, so API route authorization and ownership checks are mandatory.
- The migration enables RLS and revokes app-table privileges from `anon` and `authenticated`; privileged RPC functions are executable by `service_role` only.
- ZIP uploads use the private Supabase Storage bucket and server-side storage credentials.
- No Prisma runtime, Prisma schema, database URL, or Prisma setup dependency remains in application code/configuration.

## Remaining risks and deployment checks

- **Not yet applied:** the Supabase schema migration and private bucket configuration must be reviewed and applied to the intended project before app database requests will work. Back up existing data and check for conflicting/legacy tables first.
- **Service role authority:** compromise of the server key permits broad data access. Keep it in host secrets, never client bundles, and retain current-role checks in every admin route and user ownership checks for submissions/registrations.
- **Upload buffering:** the route parses multipart form data before checking the selected file size. Enforce a request-body limit and concurrency/timeouts at the hosting edge.
- **Forwarded IP headers:** IP-based rate limits depend on the trusted reverse proxy replacing client-supplied forwarding headers.
- **Payment and concurrency:** SQL RPC behavior needs review and isolated Supabase/PostgreSQL integration checks before enabling paid registrations.
- **Legacy files:** old local/S3 ZIP references continue to require the old storage until migrated and verified.

## Verification status

TypeScript, lint, and security regression tests are being run for this change. No live database operation, deployment, or production test was performed. Re-run dependency and hosted-environment security checks before release.
