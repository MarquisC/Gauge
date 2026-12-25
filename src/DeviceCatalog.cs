using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Linq;
using System.Reflection;

namespace Gauge {
    internal sealed class DeviceArtwork {
        internal readonly string name, category, note, reference;
        internal readonly int sprite;
        internal readonly bool mainsPowered;
        internal readonly string[] aliases;

        internal DeviceArtwork(string name, string category, int sprite, bool mainsPowered, string note, string reference, params string[] aliases) {
            this.name = name;
            this.category = category;
            this.sprite = sprite;
            this.mainsPowered = mainsPowered;
            this.note = note;
            this.reference = reference;
            this.aliases = aliases;
        }
    }

    internal static class DeviceCatalog {
        // Sprite numbers index the square cells of the embedded transparent atlas.
        static readonly DeviceArtwork[] Entries = {
            new DeviceArtwork("Keychron K3", "Mechanical keyboard", 0, false, "Press Fn + B on the keyboard to check its approximate charge.",
                "https://www.keychron.com/products/keychron-k3-wireless-mechanical-keyboard", "Keychron K3", "Keychron K3 V2"),
            new DeviceArtwork("Anticater VK-01", "Volume controller", 1, false, "Bluetooth name: ANTICATER_MINI",
                "https://anticater.com/products/anticater-vk-01-desktop-volume-control-knob", "ANTICATER_MINI", "ANTICATER_MIN", "ANTICATER VK-01"),
            new DeviceArtwork("SoundSticks Wireless", "Harman Kardon speakers", 2, true, "This speaker system runs on wall power.",
                "https://support.harmankardon.com/on/demandware.static/-/Sites-masterCatalog_Harman/default/dw1e06d9bf/pdfs/SoundSticks_Wireless_OM_EN.pdf", "SoundSticks Wireless", "Harman Kardon SoundSticks Wireless"),
            new DeviceArtwork("Beats Pill", "Portable Bluetooth speaker", 3, false, "Rechargeable portable speaker.",
                "https://www.beatsbydre.com/speakers/beats-pill", "Beats Pill"),
            new DeviceArtwork("Redragon M913", "Wireless MMO mouse", 4, false, "2.4 GHz USB receiver with battery readings in 10% steps.",
                "https://redragonshop.com/products/m913", "Redragon M913", "Redragon M913 Impact Elite", "Redragon M913 Gaming Mouse")
        };
        static readonly Dictionary<string, DeviceArtwork> ByName = Entries.SelectMany(entry => entry.aliases.Select(alias => new { alias, entry }))
            .ToDictionary(pair => Normalize(pair.alias), pair => pair.entry, StringComparer.OrdinalIgnoreCase);

        static string Normalize(string name) {
            return String.Concat((name ?? "").Where(Char.IsLetterOrDigit));
        }

        internal static DeviceArtwork Find(string name) {
            DeviceArtwork artwork;
            return ByName.TryGetValue(Normalize(name), out artwork) ? artwork :
                new DeviceArtwork(name, "Bluetooth device", -1, false, "", "", name);
        }
    }

    internal sealed class SpriteAtlas : IDisposable {
        readonly Bitmap bitmap;
        readonly Rectangle[] bounds = new Rectangle[0];

        internal SpriteAtlas() {
            using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("DeviceSprites.png")) {
                if (stream == null) return;
                using (var original = new Bitmap(stream)) bitmap = new Bitmap(original);
            }
            bounds = new Rectangle[bitmap.Width / bitmap.Height];
            for (int index = 0; index < bounds.Length; index++) {
                int left = index * bitmap.Height;
                int right = (index + 1) * bitmap.Height;
                bounds[index] = FindBounds(Rectangle.FromLTRB(left, 0, right, bitmap.Height));
            }
        }

        Rectangle FindBounds(Rectangle cell) {
            int left = cell.Right, right = cell.Left, top = cell.Bottom, bottom = cell.Top;
            const int step = 3;
            for (int y = cell.Top; y < cell.Bottom; y += step) {
                for (int x = cell.Left; x < cell.Right; x += step) {
                    if (bitmap.GetPixel(x, y).A < 45) continue;
                    left = Math.Min(left, x); right = Math.Max(right, x);
                    top = Math.Min(top, y); bottom = Math.Max(bottom, y);
                }
            }
            if (right <= left || bottom <= top) return cell;
            return Rectangle.FromLTRB(Math.Max(cell.Left, left - 8), Math.Max(cell.Top, top - 8),
                Math.Min(cell.Right, right + 8), Math.Min(cell.Bottom, bottom + 8));
        }

        internal bool HasSprite(int index) {
            return bitmap != null && index >= 0 && index < bounds.Length;
        }

        internal void Draw(Graphics graphics, int index, RectangleF target) {
            if (!HasSprite(index)) return;
            Rectangle source = bounds[index];
            float scale = Math.Min(target.Width / source.Width, target.Height / source.Height);
            var destination = new RectangleF(target.X + (target.Width - source.Width * scale) / 2,
                target.Y + (target.Height - source.Height * scale) / 2, source.Width * scale, source.Height * scale);
            graphics.InterpolationMode = InterpolationMode.HighQualityBicubic;
            graphics.DrawImage(bitmap, destination, source, GraphicsUnit.Pixel);
        }

        public void Dispose() { if (bitmap != null) bitmap.Dispose(); }
    }
}
