using System;
using System.Linq;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.Collections.Generic;

namespace Gauge {
    internal static class Tests {
        static int count;
        static void Check(bool ok, string name) {
            if (!ok) throw new Exception(name);
            count++;
        }

        [MTAThread]
        static void Main() {
            Check(Bluetooth.Active(true,"On"),"connected");
            Check(!Bluetooth.Active(false,"On"),"disconnected");
            Check(!Bluetooth.Active(null,"On"),"missing connection");
            Check(!Bluetooth.Active(true,"Off"),"disabled radio");
            Check(Bluetooth.Active(true,"Unknown"),"radio API unavailable");
            Check(Power.Percent(0) == 0 && Power.Percent(100) == 100,"bounds");
            Check(Power.Percent(-1) == null && Power.Percent(255) == null,"invalid percentage");
            Check(Power.WindowsReading(null,null,null) == null,"missing percentage");
            Check(Power.WindowsReading(50,60,187) == 50,"prefer primary battery level");
            Check(Power.WindowsReading(null,60,187) == 60,"secondary battery level");
            Check(Power.WindowsReading(null,null,187) == 87,"combined percentage");
            Check(Power.Status(new byte[]{2,33,0,84}) == 84,"BAS level");
            Check(Power.Status(new byte[]{3,65,0,9,0,12}) == 12,"BAS offset");
            Check(Power.Status(new byte[]{2,65,0,0}) == 0,"BAS zero");
            Check(Power.Status(new byte[]{2,0,0,75}) == null,"battery absent");
            Check(Power.Status(new byte[]{3,33,0,42}) == null,"truncated");
            Check(UsbReceiver.PowerRequest().SequenceEqual(new byte[]{8,4,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0x49}), "USB GetPower request");
            var receiverReport = new byte[]{9,4,0,0,0,2,8,0,0,0,0,0,0,0,0,0,0x3e};
            Check(UsbReceiver.ParsePower(receiverReport) == 80, "USB battery decile");
            receiverReport[16]++;
            Check(UsbReceiver.ParsePower(receiverReport) == null, "USB invalid checksum rejected");
            receiverReport[6] = 11; receiverReport[16] = 0x3b;
            Check(UsbReceiver.ParsePower(receiverReport) == null, "USB invalid battery level rejected");
            receiverReport[6] = 0; receiverReport[16] = 0x46;
            Check(UsbReceiver.ParsePower(receiverReport) == 0, "USB zero battery valid");
            Check(UsbReceiver.ParsePower(new byte[]{9,4,0}) == null, "USB short reply rejected");
            Check(HidBattery.Percent(128, 0, 255, 8) == 50, "standard HID battery range scaled");
            Check(HidBattery.Percent(80, 0, 100, 8) == 80 && HidBattery.Percent(0, 0, 100, 8) == 0, "standard HID percentage and zero");
            Check(HidBattery.Percent(255, 0, 100, 8) == null, "standard HID null or out-of-range battery ignored");
            Check(HidBattery.Percent(10, 0, 0, 8) == null, "standard HID invalid range ignored");
            Check(UsbDiscovery.ReceiverLabel("046D:C548", "USB Device") == "Logi Bolt Receiver", "known receiver discovered by USB ID");
            Check(UsbDiscovery.ReceiverLabel("1234:5678", "Wireless Headset Receiver") != null, "receiver discovered by descriptor");
            Check(UsbDiscovery.ReceiverLabel("13D3:3602", "Bluetooth Adapter") == null && UsbDiscovery.ReceiverLabel("0B05:19AF", "AURA LED Controller") == null, "unrelated USB not classified as receiver");
            Check(GaugeWindow.BatteryText(new Device { level = null }) == "Not Reported", "unknown display");
            Check(GaugeWindow.BatteryText(new Device { level = 0 }) == "0%", "zero display");
            Check(GaugeWindow.BatteryText(new Device { level = 97 }) == "97%", "percentage display");

            Check(DeviceCatalog.Find("ANTICATER_MINI").name == "Anticater VK-01", "volume knob alias");
            Check(DeviceCatalog.Find("anticater vk01").sprite == 1, "normalized alias");
            Check(DeviceCatalog.Find("Keychron K3").sprite == 0, "keyboard sprite");
            Check(DeviceCatalog.Find("SoundSticks Wireless").mainsPowered, "mains speaker");
            Check(DeviceCatalog.Find("Keychron K3 HE").sprite == -1, "unknown model fallback");
            Check(DeviceCatalog.Find("Beats Pill").sprite == 3 && !DeviceCatalog.Find("beats-pill").mainsPowered, "Beats Pill battery-powered sprite");
            Check(DeviceCatalog.Find("Redragon M913 Impact Elite").sprite == 4 && !DeviceCatalog.Find("Redragon M913 Gaming Mouse").mainsPowered, "Redragon M913 battery-powered sprite");
            using (var atlas = new SpriteAtlas()) {
                Check(Enumerable.Range(0,5).All(atlas.HasSprite), "five embedded sprites");
                Check(!atlas.HasSprite(-1), "generic fallback");
            }

            Check(GaugeWindow.GridColumns(550) == 3, "compact three-column grid");
            Check(GaugeWindow.GridColumns(760) == 4, "medium four-column grid");
            Check(GaugeWindow.GridColumns(1000) == 5 && GaugeWindow.GridColumns(1600) == 5, "five-column limit");
            var grid = GaugeWindow.GridLayout(7, 5, 184);
            Check(grid.Count(card => card.Top == grid[0].Top) == 5, "five cards fit on first row");
            Check(grid[5].Left > grid[0].Left, "partial row is centered");
            Check(CardPainter.RefreshBounds(grid[0]).Right < grid[0].Right, "refresh icon is inside card");
            var pair = GaugeWindow.GridLayout(2, 5, 184);
            using (var image = new Bitmap(pair[1].Right + 12, pair[1].Bottom + 12, PixelFormat.Format32bppPArgb))
            using (var graphics = Graphics.FromImage(image))
            using (var atlas = new SpriteAtlas())
            using (var painter = new CardPainter(atlas)) {
                graphics.Clear(Color.Transparent);
                painter.Draw(graphics, new Device { name = "Anticater VK-01", level = 100 }, pair[0], false, false);
                painter.Draw(graphics, new Device { name = "SoundSticks Wireless" }, pair[1], false, false);
                Check(image.GetPixel((pair[0].Right + pair[1].Left) / 2, pair[0].Top + 50).A == 0, "desktop gap is transparent");
                Check(image.GetPixel(pair[0].Left + 25, pair[0].Top + 45).A > 0, "card body is visible");
            }
            var now = DateTimeOffset.UtcNow;
            var fresh = new Device { refreshedAt = now.AddSeconds(-15) };
            var minute = new Device { refreshedAt = now.AddMinutes(-1) };
            var yellow = new Device { refreshedAt = now.AddMinutes(-45) };
            var red = new Device { refreshedAt = now.AddHours(-3) };
            Check(CardPainter.RefreshedText(fresh, false, now) == "Refreshed 15 Seconds Ago", "seconds ago");
            Check(CardPainter.RefreshedText(minute, false, now) == "Refreshed 1 Minute Ago", "singular minute");
            Check(CardPainter.RefreshedText(yellow, false, now) == "Refreshed 45 Minutes Ago", "minutes ago");
            Check(CardPainter.RefreshedText(red, false, now) == "Refreshed 3 Hours Ago", "hours ago");
            Check(CardPainter.RefreshedText(new Device(), true, now) == "Refreshing…", "refresh progress display");
            Check(CardPainter.Reading(new Device(), DeviceCatalog.Find("SoundSticks Wireless")) == "AC Powered", "mains title case");
            Check(CardPainter.Reading(new Device(), DeviceCatalog.Find("Keychron K3")) == "Not Reported", "missing battery title case");
            var targetAge = TimeSpan.FromHours(1);
            Check(CardPainter.RefreshColor(fresh, targetAge, now) == Glass.Muted, "fresh gray indicator");
            Check(CardPainter.RefreshColor(new Device { refreshedAt = now.AddMinutes(-44) }, targetAge, now) == Glass.Muted, "below warning threshold");
            Check(CardPainter.RefreshColor(yellow, targetAge, now) == Glass.Warning, "75 percent yellow indicator");
            Check(CardPainter.RefreshColor(new Device { refreshedAt = now.AddHours(-1) }, targetAge, now) == Glass.Low, "target exceeded red indicator");
            Check(CardPainter.RefreshColor(red, targetAge, now) == Glass.Low, "3 hours red indicator");
            Check(CardPainter.RefreshColor(yellow, TimeSpan.FromHours(3), now) == Glass.Muted, "configurable freshness target");
            Device[] arranged = { new Device { name = "A", key = "a" }, new Device { name = "B", key = "b" }, new Device { name = "C", key = "c" } };
            var order = new List<string>();
            CardOrder.Apply(arranged, order);
            var reordered = CardOrder.Move(arranged, 0, 2);
            CardOrder.Remember(reordered, order);
            Check(reordered.Select(device => device.key).SequenceEqual(new[]{"b","c","a"}), "drag changes individual card order");
            Check(CardOrder.Apply(arranged, order).Select(device => device.key).SequenceEqual(new[]{"b","c","a"}), "refresh retains rearranged order");
            Check(CardOrder.Apply(arranged.Where(device => device.key != "c"), order).Select(device => device.key).SequenceEqual(new[]{"b","a"}), "disconnected card leaves ordered grid");
            Check(CardOrder.Apply(arranged, order).Select(device => device.key).SequenceEqual(new[]{"b","c","a"}), "reconnected card retains position");
            Check(GaugeWindow.NearestCard(grid, new Point(grid[2].Left + grid[2].Width / 2, grid[2].Top + grid[2].Height / 2)) == 2, "drop follows destination card");
            var seen = DateTimeOffset.UtcNow;
            var awake = new Device { key = "knob", name = "ANTICATER_MINI", level = 87, source = "Windows", refreshedAt = seen.AddMinutes(-2) };
            var observed = RecentDevices.Merge(new[]{awake}, new Device[0], seen);
            Check(observed.Length == 1 && observed[0].connected && observed[0].lastSeenAt == seen, "record connected observation");
            var asleep = RecentDevices.Merge(new Device[0], observed, seen.AddMinutes(20));
            Check(asleep.Length == 1 && !asleep[0].connected && asleep[0].level == 87, "sleeping device keeps its battery level");
            Check(asleep[0].refreshedAt == seen.AddMinutes(-2) && asleep[0].lastSeenAt == seen, "offline check does not advance timestamps");
            var reloaded = RecentDevices.Deserialize(RecentDevices.Serialize(asleep), seen.AddHours(2));
            Check(reloaded.Length == 1 && !reloaded[0].connected && reloaded[0].level == 87 && reloaded[0].refreshedAt == seen.AddMinutes(-2), "offline card persists across restart");
            Check(RecentDevices.Merge(new Device[0], asleep, seen.AddHours(23).AddMinutes(59)).Length == 1, "retain until 24 hours");
            Check(RecentDevices.Merge(new Device[0], asleep, seen.AddHours(24)).Length == 0, "discard after 24 hours");
            Check(RecentDevices.Deserialize(RecentDevices.Serialize(asleep), seen.AddHours(24)).Length == 0, "expired cache ignored");
            var wake = new Device { key = "knob", name = "ANTICATER_MINI", level = 90, refreshedAt = seen.AddHours(1) };
            var reconnected = RecentDevices.Merge(new[]{wake}, asleep, seen.AddHours(1));
            Check(reconnected.Length == 1 && reconnected[0].connected && reconnected[0].level == 90 && reconnected[0].lastSeenAt == seen.AddHours(1), "reconnection updates existing card");
            var highDpi = GaugeWindow.GridLayout(2, 5, 184, 1.5f);
            Check(highDpi[0].Width == 276 && highDpi[0].Height == 261, "native 150 percent DPI card size");
            Check(highDpi[1].Left - highDpi[0].Right == 30, "native DPI gap");
            var highDpiRefresh = CardPainter.RefreshBounds(highDpi[0], 1.5f);
            Check(highDpiRefresh.Width == 38 && highDpi[0].Contains(highDpiRefresh), "native DPI refresh hit area");
            using (var image = new Bitmap(highDpi[1].Right + 20, highDpi[1].Bottom + 20, PixelFormat.Format32bppPArgb))
            using (var graphics = Graphics.FromImage(image))
            using (var atlas = new SpriteAtlas())
            using (var painter = new CardPainter(atlas))
            using (var cache = new CardBitmapCache()) {
                image.SetResolution(96, 96);
                graphics.Clear(Color.Transparent);
                Device device = new Device { key = "hi-dpi", name = "ANTICATER_MINI", level = 97, refreshedAt = now };
                cache.Draw(graphics, painter, device, highDpi[0], false, false, targetAge, now, 1.5f);
                cache.Draw(graphics, painter, device, highDpi[1], false, false, targetAge, now, 1.5f);
                Check(image.GetPixel((highDpi[0].Right + highDpi[1].Left) / 2, highDpi[0].Top + 80).A == 0, "high-DPI cards retain transparent gap");
                int alpha = image.GetPixel(highDpi[0].Left + 25, highDpi[0].Top + 215).A;
                Check(alpha > 170 && alpha < 247, "more transparent glass background");
            }
            Check(SpriteRequests.NormalizeRepository("https://github.com/example/gauge.git") == "https://github.com/example/gauge", "normalize repository URL");
            Check(SpriteRequests.NormalizeRepository("git@github.com:example/gauge.git") == "https://github.com/example/gauge", "normalize SSH origin");
            Check(SpriteRequests.NormalizeRepository("https://other.example/gauge") == null, "reject unrelated repository host");
            Check(SpriteRequests.NormalizeRepository("https://account@github.com/example/gauge") == null, "reject repository URL credentials");
            string draftUrl = SpriteRequests.DraftUrl("https://github.com/example/gauge", "Beats Pill & speaker");
            Check(draftUrl != null && draftUrl.StartsWith("https://github.com/example/gauge/issues/new?") && draftUrl.Contains("Beats%20Pill%20%26%20speaker"), "encoded issue draft");
            Check(SpriteRequests.DraftUrl(null, "Beats Pill") == null, "unconfigured repo has no external issue URL");
            Check(CardPainter.SpriteRequestBounds(highDpi[0], 1.5f).Width == 69 && highDpi[0].Contains(CardPainter.SpriteRequestBounds(highDpi[0], 1.5f)), "high-DPI sprite request hit area");
            var timer = Stopwatch.StartNew();
            var snapshot = Bluetooth.Scan().GetAwaiter().GetResult();
            timer.Stop();
            Check(snapshot.devices.All(d => !String.IsNullOrWhiteSpace(d.name)),"device names");
            Check(snapshot.devices.All(d => !String.IsNullOrWhiteSpace(d.key)), "individual refresh keys");
            Check(snapshot.devices.All(d => d.level == null || d.level >= 0 && d.level <= 100),"valid live levels");
            Check(snapshot.devices.Where(d => d.containerId != null).Select(d => d.containerId).Distinct().Count() ==
                snapshot.devices.Count(d => d.containerId != null),"unique containers");
            foreach (var device in snapshot.devices) Console.WriteLine("{0}: {1} {2}",device.name,GaugeWindow.BatteryText(device),device.source);
            foreach (var receiver in UsbDiscovery.Receivers(UsbDiscovery.HidInterfaces())) {
                Console.WriteLine("USB receiver {0} {1}: {2} HID collections", receiver.id, receiver.name, receiver.interfaces.Count);
                Check(snapshot.usbReceivers.Any(r => r.id == receiver.id), "detected USB receiver appears in diagnostics");
            }
            Check(snapshot.devices.All(d => d.refreshedAt.HasValue), "last check time for each active device");
            if (snapshot.devices.Count > 0) {
                var oldRefresh = DateTimeOffset.UtcNow.AddDays(-1);
                var previous = snapshot.devices.ToDictionary(d => d.key);
                foreach (var device in previous.Values) device.refreshedAt = oldRefresh;
                string target = snapshot.devices[0].key;
                var targeted = Bluetooth.Scan(target, previous).GetAwaiter().GetResult();
                Check(targeted.devices.All(d => d.key == target || !previous.ContainsKey(d.key) || d.refreshedAt == oldRefresh), "other card check times stay unchanged");
                Check(targeted.devices.All(d => d.key != target || d.refreshedAt > oldRefresh), "selected card check time advances");
            }
            foreach (var warning in snapshot.warnings) Console.WriteLine(warning);
            Console.WriteLine("{0} active, {1} warnings, {2} ms",snapshot.devices.Count,snapshot.warnings.Count,timer.ElapsedMilliseconds);
            Console.WriteLine("{0} checks passed",count);
        }
    }
}
