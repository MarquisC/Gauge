using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Windows.Devices.Bluetooth;
using Windows.Devices.Bluetooth.GenericAttributeProfile;
using Windows.Devices.Enumeration;
using Windows.Foundation;
using Windows.Storage.Streams;

namespace Gauge {
    internal sealed class Device {
        public string name, source;
        public int? level;
        internal DateTimeOffset? refreshedAt, lastSeenAt;
        internal bool connected = true;
        internal string key, containerId, bleId;
    }

    internal sealed class Snapshot {
        public List<Device> devices = new List<Device>();
        public List<string> warnings = new List<string>();
        public List<UsbReceiverInfo> usbReceivers = new List<UsbReceiverInfo>();
        public string radio;
    }

    internal static class Power {
        internal static int? Percent(int? value) {
            return value >= 0 && value <= 100 ? value : null;
        }

        internal static int? WindowsReading(int? battery, int? life, int? combined) {
            return Percent(battery) ?? Percent(life) ??
                (combined >= 0 && combined <= 200 ? Percent(combined > 100 ? combined - 100 : combined) : null);
        }

        // Bluetooth SIG BAS 1.1, Battery Level Status (0x2BED).
        internal static int? Status(byte[] data) {
            if (data == null || data.Length < 3 || (data[1] & 1) == 0) return null;
            int index = (data[0] & 1) == 0 ? 3 : 5;
            return (data[0] & 2) != 0 && data.Length > index ? Percent(data[index]) : null;
        }
    }

    internal static class Bluetooth {
        const string Connected = "System.Devices.Aep.IsConnected";
        const string EndpointContainer = "System.Devices.Aep.ContainerId";
        const string Container = "System.Devices.ContainerId";
        const string Battery = "{104EA319-6EE2-4701-BD47-8DDBF425BBE5} 2";
        const string Life = "System.Devices.BatteryLife";
        const string Combined = "System.Devices.BatteryPlusCharging";
        static readonly string[] PowerKeys = { Battery, Life, Combined };
        static readonly string[] Fields = { Connected, EndpointContainer, Battery, Life, Combined };
        static readonly Guid BatteryServiceId = new Guid("0000180f-0000-1000-8000-00805f9b34fb");
        static readonly Guid BatteryLevelId = new Guid("00002a19-0000-1000-8000-00805f9b34fb");
        static readonly Guid BatteryStatusId = new Guid("00002bed-0000-1000-8000-00805f9b34fb");

        // Inbox WinRT metadata is split across winmd files. Bridge completion without a Windows SDK.
        static async Task<T> Read<T>(IAsyncOperation<T> operation, int timeout = 5000) {
            var result = new TaskCompletionSource<T>(TaskCreationOptions.RunContinuationsAsynchronously);
            operation.Completed = (op, status) => {
                try { result.TrySetResult(op.GetResults()); }
                catch (Exception ex) { result.TrySetException(ex); }
            };
            if (await Task.WhenAny(result.Task, Task.Delay(timeout)) != result.Task) {
                operation.Cancel();
                throw new TimeoutException();
            }
            return await result.Task;
        }

        static object Get(DeviceInformation device, string key) {
            object value;
            return device.Properties.TryGetValue(key, out value) ? value : null;
        }

        static int? Number(DeviceInformation device, string key) {
            int value;
            return Int32.TryParse(Convert.ToString(Get(device, key)), out value) ? (int?)value : null;
        }

        static int? Reading(DeviceInformation device) {
            return device == null ? null : Power.WindowsReading(Number(device, Battery), Number(device, Life), Number(device, Combined));
        }

        static string ContainerId(object value) {
            Guid id;
            return Guid.TryParse(Convert.ToString(value), out id) && id != Guid.Empty ? id.ToString("B") : null;
        }

        static async Task<DeviceInformationCollection> Endpoints(bool le) {
            string query = le ? BluetoothLEDevice.GetDeviceSelectorFromConnectionStatus(BluetoothConnectionStatus.Connected)
                              : BluetoothDevice.GetDeviceSelectorFromConnectionStatus(BluetoothConnectionStatus.Connected);
            return await Read(DeviceInformation.FindAllAsync(query, Fields, DeviceInformationKind.AssociationEndpoint));
        }

        internal static bool Active(object connected, string radio) {
            return (connected as bool?) == true && radio != "Off" && radio != "Disabled" && radio != "Unavailable";
        }

        static void Add(Dictionary<string,Device> devices, DeviceInformation endpoint, bool le, string radio) {
            if (!Active(Get(endpoint, Connected), radio)) return;
            string container = ContainerId(Get(endpoint, EndpointContainer));
            string key = container ?? endpoint.Id;
            Device device;
            if (!devices.TryGetValue(key, out device)) {
                device = new Device { name = "Unnamed device", key = key, containerId = container };
                devices.Add(key, device);
            }
            if (device.name == "Unnamed device" && !String.IsNullOrWhiteSpace(endpoint.Name)) device.name = endpoint.Name;
            if (le) device.bleId = endpoint.Id;
            int? reading = Reading(endpoint);
            if (reading.HasValue) {
                device.level = reading;
                device.source = "Windows";
            }
        }

