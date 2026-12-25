using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Xml;
using System.Xml.Linq;

namespace Gauge {
    internal static class RecentDevices {
        internal static readonly TimeSpan GracePeriod = TimeSpan.FromDays(1);
        static string CachePath {
            get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Transductive", "Gauge", "recent-devices.xml"); }
        }

        internal static bool Retain(Device device, DateTimeOffset now) {
            return device.lastSeenAt.HasValue && now - device.lastSeenAt.Value < GracePeriod;
        }

        internal static Device[] Merge(IEnumerable<Device> connected, IEnumerable<Device> previous, DateTimeOffset now) {
            var devices = new Dictionary<string,Device>(StringComparer.Ordinal);
            foreach (var device in connected) {
                device.connected = true;
                device.lastSeenAt = now;
                devices[device.key] = device;
            }
            foreach (var device in previous) {
                if (!devices.ContainsKey(device.key) && Retain(device, now)) {
                    device.connected = false;
                    devices.Add(device.key, device);
                }
            }
            return devices.Values.ToArray();
        }

        static DateTimeOffset? Time(string value) {
            DateTimeOffset result;
            return DateTimeOffset.TryParseExact(value, "o", CultureInfo.InvariantCulture, DateTimeStyles.None, out result) ? (DateTimeOffset?)result : null;
        }

        static string Time(DateTimeOffset? value) {
            return value.HasValue ? value.Value.ToString("o", CultureInfo.InvariantCulture) : "";
        }

        internal static XDocument Serialize(IEnumerable<Device> devices) {
            return new XDocument(new XElement("recentDevices", devices.Where(device => device.lastSeenAt.HasValue).Select(device =>
                new XElement("device", new XAttribute("key", device.key), new XAttribute("name", device.name),
                    new XAttribute("level", device.level.HasValue ? device.level.Value.ToString(CultureInfo.InvariantCulture) : ""),
                    new XAttribute("source", device.source ?? ""), new XAttribute("refreshed", Time(device.refreshedAt)),
                    new XAttribute("seen", Time(device.lastSeenAt))))));
        }

        internal static Device[] Deserialize(XDocument document, DateTimeOffset now) {
            var devices = new Dictionary<string,Device>(StringComparer.Ordinal);
            if (document.Root == null || document.Root.Name != "recentDevices") return new Device[0];
            foreach (var node in document.Root.Elements("device")) {
                string key = (string)node.Attribute("key"), name = (string)node.Attribute("name");
                DateTimeOffset? seen = Time((string)node.Attribute("seen"));
                if (String.IsNullOrWhiteSpace(key) || String.IsNullOrWhiteSpace(name) || !seen.HasValue) continue;
                int value;
                var device = new Device {
                    key = key, name = name, connected = false, lastSeenAt = seen,
                    refreshedAt = Time((string)node.Attribute("refreshed")), source = (string)node.Attribute("source"),
                    level = Int32.TryParse((string)node.Attribute("level"), NumberStyles.Integer, CultureInfo.InvariantCulture, out value) ? Power.Percent(value) : null
                };
                if (Retain(device, now)) devices[key] = device;
            }
            return devices.Values.ToArray();
        }

        internal static Device[] Load() {
            try {
                if (!File.Exists(CachePath)) return new Device[0];
                using (var reader = XmlReader.Create(CachePath, new XmlReaderSettings { DtdProcessing = DtdProcessing.Prohibit }))
                    return Deserialize(XDocument.Load(reader), DateTimeOffset.UtcNow);
            } catch (IOException) { return new Device[0]; }
            catch (UnauthorizedAccessException) { return new Device[0]; }
            catch (XmlException) { return new Device[0]; }
        }

        internal static void Save(IEnumerable<Device> devices) {
            string destination = CachePath, temp = destination + ".tmp";
            try {
                Directory.CreateDirectory(Path.GetDirectoryName(destination));
                Serialize(devices).Save(temp);
                if (File.Exists(destination)) File.Replace(temp, destination, null);
                else File.Move(temp, destination);
            } catch (IOException) { /* In-memory retention remains active. */ }
            catch (UnauthorizedAccessException) { }
        }
    }
}
