param(
    [string]$InstallRoot,
    [switch]$RemoveData,
    [switch]$NoRegistration
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'tools\setup-common.ps1')
$root = Get-GaugeInstallRoot $InstallRoot
$executable = Join-Path $root 'Gauge.exe'
$mutex = Enter-GaugeSetupLock
try {
    if (!(Test-GaugeInstall $root)) {
        if (Test-Path -LiteralPath $root) { throw "No recognized Gauge installation was found in $root." }
        Write-Host 'Gauge is already uninstalled.'
        return
    }

    Stop-GaugeAtPath $executable
    if (!$NoRegistration) {
        Remove-GaugeShortcut ([Environment]::GetFolderPath('DesktopDirectory')) $executable
        Remove-GaugeShortcut ([Environment]::GetFolderPath('Programs')) $executable
        Unregister-GaugeApp $root
    }

    # Remove only files installed by Gauge, even if other files share the directory.
    foreach ($relativePath in @('Gauge.exe', 'Gauge.exe.new', 'Gauge.exe.previous', 'tools\setup-common.ps1', 'uninstall.ps1', '.gauge-install.json')) {
        $path = Join-Path $root $relativePath
        if (Test-Path -LiteralPath $path -PathType Leaf) { Remove-Item -LiteralPath $path -Force }
    }
    Remove-EmptyGaugeFolder (Join-Path $root 'tools')
    Remove-EmptyGaugeFolder $root

    if ($RemoveData) {
        $dataFolder = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Transductive\Gauge'
        foreach ($name in @('card-order.txt', 'recent-devices.xml', 'recent-devices.xml.tmp')) {
            $path = Join-Path $dataFolder $name
            if (Test-Path -LiteralPath $path -PathType Leaf) { Remove-Item -LiteralPath $path -Force }
        }
        Remove-EmptyGaugeFolder $dataFolder
        Write-Host 'Gauge preferences and recent device data removed.'
    } else {
        Write-Host 'Your Gauge preferences are retained for reinstallation.'
    }
    Write-Host 'Gauge uninstalled.'
} finally {
    $mutex.ReleaseMutex()
    $mutex.Dispose()
}
