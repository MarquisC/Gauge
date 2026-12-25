using System;
using System.Drawing;
using System.Collections.Generic;
using System.Linq;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

namespace Gauge {
    internal static class Glass {
        internal static readonly Color Ink = Color.FromArgb(29, 37, 55);
        internal static readonly Color Muted = Color.FromArgb(92, 108, 130);
        internal static readonly Color Accent = Color.FromArgb(36, 139, 120);
        internal static readonly Color Low = Color.FromArgb(198, 84, 77);
        internal static readonly Color Warning = Color.FromArgb(194, 139, 23);

        internal static GraphicsPath Round(RectangleF rect, float radius) {
            var path = new GraphicsPath();
            radius = Math.Min(radius, Math.Min(rect.Width, rect.Height) / 2);
            float diameter = radius * 2;
            path.AddArc(rect.Left, rect.Top, diameter, diameter, 180, 90);
            path.AddArc(rect.Right - diameter, rect.Top, diameter, diameter, 270, 90);
            path.AddArc(rect.Right - diameter, rect.Bottom - diameter, diameter, diameter, 0, 90);
            path.AddArc(rect.Left, rect.Bottom - diameter, diameter, diameter, 90, 90);
            path.CloseFigure();
            return path;
        }

        internal static void Fill(Graphics graphics, RectangleF rect, float radius, Color color) {
            if (rect.Width <= 0 || rect.Height <= 0) return;
            using (var shape = Round(rect, radius))
            using (var brush = new SolidBrush(color)) graphics.FillPath(brush, shape);
        }

        internal static void Text(Graphics graphics, string text, Font font, Color color, RectangleF bounds) {
            using (var brush = new SolidBrush(color))
            using (var format = new StringFormat { Alignment = StringAlignment.Center, LineAlignment = StringAlignment.Center, Trimming = StringTrimming.EllipsisCharacter, FormatFlags = StringFormatFlags.NoWrap })
                graphics.DrawString(text, font, brush, bounds, format);
        }

        internal static void Halo(Graphics graphics, RectangleF bounds, Color center) {
            using (var shape = new GraphicsPath()) {
                shape.AddEllipse(bounds);
                using (var brush = new PathGradientBrush(shape)) {
                    brush.CenterColor = center;
                    brush.SurroundColors = new[] { Color.FromArgb(0, center) };
                    graphics.FillPath(brush, shape);
                }
            }
        }
    }

    // Submit a premultiplied-alpha bitmap directly to the Windows compositor.
    // Pixels between cards stay transparent and do not intercept desktop clicks.
    internal static class FloatingSurface {
        [StructLayout(LayoutKind.Sequential)] struct NativePoint { internal int x, y; internal NativePoint(int x, int y) { this.x = x; this.y = y; } }
        [StructLayout(LayoutKind.Sequential)] struct NativeSize { internal int width, height; internal NativeSize(int w, int h) { width = w; height = h; } }
        [StructLayout(LayoutKind.Sequential, Pack = 1)] struct Blend { internal byte operation, flags, opacity, alpha; }
        [DllImport("user32.dll", SetLastError = true)] static extern bool UpdateLayeredWindow(IntPtr window, IntPtr destination,
            ref NativePoint position, ref NativeSize size, IntPtr source, ref NativePoint origin, uint key, ref Blend blend, uint flags);
        [DllImport("gdi32.dll")] static extern IntPtr CreateCompatibleDC(IntPtr dc);
        [DllImport("gdi32.dll")] static extern IntPtr SelectObject(IntPtr dc, IntPtr item);
        [DllImport("gdi32.dll")] static extern bool DeleteDC(IntPtr dc);
        [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr item);

        internal static void Present(IntPtr window, Bitmap bitmap, Point location) {
            IntPtr dc = CreateCompatibleDC(IntPtr.Zero);
            IntPtr handle = bitmap.GetHbitmap(Color.FromArgb(0));
            IntPtr previous = SelectObject(dc, handle);
            try {
                var position = new NativePoint(location.X, location.Y);
                var size = new NativeSize(bitmap.Width, bitmap.Height);
                var origin = new NativePoint(0, 0);
                var blend = new Blend { operation = 0, flags = 0, opacity = 255, alpha = 1 };
                if (!UpdateLayeredWindow(window, IntPtr.Zero, ref position, ref size, dc, ref origin, 0, ref blend, 2))
                    throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
            } finally {
                SelectObject(dc, previous);
                DeleteObject(handle);
                DeleteDC(dc);
            }
        }
    }

