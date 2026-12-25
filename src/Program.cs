using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Linq;
using System.IO;
using System.Threading.Tasks;
using System.Windows.Forms;

[assembly: System.Reflection.AssemblyTitle("Gauge")]
[assembly: System.Reflection.AssemblyProduct("Gauge")]
[assembly: System.Reflection.AssemblyCompany("Transductive")]
[assembly: System.Reflection.AssemblyVersion("0.5.7.0")]

namespace Gauge {
    internal sealed class GaugeWindow : Form {
        const int CardWidth = 184, CardHeight = 174, Gap = 20, PaddingSize = 11;
        readonly Timer timer = new Timer { Interval = 30000 };
        readonly Timer ageTimer = new Timer { Interval = 1000 };
        TimeSpan refreshTarget = CardPainter.DefaultTarget;
        string displayedAgeStamp = "";
        readonly SpriteAtlas atlas = new SpriteAtlas();
        readonly CardPainter painter;
        readonly CardBitmapCache cardImages = new CardBitmapCache();
        float renderScale = 1f;
        readonly NotifyIcon tray = new NotifyIcon();
        readonly GlassContextMenu menu = new GlassContextMenu();
        readonly GlassContextMenu spriteMenu = new GlassContextMenu();
        readonly ToolStripMenuItem spriteStatus = new ToolStripMenuItem { Enabled = false };
        readonly ToolStripMenuItem[] columnChoices = new ToolStripMenuItem[3];
        readonly List<string> cardOrder = CardOrder.Load();
        Device[] devices = new Device[0];
        Rectangle[] cards = new Rectangle[0];
        int preferredColumns = 5, hovered = -1, hoveredSprite = -1;
        bool scanning, positioned, dragMoved, moveGroup;
        int dragIndex = -1, dropIndex = -1;
        Point dragDelta;
        int pressedRefresh = -1;
        string pressedSpriteKey, spriteRequestName;
        string refreshingKey;
        Point dragStart, windowStart;

        internal GaugeWindow() {
            Text = "Gauge";
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            FormBorderStyle = FormBorderStyle.None;
            ShowInTaskbar = false;
            StartPosition = FormStartPosition.Manual;
            AutoScaleMode = AutoScaleMode.None;
            ClientSize = new Size(1, 1);
            KeyPreview = true;
            painter = new CardPainter(atlas);
            devices = CardOrder.Apply(RecentDevices.Load(), cardOrder);

            menu.Items.Add("Refresh All", null, async (sender, args) => await RefreshDevices());
            var columns = new ToolStripMenuItem("Layout");
            for (int index = 0; index < columnChoices.Length; index++) {
                int count = index + 3;
                var choice = new ToolStripMenuItem(count.ToString()) { Checked = count == preferredColumns };
                choice.Click += (sender, args) => {
                    preferredColumns = count;
                    foreach (var item in columnChoices) item.Checked = item == choice;
                    LayoutCards();
                    RenderCards();
                };
                columnChoices[index] = choice;
                columns.DropDownItems.Add(choice);
            }
            menu.Items.Add(columns);
            var targets = new ToolStripMenuItem("Refresh Target");
            foreach (int minutes in new[] {15, 30, 60, 180, 360}) {
                TimeSpan target = TimeSpan.FromMinutes(minutes);
                string label = minutes < 60 ? minutes + " Minutes" : minutes == 60 ? "1 Hour" : (minutes / 60) + " Hours";
                var choice = new ToolStripMenuItem(label) { Checked = target == refreshTarget };
                choice.Click += (sender, args) => {
                    refreshTarget = target;
                    foreach (ToolStripMenuItem item in targets.DropDownItems) item.Checked = item == choice;
                    RenderCards();
                };
                targets.DropDownItems.Add(choice);
            }
            menu.Items.Add(targets);
            var help = new ToolStripMenuItem("Help");
            help.DropDownItems.Add(new ToolStripMenuItem("Drag to Reorder Cards") { Enabled = false });
            help.DropDownItems.Add(new ToolStripMenuItem("Shift-Drag to Move the Whole Grid") { Enabled = false });
            help.DropDownItems.Add(new ToolStripMenuItem("Click + to Request Artwork") { Enabled = false });
            menu.Items.Add(help);
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add("Close Gauge", null, (sender, args) => Close());
            menu.StyleItems();
            spriteMenu.Items.Add("Copy Sprite Request", null, (sender, args) => {
                if (String.IsNullOrEmpty(spriteRequestName)) return;
                try {
                    Clipboard.SetText(SpriteRequests.Draft(spriteRequestName));
                    tray.ShowBalloonTip(1500, "Gauge", "Sprite request copied.", ToolTipIcon.Info);
                } catch (System.Runtime.InteropServices.ExternalException) {
                    tray.ShowBalloonTip(2000, "Gauge", "Clipboard unavailable. Try again in a moment.", ToolTipIcon.Info);
                }
            });
            spriteMenu.Items.Add(spriteStatus);
            spriteMenu.StyleItems();
            tray.Icon = Icon;
            tray.Text = "Gauge — Bluetooth batteries";
            tray.ContextMenuStrip = menu;
            tray.Visible = true;
            tray.DoubleClick += (sender, args) => { Activate(); };
            timer.Tick += async (sender, args) => await RefreshDevices();
            ageTimer.Tick += (sender, args) => {
                if (cards.Length > 0 && AgeStamp(DateTimeOffset.UtcNow) != displayedAgeStamp) RenderCards();
            };
            Shown += async (sender, args) => { LayoutCards(); RenderCards(); ageTimer.Start(); await RefreshDevices(); };
            KeyDown += async (sender, args) => {
                if (args.KeyCode == Keys.F5) await RefreshDevices();
                if (args.KeyCode == Keys.Escape) Close();
            };
        }

