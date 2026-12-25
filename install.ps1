param(
    [string]$InstallRoot,
    [string]$RepositoryUrl,
    [switch]$NoLaunch,
    [switch]$NoRegistration,
    [switch]$UsePrebuilt
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'tools\setup-common.ps1')
if ([Environment]::OSVersion.Platform -ne [PlatformID]::Win32NT -or ![Environment]::Is64BitOperatingSystem) {
    throw 'Gauge currently supports 64-bit Windows 11.'
}

$root = Get-GaugeInstallRoot $InstallRoot
if ($root -eq [IO.Path]::GetFullPath($PSScriptRoot).TrimEnd('\')) { throw 'Choose an installation folder separate from the source repository.' }
$executable = Join-Path $root 'Gauge.exe'
$sourceExecutable = Join-Path $PSScriptRoot 'Gauge.exe'
$stage = Join-Path ([IO.Path]::GetTempPath()) ('Gauge-setup-' + [Guid]::NewGuid().ToString('N'))
$stagedExecutable = Join-Path $stage 'Gauge.exe'
$mutex = Enter-GaugeSetupLock
try {
    if ((Test-Path -LiteralPath $root) -and !(Test-GaugeInstall $root) -and @(Get-ChildItem -LiteralPath $root -Force).Count -gt 0) {
        throw "The installation folder is occupied by an unrecognized installation: $root"
    }
    if (!$NoRegistration -and (Test-Path -LiteralPath $script:GaugeUninstallKey)) {
        $registered = (Get-ItemProperty -LiteralPath $script:GaugeUninstallKey).InstallLocation
        if ($registered -and $registered -ne $root) { throw 'Uninstall the existing Gauge installation before choosing a different installation folder.' }
    }
    New-Item -ItemType Directory -Path $stage | Out-Null
    $buildScript = Join-Path $PSScriptRoot 'build.ps1'
    if (!$UsePrebuilt -and (Test-Path -LiteralPath $buildScript -PathType Leaf)) {
        Write-Host 'Building Gauge from source...'
        & $buildScript -RepositoryUrl $RepositoryUrl -OutputPath $stagedExecutable
    } else {
        if (!(Test-Path -LiteralPath $sourceExecutable -PathType Leaf)) { throw 'No Gauge.exe or source build is available.' }
        Copy-Item -LiteralPath $sourceExecutable -Destination $stagedExecutable
    }
    if (!(Test-Path -LiteralPath $stagedExecutable -PathType Leaf)) { throw 'The Gauge build did not produce an executable.' }
    $version = [Diagnostics.FileVersionInfo]::GetVersionInfo($stagedExecutable).FileVersion
    if (!$version) { $version = '0.0.0' }

    Stop-GaugeAtPath $executable
    New-Item -ItemType Directory -Path $root -Force | Out-Null
    Write-GaugeMarker $root $version
    $toolsFolder = Join-Path $root 'tools'
    New-Item -ItemType Directory -Path $toolsFolder -Force | Out-Null
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'uninstall.ps1') -Destination (Join-Path $root 'uninstall.ps1') -Force
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'tools\setup-common.ps1') -Destination (Join-Path $toolsFolder 'setup-common.ps1') -Force
    $replacement = Join-Path $root 'Gauge.exe.new'
    Copy-Item -LiteralPath $stagedExecutable -Destination $replacement -Force
    if (Test-Path -LiteralPath $executable) {
        $backup = Join-Path $root 'Gauge.exe.previous'
        if (Test-Path -LiteralPath $backup) { Remove-Item -LiteralPath $backup -Force }
        [IO.File]::Replace($replacement, $executable, $backup)
        Remove-Item -LiteralPath $backup -Force
    } else { [IO.File]::Move($replacement, $executable) }

    if (!$NoRegistration) {
        $desktop = [Environment]::GetFolderPath('DesktopDirectory')
        $programs = [Environment]::GetFolderPath('Programs')
        Write-GaugeShortcut $desktop $executable $sourceExecutable | Out-Null
        Write-GaugeShortcut $programs $executable $sourceExecutable | Out-Null
        Register-GaugeApp $root $executable $version
    }

    Write-Host "Gauge $version installed to $root"
    if (!$NoRegistration) { Write-Host 'Available from the Desktop, Start menu, and Installed Apps.' }
    if (!$NoLaunch) {
        # Migrate a running copy from this checkout to the installed executable.
        Stop-GaugeAtPath $sourceExecutable
        Start-Process -FilePath $executable -WorkingDirectory $root -WindowStyle Normal
    }
} finally {
    if (Test-Path -LiteralPath $stagedExecutable) { Remove-Item -LiteralPath $stagedExecutable -Force }
    Remove-EmptyGaugeFolder $stage
    $mutex.ReleaseMutex()
    $mutex.Dispose()
}
