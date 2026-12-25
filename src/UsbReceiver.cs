using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Threading;
using Microsoft.Win32;
using Microsoft.Win32.SafeHandles;

namespace Gauge {
    internal static class UsbReceiver {
        const int ReportLength = 17;
        const uint GenericRead = 0x80000000, ShareReadWrite = 3, OpenExisting = 3, OverlappedFlag = 0x40000000;
        const int IoPending = 997;
        static readonly Regex Collection = new Regex(@"vid_25a7&pid_fa07&mi_01&col(05|07)#([^#]+)&[0-9a-f]{4}#", RegexOptions.IgnoreCase);

        sealed class Receiver {
            internal string input, feature;
        }

        [StructLayout(LayoutKind.Sequential)]
        struct Overlapped {
            internal UIntPtr internalStatus, transferred;
            internal uint offset, offsetHigh;
            internal IntPtr signal;
        }

        [DllImport("hid.dll")] static extern void HidD_GetHidGuid(out Guid guid);
        [DllImport("hid.dll")] [return: MarshalAs(UnmanagedType.U1)]
        static extern bool HidD_SetFeature(SafeFileHandle handle, byte[] report, int length);
        [DllImport("hid.dll")] [return: MarshalAs(UnmanagedType.U1)]
        static extern bool HidD_FlushQueue(SafeFileHandle handle);
        [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode)]
        static extern uint CM_Get_Device_Interface_List_SizeW(out uint length, ref Guid guid, string device, uint flags);
        [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode)]
        static extern uint CM_Get_Device_Interface_ListW(ref Guid guid, string device, IntPtr buffer, uint length, uint flags);
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        static extern SafeFileHandle CreateFile(string path, uint access, uint share, IntPtr security, uint creation, uint flags, IntPtr template);
        [DllImport("kernel32.dll", SetLastError = true)] [return: MarshalAs(UnmanagedType.Bool)]
        static extern bool ReadFile(SafeFileHandle handle, IntPtr buffer, uint length, out uint read, IntPtr overlapped);
        [DllImport("kernel32.dll", SetLastError = true)] [return: MarshalAs(UnmanagedType.Bool)]
        static extern bool GetOverlappedResult(SafeFileHandle handle, IntPtr operation, out uint read, [MarshalAs(UnmanagedType.Bool)] bool wait);
        [DllImport("kernel32.dll", SetLastError = true)] [return: MarshalAs(UnmanagedType.Bool)]
        static extern bool CancelIoEx(SafeFileHandle handle, IntPtr operation);

        static Dictionary<string,Receiver> Receivers() {
            var receivers = new Dictionary<string,Receiver>(StringComparer.OrdinalIgnoreCase);
            Guid hid;
            HidD_GetHidGuid(out hid);
            uint length;
            if (CM_Get_Device_Interface_List_SizeW(out length, ref hid, null, 0) != 0 || length == 0) return receivers;
            IntPtr buffer = Marshal.AllocHGlobal(checked((int)length * 2));
            try {
                if (CM_Get_Device_Interface_ListW(ref hid, null, buffer, length, 0) != 0) return receivers;
                for (int offset = 0; offset < length;) {
                    string path = Marshal.PtrToStringUni(IntPtr.Add(buffer, offset * 2));
                    if (String.IsNullOrEmpty(path)) break;
                    offset += path.Length + 1;
                    Match match = Collection.Match(path);
                    if (!match.Success) continue;
                    string key = "usb:25a7:fa07:" + match.Groups[2].Value.ToLowerInvariant();
                    Receiver receiver;
                    if (!receivers.TryGetValue(key, out receiver)) receivers[key] = receiver = new Receiver();
                    if (match.Groups[1].Value == "05") receiver.input = path;
                    else receiver.feature = path;
                }
            } finally { Marshal.FreeHGlobal(buffer); }
            return receivers;
        }

        // Areson GetPower: report 08, command 04, additive checksum 55.
        // Protocol reference: https://github.com/krisgfx9/Wireless-Device-Battery-Monitor/blob/main/docs/areson.md
        internal static byte[] PowerRequest() {
            var report = new byte[ReportLength];
            report[0] = 0x08;
            report[1] = 0x04;
            report[16] = 0x49;
            return report;
        }

        internal static int? ParsePower(byte[] report) {
            if (report == null || report.Length != ReportLength || report[0] != 0x09 || report[1] != 0x04 || report[2] != 0 || report[5] != 2 || report[6] > 10) return null;
            int sum = 0;
            foreach (byte value in report) sum += value;
            return (sum & 255) == 0x55 ? (int?)(report[6] * 10) : null;
        }

        static byte[] ReadReport(SafeFileHandle input, int timeout) {
            using (var ready = new ManualResetEvent(false)) {
                IntPtr buffer = Marshal.AllocHGlobal(ReportLength);
                IntPtr operation = Marshal.AllocHGlobal(Marshal.SizeOf(typeof(Overlapped)));
                try {
                    Marshal.StructureToPtr(new Overlapped { signal = ready.SafeWaitHandle.DangerousGetHandle() }, operation, false);
                    uint read;
                    if (!ReadFile(input, buffer, ReportLength, out read, operation)) {
                        if (Marshal.GetLastWin32Error() != IoPending) return null;
                        if (!ready.WaitOne(timeout)) {
                            CancelIoEx(input, operation);
                            GetOverlappedResult(input, operation, out read, true);
                            return null;
                        }
                        if (!GetOverlappedResult(input, operation, out read, false)) return null;
                    }
                    if (read != ReportLength) return null;
                    var report = new byte[ReportLength];
                    Marshal.Copy(buffer, report, 0, ReportLength);
                    return report;
                } finally {
                    Marshal.FreeHGlobal(operation);
                    Marshal.FreeHGlobal(buffer);
                }
            }
        }

        static int? Battery(Receiver receiver) {
            using (var feature = CreateFile(receiver.feature, 0, ShareReadWrite, IntPtr.Zero, OpenExisting, 0, IntPtr.Zero))
            using (var input = CreateFile(receiver.input, GenericRead, ShareReadWrite, IntPtr.Zero, OpenExisting, OverlappedFlag, IntPtr.Zero)) {
                if (feature.IsInvalid || input.IsInvalid) return null;
                for (int attempt = 0; attempt < 2; attempt++) {
                    HidD_FlushQueue(input);
                    if (!HidD_SetFeature(feature, PowerRequest(), ReportLength)) return null;
                    var deadline = Stopwatch.StartNew();
                    while (deadline.ElapsedMilliseconds < 1800) {
                        var report = ReadReport(input, 1800 - (int)deadline.ElapsedMilliseconds);
                        if (report == null) break;
                        int? level = ParsePower(report);
                        if (level.HasValue) return level;
                    }
                }
            }
            return null;
        }

        // The receiver VID/PID is shared by multiple models. Use the installed vendor
        // application's name as a local model hint instead of guessing from USB IDs.
        static string MouseName() {
            foreach (var hive in new[] { Registry.CurrentUser, Registry.LocalMachine }) {
                foreach (string path in new[] { @"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall", @"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall" }) {
                    using (var uninstall = hive.OpenSubKey(path)) {
                        if (uninstall == null) continue;
                        foreach (string entry in uninstall.GetSubKeyNames()) {
                            using (var app = uninstall.OpenSubKey(entry)) {
                                if (app != null && String.Equals(app.GetValue("DisplayName") as string, "Redragon M913 Gaming Mouse", StringComparison.OrdinalIgnoreCase)) return "Redragon M913";
                            }
                        }
                    }
                }
            }
            return "2.4G Wireless Mouse";
        }

        internal static List<Device> Scan(string target, IDictionary<string,Device> previous) {
            var devices = new List<Device>();
            foreach (var pair in Receivers()) {
                if (pair.Value.feature == null || pair.Value.input == null) continue;
                Device old;
                if (target != null && target != pair.Key && previous != null && previous.TryGetValue(pair.Key, out old) && old.connected) {
                    devices.Add(old);
                    continue;
                }
                int? level = Battery(pair.Value);
                if (!level.HasValue) continue; // An unplugged/sleeping mouse must not acquire a fresh reading.
                string name;
                try { name = MouseName(); }
                catch (Exception) { name = "2.4G Wireless Mouse"; }
                devices.Add(new Device { key = pair.Key, name = name, source = "2.4 GHz USB", level = level, refreshedAt = DateTimeOffset.UtcNow });
            }
            return devices;
        }
    }
}
