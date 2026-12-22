# Hackathon Platform

ADAM's hackathon platform, built with Next.js and Supabase. Supabase provides PostgreSQL, Auth, and private Storage. The Next.js application runs on Node.js (for example, Vercel or another compatible host).

## Supabase setup

1. Create a Supabase project and copy its Project URL, anon/publishable key, and service-role/secret key.
2. Copy `.env.example` to `.env` and add those values. Add a unique admin password of at least 12 characters. Keep the service-role key server-side; never prefix it with `NEXT_PUBLIC_` or commit `.env`.
3. In the Supabase SQL Editor, review and run `supabase/migrations/20261214000100_supabase_app_schema.sql`. This creates the app tables, enables RLS, restricts table access to `service_role`, and creates the transactional database functions used for rate limits, registrations, payments, and rankings. If your project already has app tables, back up the project and inspect their schema before running the migration; `CREATE TABLE IF NOT EXISTS` does not reconcile mismatched existing columns.
4. Apply `supabase/migrations/20261222000100_event_windows_and_submission_history.sql` once for deadline enforcement, fee checks and submission history. Then run `supabase/secure.sql` in the SQL Editor to configure the private `submissions` bucket and reinforce the app table protections.
5. Install dependencies and create the Supabase Auth admin account plus sample records:

   ```bash
   npm install
   npm run setup
   ```

   This writes to the configured Supabase project. Use a new/test project if you do not want sample data in an existing project.
6. Enable email/password sign-in in Supabase Auth and configure email delivery, the production site URL, and allowed redirects. If email confirmation is enabled, users must confirm before signing in.
7. To enable paid registration, configure Razorpay Test Mode API and webhook secrets, then test captured payments, duplicate webhooks, capacity handling, and refunds in a non-production project.
8. Start the local app:

   ```bash
   npm run dev
   ```

Open [http://localhost:3000](http://localhost:3000). Sign in with the admin credentials configured in `.env`.

## Database and security model

- The app uses Supabase Auth and Supabase PostgreSQL directly through the server-side PostgREST API. Prisma and direct PostgreSQL connection strings are not used.
- The anon key is used for Supabase Auth requests. Application table requests use the service-role key only in server modules. RLS is enabled and browser roles have no table grants or policies, so browsers must use the Next.js routes rather than query app tables directly.
- Because the service-role key bypasses RLS, every privileged action must continue to check the current database role and user ownership in the server routes. Never send this key to a browser.
- Supabase Auth access and refresh tokens are stored in `HttpOnly`, `SameSite=Strict` cookies. Protected requests validate the access token with Supabase Auth and re-read the app role from Supabase PostgreSQL.
- Submission ZIPs are stored in the private Supabase Storage bucket. Only server routes use the service key; admin download routes check the current admin role and matching hackathon.
- Rate limits use an atomic PostgreSQL function and store keyed hashes rather than raw IP addresses.
- Paid registrations use server-verified Razorpay signatures and a database function that locks the hackathon row and applies the seat limit transactionally.
- Serve production over HTTPS so cookies are secure. Rotate any exposed Supabase credentials and keep all secrets out of source control.

## Existing submission files

New ZIP uploads go to private Supabase Storage. Existing rows that point to local files or S3 can be migrated with `npm run migrate:submissions` after configuring access to the old storage. Back up the database and source files first; the script copies each file to Supabase Storage, updates the row, and then removes the old copy. Missing source files are reported and left unchanged.

## Deployment

Set the Supabase and (if used) Razorpay values in the Node.js host's server environment. Review and apply SQL migrations through a controlled process with a verified backup. Do not expose service-role keys, Razorpay secrets, or admin credentials to client code.

## Temporary signup testing

Set the server variable TEST_SIGNUPS=true only during testing. The app creates new participant identities through Supabase Admin with email confirmation skipped, marks them in app_metadata.test_signup, and signs in with their password. No email is sent. Anyone can claim an unused email. Use disposable addresses and test payment credentials. Previously created accounts and pending confirmations remain unchanged. There is no lifetime signup limit. A burst limit of 30 attempts per IP per minute and provider quotas still apply.

Before launch, remove TEST_SIGNUPS and redeploy. Confirm email verification is enabled in Supabase Auth. The app then denies login and app sessions for marked test identities. Review and remove test data or independently verify ownership before migrating accounts. Switching off testing does not release their email addresses or delete their Supabase identities.

Large ZIPs use a signed upload to the private submissions bucket. The server checks ownership, timing and ZIP contents before writing a separate final object. Interrupted uploads can leave temporary files. Periodically review and remove abandoned files older than a day under _staging/ using the Storage dashboard.
