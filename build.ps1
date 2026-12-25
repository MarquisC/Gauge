param([switch]$Test, [string]$RepositoryUrl, [string]$OutputPath = 'Gauge.exe')
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$framework = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319"
$meta = "$env:WINDIR\System32\WinMetadata"
$options = @(
    '/nologo','/optimize+','/platform:x64','/warnaserror+','/utf8output',
    "/r:$framework\System.Runtime.dll", "/r:$framework\System.Runtime.WindowsRuntime.dll",
    "/r:$framework\System.Runtime.InteropServices.WindowsRuntime.dll",
    "/r:$meta\Windows.Devices.winmd", "/r:$meta\Windows.Foundation.winmd",
    "/r:$meta\Windows.Storage.winmd", '/r:System.Windows.Forms.dll', '/r:System.Drawing.dll', '/r:System.Xml.Linq.dll',
    'src\Bluetooth.cs', 'src\Program.cs', 'src\DeviceCatalog.cs', 'src\Glass.cs', 'src\GlassMenu.cs', 'src\RecentDevices.cs', 'src\DisplayPixels.cs', 'src\SpriteRequests.cs',
    '/resource:art\DeviceSprites.png,DeviceSprites.png', '/resource:build\GaugeRepository.txt,GaugeRepository.txt'
)
if (!(Test-Path build)) { New-Item -ItemType Directory build | Out-Null }
# The issue draft is opened only by a user action in the application.
if ([string]::IsNullOrWhiteSpace($RepositoryUrl)) {
    $gitCommand = Get-Command git -ErrorAction SilentlyContinue
    if ($gitCommand) {
        $origin = & git config --get remote.origin.url 2>$null
        if ($LASTEXITCODE -eq 0) { $RepositoryUrl = $origin }
    }
}
$publicRepository = ''
if ($RepositoryUrl -match '^(?:https://github\.com/|git@github\.com:|ssh://git@github\.com/)([A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+?)(?:\.git)?/?$') {
    $publicRepository = 'https://github.com/' + $Matches[1]
} elseif (![string]::IsNullOrWhiteSpace($RepositoryUrl)) {
    Write-Warning 'Repository URL is not a supported GitHub URL. Sprite requests will be available as local drafts.'
}
[IO.File]::WriteAllText((Join-Path $PSScriptRoot 'build\GaugeRepository.txt'), $publicRepository)
& .\tools\icon.ps1
$destination = if ([IO.Path]::IsPathRooted($OutputPath)) { [IO.Path]::GetFullPath($OutputPath) } else { [IO.Path]::GetFullPath((Join-Path $PSScriptRoot $OutputPath)) }
$outputFolder = Split-Path -Parent $destination
if (!(Test-Path -LiteralPath $outputFolder)) { New-Item -ItemType Directory -Path $outputFolder | Out-Null }
& "$framework\csc.exe" /target:winexe /win32manifest:src\Gauge.manifest /win32icon:build\Gauge.ico "/out:$destination" @options
if ($LASTEXITCODE) { throw 'Gauge compilation failed' }
if ($Test) {
    & "$framework\csc.exe" /target:exe /main:Gauge.Tests /out:build\Tests.exe @options tests\Tests.cs
    if ($LASTEXITCODE) { throw 'Test compilation failed' }
    & .\build\Tests.exe
    if ($LASTEXITCODE) { throw 'Tests failed' }
}
Write-Host "Built $destination"
