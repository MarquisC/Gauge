# Artwork contributions

The shared catalog lives in `desktop/catalog.mjs`. Device miniatures are original illustrated artwork based on public product references. The current catalog includes [Keychron K3](https://www.keychron.com/products/keychron-k3-wireless-mechanical-keyboard), [Anticater VK-01](https://anticater.com/products/anticater-vk-01-desktop-volume-control-knob), [Harman Kardon SoundSticks Wireless](https://support.harmankardon.com/on/demandware.static/-/Sites-masterCatalog_Harman/default/dw1e06d9bf/pdfs/SoundSticks_Wireless_OM_EN.pdf), [Beats Pill](https://www.beatsbydre.com/speakers/beats-pill), and [Redragon M913](https://redragonshop.com/products/m913).

Click **+** on a card with missing artwork to open a prefilled [Device Sprite Request](https://github.com/MarquisC/Gauge/issues/new?template=sprite-request.md) in the public Gauge repository. Review and submit the issue to request a model or contribute a reference.

## Visual style

![Gauge device sprite atlas](../art/DeviceSprites.png)

- Use the actual product's shape, proportions, materials and identifying details. Consult a manufacturer product page or manual and generate an original miniature using the existing atlas as a style reference.
- Render a realistic, polished 3D product thumbnail, viewed from the front or slightly above at a subtle three-quarter angle. Choose the angle that makes the device most recognizable.
- Use soft studio lighting, restrained highlights, realistic material textures, and a small soft contact shadow. Preserve distinctive product colors, such as the Keychron's orange key.
- Center the complete device in a square image with breathing room on every side. Use a transparent RGBA background and clean antialiased edges. Keep the device isolated from text, labels, borders, scenery, or card graphics.
- Generate at high resolution and retain fine detail. The sprite must remain recognizable at the small card size on both light and dark desktop backgrounds and at high DPI.

### Reusable image prompt

> Create a single original miniature product render of [manufacturer and exact model], using the supplied Gauge sprite atlas as the visual style reference and the manufacturer reference to match the actual hardware. Realistic polished 3D product art, front or subtly elevated three-quarter angle, soft neutral studio lighting, accurate materials and distinctive details, crisp edges, and a very soft contact shadow. Center the entire product on a transparent square background. No lettering overlays, frame, environment, or extra objects. Match the visual weight and detail of the existing Gauge sprites.

## Adding a sprite

1. Confirm the exact model, reported Bluetooth display name, and relevant aliases from the issue. Record a public manufacturer reference. Verify whether the device is AC powered before setting that property.
2. Generate and review the new artwork against the current atlas. Use a 724 × 724 RGBA PNG cell. Preserve the original proportions when resizing and keep the alpha channel.
3. Append the new square cell to the right edge of `art/DeviceSprites.png` without resampling the existing cells. Each cell is 724 × 724 pixels, and both renderers derive the number of columns from the atlas width divided by its height. Keep the zero-based indices of existing sprites unchanged.
4. Add the model, aliases, sprite index, and power classification to `desktop/catalog.mjs` and `src/DeviceCatalog.cs`. Keep the unknown-device fallback available.
5. Add or update catalog test coverage for the new alias and sprite index. Run `npm run desktop:test` and, on Windows, `npm test`. Preview the card against light and dark desktop backgrounds, including high-DPI scaling.

[Return to Gauge](../README.md).