    internal sealed class CardPainter : IDisposable {
        readonly SpriteAtlas atlas;
        readonly Font title = new Font("Segoe UI Semibold", 11.5F);
        readonly Font readingFont = new Font("Segoe UI Semibold", 10.5F);
        readonly Font small = new Font("Segoe UI", 9.5F);
        readonly Font timestamp = new Font("Segoe UI", 5.6F);
        internal static readonly TimeSpan DefaultTarget = TimeSpan.FromHours(1);

        internal CardPainter(SpriteAtlas atlas) { this.atlas = atlas; }

        internal static Rectangle RefreshBounds(Rectangle card, float scale = 1f) {
            return new Rectangle(card.Right - DisplayPixels.Scale(37, scale), card.Bottom - DisplayPixels.Scale(34, scale),
                DisplayPixels.Scale(25, scale), DisplayPixels.Scale(25, scale));
        }

        internal static Rectangle SpriteRequestBounds(Rectangle card, float scale = 1f) {
            int size = DisplayPixels.Scale(46, scale);
            return new Rectangle(card.Left + (card.Width - size) / 2, card.Top + DisplayPixels.Scale(50, scale) - size / 2, size, size);
        }

        internal static string Reading(Device device, DeviceArtwork artwork) {
            return device.level.HasValue ? GaugeWindow.BatteryText(device) : artwork.mainsPowered ? "AC Powered" : "Not Reported";
        }

        internal static string RefreshedText(Device device, bool refreshing, DateTimeOffset? now = null) {
            if (refreshing) return "Refreshing…";
            if (!device.refreshedAt.HasValue) return "Waiting for Refresh";
            long seconds = (long)Math.Max(0, ((now ?? DateTimeOffset.UtcNow) - device.refreshedAt.Value).TotalSeconds);
            long amount = seconds;
            string unit = "Second";
            if (seconds >= 3600) { amount = seconds / 3600; unit = "Hour"; }
            else if (seconds >= 60) { amount = seconds / 60; unit = "Minute"; }
            return "Refreshed " + amount + " " + unit + (amount == 1 ? "" : "s") + " Ago";
        }

        internal static Color RefreshColor(Device device, TimeSpan target, DateTimeOffset now) {
            if (!device.refreshedAt.HasValue) return Glass.Muted;
            TimeSpan age = now - device.refreshedAt.Value;
            if (age >= target) return Glass.Low;
            if (age.TotalSeconds >= target.TotalSeconds * .75) return Glass.Warning;
            return Glass.Muted;
        }
        internal void Draw(Graphics graphics, Device device, Rectangle bounds, bool hover, bool refreshing, TimeSpan? target = null, DateTimeOffset? now = null, float scale = 1f, bool spriteHover = false) {
            var artwork = DeviceCatalog.Find(device.name);
            var state = graphics.Save();
            graphics.TranslateTransform(bounds.X, bounds.Y);
            graphics.ScaleTransform(scale, scale);
            int width = (int)Math.Round(bounds.Width / scale);
            int height = (int)Math.Round(bounds.Height / scale);
            var card = new RectangleF(0, 0, width, height);
            // A small, soft shadow drawn outside the glass gives the cards depth over the desktop.
            for (int spread = 7; spread >= 1; spread--) {
                var shadow = RectangleF.Inflate(card, spread, spread);
                shadow.Offset(0, 3);
                Glass.Fill(graphics, shadow, 25 + spread, Color.FromArgb(5, 27, 42, 62));
            }
            using (var path = Glass.Round(card, 24))
            using (var gradient = new LinearGradientBrush(card, Color.FromArgb(222, 255, 255, 255), Color.FromArgb(213, 225, 239, 248), 120f))
            using (var rim = new Pen(Color.FromArgb(240, Color.White), 1.5f)) {
                graphics.FillPath(gradient, path);
                graphics.DrawPath(rim, path);
            }
            using (var inner = Glass.Round(RectangleF.Inflate(card, -3, -3), 21))
            using (var light = new LinearGradientBrush(card, Color.FromArgb(180, Color.White), Color.FromArgb(15, Color.White), 85f))
            using (var edge = new Pen(light, 1f)) graphics.DrawPath(edge, inner);

            var art = new RectangleF(13, 9, width - 26, 82);
            Glass.Halo(graphics, art, Color.FromArgb(125, 203, 229, 247));
            if (atlas.HasSprite(artwork.sprite)) atlas.Draw(graphics, artwork.sprite, new RectangleF(art.X + 7, art.Y + 2, art.Width - 14, art.Height - 4));
            else DrawSpriteRequest(graphics, SpriteRequestBounds(new Rectangle(0, 0, width, height)), spriteHover);
            if (!device.connected) {
                var badge = new RectangleF(9, 8, 49, 16);
                Glass.Fill(graphics, badge, 8, Color.FromArgb(237, 236, 242, 248));
                Glass.Text(graphics, "Offline", small, Glass.Muted, badge);
            }
            Glass.Text(graphics, artwork.name, title, Glass.Ink, new RectangleF(7, 94, width - 14, 26));
            DrawReading(graphics, device, artwork, width);
            DateTimeOffset clock = now ?? DateTimeOffset.UtcNow;
            Glass.Text(graphics, RefreshedText(device, refreshing, clock), timestamp, Glass.Muted,
                new RectangleF(5, 149, width - 10, 17));
            var refresh = RefreshBounds(new Rectangle(0, 0, width, height));
            DrawRefresh(graphics, refresh, hover, refreshing, RefreshColor(device, target ?? DefaultTarget, clock));
            graphics.Restore(state);
        }

