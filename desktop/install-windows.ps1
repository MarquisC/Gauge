param(
    [Parameter(Mandatory=$true)][string]$PackagePath,
    [string]$InstallRoot,
    [switch]$NoRegistration,
    [switch]$NoLaunch
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot '..\tools\setup-common.ps1')
. (Join-Path $PSScriptRoot 'windows-package-common.ps1')
$root = Get-DesktopInstallRoot $InstallRoot
$package = [IO.Path]::GetFullPath($PackagePath)
$record = Get-DesktopInstallRecord $package
if (!$record -or !(Test-Path -LiteralPath (Join-Path $package 'Gauge.exe') -PathType Leaf)) { throw 'The portable package is incomplete.' }
if ($root -eq $package) { throw 'Choose an installation folder separate from the package.' }
$stage = $root + '.stage-' + [Guid]::NewGuid().ToString('N')
$backup = $root + '.previous-' + [Guid]::NewGuid().ToString('N')
$executable = Join-Path $root 'Gauge.exe'
$legacyExecutable = Join-Path $root 'Gauge Desktop.exe'
$mutex = Enter-GaugeSetupLock
try {
    if ((Test-Path -LiteralPath $root) -and !(Get-DesktopInstallRecord $root) -and @(Get-ChildItem -LiteralPath $root -Force).Count -gt 0) {
        throw "The installation folder contains unrelated files: $root"
    }
    if (!$NoRegistration -and (Test-Path -LiteralPath $script:DesktopUninstallKey)) {
        $registered = (Get-ItemProperty -LiteralPath $script:DesktopUninstallKey).InstallLocation
        if ($registered -and $registered -ne $root) { throw 'Uninstall the current Gauge installation before installing to a different folder.' }
    }
    New-Item -ItemType Directory -Path (Split-Path -Parent $root) -Force | Out-Null
    # Robocopy handles long source paths even on Windows PowerShell 5.1.
    & "$env:SystemRoot\System32\robocopy.exe" $package $stage /E /XJ /R:2 /W:1 /NFL /NDL /NJH /NJS /NP
    if ($LASTEXITCODE -ge 8) { throw "Could not copy the Gauge package (robocopy exit code $LASTEXITCODE)." }
    if (!(Get-DesktopInstallRecord $stage)) { throw 'Could not stage the Gauge package.' }
    $record | Add-Member -NotePropertyName registered -NotePropertyValue (!$NoRegistration) -Force
    [IO.File]::WriteAllText((Join-Path $stage 'resources\app\gauge-install.json'), ($record | ConvertTo-Json -Compress))
    $toolsFolder = Join-Path $stage 'tools'
    New-Item -ItemType Directory -Path $toolsFolder -Force | Out-Null
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'uninstall-windows.ps1') -Destination (Join-Path $stage 'uninstall.ps1')
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'windows-package-common.ps1') -Destination (Join-Path $toolsFolder 'desktop-setup.ps1')
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot '..\tools\setup-common.ps1') -Destination (Join-Path $toolsFolder 'setup-common.ps1')
    Stop-GaugeAtPath $executable
    Stop-GaugeAtPath $legacyExecutable
    if (Test-Path -LiteralPath $root) {
        if (Get-DesktopInstallRecord $root) { Move-Item -LiteralPath $root -Destination $backup }
        else { Remove-EmptyGaugeFolder $root }
    }
    try { Move-Item -LiteralPath $stage -Destination $root }
    catch {
        if ((Test-Path -LiteralPath $backup) -and !(Test-Path -LiteralPath $root)) { Move-Item -LiteralPath $backup -Destination $root }
        throw
    }
    if (Test-Path -LiteralPath $backup) { Remove-DesktopOwnedDirectory $backup }
    if (!$NoRegistration) {
        Register-GaugeApp $root $executable $record.version -Key $script:DesktopUninstallKey -DisplayName 'Gauge'
        try {
            foreach ($folder in @('DesktopDirectory', 'Programs')) {
                Remove-GaugeShortcut ([Environment]::GetFolderPath($folder)) $legacyExecutable -ShortcutName 'Gauge Desktop'
            }
            Write-GaugeShortcut ([Environment]::GetFolderPath('Programs')) $executable $legacyExecutable -ShortcutName 'Gauge' | Out-Null
        } catch {
            Write-Warning "Gauge is installed, but its shortcuts could not be updated: $($_.Exception.Message)"
        }
    }
    Write-Host "Gauge $($record.version) installed to $root"
    if (!$NoLaunch) { Start-Process -FilePath $executable -WorkingDirectory $root -WindowStyle Normal }
} finally {
    Remove-DesktopStage $stage $root
    $mutex.ReleaseMutex()
    $mutex.Dispose()
}
