# Gauge

Floating glass cards for your Bluetooth devices and their batteries. Gauge brings a small, consistent desktop skin to Windows and macOS, with a Bluetooth adapter for each operating system.

![Gauge desktop preview with example readings](docs/gauge-preview.png)

| Platform | Status |
| --- | --- |
| Windows 11 (x64) | Verified |
| macOS (Intel and Apple Silicon) | Experimental - Mac hardware validation pending |

## Install

### Windows

Download and extract the Windows x64 ZIP from [Releases](https://github.com/MarquisC/Gauge/releases), then double-click `install.cmd`. The prebuilt release includes its runtime and Bluetooth helper and needs no Node.js or administrator rights.

Alternatively, clone this repository with Node.js 22.12 or later installed and double-click `install-desktop.cmd` to build and install from source.

Gauge Desktop appears in the Desktop and Start menu and in Windows Installed Apps. To remove it, use Windows Installed Apps or double-click `uninstall.cmd` from the release ZIP (`uninstall-desktop.cmd` from source).

### macOS (experimental)

With Node.js 22.12 or later installed, clone the repository and run:

```bash
bash install-desktop.sh
```

This builds a local, ad-hoc-signed `~/Applications/Gauge Desktop.app`. Use `bash uninstall-desktop.sh` to remove it. Mac installation and live Bluetooth behavior still need verification on Mac hardware. Battery availability varies by device and macOS version.

### Source workflow

These commands select the Bluetooth adapter for the operating system running the build:

```bash
npm ci
npm run desktop:install
npm run desktop:uninstall
```

## Using Gauge

- Drag a card to reorder it. Hold Shift while dragging to move the whole group.
- Click a card's refresh icon to check that device. Automatic refresh runs every 30 seconds.
- Right-click a card for Layout, Refresh Target, Help, and Close Gauge.
- Refresh icons turn yellow at 75% of the selected freshness target and red at the target. The default target is one hour.
- Sleeping and disconnected devices stay visible with an Offline badge and their last known reading for 24 hours after they were last detected, including across app restarts.
- **Not Reported** means the operating system or device did not provide a percentage. Known wall-powered devices show **AC Powered**.
- Click **+** on a device without an illustration to draft a sprite request. Review the draft on GitHub before submitting it.

## Architecture and development

Gauge Desktop uses Electron for one shared HTML/CSS/JavaScript renderer. Its Windows adapter invokes a small native WinRT helper; macOS uses the native System Information Bluetooth report. The shared model handles device order, recent devices, refresh timing, and the artwork catalog independently of the operating system.

```bash
npm ci
npm run desktop        # run the shared desktop application
npm run desktop:test   # shared logic and adapter parser tests
npm run desktop:package
```

On Windows, the build also uses the inbox .NET Framework compiler and Windows metadata. Run `npm test` to check the native helper/backend and original native Windows app. `npm run desktop:release` creates a prebuilt Windows ZIP in `build/releases` with install/uninstall scripts and its SHA-256 checksum.

The original native Windows application remains available separately through `install.cmd` and `uninstall.cmd`. It has its own preferences and does not require Node.js.

## Artwork contributions

The shared catalog lives in `desktop/catalog.mjs`. Device miniatures are original illustrated artwork based on public product references. The current catalog includes [Keychron K3](https://www.keychron.com/products/keychron-k3-wireless-mechanical-keyboard), [Anticater VK-01](https://anticater.com/products/anticater-vk-01-desktop-volume-control-knob), and [Harman Kardon SoundSticks Wireless](https://support.harmankardon.com/on/demandware.static/-/Sites-masterCatalog_Harman/default/dw1e06d9bf/pdfs/SoundSticks_Wireless_OM_EN.pdf).

Use the [Device Sprite Request](https://github.com/MarquisC/Gauge/issues/new?template=sprite-request.md) issue template to request a model or contribute a reference. Build scripts embed the GitHub origin as the issue-draft destination.

## Privacy

Bluetooth readings are obtained locally. Gauge retains the latest reading, last-seen time, and card order on your computer. It sends no device readings or hardware addresses to external services. The optional sprite request opens a user-reviewed GitHub draft using the device display name.

## License

MIT. See [LICENSE](LICENSE).
