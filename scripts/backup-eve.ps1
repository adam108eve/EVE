# Run with PowerShell 7.5+ from a checkout with the EVE .env file and Node 22+.
# No plaintext files. Decryption requires the same Windows user profile.
param([string]$VerifyPath, [switch]$Rehearse, [switch]$RestoreDrill, [string]$PostgresRoot)
$ErrorActionPreference = 'Stop'
if (-not $IsWindows) { throw 'Windows DPAPI is required.' }
$scope = [Security.Cryptography.DataProtectionScope]::CurrentUser
if (-not $VerifyPath) {
  $module = Join-Path $PSScriptRoot 'recovery.mjs'
  $source = @"
import { pathToFileURL } from 'node:url';
import { parseEnv } from 'node:util';
import { readFileSync } from 'node:fs';
try {
  const { snapshot } = await import(pathToFileURL(process.argv[2]));
  const data = await snapshot(parseEnv(readFileSync('.env','utf8')));
  process.stdout.write(Buffer.from(JSON.stringify(data)).toString('base64'));
} catch { process.exitCode=1 }
"@
  if ($Rehearse) {
    $plain = [Text.Encoding]::UTF8.GetBytes('{"version":2,"identities":[{"id":"synthetic","email":"demo@example.invalid","testOnly":true}],"files":[],"users":[{"id":"fixture","authUserId":"synthetic","email":"demo@example.invalid"}],"hackathons":[],"registrations":[],"submissions":[],"submission_history":[],"announcements":[],"leaderboard_entries":[],"registration_payment_orders":[],"razorpay_webhook_events":[]}')
  } else {
    $payload = $source | node --input-type=module - $module
    if ($LASTEXITCODE -ne 0 -or !$payload) { throw 'Snapshot incomplete or changing. No new backup written.' }
    $plain = [Convert]::FromBase64String($payload)
  }
  $cipher = [Security.Cryptography.ProtectedData]::Protect($plain,$null,$scope)
  if (!$Rehearse) {
    $dir = Join-Path $env:LOCALAPPDATA 'EVE/Recovery'
    [void][IO.Directory]::CreateDirectory($dir)
    $VerifyPath = Join-Path $dir ("eve-" + [DateTime]::UtcNow.ToString("yyyyMMdd-HHmmss-fffffff") + ".dpapi")
    $file = [IO.File]::Open($VerifyPath,'CreateNew','Write','None')
    try { $file.Write($cipher,0,$cipher.Length) } finally { $file.Dispose() }
    Write-Output $VerifyPath
  }
}
if ($VerifyPath) { $cipher = [IO.File]::ReadAllBytes($VerifyPath) }
$decoded = [Security.Cryptography.ProtectedData]::Unprotect($cipher,$null,$scope)
if ($plain -and ![Linq.Enumerable]::SequenceEqual[byte]($plain,$decoded)) { throw 'Snapshot mismatch.' }
$data = [Text.Encoding]::UTF8.GetString($decoded) | ConvertFrom-Json -AsHashtable -DateKind String
foreach ($table in 'users','hackathons','registrations','submissions','submission_history','announcements','leaderboard_entries','registration_payment_orders','razorpay_webhook_events') {
  if ($data[$table] -isnot [array]) { throw 'Missing table.' }
}
foreach ($row in ($data.registrations + $data.registration_payment_orders)) {
  if ($row.userId -notin $data.users.id -or $row.hackathonId -notin $data.hackathons.id) { throw 'Broken participant or event reference.' }
}
foreach ($row in ($data.submissions + $data.submission_history + $data.leaderboard_entries)) {
  if ($row.registrationId -and $row.registrationId -notin $data.registrations.id) { throw 'Broken registration reference.' }
}
if ($data.Contains('version')) {
  $verify = @"
import { pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';
try {
  const { verify } = await import(pathToFileURL(process.argv[1]));
  verify(JSON.parse(Buffer.from(readFileSync(0,'utf8').trim(),'base64').toString('utf8')));
} catch { process.exitCode=1 }
"@
  [Convert]::ToBase64String($decoded) | node --input-type=module -e $verify (Join-Path $PSScriptRoot 'recovery.mjs')
  if ($LASTEXITCODE -ne 0) { throw 'Identity or attachment verification failed.' }
  Write-Output "Verified $($data.identities.Count) identity mappings and $($data.files.Count) private files."
} else {
  Write-Output 'Legacy snapshot without identity and file coverage.'
}
Write-Output "Decryption and references verified for nine application tables."

if ($RestoreDrill) {
  if ($data.version -ne 2 -or $Rehearse) { throw 'Supply a verified format 2 backup.' }
  Push-Location $PSScriptRoot
  try {
    if ($PostgresRoot) {
      if ($PostgresRoot -notmatch '^/[a-zA-Z0-9._/-]+$') { throw 'Expected a trusted absolute WSL installation root.' }
      [Convert]::ToBase64String($decoded) | wsl.exe -d Ubuntu -- /usr/bin/python3 -B verify-restore.py $PostgresRoot
    } else {
      [Convert]::ToBase64String($decoded) | wsl.exe -d Ubuntu -- bash -lc 'python3 -B verify-restore.py'
    }
    if ($LASTEXITCODE -ne 0) { throw 'PostgreSQL restore drill failed.' }
  } finally {
    Pop-Location
  }
}
