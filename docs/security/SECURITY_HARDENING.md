# Security Hardening

## Current controls

- Supabase Auth is the identity provider; cookies are `HttpOnly`, `SameSite=Strict`, and `Secure` in production.
- Authenticated requests validate the token with Supabase and re-read the app role from Supabase PostgreSQL.
- Unsafe API requests enforce same-origin checks. Schemas validate request bodies with Zod.
- App data uses a server-only PostgREST helper. RLS is enabled and browser roles have no grants; privileged RPCs are restricted to `service_role`.
- Registration capacity, payment completion, and rate-limit increments use database functions so their critical operations are atomic.
- ZIPs use private Supabase Storage; server routes check participant ownership or admin role before access.

## Operator follow-up

1. Review and apply `supabase/migrations/20261214000100_supabase_app_schema.sql` and `supabase/secure.sql` to the intended Supabase project after taking a backup and checking existing tables.
2. Verify RLS, table grants, private bucket configuration, and service-role key isolation in that project.
3. Enforce upload body size, concurrency, and timeout limits at the hosting edge; verify the trusted proxy replaces client IP headers.
4. Test registration capacity, payment capture/replay/refund handling, and backups against an isolated staging project before deployment.
5. Migrate legacy local/S3 submissions to Supabase Storage, validate the copied files, then retire old storage credentials.

No live project changes or production tests are performed by repository setup commands.
