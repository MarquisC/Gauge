$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent (Split-Path -Parent $PSScriptRoot))
$framework = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319"
$meta = "$env:WINDIR\System32\WinMetadata"
$output = Join-Path $root 'build\Gauge.Bluetooth.exe'
if (!(Test-Path (Split-Path -Parent $output))) { New-Item -ItemType Directory -Path (Split-Path -Parent $output) | Out-Null }
$options = @(
    '/nologo','/target:exe','/platform:x64','/optimize+','/warnaserror+',
    "/out:$output", "/r:$framework\System.Runtime.dll", "/r:$framework\System.Runtime.WindowsRuntime.dll",
    "/r:$framework\System.Runtime.InteropServices.WindowsRuntime.dll", "/r:$meta\Windows.Devices.winmd",
    "/r:$meta\Windows.Foundation.winmd", "/r:$meta\Windows.Storage.winmd", '/r:System.Web.Extensions.dll',
    (Join-Path $root 'src\Bluetooth.cs'), (Join-Path $root 'src\UsbReceiver.cs'), (Join-Path $root 'src\UsbDiscovery.cs'), (Join-Path $root 'src\HidBattery.cs'), (Join-Path $PSScriptRoot 'Bridge.cs')
)
& "$framework\csc.exe" @options
if ($LASTEXITCODE) { throw 'Windows Bluetooth adapter build failed.' }
& (Join-Path $root 'tools\icon.ps1')
Write-Host "Built $output"
