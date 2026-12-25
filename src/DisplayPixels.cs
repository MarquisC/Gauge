using System;
using System.Drawing;
using System.Runtime.InteropServices;

namespace Gauge {
    internal static class DisplayPixels {
        [StructLayout(LayoutKind.Sequential)] struct NativePoint {
            internal int x, y;
            internal NativePoint(Point point) { x = point.X; y = point.Y; }
        }
        [DllImport("user32.dll")] static extern IntPtr MonitorFromPoint(NativePoint point, uint flags);
        [DllImport("shcore.dll")] static extern int GetDpiForMonitor(IntPtr monitor, int type, out uint dpiX, out uint dpiY);

        internal static float ScaleAt(Point screenPoint) {
            uint x, y;
            IntPtr monitor = MonitorFromPoint(new NativePoint(screenPoint), 2);
            if (monitor != IntPtr.Zero && GetDpiForMonitor(monitor, 0, out x, out y) == 0 && x > 0) return x / 96f;
            return 1f;
        }

        internal static int Scale(int logical, float factor) {
            return (int)Math.Round(logical * factor, MidpointRounding.AwayFromZero);
        }

        internal static Rectangle Scale(Rectangle logical, float factor) {
            return Rectangle.FromLTRB(Scale(logical.Left, factor), Scale(logical.Top, factor),
                Scale(logical.Right, factor), Scale(logical.Bottom, factor));
        }
    }
}
