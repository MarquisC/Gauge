using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Linq;
using System.Windows.Forms;

namespace Gauge {
    internal sealed class GlassContextMenu : ContextMenuStrip {
        readonly Font menuFont = new Font("Segoe UI", 10.5F);
        readonly Font hintFont = new Font("Segoe UI", 8.5F);
        readonly GlassMenuRenderer glassRenderer = new GlassMenuRenderer();

        internal GlassContextMenu() {
            Configure(this, false);
            Items.Add(new ToolStripSeparator { Name = "TopInset", AutoSize = false, Size = new Size(1, 6) });
        }

        // Keep the standard Windows menu behavior, with the same renderer on nested menus.
        internal void StyleItems() {
            StyleItems(Items);
        }

        void StyleItems(ToolStripItemCollection items) {
            foreach (ToolStripItem item in items) {
                if (item is ToolStripSeparator) continue;
                item.Font = item.Enabled ? menuFont : hintFont;
                item.Padding = item.Enabled ? new Padding(10, 6, 12, 6) : new Padding(10, 5, 12, 5);
                item.ForeColor = item.Enabled ? Glass.Ink : Glass.Muted;
                var parent = item as ToolStripMenuItem;
                if (parent == null || !parent.HasDropDownItems) continue;
                var child = parent.DropDown as ToolStripDropDownMenu;
                if (child == null) continue;
                Configure(child, child.Items.OfType<ToolStripMenuItem>().Any(choice => choice.Checked));
                StyleItems(child.Items);
            }
        }

        void Configure(ToolStripDropDownMenu dropDown, bool checks) {
            dropDown.Renderer = glassRenderer;
            dropDown.Font = menuFont;
            dropDown.BackColor = Color.FromArgb(246, 250, 253);
            dropDown.ForeColor = Glass.Ink;
            dropDown.ShowImageMargin = false;
            dropDown.ShowCheckMargin = checks;
            dropDown.Padding = new Padding(6, dropDown == this ? 10 : 6, 6, 6);
            dropDown.Opacity = .97;
            dropDown.DropShadowEnabled = true;
            dropDown.SizeChanged += (sender, args) => RoundWindow(dropDown);
            dropDown.Opening += (sender, args) => {
                ScaleSpacing(dropDown);
                RoundWindow(dropDown);
            };
        }

        void ScaleSpacing(ToolStripDropDownMenu dropDown) {
            float scale = DisplayPixels.ScaleAt(Cursor.Position);
            bool root = dropDown == this;
            int edge = DisplayPixels.Scale(6, scale);
            dropDown.Padding = new Padding(edge, DisplayPixels.Scale(root ? 10 : 6, scale), edge, edge);
            for (int index = 0; index < dropDown.Items.Count; index++) {
                ToolStripItem item = dropDown.Items[index];
                if (item is ToolStripSeparator) {
                    if (item.Name == "TopInset") item.Size = new Size(1, DisplayPixels.Scale(6, scale));
                    continue;
                }
                int top = root && index == 1 ? 8 : item.Enabled ? 6 : 5;
                item.Padding = new Padding(DisplayPixels.Scale(10, scale), DisplayPixels.Scale(top, scale),
                    DisplayPixels.Scale(12, scale), DisplayPixels.Scale(item.Enabled ? 6 : 5, scale));
            }
        }

        static void RoundWindow(ToolStripDropDownMenu menu) {
            if (menu.Width < 2 || menu.Height < 2) return;
            Region old = menu.Region;
            float scale = DisplayPixels.ScaleAt(Cursor.Position);
            using (var outline = Glass.Round(new RectangleF(0, 0, menu.Width, menu.Height), 15 * scale)) menu.Region = new Region(outline);
            if (old != null) old.Dispose();
            menu.Invalidate();
        }

        protected override void Dispose(bool disposing) {
            base.Dispose(disposing);
            if (disposing) { menuFont.Dispose(); hintFont.Dispose(); }
        }
    }

    internal sealed class GlassMenuRenderer : ToolStripRenderer {
        internal static readonly Color TopTint = Color.FromArgb(252, 254, 255);
        internal static readonly Color BottomTint = Color.FromArgb(226, 240, 248);

