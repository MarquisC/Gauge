& {
    $ErrorActionPreference = 'Stop'
    $folder = if ($env:GAUGE_INSTALL_DIR) { [IO.Path]::GetFullPath($env:GAUGE_INSTALL_DIR) } else {
        Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Programs\Gauge Desktop'
    }
    if (!(Test-Path -LiteralPath $folder)) { Write-Host 'Gauge Desktop is already uninstalled.'; return }
    $marker = Join-Path $folder 'resources\app\gauge-install.json'
    $uninstaller = Join-Path $folder 'uninstall.ps1'
    if (!(Test-Path -LiteralPath $marker -PathType Leaf) -or !(Test-Path -LiteralPath $uninstaller -PathType Leaf)) {
        throw "No recognized Gauge Desktop installation was found in $folder."
    }
    $record = Get-Content -LiteralPath $marker -Raw | ConvertFrom-Json
    if ($record.product -ne 'com.transductive.gauge.desktop') { throw 'Gauge installation marker does not match.' }
    & $uninstaller -InstallRoot $folder -NoRegistration:($env:GAUGE_NO_REGISTRATION -eq '1')
}

# The preceding blank line completes the script block when PowerShell reads piped input.