        protected override CreateParams CreateParams {
            get {
                var parameters = base.CreateParams;
                parameters.ExStyle |= 0x80000; // WS_EX_LAYERED: per-pixel alpha and desktop click-through gaps.
                return parameters;
            }
        }

        internal static int GridColumns(int width) {
            return Math.Max(3, Math.Min(5, (width + Gap) / (174 + Gap)));
        }

        internal static Rectangle[] GridLayout(int count, int columns, int cardWidth, float scale = 1f) {
            var result = new Rectangle[count];
            if (count == 0) return result;
            int widest = Math.Min(count, columns);
            int width = widest * cardWidth + (widest - 1) * Gap;
            for (int index = 0; index < count; index++) {
                int row = index / columns;
                int rowCount = Math.Min(columns, count - row * columns);
                int rowWidth = rowCount * cardWidth + (rowCount - 1) * Gap;
                int x = PaddingSize + (width - rowWidth) / 2 + (index % columns) * (cardWidth + Gap);
                int y = PaddingSize + row * (CardHeight + Gap);
                result[index] = DisplayPixels.Scale(new Rectangle(x, y, cardWidth, CardHeight), scale);
            }
            return result;
        }

        void LayoutCards() {
            var screen = positioned ? Screen.FromPoint(Location) : Screen.FromPoint(Cursor.Position);
            Rectangle area = screen.WorkingArea;
            renderScale = DisplayPixels.ScaleAt(new Point(area.Left + area.Width / 2, area.Top + area.Height / 2));
            int logicalWidth = (int)(area.Width / renderScale);
            int columns = Math.Min(preferredColumns, GridColumns(logicalWidth - PaddingSize * 2));
            int cardWidth = Math.Min(CardWidth, Math.Max(120, (logicalWidth - PaddingSize * 2 - Gap * (columns - 1)) / columns));
            cards = GridLayout(devices.Length, columns, cardWidth, renderScale);
            if (cards.Length == 0) return;
            Size size = new Size(cards.Max(card => card.Right) + DisplayPixels.Scale(PaddingSize, renderScale), cards.Max(card => card.Bottom) + DisplayPixels.Scale(PaddingSize, renderScale));
            Point desired = positioned ? Location : new Point(area.Left + (area.Width - size.Width) / 2, area.Top + (area.Height - size.Height) / 2);
            Location = new Point(Math.Max(area.Left, Math.Min(desired.X, area.Right - size.Width)),
                Math.Max(area.Top, Math.Min(desired.Y, area.Bottom - size.Height)));
            positioned = true;
        }

