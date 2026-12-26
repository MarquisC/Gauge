# Gauge

## Device artwork

Follow [the artwork guide](docs/artwork.md) for every new device illustration or sprite request. Use `art/DeviceSprites.png` as the visual reference, research the exact product model, and create original artwork consistent with the existing sprites.

Keep existing sprite indices stable. Update the shared device catalog when adding an illustration. The atlas renderers derive the number of square cells from the image dimensions. Run the shared tests and, on Windows, the device adapter smoke test before publishing changes.
