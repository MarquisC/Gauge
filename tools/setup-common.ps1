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
    # The older Gauge Desktop executable does not understand --gauge-quit.
    # Starting it would race the directory swap, so close its existing windows only.
    if ($processName -eq 'Gauge Desktop') {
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
            if (!$process.HasExited) { [GaugeSetup.NativeWindow]::CloseGauge($process.Id) }
        }
    } else {
        # Modern Gauge exits on this argument, even when it is the only instance.
        $quit = Start-Process -FilePath $Executable -ArgumentList '--gauge-quit' -WorkingDirectory (Split-Path -Parent $Executable) -WindowStyle Hidden -PassThru
        $processes += $quit
    }
    foreach ($process in $processes) {
        if ($process.HasExited) { continue }
        # Also close older builds that predate the quit argument. Helper processes
        # have no main window and exit when the application closes.
        $process.CloseMainWindow() | Out-Null
    }
    foreach ($process in $processes) {
        if ($process.HasExited) { continue }
        if (!$process.WaitForExit(10000)) { throw 'Gauge is still running. Close it from its right-click menu and retry.' }
    }
    if (Get-Process -Name $processName -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $Executable }) {
        throw 'Gauge restarted during setup. Close it from its right-click menu and retry.'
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
