# Architecture and development

Gauge Desktop uses Electron for one shared HTML/CSS/JavaScript renderer. Its Windows adapter invokes a small native helper using WinRT for Bluetooth and Windows HID APIs for supported 2.4 GHz receivers. macOS uses the native System Information Bluetooth report. The shared model handles device order, recent devices, refresh timing, and artwork independently of the operating system.

The Windows Areson USB reader (`src/UsbReceiver.cs`) uses the battery-status packet documented in [the Areson receiver protocol notes](https://github.com/krisgfx9/Wireless-Device-Battery-Monitor/blob/main/docs/areson.md). Only the matching receiver's vendor feature/input collections are queried. The shared receiver identifier alone cannot distinguish all mouse models, so the installed M913 utility is a local model hint.

`src/UsbDiscovery.cs` enumerates present physical USB devices, identifies receiver candidates from their reported descriptions or known IDs, and associates their HID collections through the Windows device-parent tree. `src/HidBattery.cs` reads the advertised standard Battery Strength usage (page `0x06`, usage `0x20`) using HID feature or input report queries and scales the declared logical range to a percentage. Unknown vendor-specific reports are ignored. The standard reader avoids assigning a single accessory battery value when multiple readings are ambiguous. See the [USB HID Usage Tables](https://usb.org/sites/default/files/hut1_2.pdf) and [Windows HID collection capabilities](https://learn.microsoft.com/en-us/windows-hardware/drivers/hid/collection-capability).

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
