param([string]$InstallRoot, [switch]$NoRegistration)
& (Join-Path $PSScriptRoot 'desktop\uninstall-windows.ps1') -InstallRoot $InstallRoot -NoRegistration:$NoRegistration
