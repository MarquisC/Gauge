# Architecture and development

Gauge is an Electron application for Windows. Its HTML/CSS/JavaScript renderer, device catalog, preferences, card ordering, refresh logic, and installers use one codebase. There is no separate C# application or compiled Gauge device helper.

On Windows, `desktop/adapters/windows.mjs` starts two short-lived JavaScript workers using Electron's bundled Node runtime. Bluetooth and USB queries have independent deadlines, so a stalled device does not block the UI or the other transport. The workers use [Koffi](https://koffi.dev/) to call Windows DLLs directly; its prebuilt Node-API binding is packaged with Gauge. End users do not need a C# compiler, Windows SDK, or Visual Studio.

`desktop/adapters/windows/native.mjs` uses the Windows device query APIs for connected Bluetooth endpoints and battery properties, Bluetooth GATT APIs for the standard Battery Service, Configuration Manager for USB discovery, and HID APIs for advertised Battery Strength reports. Missing or ambiguous readings stay unknown, and a connected receiver alone does not mark a sleeping accessory online. The device query and HID layouts follow the Windows SDK's `devquerydef.h`, `devpropdef.h`, `hidpi.h`, and `bthledef.h` declarations. The native adapter is currently packaged for x64 Windows.

The Areson reader uses the existing battery-status protocol for the `25A7:FA07` receiver. Only its matching feature/input collections receive the GetPower request. The receiver ID is shared across models, so the installed M913 utility is a local model hint. Protocol parsing and scan decisions live in `protocol.mjs` and `scan.mjs` and are tested independently of hardware. See the [Areson protocol notes](https://github.com/krisgfx9/Wireless-Device-Battery-Monitor/blob/main/docs/areson.md), [Windows GATT API](https://learn.microsoft.com/en-us/windows/win32/api/bluetoothleapis/), and [Windows HID collection capabilities](https://learn.microsoft.com/en-us/windows-hardware/drivers/hid/collection-capability).

On Windows x64 with Node.js 22.12 or later:

```powershell
npm ci
npm start              # run Gauge
npm test               # shared logic and Windows protocol fixtures
npm run build          # prepare Windows assets; no application compiler
npm run package        # package Gauge for Windows x64
npm run install:gauge  # install and open Gauge
npm run uninstall:gauge
```

`npm run test:windows` checks the live Windows adapter and validates its result shape. A machine with Bluetooth and USB accessories is still needed to verify actual hardware readings. `npm run release` creates the Windows ZIP with install/uninstall scripts and its SHA-256 checksum.

The older `desktop:*` npm commands, `install.cmd`, `install.ps1`, `uninstall.cmd`, and `uninstall.ps1` now all route to this same Electron application. Existing Electron preferences and installation identifiers are retained for upgrades.

[Return to Gauge](../README.md).
