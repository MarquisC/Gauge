param([string]$InstallRoot, [switch]$NoRegistration)
$ErrorActionPreference = 'Stop'
if (Test-Path -LiteralPath (Join-Path $PSScriptRoot 'tools\desktop-setup.ps1')) {
    . (Join-Path $PSScriptRoot 'tools\setup-common.ps1')
    . (Join-Path $PSScriptRoot 'tools\desktop-setup.ps1')
} else {
    . (Join-Path $PSScriptRoot '..\tools\setup-common.ps1')
    . (Join-Path $PSScriptRoot 'windows-package-common.ps1')
}
$root = Get-DesktopInstallRoot $InstallRoot
$executables = @((Join-Path $root 'Gauge.exe'), (Join-Path $root 'Gauge Desktop.exe'))
$mutex = Enter-GaugeSetupLock
try {
    if (!(Test-Path -LiteralPath $root)) { Write-Host 'Gauge is already uninstalled.'; return }
    if (!(Get-DesktopInstallRecord $root)) { throw "No recognized Gauge installation was found in $root." }
    foreach ($executable in $executables) { Stop-GaugeAtPath $executable }
    if (!$NoRegistration) {
        foreach ($executable in $executables) {
            foreach ($name in @('Gauge', 'Gauge Desktop')) {
                Remove-GaugeShortcut ([Environment]::GetFolderPath('DesktopDirectory')) $executable -ShortcutName $name
                Remove-GaugeShortcut ([Environment]::GetFolderPath('Programs')) $executable -ShortcutName $name
            }
        }
        Unregister-GaugeApp $root -Key $script:DesktopUninstallKey
    }
    Set-Location ([Environment]::GetFolderPath('LocalApplicationData'))
    Remove-DesktopOwnedDirectory $root
    Write-Host 'Gauge uninstalled. Your desktop preferences are retained.'
} finally {
    $mutex.ReleaseMutex()
    $mutex.Dispose()
}
