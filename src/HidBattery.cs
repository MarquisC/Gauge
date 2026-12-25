using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;

namespace Gauge {
    internal static class HidBattery {
        // USB HID Generic Device Controls: Battery Strength (page 06, usage 20).
        const ushort BatteryPage = 0x06, BatteryUsage = 0x20;
        const int HidSuccess = 0x00110000, Input = 0, Feature = 2;

        // Windows HIDP_CAPS and HIDP_VALUE_CAPS layouts from hidpi.h.
        [StructLayout(LayoutKind.Explicit, Size = 64)]
        struct Caps {
            [FieldOffset(4)] internal ushort inputLength;
            [FieldOffset(8)] internal ushort featureLength;
            [FieldOffset(48)] internal ushort inputValues;
            [FieldOffset(60)] internal ushort featureValues;
        }
        [StructLayout(LayoutKind.Explicit, Size = 72)]
        struct ValueCaps {
            [FieldOffset(2)] internal byte reportId;
            [FieldOffset(6)] internal ushort link;
            [FieldOffset(18)] internal ushort bitSize;
            [FieldOffset(20)] internal ushort reportCount;
            [FieldOffset(40)] internal int minimum;
            [FieldOffset(44)] internal int maximum;
        }

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        static extern SafeFileHandle CreateFile(string path, uint access, uint share, IntPtr security, uint creation, uint flags, IntPtr template);
        [DllImport("hid.dll")] [return: MarshalAs(UnmanagedType.U1)]
        static extern bool HidD_GetPreparsedData(SafeFileHandle handle, out IntPtr data);
        [DllImport("hid.dll")] [return: MarshalAs(UnmanagedType.U1)]
        static extern bool HidD_FreePreparsedData(IntPtr data);
        [DllImport("hid.dll")] static extern int HidP_GetCaps(IntPtr data, out Caps caps);
        [DllImport("hid.dll")]
        static extern int HidP_GetSpecificValueCaps(int reportType, ushort page, ushort link, ushort usage, [Out] ValueCaps[] caps, ref ushort count, IntPtr data);
        [DllImport("hid.dll")] [return: MarshalAs(UnmanagedType.U1)]
        static extern bool HidD_GetFeature(SafeFileHandle handle, [In, Out] byte[] report, int length);
        [DllImport("hid.dll")] [return: MarshalAs(UnmanagedType.U1)]
        static extern bool HidD_GetInputReport(SafeFileHandle handle, [In, Out] byte[] report, int length);
        [DllImport("hid.dll")]
        static extern int HidP_GetUsageValue(int reportType, ushort page, ushort link, ushort usage, out uint value, IntPtr data, byte[] report, uint length);

        internal static int? Percent(uint raw, int minimum, int maximum, ushort bits) {
            if (bits < 1 || bits > 32 || maximum <= minimum) return null;
            if (raw >= (1L << bits)) return null;
            long value = raw;
            if (minimum < 0 && (raw & (1L << (bits - 1))) != 0) value -= 1L << bits;
            if (value < minimum || value > maximum) return null;
            return (int)Math.Round((value - minimum) * 100.0 / ((long)maximum - minimum), MidpointRounding.AwayFromZero);
        }

        static void ReadValues(SafeFileHandle handle, IntPtr data, int type, ushort length, ushort count, List<int> readings) {
            if (length == 0 || count == 0) return;
            var caps = new ValueCaps[count];
            if (HidP_GetSpecificValueCaps(type, BatteryPage, 0, BatteryUsage, caps, ref count, data) != HidSuccess) return;
            for (int i = 0; i < count; i++) {
                var cap = caps[i];
                if (cap.reportCount != 1) continue;
                var report = new byte[length];
                report[0] = cap.reportId;
                bool success = type == Feature ? HidD_GetFeature(handle, report, length) : HidD_GetInputReport(handle, report, length);
                uint raw;
                if (!success || HidP_GetUsageValue(type, BatteryPage, cap.link, BatteryUsage, out raw, data, report, length) != HidSuccess) continue;
                int? level = Percent(raw, cap.minimum, cap.maximum, cap.bitSize);
                if (level.HasValue) readings.Add(level.Value);
            }
        }

        internal static List<int> Read(IEnumerable<string> paths) {
            var readings = new List<int>();
            foreach (string path in paths) {
                // Zero-access handle, shared, only standard advertised battery report reads.
                using (var handle = CreateFile(path, 0, 3, IntPtr.Zero, 3, 0, IntPtr.Zero)) {
                    IntPtr data;
                    if (handle.IsInvalid || !HidD_GetPreparsedData(handle, out data)) continue;
                    try {
                        Caps caps;
                        if (HidP_GetCaps(data, out caps) != HidSuccess) continue;
                        int before = readings.Count;
                        ReadValues(handle, data, Feature, caps.featureLength, caps.featureValues, readings);
                        if (readings.Count == before) ReadValues(handle, data, Input, caps.inputLength, caps.inputValues, readings);
                    } finally { HidD_FreePreparsedData(data); }
                }
            }
            return readings;
        }
    }
}
