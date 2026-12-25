using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;

namespace Gauge {
    internal sealed class UsbReceiverInfo {
        public string name, id, status;
    }

    internal sealed class UsbDevice {
        internal string instance, id, name;
        internal List<string> interfaces = new List<string>();
    }

    internal static class UsbDiscovery {
        const uint PresentUsb = 0x101; // Enumerator filter | present only.
        static readonly Regex PhysicalUsb = new Regex(@"^USB\\VID_([0-9A-F]{4})&PID_([0-9A-F]{4})\\", RegexOptions.IgnoreCase);
        static readonly Regex ReceiverName = new Regex(@"\b(receiver|dongle|transceiver)\b|(?:2[.,]4\s*g(?:hz)?|wireless)\s+(?:keyboard|mouse|headset|headphone|audio)", RegexOptions.IgnoreCase);
        static readonly Regex BluetoothName = new Regex(@"\bbluetooth\b", RegexOptions.IgnoreCase);

        [StructLayout(LayoutKind.Sequential)]
        struct PropertyKey { internal Guid format; internal uint id; }

        [DllImport("hid.dll")] static extern void HidD_GetHidGuid(out Guid guid);
        [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode)]
        static extern uint CM_Get_Device_Interface_List_SizeW(out uint length, ref Guid guid, string device, uint flags);
        [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode)]
        static extern uint CM_Get_Device_Interface_ListW(ref Guid guid, string device, IntPtr buffer, uint length, uint flags);
        [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode)]
        static extern uint CM_Get_Device_ID_List_SizeW(out uint length, string filter, uint flags);
        [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode)]
        static extern uint CM_Get_Device_ID_ListW(string filter, IntPtr buffer, uint length, uint flags);
        [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode)]
        static extern uint CM_Locate_DevNodeW(out uint node, string instance, uint flags);
        [DllImport("cfgmgr32.dll")] static extern uint CM_Get_Parent(out uint parent, uint node, uint flags);
        [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode)]
        static extern uint CM_Get_Device_IDW(uint node, StringBuilder instance, int length, uint flags);
        [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode)]
        static extern uint CM_Get_DevNode_PropertyW(uint node, ref PropertyKey key, out uint type, byte[] buffer, ref uint size, uint flags);

        static List<string> Strings(IntPtr buffer, uint length) {
            var result = new List<string>();
            for (int offset = 0; offset < length;) {
                string value = Marshal.PtrToStringUni(IntPtr.Add(buffer, offset * 2));
                if (String.IsNullOrEmpty(value)) break;
                result.Add(value);
                offset += value.Length + 1;
            }
            return result;
        }

        internal static List<string> HidInterfaces() {
            Guid hid;
            HidD_GetHidGuid(out hid);
            uint length;
            if (CM_Get_Device_Interface_List_SizeW(out length, ref hid, null, 0) != 0 || length == 0) return new List<string>();
            IntPtr buffer = Marshal.AllocHGlobal(checked((int)length * 2));
            try {
                return CM_Get_Device_Interface_ListW(ref hid, null, buffer, length, 0) == 0 ? Strings(buffer, length) : new List<string>();
            } finally { Marshal.FreeHGlobal(buffer); }
        }

        static List<string> PresentUsbInstances() {
            uint length;
            if (CM_Get_Device_ID_List_SizeW(out length, "USB", PresentUsb) != 0 || length == 0) return new List<string>();
            IntPtr buffer = Marshal.AllocHGlobal(checked((int)length * 2));
            try {
                return CM_Get_Device_ID_ListW("USB", buffer, length, PresentUsb) == 0 ? Strings(buffer, length) : new List<string>();
            } finally { Marshal.FreeHGlobal(buffer); }
        }

        static string BusDescription(string instance) {
            uint node;
            if (CM_Locate_DevNodeW(out node, instance, 0) != 0) return "";
            var key = new PropertyKey { format = new Guid("540b947e-8b40-45bc-a8a2-6a0b894cbda2"), id = 4 };
            uint type, size = 0;
            CM_Get_DevNode_PropertyW(node, ref key, out type, null, ref size, 0);
            if (size == 0 || size > 8192) return "";
            var buffer = new byte[size];
            if (CM_Get_DevNode_PropertyW(node, ref key, out type, buffer, ref size, 0) != 0 || type != 0x12) return "";
            return Encoding.Unicode.GetString(buffer, 0, (int)size).TrimEnd('\0').Trim();
        }

        internal static string ReceiverLabel(string id, string description) {
            description = description ?? "";
            if (BluetoothName.IsMatch(description)) return null;
            // Known receivers are discoverable even when the bus only reports "USB Device".
            switch (id.ToUpperInvariant()) {
                case "25A7:FA07": return "2.4G Wireless Receiver";
                case "046D:C548": return "Logi Bolt Receiver";
                case "046D:C52B": case "046D:C532": return "Logitech Unifying Receiver";
                case "046D:C534": return "Logitech Nano Receiver";
                case "046D:C539": case "046D:C53D": case "046D:C547": return "Logitech LIGHTSPEED Receiver";
            }
            return ReceiverName.IsMatch(description) ? description : null;
        }

        static string PhysicalParent(string path) {
            string[] parts = path.Split('#');
            if (parts.Length < 3 || !parts[0].EndsWith("hid", StringComparison.OrdinalIgnoreCase)) return null;
            uint node;
            if (CM_Locate_DevNodeW(out node, "HID\\" + parts[1] + "\\" + parts[2], 0) != 0) return null;
            var instance = new StringBuilder(512);
            for (int depth = 0; depth < 8; depth++) {
                if (CM_Get_Device_IDW(node, instance, instance.Capacity, 0) == 0 && PhysicalUsb.IsMatch(instance.ToString())) return instance.ToString();
                if (CM_Get_Parent(out node, node, 0) != 0) break;
            }
            return null;
        }

        internal static List<UsbDevice> Receivers(IEnumerable<string> hidPaths) {
            var devices = new Dictionary<string,UsbDevice>(StringComparer.OrdinalIgnoreCase);
            foreach (string instance in PresentUsbInstances()) {
                Match match = PhysicalUsb.Match(instance);
                if (!match.Success) continue;
                string id = (match.Groups[1].Value + ":" + match.Groups[2].Value).ToUpperInvariant();
                string name = ReceiverLabel(id, BusDescription(instance));
                if (name != null) devices[instance] = new UsbDevice { instance = instance, id = id, name = name };
            }
            foreach (string path in hidPaths) {
                string parent = PhysicalParent(path);
                UsbDevice device;
                if (parent != null && devices.TryGetValue(parent, out device)) device.interfaces.Add(path);
            }
            return new List<UsbDevice>(devices.Values);
        }
    }
}
