# Using Gauge

- With one card, drag it to move Gauge. With multiple cards, drag to reorder them or hold Shift while dragging to move the whole group.
- Click a card's refresh icon to check that device. Automatic refresh runs every 30 seconds.
- Right-click a card for Layout, Refresh Target, Check for Updates, Help, and Close Gauge.
- **Check for Updates** compares your installed source revision with GitHub, offers to install new changes, and restarts Gauge with your preferences intact. It is also available from the tray menu.
- Refresh icons turn yellow at 75% of the selected freshness target and red at the target. The default target is one hour.
- Sleeping and disconnected devices stay visible with an Offline badge and their last known reading for 24 hours after they were last detected, including across app restarts.
- **Not Reported** means the operating system or device did not provide a percentage. Known wall-powered devices show **AC Powered**.
- On Windows, the original Redragon M913 and compatible Areson `25A7:FA07` USB wireless receivers report charge in 10% increments. Gauge uses the installed M913 utility's name to identify the model when available. If the mouse stops answering, the normal offline retention applies.
- **Help → USB Receivers** lists detected USB wireless receivers and their battery-reporting status. Gauge can also read the standard HID Battery Strength usage when a receiver advertises it. Receivers that use a proprietary protocol need a device-specific adapter before their battery can appear on a card. A plugged-in receiver by itself cannot establish that its keyboard, mouse or headset is awake.
- Click **+** beside a receiver marked **Battery Not Reported** to open a GitHub request containing its name and USB vendor/product IDs. Review and submit the draft to request battery support.
- Click **+** on a device without an illustration to draft a sprite request. Review the draft on GitHub before submitting it.

[Return to Gauge](../README.md).
