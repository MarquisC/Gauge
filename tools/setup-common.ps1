$script:GaugeProductId = 'Transductive.Gauge'
$script:GaugeUninstallKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Transductive.Gauge'

function Get-GaugeInstallRoot {
    param([string]$Path)
    if ([string]::IsNullOrWhiteSpace($Path)) {
        $Path = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Programs\Gauge'
    }
    $resolved = [IO.Path]::GetFullPath($Path).TrimEnd('\')
    if ($resolved -eq [IO.Path]::GetPathRoot($resolved).TrimEnd('\')) {
        throw 'Choose a dedicated folder for Gauge.'
    }
    return $resolved
}

function Get-GaugeMarker {
    param([string]$Root)
    return (Join-Path $Root '.gauge-install.json')
}

function Test-GaugeInstall {
    param([string]$Root)
    $marker = Get-GaugeMarker $Root
    if (!(Test-Path -LiteralPath $marker -PathType Leaf)) { return $false }
    try {
        $record = Get-Content -LiteralPath $marker -Raw | ConvertFrom-Json
        return (($record.product -eq $script:GaugeProductId) -and ($record.installRoot -eq $Root))
    } catch { return $false }
}

function Write-GaugeMarker {
    param([string]$Root, [string]$Version)
    $marker = Get-GaugeMarker $Root
    [pscustomobject]@{ product = $script:GaugeProductId; installRoot = $Root; version = $Version } |
        ConvertTo-Json -Compress | Set-Content -LiteralPath $marker -Encoding UTF8
}

function Enter-GaugeSetupLock {
    $created = $false
    $mutex = [System.Threading.Mutex]::new($false, 'Local\Transductive.Gauge.Setup', [ref]$created)
    try {
        if (!$mutex.WaitOne(15000)) { throw 'Another Gauge installer or uninstaller is running.' }
    } catch [System.Threading.AbandonedMutexException] {
        # An interrupted setup can be retried.
    } catch {
        $mutex.Dispose()
        throw
    }
    return $mutex
}

function Stop-GaugeAtPath {
    param([string]$Executable)
    $processName = [IO.Path]::GetFileNameWithoutExtension($Executable)
    $processes = @(Get-Process -Name $processName -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $Executable })
    if ($processes.Count -eq 0) { return }
    if (!('GaugeSetup.NativeWindow' -as [type])) {
        Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
namespace GaugeSetup {
    public static class NativeWindow {
        public delegate bool Callback(IntPtr window, IntPtr parameter);
        [DllImport("user32.dll")] private static extern bool EnumWindows(Callback callback, IntPtr parameter);
        [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetWindowText(IntPtr window, StringBuilder title, int length);
        [DllImport("user32.dll")] private static extern bool PostMessage(IntPtr window, uint message, IntPtr wparam, IntPtr lparam);
        public static void CloseGauge(int target) {
            EnumWindows((window, unused) => {
                uint process;
                GetWindowThreadProcessId(window, out process);
                if (process == target) {
                    var title = new StringBuilder(64);
                    GetWindowText(window, title, title.Capacity);
                    if (title.ToString() == "Gauge") PostMessage(window, 0x10, IntPtr.Zero, IntPtr.Zero);
                }
                return true;
            }, IntPtr.Zero);
        }
    }
}
'@
    }
    foreach ($process in $processes) {
        if ($process.HasExited) { continue }
        [GaugeSetup.NativeWindow]::CloseGauge($process.Id)
    }
    foreach ($process in $processes) {
        if ($process.HasExited) { continue }
        if (!$process.WaitForExit(10000)) { throw 'Gauge is still running. Close it from its right-click menu and retry.' }
    }
}

function Write-GaugeShortcut {
    param([string]$Folder, [string]$Executable, [string]$SourceExecutable, [string]$ShortcutName = 'Gauge')
    if (!(Test-Path -LiteralPath $Folder)) { New-Item -ItemType Directory -Path $Folder -Force | Out-Null }
    $shell = New-Object -ComObject WScript.Shell
    try {
        foreach ($name in @("$ShortcutName.lnk", "$ShortcutName (Installed).lnk")) {
            $path = Join-Path $Folder $name
            $shortcut = $shell.CreateShortcut($path)
            try {
                if ((Test-Path -LiteralPath $path) -and $shortcut.TargetPath -ne $Executable -and
                    ([string]::IsNullOrWhiteSpace($SourceExecutable) -or $shortcut.TargetPath -ne $SourceExecutable)) { continue }
                $shortcut.TargetPath = $Executable
                $shortcut.WorkingDirectory = Split-Path -Parent $Executable
                $shortcut.IconLocation = "$Executable,0"
                $shortcut.Description = 'View Bluetooth battery levels'
                $shortcut.Save()
                return $path
            } finally { [Runtime.InteropServices.Marshal]::ReleaseComObject($shortcut) | Out-Null }
        }
        throw "Could not create a Gauge shortcut in $Folder because existing shortcuts use both names."
    } finally { [Runtime.InteropServices.Marshal]::ReleaseComObject($shell) | Out-Null }
}

function Remove-GaugeShortcut {
    param([string]$Folder, [string]$Executable, [string]$ShortcutName = 'Gauge')
    if (!(Test-Path -LiteralPath $Folder -PathType Container)) { return }
    $shell = New-Object -ComObject WScript.Shell
    try {
        foreach ($name in @("$ShortcutName.lnk", "$ShortcutName (Installed).lnk")) {
            $path = Join-Path $Folder $name
            if (!(Test-Path -LiteralPath $path -PathType Leaf)) { continue }
            $shortcut = $shell.CreateShortcut($path)
            try { $matches = $shortcut.TargetPath -eq $Executable }
            finally { [Runtime.InteropServices.Marshal]::ReleaseComObject($shortcut) | Out-Null }
            if ($matches) { Remove-Item -LiteralPath $path -Force }
        }
    } finally { [Runtime.InteropServices.Marshal]::ReleaseComObject($shell) | Out-Null }
}

function Register-GaugeApp {
    param([string]$Root, [string]$Executable, [string]$Version, [string]$Key = $script:GaugeUninstallKey, [string]$DisplayName = 'Gauge')
    if (Test-Path -LiteralPath $Key) {
        $registered = (Get-ItemProperty -LiteralPath $Key -ErrorAction SilentlyContinue).InstallLocation
        if ($registered -and $registered -ne $Root) { throw 'A different Gauge installation is registered. Uninstall it before installing to a new folder.' }
    }
    $uninstallScript = Join-Path $Root 'uninstall.ps1'
    $powershell = Join-Path $env:WINDIR 'System32\WindowsPowerShell\v1.0\powershell.exe'
    $command = '"{0}" -NoProfile -ExecutionPolicy Bypass -File "{1}" -InstallRoot "{2}"' -f $powershell, $uninstallScript, $Root
    New-Item -Path $Key -Force | Out-Null
    $properties = @{
        DisplayName = $DisplayName; DisplayVersion = $Version; Publisher = 'Transductive'; InstallLocation = $Root
        DisplayIcon = $Executable; UninstallString = $command; QuietUninstallString = $command
    }
    foreach ($entry in $properties.GetEnumerator()) {
        New-ItemProperty -LiteralPath $Key -Name $entry.Key -Value $entry.Value -PropertyType String -Force | Out-Null
    }
    foreach ($name in @('NoModify', 'NoRepair')) { New-ItemProperty -LiteralPath $Key -Name $name -Value 1 -PropertyType DWord -Force | Out-Null }
}

function Unregister-GaugeApp {
    param([string]$Root, [string]$Key = $script:GaugeUninstallKey)
    if (!(Test-Path -LiteralPath $Key)) { return }
    if ((Get-ItemProperty -LiteralPath $Key).InstallLocation -eq $Root) { Remove-Item -LiteralPath $Key -Force }
}

function Remove-EmptyGaugeFolder {
    param([string]$Path)
    if ((Test-Path -LiteralPath $Path -PathType Container) -and @(Get-ChildItem -LiteralPath $Path -Force).Count -eq 0) {
        Remove-Item -LiteralPath $Path -Force
    }
}
