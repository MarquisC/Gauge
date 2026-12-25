param([switch]$Test)
$ErrorActionPreference = 'Stop'
Push-Location -LiteralPath $PSScriptRoot
try {
    & npm.cmd run build
    if ($LASTEXITCODE -ne 0) { throw 'Gauge build failed.' }
    if ($Test) {
        & npm.cmd test
        if ($LASTEXITCODE -ne 0) { throw 'Gauge tests failed.' }
    }
} finally { Pop-Location }
