$script:DesktopProductId = 'com.transductive.gauge.desktop'
$script:DesktopUninstallKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Transductive.Gauge.Desktop'

function Get-DesktopInstallRoot {
    param([string]$Path)
    if ([string]::IsNullOrWhiteSpace($Path)) { $Path = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Programs\Gauge Desktop' }
    return Get-GaugeInstallRoot $Path
}

function Get-DesktopInstallRecord {
    param([string]$Root)
    $marker = Join-Path $Root 'resources\app\gauge-install.json'
    if (!(Test-Path -LiteralPath $marker -PathType Leaf)) { return $null }
    try {
        $record = Get-Content -LiteralPath $marker -Raw | ConvertFrom-Json
        if ($record.product -eq $script:DesktopProductId) { return $record }
    } catch {}
    return $null
}

function Remove-DesktopOwnedDirectory {
    param([string]$Path)
    if (!(Test-Path -LiteralPath $Path -PathType Container)) { return }
    $absolute = [IO.Path]::GetFullPath($Path).TrimEnd('\')
    $resolved = (Resolve-Path -LiteralPath $absolute).Path.TrimEnd('\')
    if ($resolved -ne $absolute -or !$absolute -or !$([IO.Path]::GetFileName($absolute)) -or
        (Get-Item -LiteralPath $absolute).Attributes.HasFlag([IO.FileAttributes]::ReparsePoint) -or !(Get-DesktopInstallRecord $absolute)) {
        throw "Refusing to remove an unrecognized Gauge Desktop directory: $absolute"
    }
    Remove-Item -LiteralPath $absolute -Recurse -Force
}

function Remove-DesktopStage {
    param([string]$Path, [string]$Root)
    if (!(Test-Path -LiteralPath $Path -PathType Container)) { return }
    $absolute = [IO.Path]::GetFullPath($Path)
    $resolved = (Resolve-Path -LiteralPath $absolute).Path
    if ($resolved -ne $absolute -or (Split-Path -Parent $absolute) -ne (Split-Path -Parent $Root) -or
        !(Split-Path -Leaf $absolute).StartsWith((Split-Path -Leaf $Root) + '.stage-') -or
        (Get-Item -LiteralPath $absolute).Attributes.HasFlag([IO.FileAttributes]::ReparsePoint)) {
        throw "Refusing to remove unexpected staging directory: $absolute"
    }
    Remove-Item -LiteralPath $absolute -Recurse -Force
}
