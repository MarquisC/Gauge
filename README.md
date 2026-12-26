# Gauge

Floating glass cards for Bluetooth and supported USB wireless devices and their batteries. [See a preview](docs/gauge-preview.png).

## Setup

- Windows 11 (x64) - verified.
- Internet access. The installer builds Gauge from source and prepares an isolated Node.js environment when needed.

## Install

**Windows (PowerShell)**

```powershell
curl.exe -fsSL https://raw.githubusercontent.com/MarquisC/Gauge/refs/heads/main/install-gauge.ps1 | powershell.exe -NoProfile -ExecutionPolicy Bypass -Command -
```

The installer opens **Gauge** automatically. Reopen it from the Windows Start menu. No desktop shortcut is required or created.

## Uninstall

**Windows**

```powershell
curl.exe -fsSL https://raw.githubusercontent.com/MarquisC/Gauge/refs/heads/main/uninstall-gauge.ps1 | powershell.exe -NoProfile -ExecutionPolicy Bypass -Command -
```

## More

- [Installation options and requirements](docs/installation.md)
- [Using Gauge](docs/usage.md)
- [Architecture and development](docs/development.md)
- [Artwork contributions](docs/artwork.md)
- [Privacy](docs/privacy.md)
- [Changelog](CHANGELOG.md) · [MIT License](LICENSE)
