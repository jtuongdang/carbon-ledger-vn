# Sign a separate copy on the publisher's Windows host. Do not export the private key.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidatePattern('^[A-Fa-f0-9]{40}$')][string]$Thumbprint,
    [Parameter(Mandatory)][ValidatePattern('^https://')][string]$TimestampUrl,
    [switch]$Sign
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$version = (Get-Content -Raw (Join-Path $root 'desktop/package.json') | ConvertFrom-Json).version
$name = "CarbonLedger-VN-$version-win-x64.exe"
$release = Join-Path $root 'desktop/release'
$source = Join-Path $release $name
$expected = ((Get-Content -Raw "$source.sha256") -split '\s+')[0]
if ((Get-FileHash -Algorithm SHA256 $source).Hash -ne $expected) { throw 'Unsigned installer checksum mismatch' }
$certificate = Get-Item "Cert:\CurrentUser\My\$Thumbprint"
if (-not $certificate.HasPrivateKey -or $certificate.NotAfter -lt (Get-Date)) { throw 'Missing or expired code signing key' }
$tool = (Get-Command signtool.exe -CommandType Application).Source
if (-not $Sign) { Write-Output "Ready to sign $name"; return }
$folder = Join-Path $release 'authenticode'
New-Item -Path $folder -ItemType Directory -Force | Out-Null
$target = Join-Path $folder $name
if (Test-Path $target) { throw 'Signed destination already exists' }
$stage = Join-Path $folder ("staging-" + [guid]::NewGuid().ToString() + ".exe")
try {
    Copy-Item $source $stage
    & $tool sign /sha1 $Thumbprint /fd SHA256 /tr $TimestampUrl /td SHA256 $stage
    if ($LASTEXITCODE -ne 0) { throw 'Signing failed' }
    & $tool verify /pa /all /tw $stage
    if ($LASTEXITCODE -ne 0) { throw 'Authenticode validation failed' }
    $signature = Get-AuthenticodeSignature -FilePath $stage
    if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Thumbprint -ne $Thumbprint -or -not $signature.TimeStamperCertificate) { throw 'Signer or timestamp mismatch' }
    Move-Item $stage $target
    $digest = (Get-FileHash -Algorithm SHA256 $target).Hash.ToLowerInvariant()
    Set-Content -Encoding ascii -Path "$target.sha256" -Value "$digest  $name"
    Write-Output "Verified $target. Regenerate the .clupdate for the signed bytes."
} finally {
    if (Test-Path $stage) { Remove-Item -LiteralPath $stage }
}