        void DrawReading(Graphics g, Device device, DeviceArtwork artwork, int width) {
            string label = Reading(device, artwork);
            Font font = device.level.HasValue ? readingFont : small;
            Color color = device.level.HasValue ? Glass.Ink : artwork.mainsPowered ? Glass.Accent : Glass.Muted;
            float textWidth = g.MeasureString(label, font).Width;
            bool mains = !device.level.HasValue && artwork.mainsPowered;
            float iconWidth = mains ? 16 : 27;
            float left = (width - iconWidth - 6 - textWidth) / 2f;
            float y = 133;
            if (mains) DrawPlug(g, left, y, Glass.Accent);
            else DrawBattery(g, new RectangleF(left, y - 5.5f, 24, 11), device.level);
            Glass.Text(g, label, font, color, new RectangleF(left + iconWidth + 6, y - 12, textWidth, 24));
        }

        static void DrawBattery(Graphics g, RectangleF shell, int? level) {
            Color stroke = level.HasValue && level.Value <= 20 ? Glass.Low : Glass.Muted;
            Color fill = level.HasValue && level.Value <= 20 ? Glass.Low : Glass.Accent;
            using (var outline = new Pen(stroke, 1.15f))
            using (var path = Glass.Round(shell, 3)) g.DrawPath(outline, path);
            Glass.Fill(g, new RectangleF(shell.Right + 1.5f, shell.Y + 3, 2.5f, 5), 1.1f, stroke);
            if (level.HasValue) {
                float filled = (shell.Width - 4) * level.Value / 100f;
                Glass.Fill(g, new RectangleF(shell.X + 2, shell.Y + 2, filled, shell.Height - 4), 1.5f, fill);
            } else {
                using (var pen = new Pen(stroke, 1.1f)) g.DrawLine(pen, shell.X + 9, shell.Y + 5.5f, shell.X + 15, shell.Y + 5.5f);
            }
        }

        static void DrawPlug(Graphics g, float x, float y, Color color) {
            using (var pen = new Pen(color, 1.5f) { StartCap = LineCap.Round, EndCap = LineCap.Round }) {
                g.DrawLine(pen, x + 5, y - 7, x + 5, y - 3);
                g.DrawLine(pen, x + 11, y - 7, x + 11, y - 3);
                g.DrawArc(pen, x + 3, y - 5, 10, 10, 0, 180);
                g.DrawLine(pen, x + 8, y + 5, x + 8, y + 8);
            }
        }

