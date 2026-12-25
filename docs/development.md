# Architecture and development

Gauge Desktop uses Electron for one shared HTML/CSS/JavaScript renderer. Its Windows adapter invokes a small native WinRT helper; macOS uses the native System Information Bluetooth report. The shared model handles device order, recent devices, refresh timing, and artwork independently of the operating system.

With Node.js 22.12 or later:

```bash
npm ci
npm run desktop        # run the shared desktop application
npm run desktop:test   # shared logic and adapter parser tests
npm run desktop:package
```

The Windows build uses the inbox .NET Framework compiler and Windows metadata. `npm test` checks the Windows backend and native application. `npm run desktop:release` creates a prebuilt Windows ZIP in `build/releases` with install/uninstall scripts and its SHA-256 checksum.

The original native Windows application remains available separately through `install.cmd` and `uninstall.cmd`. It has its own preferences and does not require Node.js.

[Return to Gauge](../README.md).
