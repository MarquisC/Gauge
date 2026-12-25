using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Web.Script.Serialization;

namespace Gauge {
    public static class Bridge {
        public sealed class Request {
            public string target;
            public Prior[] previous;
        }
        public sealed class Prior {
            public string key, name, source, refreshedAt;
            public int? level;
            public bool connected;
        }
        [MTAThread]
        public static int Main() {
            Console.InputEncoding = new UTF8Encoding(false);
            Console.OutputEncoding = new UTF8Encoding(false);
            var json = new JavaScriptSerializer();
            try {
                string input = Console.In.ReadToEnd();
                var request = String.IsNullOrWhiteSpace(input) ? new Request() : json.Deserialize<Request>(input);
                var previous = new Dictionary<string,Device>();
                foreach (var entry in request.previous ?? new Prior[0]) {
                    if (String.IsNullOrEmpty(entry.key)) continue;
                    DateTimeOffset time;
                    previous[entry.key] = new Device { key = entry.key, name = entry.name, level = Power.Percent(entry.level), source = entry.source,
                        connected = entry.connected, refreshedAt = DateTimeOffset.TryParse(entry.refreshedAt, out time) ? (DateTimeOffset?)time : null };
                }
                var snapshot = Bluetooth.Scan(request.target, previous).GetAwaiter().GetResult();
                foreach (var device in snapshot.devices) device.lastSeenAt = DateTimeOffset.UtcNow;
                Console.Write(json.Serialize(new {
                    devices = snapshot.devices.Select(d => new { d.key, d.name, d.level, d.source, connected = true,
                        refreshedAt = d.refreshedAt.HasValue ? d.refreshedAt.Value.ToString("o") : null,
                        lastSeenAt = d.lastSeenAt.HasValue ? d.lastSeenAt.Value.ToString("o") : null }),
                    snapshot.warnings, snapshot.radio, snapshot.usbReceivers
                }));
                return 0;
            } catch (Exception error) {
                Console.Error.WriteLine(error.Message);
                return 1;
            }
        }
    }
}