        protected override void OnRenderToolStripBackground(ToolStripRenderEventArgs e) {
            var bounds = e.ToolStrip.ClientRectangle;
            if (bounds.Width < 1 || bounds.Height < 1) return;
            var g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            using (var wash = new LinearGradientBrush(bounds, TopTint, BottomTint, 120f)) g.FillRectangle(wash, bounds);
            Glass.Halo(g, new RectangleF(-bounds.Width * .25f, -bounds.Height * .3f, bounds.Width * 1.35f, bounds.Height * .85f), Color.FromArgb(195, Color.White));
        }

        protected override void OnRenderToolStripBorder(ToolStripRenderEventArgs e) {
            var bounds = e.ToolStrip.ClientRectangle;
            if (bounds.Width < 5 || bounds.Height < 5) return;
            e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
            float scale = DisplayPixels.ScaleAt(Cursor.Position);
            using (var rim = Glass.Round(new RectangleF(.8f * scale, .8f * scale, bounds.Width - 1.6f * scale, bounds.Height - 1.6f * scale), 14 * scale))
            using (var border = new Pen(Color.FromArgb(160, 255, 255, 255), 1.5f * scale)) e.Graphics.DrawPath(border, rim);
            using (var inside = Glass.Round(new RectangleF(2.5f * scale, 2.5f * scale, bounds.Width - 5 * scale, bounds.Height - 5 * scale), 12 * scale))
            using (var outline = new Pen(Color.FromArgb(34, 112, 145, 170))) e.Graphics.DrawPath(outline, inside);
        }

        protected override void OnRenderImageMargin(ToolStripRenderEventArgs e) { }

        protected override void OnRenderMenuItemBackground(ToolStripItemRenderEventArgs e) {
            if (!e.Item.Enabled || (!e.Item.Selected && !e.Item.Pressed)) return;
            e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
            float scale = DisplayPixels.ScaleAt(Cursor.Position);
            var bounds = new RectangleF(2 * scale, scale, e.Item.Width - 4 * scale, e.Item.Height - 2 * scale);
            Glass.Fill(e.Graphics, bounds, 9 * scale, Color.FromArgb(103, 194, 225, 237));
            using (var path = Glass.Round(bounds, 9 * scale))
            using (var edge = new Pen(Color.FromArgb(190, Color.White))) e.Graphics.DrawPath(edge, path);
        }

        protected override void OnRenderItemText(ToolStripItemTextRenderEventArgs e) {
            e.TextColor = !e.Item.Enabled ? Glass.Muted : e.Item.Text == "Close Gauge" ? Glass.Low : Glass.Ink;
            base.OnRenderItemText(e);
        }

        protected override void OnRenderArrow(ToolStripArrowRenderEventArgs e) {
            float x = e.ArrowRectangle.Left + e.ArrowRectangle.Width / 2f;
            float y = e.ArrowRectangle.Top + e.ArrowRectangle.Height / 2f;
            float scale = DisplayPixels.ScaleAt(Cursor.Position);
            float direction = e.Direction == ArrowDirection.Left ? -1 : 1;
            e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
            using (var pen = new Pen(Glass.Muted, 1.6f * scale) { StartCap = LineCap.Round, EndCap = LineCap.Round, LineJoin = LineJoin.Round })
                e.Graphics.DrawLines(pen, new[] { new PointF(x - 2 * direction * scale, y - 4 * scale), new PointF(x + 2 * direction * scale, y), new PointF(x - 2 * direction * scale, y + 4 * scale) });
        }

        protected override void OnRenderItemCheck(ToolStripItemImageRenderEventArgs e) {
            float x = e.ImageRectangle.Left + e.ImageRectangle.Width / 2f;
            float y = e.ImageRectangle.Top + e.ImageRectangle.Height / 2f;
            e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
            float scale = DisplayPixels.ScaleAt(Cursor.Position);
            using (var pen = new Pen(Glass.Accent, 1.8f * scale) { StartCap = LineCap.Round, EndCap = LineCap.Round, LineJoin = LineJoin.Round })
                e.Graphics.DrawLines(pen, new[] { new PointF(x - 4 * scale, y), new PointF(x - scale, y + 3 * scale), new PointF(x + 5 * scale, y - 4 * scale) });
        }

        protected override void OnRenderSeparator(ToolStripSeparatorRenderEventArgs e) {
            if (e.Item.Name == "TopInset") return;
            float y = e.Item.Height / 2f;
            using (var line = new Pen(Color.FromArgb(45, 101, 132, 150)))
                e.Graphics.DrawLine(line, 11, y, e.Item.Width - 11, y);
        }
    }
}
