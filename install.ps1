param([string]$InstallRoot, [switch]$NoLaunch, [switch]$NoRegistration)
$ErrorActionPreference = 'Stop'
$flags = @()
if ($InstallRoot) { $flags += @('--install-dir', $InstallRoot) }
if ($NoLaunch) { $flags += '--no-launch' }
if ($NoRegistration) { $flags += '--no-registration' }
Push-Location -LiteralPath $PSScriptRoot
try {
    & npm.cmd ci --no-audit --no-fund
    if ($LASTEXITCODE -ne 0) { throw 'Gauge dependency installation failed.' }
    & npm.cmd run install:gauge -- @flags
    if ($LASTEXITCODE -ne 0) { throw 'Gauge installation failed.' }
} finally { Pop-Location }