        string AgeStamp(DateTimeOffset now) {
            return String.Join("|", devices.Select(device => {
                bool busy = scanning && (refreshingKey == null || refreshingKey == device.key);
                return CardPainter.RefreshedText(device, busy, now) + CardPainter.RefreshColor(device, refreshTarget, now).ToArgb();
            }));
        }

        void RenderCards() {
            if (IsDisposed || !IsHandleCreated) return;
            DateTimeOffset now = DateTimeOffset.UtcNow;
            displayedAgeStamp = AgeStamp(now);
            int width = cards.Length == 0 ? 1 : cards.Max(card => card.Right) + DisplayPixels.Scale(PaddingSize, renderScale);
            int height = cards.Length == 0 ? 1 : cards.Max(card => card.Bottom) + DisplayPixels.Scale(PaddingSize, renderScale);
            using (var bitmap = new Bitmap(width, height, PixelFormat.Format32bppPArgb)) {
                bitmap.SetResolution(96, 96);
                using (var graphics = Graphics.FromImage(bitmap)) {
                    graphics.Clear(Color.Transparent);
                    graphics.SmoothingMode = SmoothingMode.AntiAlias;
                    graphics.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAliasGridFit;
                    bool reordering = dragIndex >= 0 && dragMoved && !moveGroup;
                    Device[] displayed = reordering ? CardOrder.Move(devices, dragIndex, dropIndex) : devices;
                    for (int index = 0; index < cards.Length; index++) {
                        if (reordering && index == dropIndex) continue;
                        Device device = displayed[index];
                        bool busy = scanning && (refreshingKey == null || refreshingKey == device.key);
                        cardImages.Draw(graphics, painter, device, cards[index], !reordering && hovered == index, busy, refreshTarget, now, renderScale,
                            !reordering && hoveredSprite == index);
                    }
                    if (reordering) {
                        Rectangle floating = cards[dragIndex];
                        floating.Offset(dragDelta);
                        int edge = DisplayPixels.Scale(PaddingSize, renderScale);
                        floating.X = Math.Max(edge, Math.Min(floating.X, width - floating.Width - edge));
                        floating.Y = Math.Max(edge, Math.Min(floating.Y, height - floating.Height - edge));
                        cardImages.Draw(graphics, painter, devices[dragIndex], floating, false, false, refreshTarget, now, renderScale);
                    }
                }
                FloatingSurface.Present(Handle, bitmap, Location);
            }
        }

        internal static string BatteryText(Device device) {
            return device.level.HasValue ? device.level.Value + "%" : "Not Reported";
        }

        async Task RefreshDevices(string target = null) {
            if (scanning || IsDisposed || dragIndex >= 0) return;
            scanning = true;
            refreshingKey = target;
            timer.Stop();
            RenderCards();
            try {
                var previous = devices.Where(device => device.key != null).ToDictionary(device => device.key);
                var snapshot = await Task.Run(() => Bluetooth.Scan(target, previous));
                if (IsDisposed) return;
                devices = CardOrder.Apply(RecentDevices.Merge(snapshot.devices, devices, DateTimeOffset.UtcNow), cardOrder);
                RecentDevices.Save(devices);
                cardImages.Prune(devices);
                int connectedCount = devices.Count(device => device.connected);
                int recentCount = devices.Length - connectedCount;
                tray.Text = snapshot.warnings.Count > 0 ? "Gauge — some readings unavailable" : "Gauge — " + connectedCount + " connected, " + recentCount + " offline";
                LayoutCards();
            } catch (Exception) {
                if (!IsDisposed) {
                    devices = CardOrder.Apply(RecentDevices.Merge(new Device[0], devices, DateTimeOffset.UtcNow), cardOrder);
                    RecentDevices.Save(devices);
                cardImages.Prune(devices);
                    LayoutCards();
                    tray.Text = "Gauge — could not read Bluetooth devices";
                }
            } finally {
                scanning = false;
                refreshingKey = null;
                if (!IsDisposed) {
                    hovered = hoveredSprite = -1;
                    RenderCards();
                    timer.Start();
                }
            }
        }

        int HitRefresh(Point position) {
            for (int index = 0; index < cards.Length; index++)
                if (CardPainter.RefreshBounds(cards[index], renderScale).Contains(position)) return index;
            return -1;
        }

