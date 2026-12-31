# Run with PowerShell 7 from a checkout with the EVE .env file and Node 22+.
# No plaintext files. Decryption requires the same Windows user profile.
param([string]$VerifyPath, [switch]$Rehearse)
$ErrorActionPreference = 'Stop'
if (-not $IsWindows) { throw 'Windows DPAPI is required.' }
$scope = [Security.Cryptography.DataProtectionScope]::CurrentUser
if (-not $VerifyPath) {
  $source = @"
const fs = require('node:fs');
const env = require('node:util').parseEnv(fs.readFileSync('.env','utf8'));
const url = env.SUPABASE_URL;
const key = env.SUPABASE_SERVICE_ROLE_KEY;
const tables = ['users','hackathons','registrations','submissions','submission_history','announcements','leaderboard_entries','registration_payment_orders','razorpay_webhook_events'];
async function snapshot(){
  if (url !== 'https://khjuentytrxaxrjkeybp.supabase.co' || !key) throw Error();
  const out = {};
  for(const table of tables) {
    const fields = table === 'users' ? 'id,name,email,role,college,authUserId,createdAt' : '*';
    const order = table === 'razorpay_webhook_events' ? 'eventId' : 'id';
    const response = await fetch(url+'/rest/v1/'+table+'?select='+fields+'&order='+order+'.asc',{
      headers:{apikey:key, ...(key.startsWith('eyJ')?{Authorization:'Bearer '+key}:{}),Prefer:'count=exact'},
      redirect:'error',signal:AbortSignal.timeout(15000)
    });
    if(!response.ok) throw Error();
    const rows = await response.json();
    const count = response.headers.get('content-range')?.split('/').pop();
    if(!Array.isArray(rows) || String(rows.length)!==count) throw Error();
    out[table]=rows;
  }
  return JSON.stringify(out);
}
(async()=>{
  const first=await snapshot();
  if(first!==await snapshot()) throw Error();
  process.stdout.write(Buffer.from(first).toString('base64'));
})().catch(()=>{process.exitCode=1});
"@
  if ($Rehearse) {
    $plain = [Text.Encoding]::UTF8.GetBytes('{"users":[{"id":"fixture","authUserId":"synthetic"}],"hackathons":[],"registrations":[],"submissions":[],"submission_history":[],"announcements":[],"leaderboard_entries":[],"registration_payment_orders":[],"razorpay_webhook_events":[]}')
  } else {
    $payload = $source | node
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
Write-Output "Decryption and references verified for $($data.Count) tables."
