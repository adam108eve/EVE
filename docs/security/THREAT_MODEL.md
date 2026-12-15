# Threat Model

## System and data

The app stores account profiles and roles, hackathons, registrations, submissions and ZIP metadata, rankings, announcements, payment orders, webhook event IDs, and hashed rate-limit keys. Supabase Auth stores credentials. Supabase Storage holds private submission ZIPs.

## Trust boundaries

- Browser to Next.js: user-controlled forms, API requests, and `HttpOnly` session cookies.
- Next.js to Supabase Auth: anon key plus the user's bearer access token for validation/sign-in; privileged admin Auth endpoints use the service key server-side.
- Next.js to Supabase PostgREST/Storage: service-role key, which bypasses RLS. Server routes must enforce current database roles and record ownership.
- Razorpay to Next.js webhook: untrusted until the signature and payload are verified.

## Main threats and controls

| Threat | Control | Residual concern |
|---|---|---|
| Leaked service-role key | Server-only module and environment variable; no `NEXT_PUBLIC_` usage | Key compromise grants broad Supabase access; restrict host access and rotate after exposure |
| Forged admin role or user ID | Resolve Supabase identity and re-read role from the app profile; server-side ownership checks | Review each new route and database function before release |
| Browser reads/writes app tables directly | RLS enabled; app tables have no `anon` or `authenticated` grants/policies | Verify the migration applied and inspect Supabase grants/RLS in the target project |
| Concurrent registrations exceed capacity | PostgreSQL function locks the hackathon row and checks capacity in one transaction | Requires isolated database integration testing before production use |
| Malicious or oversized ZIP upload | Private bucket, selected file size/type checks, ZIP structure checks, upload authorization | Edge request limit and buffering behavior need host-specific validation |
| Payment replay or amount mismatch | Razorpay signature checks, server-side payment lookup, unique payment/order IDs, transactional completion | Test webhook retries and refund recovery in Razorpay Test Mode |
| Brute-force authentication | Atomic rate-limit function uses HMAC-keyed identifiers | IP trust depends on the host's proxy configuration |

## Status and assumptions

The Supabase SQL migration is prepared locally and has not been applied to a live project. Existing schema/data compatibility, project grants, storage bucket state, host limits, backup/restore controls, and edge proxy behavior remain unverified. Do not treat the migration as deployed until the operator reviews and applies it to the intended Supabase project.
