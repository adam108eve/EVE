# EVE recovery

## Hosted schema

The legacy production project already had payment integrity installed before history. Apply supabase/repair-history.sql only to a project with that gap. For new databases use the ordered migrations instead. The separate restrict-trigger-helpers.sql targets two functions specific to the hosted project. Verify the browser roles have no table or function privileges and check the submissions bucket remains private.

## Application data

Use PowerShell 7.5+ on Windows with Node 22+ and the server .env in the working directory. Run scripts/backup-eve.ps1 to create a DPAPI-encrypted file under %LOCALAPPDATA%/EVE/Recovery. Run the same script with -VerifyPath and the resulting filename to decrypt and check references in memory. Use -Rehearse for a synthetic test. Keep backups outside Git.

This is a manual snapshot of nine application tables, linked identity metadata and referenced Supabase submission ZIPs. Format 2 preserves the test-only flag and checks each file against a SHA-256 digest after decryption. It rejects truncated exports, legacy storage paths, missing identities and more than 128 MiB of submitted content. It omits credentials, sessions, unlinked accounts, transient rate limits, staging files, database roles and settings. Legacy snapshots contain application rows only. Identity metadata cannot restore sign-in credentials. On a separate hosted project, re-enroll users with ownership verification and independently reauthorize administrators before binding any new Auth ID. Never treat a test signup as verified. Two identical reads reduce drift but cannot provide transactional consistency. Incomplete pages abort the export. The same Windows profile must be available to decrypt it. Keep separate, protected off-device backups of the database, identity service and uploads for disaster recovery.

## Restore drill

Run bash scripts/rehearse-restore.sh with PostgreSQL tools on PATH. It starts an isolated Unix socket, creates synthetic data, dumps and restores it to another database, verifies payment and history behavior, and stops the local server. The private temporary directory is retained for inspection.

For an actual restore, freeze writes, preserve the damaged source and restore into a separate project. Verify schema versions before loading rows. Restore users and events before registrations and orders, then submissions, history, results, announcements and webhook receipts. Historical imports require an offline staging schema without submission-time triggers. Verify Auth mappings, file contents, ledger totals and provider refunds before cutover. Never test restoration by overwriting production.

## Payment incidents

Investigate reconciliation error, review and backlog counts in Vercel logs. Match captures to Razorpay orders in test mode. A missing order returns 503 so delivery can retry. Check the receipt and owner before any manual correction. Do not blindly replay a refund. Reconciliation reads the payment and refunds before retrying and uses the original idempotency key. Resolve failed or partial refunds in the provider dashboard before reconciling again.

## Verifying an encrypted application snapshot

On the original Windows account, use PowerShell 7.5+ and an unprivileged Ubuntu WSL user with Python 3.11+ and PostgreSQL 16 binaries on the login PATH. Run the command below from a trusted checkout. Replace the filename with a format 2 snapshot.

```powershell
./scripts/backup-eve.ps1 -VerifyPath "$env:LOCALAPPDATA/EVE/Recovery/eve-TIMESTAMP.dpapi" -RestoreDrill
```

The Windows process verifies identity links and file hashes first. Decrypted data crosses a private pipe to local WSL. The verifier starts a temporary PostgreSQL cluster under /dev/shm with TCP disabled and applies the checked-out migrations. It suspends the timestamp trigger only during offline import, restores it in the same transaction, compares every exported field by primary key and runs rollback-only history and payment tests. A successful run removes the temporary cluster. No production database connection is needed for verification. This checks database recovery and attachment contents, without provisioning hosted Auth users or uploading objects.

If PostgreSQL 16 is extracted from trusted Ubuntu packages instead of installed on PATH, supply -PostgresRoot with the absolute Linux path containing usr/lib/postgresql/16/bin and usr/lib/x86_64-linux-gnu. Use only a private directory controlled by the local operator.

## Daily encrypted copies

Run scripts/daily-backup.ps1 from the trusted Windows project directory with the same user profile. Keep EVE_STAGING_KEY in the ignored local .env only. Use a separate staging secret. The uploader checks bucket privacy, uploads 4 MiB encrypted chunks to EVE-Staging, downloads them and compares the ciphertext before pruning matching remote objects older than 14 days. Review %LOCALAPPDATA%/EVE/Recovery/daily-status.log for both success entries each day. The scheduled task needs the Windows user logged in and a working PowerShell 7.5+ path. Update installed script copies after reviewed changes.

To retrieve a backup into an empty recovery directory, run node scripts/offsite.mjs fetch PATH with the original eve-TIMESTAMP.dpapi filename. Verify it with the restore drill above. Preserve Windows profile recovery material separately. Losing the DPAPI profile can make every remote copy unusable. This archive excludes passwords, sessions and API keys. Recreate missing Auth identities only after verifying ownership and reconcile their IDs under administrator supervision. Never grant administrator access based on an email match.

## Authentication and monitoring

Keep the exact https://eve-snowy.vercel.app/login redirect in Supabase Auth. EVE forwards the one-time code to /recover. Open the latest link in the requesting browser. Configure a verified SMTP sender for public users and test delivery before launch. Test identities remain restricted to testing.

The admin panel displays active 24-hour counters. Five failed logins or one rate-limit, auth service, payment or refund incident triggers a log entry. For email delivery configure ADMIN_EMAIL, SECURITY_ALERT_FROM and RESEND_API_KEY in Vercel Production and redeploy. Review Vercel logs for delivery failures. The sender must be verified in Resend.