        static void DrawRefresh(Graphics g, Rectangle rect, bool hover, bool busy, Color freshness) {
            using (var fill = new SolidBrush(hover ? Color.FromArgb(245, Color.White) : Color.FromArgb(92, Color.White))) g.FillEllipse(fill, rect);
            float x = rect.X + rect.Width / 2f, y = rect.Y + rect.Height / 2f;
            using (var border = new Pen(Color.FromArgb(145, Color.White))) g.DrawEllipse(border, rect);
            Color color = busy ? Glass.Accent : freshness;
            using (var pen = new Pen(color, 1.65f) { StartCap = LineCap.Round, EndCap = LineCap.Round, LineJoin = LineJoin.Round }) {
                g.DrawArc(pen, x - 5.5f, y - 5.5f, 11, 11, 35, busy ? 185 : 285);
                if (!busy) g.DrawLines(pen, new[]{ new PointF(x + 6, y - 6), new PointF(x + 6, y - 1), new PointF(x + 1, y - 1) });
            }
        }

        static void DrawSpriteRequest(Graphics g, Rectangle rect, bool hovered) {
            var box = new RectangleF(rect.X, rect.Y, rect.Width, rect.Height);
            Glass.Fill(g, box, 12, hovered ? Color.FromArgb(229, Color.White) : Color.FromArgb(145, Color.White));
            using (var outline = new Pen(Color.FromArgb(152, 120, 151, 181), 1.2f))
            using (var path = Glass.Round(box, 12)) g.DrawPath(outline, path);
            float x = rect.Left + rect.Width / 2f, y = rect.Top + rect.Height / 2f;
            using (var stroke = new Pen(hovered ? Glass.Accent : Color.FromArgb(102, 137, 173), 2.5f) { StartCap = LineCap.Round, EndCap = LineCap.Round }) {
                g.DrawLine(stroke, x - 9, y, x + 9, y);
                g.DrawLine(stroke, x, y - 9, x, y + 9);
            }
        }

        public void Dispose() { title.Dispose(); readingFont.Dispose(); small.Dispose(); timestamp.Dispose(); }
    }
    // Render the card at the monitor's actual pixel density once per visual state.
    // Drag frames only composite the cached surfaces, so artwork and text are never bitmap-stretched by Windows.
    internal sealed class CardBitmapCache : IDisposable {
        sealed class Entry {
            internal string state;
            internal Bitmap image;
        }
        readonly Dictionary<string,Entry> entries = new Dictionary<string,Entry>();

        static string Key(Device device) { return device.key ?? device.name; }

        internal void Draw(Graphics graphics, CardPainter painter, Device device, Rectangle bounds, bool hover, bool busy, TimeSpan target, DateTimeOffset now, float scale, bool spriteHover = false) {
            string identity = Key(device);
            int margin = DisplayPixels.Scale(11, scale);
            string state = String.Join("|", new[] { device.name, GaugeWindow.BatteryText(device), device.connected.ToString(),
                CardPainter.RefreshedText(device, busy, now), CardPainter.RefreshColor(device, target, now).ToArgb().ToString(),
                hover.ToString(), busy.ToString(), spriteHover.ToString(), bounds.Width.ToString(), bounds.Height.ToString(), scale.ToString(System.Globalization.CultureInfo.InvariantCulture) });
            Entry entry;
            if (!entries.TryGetValue(identity, out entry) || entry.state != state) {
                var image = new Bitmap(bounds.Width + margin * 2, bounds.Height + margin * 2, PixelFormat.Format32bppPArgb);
                try {
                    image.SetResolution(96, 96);
                    using (var card = Graphics.FromImage(image)) {
                        card.Clear(Color.Transparent);
                        card.SmoothingMode = SmoothingMode.AntiAlias;
                        card.PixelOffsetMode = PixelOffsetMode.HighQuality;
                        card.CompositingQuality = CompositingQuality.HighQuality;
                        card.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAliasGridFit;
                        painter.Draw(card, device, new Rectangle(margin, margin, bounds.Width, bounds.Height), hover, busy, target, now, scale, spriteHover);
                    }
                } catch { image.Dispose(); throw; }
                if (entry != null) entry.image.Dispose();
                entry = new Entry { state = state, image = image };
                entries[identity] = entry;
            }
            graphics.DrawImageUnscaled(entry.image, bounds.Left - margin, bounds.Top - margin);
        }

        internal void Prune(IEnumerable<Device> devices) {
            var active = new HashSet<string>(devices.Select(Key));
            foreach (var key in entries.Keys.Where(key => !active.Contains(key)).ToArray()) {
                entries[key].image.Dispose();
                entries.Remove(key);
            }
        }

        public void Dispose() {
            foreach (var entry in entries.Values) entry.image.Dispose();
            entries.Clear();
        }
    }
}
