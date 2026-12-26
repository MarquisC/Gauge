& {
    $ErrorActionPreference = 'Stop'
    $ProgressPreference = 'SilentlyContinue'
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    if (![Environment]::Is64BitOperatingSystem -or $env:PROCESSOR_ARCHITECTURE -ne 'AMD64') {
        throw 'Gauge currently supports x64 Windows 11.'
    }

    $repository = 'https://github.com/MarquisC/Gauge'
    $nodeVersion = '24.24.0'
    $nodeHash = '97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc'
    $tempRoot = [IO.Path]::GetTempPath().TrimEnd('\')
    $work = Join-Path $tempRoot ('Gauge-bootstrap-' + [Guid]::NewGuid().ToString('N'))
    $previousPath = $env:Path
    $previousRepo = $env:GAUGE_REPOSITORY_URL
    $previousRevision = $env:GAUGE_SOURCE_REVISION
    $locationChanged = $false

    function Download-GaugeFile([string]$Url, [string]$Path) {
        & curl.exe --proto '=https' --proto-redir '=https' -fsSL --retry 2 $Url -o $Path
        if ($LASTEXITCODE -ne 0 -or !(Test-Path -LiteralPath $Path -PathType Leaf)) { throw "Download failed: $Url" }
    }

    try {
        New-Item -ItemType Directory -Path $work | Out-Null
        Write-Host 'Downloading Gauge source...'
        $archive = Join-Path $work 'gauge.zip'
        $sourceFolder = Join-Path $work 'source'
        $revision = $env:GAUGE_SOURCE_REVISION
        if (!$revision) {
            $check = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
            $revision = & curl.exe --proto '=https' --proto-redir '=https' -fsSL --retry 2 -H 'Accept: application/vnd.github.sha' -H 'User-Agent: Gauge-Desktop' -H 'Cache-Control: no-cache' "https://api.github.com/repos/MarquisC/Gauge/commits/main?check=$check"
            if ($LASTEXITCODE -ne 0) { throw 'Could not check the current Gauge revision.' }
        }
        if ($revision -notmatch '^[a-fA-F0-9]{40}$') { throw 'Invalid Gauge source revision.' }
        $revision = $revision.ToLowerInvariant()
        Download-GaugeFile "https://codeload.github.com/MarquisC/Gauge/zip/$revision" $archive
        [IO.Compression.ZipFile]::ExtractToDirectory($archive, $sourceFolder)
        $extracted = Join-Path $sourceFolder "Gauge-$revision"
        if (!(Test-Path -LiteralPath (Join-Path $extracted 'package-lock.json') -PathType Leaf)) { throw 'Gauge source archive is incomplete.' }
        # Keep npm and Electron's nested paths inside the Windows PowerShell path limit.
        $source = Join-Path $work 'src'
        Move-Item -LiteralPath $extracted -Destination $source

        $nodeFolder = $null
        $nodeCommand = Get-Command node.exe -ErrorAction SilentlyContinue
        if ($nodeCommand) {
            try {
                $actual = & $nodeCommand.Source -p 'process.execPath' 2>$null
                if ($LASTEXITCODE -eq 0 -and (Test-Path -LiteralPath $actual -PathType Leaf)) {
                    $majorMinor = & $actual --version 2>$null
                    if ($majorMinor -match '^v(\d+)\.(\d+)\.' -and ([int]$Matches[1] -gt 22 -or ([int]$Matches[1] -eq 22 -and [int]$Matches[2] -ge 12))) {
                        $candidate = Split-Path -Parent $actual
                        if (Test-Path -LiteralPath (Join-Path $candidate 'npm.cmd') -PathType Leaf) { $nodeFolder = $candidate }
                    }
                }
            } catch { }
        }
        if (!$nodeFolder) {
            Write-Host "Preparing isolated Node.js $nodeVersion..."
            $nodeFile = "node-v$nodeVersion-win-x64.zip"
            $nodeArchive = Join-Path $work $nodeFile
            Download-GaugeFile "https://nodejs.org/dist/v$nodeVersion/$nodeFile" $nodeArchive
            if ((Get-FileHash -LiteralPath $nodeArchive -Algorithm SHA256).Hash -ne $nodeHash) { throw 'Node.js archive checksum mismatch.' }
            [IO.Compression.ZipFile]::ExtractToDirectory($nodeArchive, $work)
            $nodeFolder = Join-Path $work "node-v$nodeVersion-win-x64"
        }

        $env:Path = "$nodeFolder;$previousPath"
        $env:GAUGE_REPOSITORY_URL = $repository
        $env:GAUGE_SOURCE_REVISION = $revision
        $npm = Join-Path $nodeFolder 'npm.cmd'
        Push-Location -LiteralPath $source
        $locationChanged = $true
        Write-Host 'Installing locked build dependencies...'
        & $npm ci --no-audit --no-fund
        if ($LASTEXITCODE -ne 0) { throw 'Gauge dependency installation failed.' }
        $installerArguments = @()
        if ($env:GAUGE_INSTALL_DIR) { $installerArguments += @('--install-dir', $env:GAUGE_INSTALL_DIR) }
        if ($env:GAUGE_NO_LAUNCH -eq '1') { $installerArguments += '--no-launch' }
        if ($env:GAUGE_NO_REGISTRATION -eq '1') { $installerArguments += '--no-registration' }
        & $npm run desktop:install -- @installerArguments
        if ($LASTEXITCODE -ne 0) { throw 'Gauge installation failed.' }
    } finally {
        if ($locationChanged) { Pop-Location }
        $env:Path = $previousPath
        $env:GAUGE_REPOSITORY_URL = $previousRepo
        $env:GAUGE_SOURCE_REVISION = $previousRevision
        if (Test-Path -LiteralPath $work -PathType Container) {
            $resolved = (Resolve-Path -LiteralPath $work).Path
            if ($resolved -eq [IO.Path]::GetFullPath($work) -and (Split-Path -Parent $resolved) -eq $tempRoot -and
                (Split-Path -Leaf $resolved).StartsWith('Gauge-bootstrap-') -and !(Get-Item -LiteralPath $resolved).Attributes.HasFlag([IO.FileAttributes]::ReparsePoint)) {
                try { Remove-Item -LiteralPath $resolved -Recurse -Force }
                catch { Write-Warning "Could not remove the temporary Gauge build directory: $($_.Exception.Message)" }
            }
        }
    }
}

# The preceding blank line completes the script block when PowerShell reads piped input.
