# Run as the Windows user who owns the DPAPI recovery profile.
$ErrorActionPreference = 'Stop'
$dir = Join-Path $env:LOCALAPPDATA 'EVE/Recovery'
[void][IO.Directory]::CreateDirectory($dir)
$log = Join-Path $dir 'daily-status.log'
try {
  $result = @(& (Join-Path $PSScriptRoot 'backup-eve.ps1'))
  $file = Get-Item -LiteralPath $result[0]
  if ($file.DirectoryName -ne [IO.Path]::GetFullPath($dir) -or $file.Extension -ne '.dpapi') { throw 'Invalid backup' }
  Add-Content -LiteralPath $log -Value "$([DateTime]::UtcNow.ToString('o')) Local copy verified $($file.Name)"
  node (Join-Path $PSScriptRoot 'offsite.mjs') save $file.FullName
  if ($LASTEXITCODE -ne 0) { throw 'Encrypted upload failed.' }
  Add-Content -LiteralPath $log -Value "$([DateTime]::UtcNow.ToString('o')) Remote copy verified $($file.Name)"
} catch {
  Add-Content -LiteralPath $log -Value "$([DateTime]::UtcNow.ToString('o')) Backup incomplete"
  throw 'Backup incomplete. Check the recovery log.'
}