        int HitSpriteRequest(Point position) {
            for (int index = 0; index < cards.Length; index++) {
                var artwork = DeviceCatalog.Find(devices[index].name);
                if (!atlas.HasSprite(artwork.sprite) && CardPainter.SpriteRequestBounds(cards[index], renderScale).Contains(position)) return index;
            }
            return -1;
        }

        void RequestSprite(Device device) {
            if (SpriteRequests.OpenDraft(device.name)) return;
            spriteRequestName = device.name;
            spriteStatus.Text = SpriteRequests.HasRepository ? "Could Not Open Repository" : "Public Repository Pending";
            spriteMenu.Show(Cursor.Position);
        }

        internal static int NearestCard(Rectangle[] slots, Point point) {
            int best = -1;
            double distance = Double.MaxValue;
            for (int index = 0; index < slots.Length; index++) {
                var slot = slots[index];
                double dx = point.X - (slot.Left + slot.Width / 2.0);
                double dy = point.Y - (slot.Top + slot.Height / 2.0);
                double candidate = dx * dx + dy * dy;
                if (candidate < distance) { best = index; distance = candidate; }
            }
            return best;
        }

        int HitCard(Point point) {
            for (int index = 0; index < cards.Length; index++) if (cards[index].Contains(point)) return index;
            return -1;
        }

        void FinishDrag(bool commit) {
            if (dragIndex < 0) return;
            if (commit && dragMoved && !moveGroup && dropIndex != dragIndex) {
                devices = CardOrder.Move(devices, dragIndex, dropIndex);
                CardOrder.Remember(devices, cardOrder);
                CardOrder.Save(cardOrder);
            }
            bool movedGroup = dragMoved && moveGroup;
            dragIndex = dropIndex = -1;
            dragMoved = moveGroup = false;
            dragDelta = Point.Empty;
            Capture = false;
            Cursor = Cursors.Default;
            if (movedGroup) LayoutCards();
            RenderCards();
        }

        protected override void OnMouseDown(MouseEventArgs e) {
            base.OnMouseDown(e);
            if (e.Button == MouseButtons.Right) { menu.Show(Cursor.Position); return; }
            if (e.Button != MouseButtons.Left || scanning) return;
            pressedSpriteKey = null;
            pressedRefresh = HitRefresh(e.Location);
            if (pressedRefresh >= 0) return;
            int sprite = HitSpriteRequest(e.Location);
            if (sprite >= 0) { pressedSpriteKey = devices[sprite].key; return; }
            int hit = HitCard(e.Location);
            if (hit < 0) return;
            dragIndex = dropIndex = hit;
            moveGroup = (ModifierKeys & Keys.Shift) != 0;
            dragMoved = false;
            dragDelta = Point.Empty;
            dragStart = Cursor.Position;
            windowStart = Location;
            Capture = true;
        }

        protected override void OnMouseMove(MouseEventArgs e) {
            base.OnMouseMove(e);
            if (dragIndex >= 0) {
                Point current = Cursor.Position;
                dragDelta = new Point(current.X - dragStart.X, current.Y - dragStart.Y);
                if (!dragMoved) {
                    Size threshold = SystemInformation.DragSize;
                    dragMoved = Math.Abs(dragDelta.X) >= threshold.Width / 2 || Math.Abs(dragDelta.Y) >= threshold.Height / 2;
                    if (!dragMoved) return;
                    Cursor = Cursors.SizeAll;
                }
                if (moveGroup) {
                    Location = new Point(windowStart.X + dragDelta.X, windowStart.Y + dragDelta.Y);
                } else {
                    Rectangle original = cards[dragIndex];
                    dropIndex = NearestCard(cards, new Point(original.Left + original.Width / 2 + dragDelta.X,
                        original.Top + original.Height / 2 + dragDelta.Y));
                    RenderCards();
                }
                return;
            }
            int next = HitRefresh(e.Location);
            int nextSprite = HitSpriteRequest(e.Location);
            Cursor = next >= 0 || nextSprite >= 0 || HitCard(e.Location) >= 0 ? Cursors.Hand : Cursors.Default;
            if (next != hovered || nextSprite != hoveredSprite) { hovered = next; hoveredSprite = nextSprite; RenderCards(); }
        }

