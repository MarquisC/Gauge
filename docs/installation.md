# Installation options

The quick-start commands in the [README](../README.md) download the current Gauge source, use a compatible local Node.js installation when available, or temporarily download the pinned Node.js 24.24.0 runtime from nodejs.org and verify its SHA-256 checksum. The scripts install locked npm dependencies, build the platform adapter, package Gauge, and remove the temporary source and build environment.

## Windows

Windows 11 x64 is the verified platform. The installer packages the Electron app with its prebuilt Windows API binding, then installs Gauge into `%LOCALAPPDATA%\Programs\Gauge Desktop`. It adds Gauge to the Start menu, registers Gauge with Windows Installed Apps, and opens it automatically. No desktop shortcut is created; a shortcut failure does not prevent the app from opening. The existing installation directory is retained for compatibility with upgrades. Administrator rights are unnecessary.

For a local source checkout with Node.js 22.12 or later, double-click `install-desktop.cmd` or run:

```powershell
npm ci
npm run desktop:install
```

## macOS (experimental)

The macOS script packages the shared desktop skin and the System Information Bluetooth adapter and installs an ad-hoc-signed `~/Applications/Gauge.app` and opens Gauge automatically. Existing default `Gauge Desktop.app` installs are replaced with `Gauge.app`, preserving preferences. No desktop shortcut is created. Hardware coverage remains experimental. Battery availability varies by device and macOS version.

From a checkout, use `bash install-desktop.sh` or the npm commands above. Intel and Apple Silicon are targeted.

## Uninstall and upgrades

Use **Check for Updates** from Gauge's right-click menu to check for a newer source revision and install it. Re-running an installer also updates the existing installation. Uninstall using the README command, Windows Installed Apps, `uninstall-desktop.cmd` or `bash uninstall-desktop.sh` from source, or by removing the macOS application bundle. Preferences and recent device state are retained if you reinstall.

Advanced source installs can pass `--install-dir`, `--no-launch`, and `--no-registration` to `npm run desktop:install --`. The remote installer accepts the equivalent optional environment variables `GAUGE_INSTALL_DIR`, `GAUGE_NO_LAUNCH=1`, and `GAUGE_NO_REGISTRATION=1`.
