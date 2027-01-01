#Requires -Version 7.5
using namespace System.Security.Cryptography
using namespace System.Security.Cryptography.Pkcs
using namespace System.Security.Cryptography.X509Certificates
param(
  [Parameter(Mandatory)][ValidateSet('Initialize','Save','Recover','Test','CopyPassword')] [string]$Mode,
  [string]$Name, [string]$Pfx, [SecureString]$Password,
  [string]$PostgresRoot, [switch]$RestoreDrill
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security.Cryptography.Pkcs
$homeDir = Join-Path $env:LOCALAPPDATA 'EVE'
$dir = Join-Path $homeDir 'Recovery'
$kit = Join-Path $homeDir 'RecoveryKit'
$passFile = Join-Path $kit 'password.dpapi'
$scope = [DataProtectionScope]::CurrentUser
$external = [bool]$Pfx
if (!$external) { $Pfx = Join-Path $kit 'eve-recovery.pfx' }
function New-EveCertificate {
  $rsa = [RSA]::Create(3072)
  try {
    $req = [CertificateRequest]::new('CN=EVE recovery', $rsa, [HashAlgorithmName]::SHA256, [RSASignaturePadding]::Pkcs1)
    return $req.CreateSelfSigned([DateTimeOffset]::UtcNow.AddMinutes(-5),[DateTimeOffset]::UtcNow.AddYears(10))
  } finally { $rsa.Dispose() }
}
function Protect-EveSnapshot([byte[]]$Bytes, [string]$Label, $Cert) {
  # Bind the timestamp to the signed content. Authenticate before decrypting.
  $envelope = [EnvelopedCms]::new([ContentInfo]::new($Bytes),[AlgorithmIdentifier]::new([System.Security.Cryptography.Oid]::new('2.16.840.1.101.3.4.1.42')))
  $envelope.Encrypt([CmsRecipient]::new($Cert,[RSAEncryptionPadding]::OaepSHA256))
  $prefix = [Text.Encoding]::ASCII.GetBytes($Label + "|")
  $body = [byte[]]::new($prefix.Length + $envelope.Encode().Length)
  $prefix.CopyTo($body,0)
  $envelope.Encode().CopyTo($body,$prefix.Length)
  $signed = [SignedCms]::new([ContentInfo]::new($body))
  $signer = [CmsSigner]::new($Cert)
  $signer.IncludeOption = [X509IncludeOption]::EndCertOnly
  $signer.DigestAlgorithm = [Oid]::new('2.16.840.1.101.3.4.2.1')
  $signed.ComputeSignature($signer,$true)
  return ,$signed.Encode()
}
function Unprotect-EveSnapshot([byte[]]$Bytes, [string]$Label, $Cert) {
  $signed = [SignedCms]::new()
  $signed.Decode($Bytes)
  if ($signed.SignerInfos.Count -ne 1 -or !$Cert.Equals($signed.SignerInfos[0].Certificate)) { throw 'Unexpected signer.' }
  $signed.CheckSignature($true)
  $body = $signed.ContentInfo.Content
  $prefix = $Label + "|"
  if ([Text.Encoding]::ASCII.GetString($body,0,$prefix.Length) -cne $prefix) { throw 'Wrong snapshot.' }
  $encoded = [byte[]]::new($body.Length - $prefix.Length)
  [Array]::Copy($body,$prefix.Length,$encoded,0,$encoded.Length)
  $envelope = [EnvelopedCms]::new()
  $envelope.Decode($encoded)
  $envelope.Decrypt([X509Certificate2Collection]::new($Cert))
  return ,$envelope.ContentInfo.Content
}
if ($Mode -eq 'Test') {
  $cert = New-EveCertificate
  $sample = [RandomNumberGenerator]::GetBytes(1024)
  $sealed = Protect-EveSnapshot $sample 'fixture' $cert
  $opened = Unprotect-EveSnapshot $sealed 'fixture' $cert
  if (![Linq.Enumerable]::SequenceEqual[byte]($opened,$sample)) { throw 'Round trip failed.' }
  $sealed[-1] = $sealed[-1] -bxor 1
  $rejected = $false
  try { $null = Unprotect-EveSnapshot $sealed 'fixture' $cert } catch { $rejected = $true }
  if (!$rejected) { throw 'Altered signature accepted.' }
  Write-Output 'CMS round trip and changed-signature rejection passed.'
  return
}
if ($Mode -eq 'Initialize') {
  if ($external -or (Test-Path $kit)) { throw 'Refusing to overwrite a recovery kit.' }
  $cert = New-EveCertificate
  $secret = [Convert]::ToBase64String([RandomNumberGenerator]::GetBytes(32))
  $sealedPass = [ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($secret),$null,$scope)
  $bundle = $cert.ExportPkcs12([PbeParameters]::new([PbeEncryptionAlgorithm]::Aes256Cbc,[HashAlgorithmName]::SHA256,100000),$secret)
  $null = [X509CertificateLoader]::LoadPkcs12($bundle,$secret,[X509KeyStorageFlags]::EphemeralKeySet)
  $null = New-Item -ItemType Directory -Path $kit
  [IO.File]::WriteAllBytes($passFile,$sealedPass)
  [IO.File]::WriteAllBytes($Pfx,$bundle)
  Write-Output 'Password-protected recovery certificate created and reopened.'
  return
}
if ($external) {
  if ($Mode -ne 'Recover') { throw 'External certificates are for recovery only.' }
  if (!$Password) { $Password = Read-Host 'Recovery password' -AsSecureString }
  $secret = [Net.NetworkCredential]::new('',$Password).Password
} else {
  $secret = [Text.Encoding]::UTF8.GetString([ProtectedData]::Unprotect([IO.File]::ReadAllBytes($passFile),$null,$scope))
}
if ($Mode -eq 'CopyPassword') {
  Set-Clipboard -Value $secret
  Write-Output 'Store the password in your password manager and clear clipboard history.'
  return
}
$cert = [X509CertificateLoader]::LoadPkcs12FromFile($Pfx,$secret,[X509KeyStorageFlags]::EphemeralKeySet)
$secret = $null
if ($Name -cnotmatch '^eve-\d{8}-\d{6}-\d{7}\.(dpapi|cms)\z') { throw 'Invalid backup filename.' }
$transfer = Join-Path $PSScriptRoot 'offsite.mjs'
if ($Mode -eq 'Save') {
  if (!$Name.EndsWith('.dpapi')) { throw 'Expected a local encrypted backup.' }
  $source = Join-Path $dir $Name
  $plain = [ProtectedData]::Unprotect([IO.File]::ReadAllBytes($source),$null,$scope)
  $remote = [IO.Path]::ChangeExtension($Name,'cms')
  $sealed = Protect-EveSnapshot $plain $remote $cert
  $check = Unprotect-EveSnapshot $sealed $remote $cert
  if (![Linq.Enumerable]::SequenceEqual[byte]($plain,$check)) { throw 'Portable verification failed.' }
  [Convert]::ToBase64String($sealed) | node $transfer save $remote
  if ($LASTEXITCODE) { throw 'Remote verification failed.' }
  Write-Output $remote
  return
}
$encoded = node $transfer fetch $Name
if ($LASTEXITCODE -or !$encoded) { throw 'Download failed.' }
$bytes = [Convert]::FromBase64String($encoded)
if ($Name.EndsWith('.cms')) {
  $plain = Unprotect-EveSnapshot $bytes $Name $cert
} else {
  $plain = [ProtectedData]::Unprotect($bytes,$null,$scope)
}
$local = [ProtectedData]::Protect($plain,$null,$scope)
$target = Join-Path $dir ('verified-'+[guid]::NewGuid().ToString('N'))
[void][IO.Directory]::CreateDirectory($target)
$path = Join-Path $target ([IO.Path]::ChangeExtension($Name,'dpapi'))
$file = [IO.File]::Open($path,'CreateNew','Write','None')
try { $file.Write($local,0,$local.Length) } finally { $file.Dispose() }
& (Join-Path $PSScriptRoot 'backup-eve.ps1') -VerifyPath $path -RestoreDrill:$RestoreDrill -PostgresRoot $PostgresRoot
Write-Output $path
