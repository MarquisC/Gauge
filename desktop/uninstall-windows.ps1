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
$executable = Join-Path $root 'Gauge Desktop.exe'
$mutex = Enter-GaugeSetupLock
try {
    if (!(Test-Path -LiteralPath $root)) { Write-Host 'Gauge Desktop is already uninstalled.'; return }
    if (!(Get-DesktopInstallRecord $root)) { throw "No recognized Gauge Desktop installation was found in $root." }
    Stop-GaugeAtPath $executable
    if (!$NoRegistration) {
        Remove-GaugeShortcut ([Environment]::GetFolderPath('DesktopDirectory')) $executable -ShortcutName 'Gauge Desktop'
        Remove-GaugeShortcut ([Environment]::GetFolderPath('Programs')) $executable -ShortcutName 'Gauge Desktop'
        Unregister-GaugeApp $root -Key $script:DesktopUninstallKey
    }
    Set-Location ([Environment]::GetFolderPath('LocalApplicationData'))
    Remove-DesktopOwnedDirectory $root
    Write-Host 'Gauge Desktop uninstalled. Your desktop preferences are retained.'
} finally {
    $mutex.ReleaseMutex()
    $mutex.Dispose()
}