        protected override async void OnMouseUp(MouseEventArgs e) {
            base.OnMouseUp(e);
            if (e.Button != MouseButtons.Left) return;
            if (dragIndex >= 0) { FinishDrag(true); return; }
            if (pressedSpriteKey != null) {
                int sprite = HitSpriteRequest(e.Location);
                string key = pressedSpriteKey;
                pressedSpriteKey = null;
                if (sprite >= 0 && devices[sprite].key == key && !scanning) RequestSprite(devices[sprite]);
                return;
            }
            int hit = HitRefresh(e.Location);
            if (hit >= 0 && hit == pressedRefresh && !scanning && hit < devices.Length) {
                string key = devices[hit].key;
                pressedRefresh = -1;
                await RefreshDevices(key);
            }
            pressedRefresh = -1;
        }

        protected override void OnMouseCaptureChanged(EventArgs e) {
            base.OnMouseCaptureChanged(e);
            if (dragIndex >= 0 && !Capture) FinishDrag(false);
        }

        protected override void OnMouseLeave(EventArgs e) {
            base.OnMouseLeave(e);
            if (hovered != -1 || hoveredSprite != -1) { hovered = hoveredSprite = -1; RenderCards(); }
        }
        protected override void WndProc(ref Message message) {
            base.WndProc(ref message);
            if (message.Msg == 0x02E0 && IsHandleCreated && !IsDisposed && dragIndex < 0) {
                BeginInvoke((Action)(() => { if (!IsDisposed) { LayoutCards(); RenderCards(); } }));
            }
        }

        protected override void Dispose(bool disposing) {
            if (disposing) {
                timer.Dispose();
                ageTimer.Dispose();
                tray.Visible = false;
                tray.Dispose();
                menu.Dispose();
                spriteMenu.Dispose();
                cardImages.Dispose();
                painter.Dispose();
                atlas.Dispose();
            }
            base.Dispose(disposing);
        }
    }

    internal static class CardOrder {
        static string PreferencePath {
            get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Transductive", "Gauge", "card-order.txt"); }
        }

        internal static List<string> Load() {
            try { return File.Exists(PreferencePath) ? File.ReadAllLines(PreferencePath).Where(key => !String.IsNullOrWhiteSpace(key)).Distinct().ToList() : new List<string>(); }
            catch (IOException) { return new List<string>(); }
            catch (UnauthorizedAccessException) { return new List<string>(); }
        }

        internal static void Save(List<string> order) {
            try {
                Directory.CreateDirectory(Path.GetDirectoryName(PreferencePath));
                File.WriteAllLines(PreferencePath, order);
            } catch (IOException) { /* Keep the arrangement for this session. */ }
            catch (UnauthorizedAccessException) { }
        }

        internal static Device[] Apply(IEnumerable<Device> connected, List<string> order) {
            var sorted = connected.OrderBy(device => DeviceCatalog.Find(device.name).name, StringComparer.CurrentCultureIgnoreCase).ToArray();
            foreach (var device in sorted) if (!order.Contains(device.key)) order.Add(device.key);
            return sorted.OrderBy(device => order.IndexOf(device.key)).ToArray();
        }

        internal static Device[] Move(Device[] source, int from, int to) {
            if (from == to) return source;
            var result = source.ToList();
            Device moved = result[from];
            result.RemoveAt(from);
            result.Insert(to, moved);
            return result.ToArray();
        }

        internal static void Remember(Device[] arranged, List<string> order) {
            var active = new HashSet<string>(arranged.Select(device => device.key));
            int next = 0;
            for (int index = 0; index < order.Count; index++)
                if (active.Contains(order[index])) order[index] = arranged[next++].key;
        }
    }
    internal static class Program {
        [System.Runtime.InteropServices.DllImport("user32.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode)]
        static extern IntPtr FindWindow(string windowClass, string title);
        [System.Runtime.InteropServices.DllImport("user32.dll")]
        static extern bool SetForegroundWindow(IntPtr window);
        [STAThread]
        static void Main() {
            bool created;
            using (var instance = new System.Threading.Mutex(true, @"Local\Transductive.Gauge", out created)) {
                if (!created) {
                    IntPtr window = FindWindow(null, "Gauge");
                    if (window != IntPtr.Zero) SetForegroundWindow(window);
                    return;
                }
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                Application.Run(new GaugeWindow());
            }
        }
    }
}