        static async Task<int?> WindowsBattery(string container) {
            // Query just this connected device's container and related PnP nodes.
            var nodes = Read(DeviceInformation.FindAllAsync(Container + ":=\"" + container + "\"", PowerKeys, DeviceInformationKind.Device));
            var box = Read(DeviceInformation.CreateFromIdAsync(container, PowerKeys, DeviceInformationKind.DeviceContainer));
            int? level = null;
            try { level = Reading(await box); }
            catch (Exception) { /* Some devices do not expose container properties. */ }
            try {
                foreach (var node in await nodes) {
                    int? reading = Reading(node);
                    if (reading.HasValue) return reading;
                }
            } catch (Exception) { /* A battery property may be unavailable on this Windows device. */ }
            return level;
        }

        static async Task<byte[]> Value(GattCharacteristic characteristic) {
            if (characteristic == null || (characteristic.CharacteristicProperties & GattCharacteristicProperties.Read) == 0) return null;
            var result = await Read(characteristic.ReadValueAsync(BluetoothCacheMode.Uncached), 1600);
            if (result.Status != GattCommunicationStatus.Success || result.Value == null) return null;
            var data = new byte[result.Value.Length];
            using (var reader = DataReader.FromBuffer(result.Value)) reader.ReadBytes(data);
            return data;
        }

        static async Task<int?> BatteryService(string id) {
            try {
                using (var ble = await Read(BluetoothLEDevice.FromIdAsync(id), 1500)) {
                    if (ble == null || ble.ConnectionStatus != BluetoothConnectionStatus.Connected) return null;
                    var services = await Read(ble.GetGattServicesForUuidAsync(BatteryServiceId, BluetoothCacheMode.Cached), 1600);
                    if (services.Status != GattCommunicationStatus.Success) return null;
                    try {
                        // Do not pick an arbitrary percentage from a multi-cell accessory.
                        if (services.Services.Count != 1) return null;
                        var chars = await Read(services.Services[0].GetCharacteristicsAsync(BluetoothCacheMode.Cached), 1600);
                        if (chars.Status != GattCommunicationStatus.Success || ble.ConnectionStatus != BluetoothConnectionStatus.Connected) return null;
                        var level = chars.Characteristics.FirstOrDefault(c => c.Uuid == BatteryLevelId);
                        var data = await Value(level);
                        int? reading = data != null && data.Length == 1 ? Power.Percent(data[0]) : null;
                        if (!reading.HasValue && ble.ConnectionStatus == BluetoothConnectionStatus.Connected) {
                            var status = chars.Characteristics.FirstOrDefault(c => c.Uuid == BatteryStatusId);
                            reading = Power.Status(await Value(status));
                        }
                        return ble.ConnectionStatus == BluetoothConnectionStatus.Connected ? reading : null;
                    } finally { foreach (var service in services.Services) service.Dispose(); }
                }
            } catch (Exception) { /* GATT is optional. */ }
            return null;
        }

        static async Task ReadBattery(Device device) {
            if (!device.level.HasValue && device.containerId != null) {
                device.level = await WindowsBattery(device.containerId);
                if (device.level.HasValue) device.source = "Windows";
            }
            if (!device.level.HasValue && device.bleId != null) {
                device.level = await BatteryService(device.bleId);
                if (device.level.HasValue) device.source = "Bluetooth LE";
            }
            device.refreshedAt = DateTimeOffset.UtcNow;
        }

        static async Task<string> Radio() {
            try {
                var adapter = await Read(BluetoothAdapter.GetDefaultAsync(), 1500);
                if (adapter == null) return "Unavailable";
                var radio = await Read(adapter.GetRadioAsync(), 1500);
                return radio == null ? "Unknown" : radio.State.ToString();
            } catch (Exception) { return "Unknown"; }
        }

        internal static async Task<Snapshot> Scan(string targetKey = null, IDictionary<string,Device> previous = null) {
            var result = new Snapshot();
            var devices = new Dictionary<string,Device>();
            var usb = Task.Run(() => UsbReceiver.Scan(targetKey, previous));
            var usbDeadline = Task.Delay(8000);
            var radio = Radio();
            var classic = Endpoints(false);
            var le = Endpoints(true);
            result.radio = await radio;
            foreach (var task in new[]{ classic, le }) {
                try { foreach (var item in await task) Add(devices, item, task == le, result.radio); }
                catch (Exception) { result.warnings.Add((task == le ? "Bluetooth LE" : "Bluetooth Classic") + " devices could not be read."); }
            }
            var reads = new List<Task>();
            foreach (var device in devices.Values) {
                Device prior;
                if (targetKey == null || targetKey == device.key || previous == null || !previous.TryGetValue(device.key, out prior) || !prior.connected) {
                    reads.Add(ReadBattery(device));
                } else {
                    // During an individual refresh, retain other still-connected cards' last reading.
                    device.level = prior.level;
                    device.source = prior.source;
                    device.refreshedAt = prior.refreshedAt;
                }
            }
            await Task.WhenAll(reads);
            result.devices.AddRange(devices.Values);
            try {
                if (await Task.WhenAny(usb, usbDeadline) == usb) {
                    var usbScan = await usb;
                    result.devices.AddRange(usbScan.devices);
                    result.usbReceivers.AddRange(usbScan.receivers);
                    result.warnings.AddRange(usbScan.warnings);
                } else result.warnings.Add("USB receiver query timed out.");
            }
            catch (Exception) { result.warnings.Add("USB receiver battery could not be read."); }
            return result;
        }
    }
}
