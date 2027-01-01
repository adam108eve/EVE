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

Use a trusted Windows account with PowerShell 7.5+ and Node 22+. Run scripts/portable.ps1 -Mode Initialize once before enabling scripts/daily-backup.ps1. Initialization refuses to replace a kit. The local DPAPI copy remains usable on the original profile. The scheduled task needs the user logged in and a working PowerShell path. Update installed script copies after reviewed changes.

Save %LOCALAPPDATA%/EVE/RecoveryKit/eve-recovery.pfx on separate secure offline media. Run the following locally in a private session with clipboard history and sync disabled. Paste into a password manager and clear the clipboard. Never send either item to the app, repository, chat, logs or staging storage.

```powershell
./scripts/portable.ps1 -Mode CopyPassword
```

The password.dpapi file only works on this Windows profile. The PFX and its password together allow recovery elsewhere. Keep them separate. Preserve the old PFX and password until every copy it protects has expired.

The uploader sends only signed, encrypted CMS snapshots in 4 MiB chunks to the private EVE-Staging bucket. Keep EVE_STAGING_KEY in the ignored local .env. The task compares the downloaded ciphertext before pruning matching remote objects older than 14 days. A failed job can delay pruning. Check %LOCALAPPDATA%/EVE/Recovery/daily-status.log for both success entries each day. The target recovery point is one day when the task runs daily. A full hosted recovery time has not been measured.

For an independent restore, use a trusted checkout on Windows with a staging-only .env. Supply the original exact CMS name and the offline PFX. Enter the password at the secure prompt. This checks the pinned signature and name before decryption, re-encrypts locally with DPAPI and runs the isolated drill above. Older .dpapi objects require the original Windows account and local kit. No hosted tables are overwritten.

```powershell
./scripts/portable.ps1 -Mode Recover -Name 'eve-YYYYMMDD-HHMMSS-fffffff.cms' -Pfx 'D:/offline/eve-recovery.pfx' -RestoreDrill
```

Recreate missing Auth identities only after verifying ownership and reconcile their IDs under administrator supervision. Never grant administrator access based on an email match.

## Authentication and monitoring

Keep the exact https://eve-snowy.vercel.app/login redirect in Supabase Auth. EVE forwards the one-time code to /recover. Open the latest link in the requesting browser. Configure a verified SMTP sender for public users and test delivery before launch. Test identities remain restricted to testing.

The admin panel displays active 24-hour counters. Five failed logins, 20 ZIP downloads, or a rate-limit, admin change, storage, database, auth service, payment or refund event triggers a log entry. Database outages use a five-minute per-instance fallback when shared counters are unavailable. For email delivery configure ADMIN_EMAIL, SECURITY_ALERT_FROM and RESEND_API_KEY in Vercel Production and redeploy. Review Vercel logs for delivery failures. The sender must be verified in Resend.
