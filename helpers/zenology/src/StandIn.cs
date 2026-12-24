// The practice window: a window of our own with a list of made-up presets, a WRITE button, a manager with user banks
// and slots. It is drawn by hand, as such software draws itself, and it has the habits that make the work hard: the
// lists go back to their top, a click on a selected slot starts a rename, a preset needs a moment to load.
// The tests run the helper against it without a window on the screen (FakeDesk); practice.cmd shows it as a window,
// so that the helper can be tried with the real pointer before it is used on the software itself.
// Nothing here comes from any maker's software: names, layout and pictures are our own.
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Drawing.Text;
using System.Windows.Forms;

namespace ZenHelper
{
    public sealed class StandInOptions
    {
        public int Presets = 40;             // in pack A
        public int Slots = 256;              // in a user bank
        public bool ResetTop = true;         // the lists go back to their top after a click
        public bool ManagerCloses = true;    // after a write
        public int Confirm = 0;              // a question before the write: 0 never, 1 always, 2 for a used slot
        public int NotchPx = 57;             // lines for one notch of the wheel
        public bool Smooth = false;          // the lists glide
        public int LoadMs = 150;             // a preset needs this long before it can be written
        public int Preselect = 0;            // the Manager opens with: 0 no slot, 1 the first slot, 2 the first free slot selected
        public bool FollowUser = false;      // after a write the browser shows the user bank
        public float Scale = 1f;             // the system draws the window enlarged
        public List<int> Refuse = new List<int>();   // presets that cannot be written
        public List<int> Used = new List<int>();     // slots of user bank 1 that hold a tone at the start
    }

    public sealed class StandIn
    {
        public const int W = 1000, H = 640, RowH = 19;
        public static readonly Rectangle TabBrowse = new Rectangle(200, 8, 80, 22), TabBasic = new Rectangle(290, 8, 80, 22);
        public static readonly Rectangle BtnWrite = new Rectangle(720, 40, 80, 22);
        public static readonly Rectangle BrowseList = new Rectangle(210, 118, 758, 514);
        public static readonly Rectangle SlotList = new Rectangle(310, 150, 658, 450);
        public static readonly Rectangle BtnStore = new Rectangle(310, 96, 672, 24);
        public static readonly Rectangle BtnNew = new Rectangle(10, 606, 60, 22);
        public static readonly Rectangle DlgOk = new Rectangle(420, 330, 70, 26), DlgCancel = new Rectangle(510, 330, 70, 26);
        static readonly Rectangle Dlg = new Rectangle(320, 240, 360, 140);

        public readonly StandInOptions O;
        public int Screen;                   // 0 list of presets, 1 basic page, 2 manager
        int prevScreen;
        public readonly List<string[]> Packs = new List<string[]>();
        public readonly List<string[]> Users = new List<string[]>();
        int toneBank, toneIdx;               // the loaded tone; banks: packs, then user banks
        int pendBank = -1, pendIdx;
        long pendAt;
        int selBank, selIdx;                 // what the list shows as selected
        public int BrowseBank;
        double bScroll, bFrom, bTo, mScroll, mFrom, mTo;
        long bAnim = -1, mAnim = -1;
        public int MgrBank, MgrSel = -1;
        public bool Rename;
        public int Dialog;                   // 0 none, 1 question before a write, 2 "cannot write"
        int hx = -1, hy = -1;
        long now;
        public int Version;

        // what happened, for the tests
        public readonly List<string> Writes = new List<string>();
        public int Renames, Stray, KnobEdits, TooEarly, NoSlot, Reselect;

        static readonly string[] WordA = { "Soft", "Wide", "Dark", "Slow", "Thin", "Warm", "Deep", "Glass", "Paper", "North", "Quiet", "Sharp", "Round" };
        static readonly string[] WordB = { "Pad", "Lead", "Bass", "Keys", "Bell", "Pluck", "Brass", "Organ", "Choir", "Drone", "Strings" };
        static readonly string[] Cat = { "Pad", "Lead", "Bass", "Keys", "Bell" };
        const string FreeName = "INIT SOUND";

        public StandIn(StandInOptions o)
        {
            O = o;
            Packs.Add(Names(o.Presets, 3));
            Packs.Add(Names(25, 11));
            string[] u = new string[o.Slots];
            foreach (int s in o.Used) if (s >= 1 && s <= o.Slots) u[s - 1] = "Kept " + s;
            Users.Add(u);
            Users.Add(new string[o.Slots]);
        }

        static string[] Names(int n, int seed)
        {
            string[] a = new string[n];
            uint x = (uint)(seed * 2654435761u + 12345u);
            for (int i = 0; i < n; i++)
            {
                x = x * 1664525u + 1013904223u;
                uint k = x >> 8;
                a[i] = WordA[k % WordA.Length] + " " + WordB[(k / 97) % WordB.Length] + ((k / 7919) % 4 == 0 ? " " + (1 + (k / 31) % 9) : "");
            }
            return a;
        }

        string[] BankOf(int b) { return b < Packs.Count ? Packs[b] : Users[b - Packs.Count]; }
        string BankName(int b) { return b < Packs.Count ? "Pack " + (char)('A' + b) : "User " + (b - Packs.Count + 1); }
        string ToneName(int b, int i) { string s = BankOf(b)[i]; return s ?? FreeName; }
        public string ToneKey { get { return (toneBank < Packs.Count ? "" + (char)('A' + toneBank) : "U" + (toneBank - Packs.Count + 1)) + ":" + (toneIdx + 1); } }

        double MaxScroll(int rows, Rectangle vp) { return Math.Max(0, rows * RowH - vp.Height); }

        public bool Busy { get { return pendBank >= 0 || bAnim >= 0 || mAnim >= 0; } }

        public void Tick(long t)
        {
            now = t;
            if (pendBank >= 0 && t >= pendAt) { toneBank = pendBank; toneIdx = pendIdx; pendBank = -1; Version++; }
            if (bAnim >= 0) { double k = Math.Min(1.0, (t - bAnim) / 150.0); double v = Math.Round(bFrom + (bTo - bFrom) * k); if (v != bScroll) { bScroll = v; Version++; } if (k >= 1) bAnim = -1; }
            if (mAnim >= 0) { double k = Math.Min(1.0, (t - mAnim) / 150.0); double v = Math.Round(mFrom + (mTo - mFrom) * k); if (v != mScroll) { mScroll = v; Version++; } if (k >= 1) mAnim = -1; }
        }

        public void Hover(int x, int y)
        {
            if (x == hx && y == hy) return;
            hx = x; hy = y; Version++;
        }

        void SetB(double v) { bScroll = bTo = v; bAnim = -1; }
        void SetM(double v) { mScroll = mTo = v; mAnim = -1; }

        public void Wheel(int x, int y, int notches)
        {
            if (Dialog != 0) return;
            Point p = new Point(x, y);
            if (Screen == 0 && BrowseList.Contains(p))
            {
                double to = Math.Max(0, Math.Min(MaxScroll(BankOf(BrowseBank).Length, BrowseList), bTo + notches * O.NotchPx));
                if (O.Smooth) { bFrom = bScroll; bTo = to; bAnim = now; } else SetB(to);
                Version++;
            }
            else if (Screen == 2 && SlotList.Contains(p))
            {
                double to = Math.Max(0, Math.Min(MaxScroll(Users[MgrBank].Length, SlotList), mTo + notches * O.NotchPx));
                if (O.Smooth) { mFrom = mScroll; mTo = to; mAnim = now; } else SetM(to);
                Version++;
            }
            else if (Screen == 1 && y > 240 && y < 360) { KnobEdits++; Version++; }
        }

        void OpenManager()
        {
            if (pendBank >= 0) TooEarly++;
            if (Screen != 2) prevScreen = Screen;
            Screen = 2;
            if (O.ResetTop) SetM(0);
            if (O.Preselect == 1) MgrSel = 0;
            else if (O.Preselect == 2)
            {
                MgrSel = -1;
                for (int i = 0; i < Users[MgrBank].Length; i++) if (Users[MgrBank][i] == null) { MgrSel = i; break; }
            }
            else MgrSel = -1;
        }

        void DoWrite()
        {
            string[] u = Users[MgrBank];
            u[MgrSel] = ToneName(toneBank, toneIdx);
            Writes.Add(ToneKey + ">U" + (MgrBank + 1) + ":" + (MgrSel + 1));
            toneBank = Packs.Count + MgrBank; toneIdx = MgrSel; selBank = toneBank; selIdx = toneIdx;
            if (O.ManagerCloses)
            {
                Screen = prevScreen;
                if (O.FollowUser) BrowseBank = toneBank;
                if (O.ResetTop) SetB(0);
            }
            else if (O.ResetTop) SetM(0);
        }

        public void Click(int x, int y)
        {
            Point p = new Point(x, y);
            Version++;
            if (Dialog != 0)
            {
                if (DlgOk.Contains(p)) { int d = Dialog; Dialog = 0; if (d == 1) DoWrite(); }
                else if (Dialog == 1 && DlgCancel.Contains(p)) Dialog = 0;
                else Stray++;
                return;
            }
            if (Rename) Rename = false;
            if (TabBrowse.Contains(p)) { Screen = 0; if (O.ResetTop) SetB(0); return; }
            if (TabBasic.Contains(p)) { Screen = 1; return; }
            if (BtnWrite.Contains(p)) { OpenManager(); return; }
            if (Screen == 0)
            {
                if (x >= 10 && x < 200 && y >= 118)
                {
                    int i = (y - 118) / 22;
                    if (i < Packs.Count + Users.Count) { if (i == BrowseBank) Reselect++; BrowseBank = i; SetB(0); return; }
                }
                if (BrowseList.Contains(p))
                {
                    int i = (int)Math.Floor((y - BrowseList.Top + bScroll) / RowH);
                    if (i >= 0 && i < BankOf(BrowseBank).Length)
                    {
                        pendBank = BrowseBank; pendIdx = i; pendAt = now + O.LoadMs; selBank = BrowseBank; selIdx = i;
                        if (O.ResetTop) SetB(0);
                        return;
                    }
                }
            }
            else if (Screen == 2)
            {
                if (x >= 10 && x < 300 && y >= 118 && y < 600)
                {
                    int i = (y - 118) / 22;
                    if (i < Users.Count)
                    {
                        if (i == MgrBank) { Rename = true; Renames++; } else { MgrBank = i; MgrSel = -1; SetM(0); }
                        return;
                    }
                }
                if (SlotList.Contains(p))
                {
                    int i = (int)Math.Floor((y - SlotList.Top + mScroll) / RowH);
                    if (i >= 0 && i < Users[MgrBank].Length)
                    {
                        if (i == MgrSel) { Rename = true; Renames++; }
                        else { MgrSel = i; if (O.ResetTop) SetM(0); }
                        return;
                    }
                }
                if (BtnStore.Contains(p))
                {
                    if (MgrSel < 0) { NoSlot++; return; }
                    if (toneBank < Packs.Count && O.Refuse.Contains(toneIdx + 1)) { Dialog = 2; return; }
                    if (O.Confirm == 1 || (O.Confirm == 2 && Users[MgrBank][MgrSel] != null)) { Dialog = 1; return; }
                    DoWrite();
                    return;
                }
                if (BtnNew.Contains(p)) { Users.Add(new string[O.Slots]); MgrBank = Users.Count - 1; MgrSel = -1; SetM(0); return; }
            }
            Stray++;
        }

        // ---- drawing ----
        static readonly Color Back = Color.FromArgb(24, 24, 26), Text = Color.FromArgb(150, 150, 150), Sel = Color.FromArgb(0, 200, 210);
        static readonly Color Head = Color.FromArgb(48, 48, 50), Btn = Color.FromArgb(52, 54, 58), BtnHot = Color.FromArgb(78, 82, 90);
        static Font fText, fBig, fSmall;

        static void Fonts()
        {
            if (fText != null) return;
            fText = new Font("Segoe UI", 12f, FontStyle.Regular, GraphicsUnit.Pixel);
            fSmall = new Font("Segoe UI", 11f, FontStyle.Bold, GraphicsUnit.Pixel);
            fBig = new Font("Segoe UI", 20f, FontStyle.Regular, GraphicsUnit.Pixel);
        }

        bool Hot(Rectangle r) { return Dialog == 0 && r.Contains(hx, hy); }

        void Button(Graphics g, Rectangle r, string s, bool hot)
        {
            using (SolidBrush b = new SolidBrush(hot ? BtnHot : Btn)) g.FillRectangle(b, r);
            using (SolidBrush b = new SolidBrush(Sel))
            {
                SizeF z = g.MeasureString(s, fSmall);
                g.DrawString(s, fSmall, b, r.X + (r.Width - z.Width) / 2, r.Y + (r.Height - z.Height) / 2);
            }
        }

        void Label(Graphics g, string s, int x, int y, Color c, Font f)
        {
            using (SolidBrush b = new SolidBrush(c)) g.DrawString(s, f, b, x, y);
        }

        void RowsOf(Graphics g, Rectangle vp, string[] names, double scroll, bool withBank, string bank, int selected)
        {
            Region old = g.Clip;
            g.SetClip(vp);
            int sc = (int)scroll;
            int first = Math.Max(0, sc / RowH), lastRow = Math.Min(names.Length - 1, (sc + vp.Height) / RowH);
            for (int i = first; i <= lastRow; i++)
            {
                int y = vp.Top + i * RowH - sc;
                bool hot = Dialog == 0 && hx >= vp.Left && hx < vp.Right && hy >= y && hy < y + RowH && vp.Contains(hx, hy);
                if (hot) using (SolidBrush b = new SolidBrush(Color.FromArgb(62, 62, 72))) g.FillRectangle(b, vp.Left, y, vp.Width, RowH);
                Color c = i == selected ? Sel : Text;
                string name = names[i] ?? FreeName;
                int x = vp.Left + 4;
                if (withBank) { Label(g, bank, x, y + 2, c, fText); x += 190; }
                Label(g, (withBank ? (i + 1).ToString("0000") : (i + 1).ToString("000")) + ": " + name, x, y + 2, c, fText);
                Label(g, "Sound", x + 250, y + 2, c, fText);
                Label(g, names[i] == null ? "No Assign" : Cat[(name.Length + name[0]) % Cat.Length], x + 360, y + 2, c, fText);
                using (Pen pen = new Pen(c)) for (int k = 0; k < 3; k++) g.DrawRectangle(pen, vp.Right - 56 + k * 14, y + 6, 7, 7);
            }
            if (Rename && selected >= 0)
            {
                int y = vp.Top + selected * RowH - sc;
                using (SolidBrush b = new SolidBrush(Color.FromArgb(230, 230, 230))) g.FillRectangle(b, vp.Left + 2, y, 240, RowH - 1);
            }
            g.Clip = old;
            // scroll bar
            Rectangle track = new Rectangle(vp.Right + 2, vp.Top, 12, vp.Height);
            using (SolidBrush b = new SolidBrush(Color.FromArgb(40, 40, 44))) g.FillRectangle(b, track);
            double total = Math.Max(1, names.Length * RowH);
            int th = Math.Max(16, (int)(vp.Height * Math.Min(1.0, vp.Height / total)));
            int ty = vp.Top + (int)((vp.Height - th) * (MaxScroll(names.Length, vp) > 0 ? scroll / MaxScroll(names.Length, vp) : 0));
            using (SolidBrush b = new SolidBrush(Color.FromArgb(90, 90, 96))) g.FillRectangle(b, track.X + 2, ty, 8, th);
        }

        public void Paint(Graphics g)
        {
            Fonts();
            g.TextRenderingHint = TextRenderingHint.AntiAlias;
            g.SmoothingMode = SmoothingMode.None;
            g.Clear(Back);
            Label(g, "PRACTICE", 14, 10, Text, fBig);
            Button(g, TabBrowse, "BROWSE", Hot(TabBrowse) || Screen == 0);
            Button(g, TabBasic, "BASIC", Hot(TabBasic) || Screen == 1);
            using (SolidBrush b = new SolidBrush(Color.FromArgb(16, 16, 18))) g.FillRectangle(b, 120, 36, 580, 52);
            Label(g, BankName(toneBank) + ":", 130, 38, Sel, fText);
            Label(g, (toneIdx + 1).ToString("000") + ":  " + ToneName(toneBank, toneIdx), 130, 56, Sel, fBig);
            Button(g, BtnWrite, "WRITE", Hot(BtnWrite));
            if (Screen == 0)
            {
                Label(g, "BANK", 14, 98, Text, fSmall);
                for (int i = 0; i < Packs.Count + Users.Count; i++) Label(g, BankName(i), 14, 120 + i * 22, i == BrowseBank ? Sel : Text, fText);
                using (SolidBrush b = new SolidBrush(Head)) g.FillRectangle(b, BrowseList.Left, 96, BrowseList.Width, 20);
                Label(g, "BANK", BrowseList.Left + 4, 99, Text, fSmall);
                Label(g, "NAME", BrowseList.Left + 194, 99, Text, fSmall);
                RowsOf(g, BrowseList, BankOf(BrowseBank), bScroll, true, BankName(BrowseBank), selBank == BrowseBank ? selIdx : -1);
            }
            else if (Screen == 1)
            {
                for (int i = 0; i < 5; i++)
                    using (Pen pen = new Pen(Sel, 2)) g.DrawEllipse(pen, 170 + i * 120, 270, 60, 60);
                Label(g, "CUTOFF 64   RESO " + (KnobEdits % 100) + "   ATTACK 0   RELEASE 20   VIBRATO 0", 170, 350, Text, fText);
            }
            else
            {
                Label(g, "BANK", 14, 98, Text, fSmall);
                for (int i = 0; i < Users.Count; i++) Label(g, BankName(Packs.Count + i), 14, 120 + i * 22, i == MgrBank ? Sel : Text, fText);
                Button(g, BtnNew, "NEW", Hot(BtnNew));
                Button(g, BtnStore, "Write \"" + ToneName(toneBank, toneIdx) + "\"", Hot(BtnStore));
                using (SolidBrush b = new SolidBrush(Head)) g.FillRectangle(b, SlotList.Left, 128, SlotList.Width, 20);
                Label(g, "NAME", SlotList.Left + 4, 131, Text, fSmall);
                RowsOf(g, SlotList, Users[MgrBank], mScroll, false, "", MgrSel);
            }
            if (Dialog != 0)
            {
                using (SolidBrush b = new SolidBrush(Color.FromArgb(50, 50, 56))) g.FillRectangle(b, Dlg);
                using (Pen pen = new Pen(Color.FromArgb(120, 120, 130))) g.DrawRectangle(pen, Dlg);
                Label(g, Dialog == 1 ? "Write the tone to this slot?" : "This tone cannot be written.", Dlg.Left + 20, Dlg.Top + 24, Color.FromArgb(220, 220, 220), fText);
                Button(g, DlgOk, "OK", DlgOk.Contains(hx, hy));
                if (Dialog == 1) Button(g, DlgCancel, "CANCEL", DlgCancel.Contains(hx, hy));
            }
        }

        /// <summary>The window as a picture, enlarged as the system would do it when Scale is not 1.</summary>
        public Pix Render()
        {
            using (Bitmap bmp = new Bitmap(W, H, PixelFormat.Format32bppRgb))
            {
                using (Graphics g = Graphics.FromImage(bmp)) Paint(g);
                if (O.Scale == 1f) { Pix p = new Pix(W, H); Win.FromBitmap(bmp, p); return p; }
                int w = (int)(W * O.Scale), h = (int)(H * O.Scale);
                using (Bitmap big = new Bitmap(w, h, PixelFormat.Format32bppRgb))
                {
                    using (Graphics g = Graphics.FromImage(big))
                    {
                        g.InterpolationMode = InterpolationMode.Bilinear;
                        g.PixelOffsetMode = PixelOffsetMode.Half;
                        g.DrawImage(bmp, new Rectangle(0, 0, w, h), 0, 0, W, H, GraphicsUnit.Pixel);
                    }
                    Pix p = new Pix(w, h);
                    Win.FromBitmap(big, p);
                    return p;
                }
            }
        }
    }

    /// <summary>The practice window without a screen: the tests' pointer, wheel, clock and pictures.</summary>
    public sealed class FakeDesk : IDesk
    {
        public readonly StandIn S;
        long now;
        Pix frame;
        int ver = -1;
        readonly float sc;
        public int Clicks, Wheels, Renders;
        public int StopAtClick = -1;         // a stop by the user, for the tests
        public Action<FakeDesk> OnResume;

        public FakeDesk(StandIn s) { S = s; sc = s.O.Scale; }

        public int Width { get { return (int)(StandIn.W * sc); } }
        public int Height { get { return (int)(StandIn.H * sc); } }
        public long Now() { return now; }

        public void Check()
        {
            if (StopAtClick >= 0 && Clicks >= StopAtClick) { StopAtClick = -1; throw new StopException("Stopped: test."); }
        }

        public void Sleep(int ms) { Check(); now += ms; S.Tick(now); }

        public Pix Grab(int x, int y, int w, int h)
        {
            S.Tick(now);
            if (frame == null || ver != S.Version) { frame = S.Render(); ver = S.Version; Renders++; }
            if (x < 0 || y < 0 || x + w > frame.W || y + h > frame.H) throw new HelperException("A place is outside the window.");
            return frame.Crop(x, y, w, h);
        }

        int Lx(int x) { return (int)(x / sc); }

        public void Move(int x, int y) { S.Tick(now); S.Hover(Lx(x), Lx(y)); }

        public void Click(int x, int y)
        {
            Move(x, y);
            Sleep(40);
            Clicks++;
            S.Click(Lx(x), Lx(y));
            Sleep(40);
        }

        public void Wheel(int x, int y, int notches)
        {
            Move(x, y);
            for (int i = 0; i < Math.Abs(notches); i++)
            {
                Wheels++;
                S.Wheel(Lx(x), Lx(y), notches > 0 ? 1 : -1);
                Sleep(8);
            }
        }

        /// <summary>A click by the user, not by the helper.</summary>
        public void UserClick(int x, int y) { S.Tick(now); S.Hover(Lx(x), Lx(y)); S.Click(Lx(x), Lx(y)); }

        public bool DialogClick(ClickCal k, int wait) { return false; }

        public void Resume() { if (OnResume != null) OnResume(this); }

        public void Stop() { StopAtClick = 0; }
    }

    /// <summary>The practice window on the screen.</summary>
    public sealed class PracticeForm : Form
    {
        readonly StandIn s;
        readonly Timer timer = new Timer();
        readonly System.Diagnostics.Stopwatch clock = System.Diagnostics.Stopwatch.StartNew();
        int shown = -1;

        public PracticeForm(StandInOptions o)
        {
            o.Scale = 1f;
            s = new StandIn(o);
            Text = "Practice window";
            FormBorderStyle = FormBorderStyle.FixedSingle;
            MaximizeBox = false;
            AutoScaleMode = AutoScaleMode.None;
            ClientSize = new Size(StandIn.W, StandIn.H);
            StartPosition = FormStartPosition.CenterScreen;
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer, true);
            timer.Interval = 15;
            timer.Tick += delegate { s.Tick(clock.ElapsedMilliseconds); if (s.Version != shown) Invalidate(); };
            timer.Start();
        }

        protected override void OnPaint(PaintEventArgs e) { shown = s.Version; s.Paint(e.Graphics); }
        protected override void OnMouseMove(MouseEventArgs e) { s.Hover(e.X, e.Y); }
        protected override void OnMouseLeave(EventArgs e) { s.Hover(-1, -1); }
        protected override void OnMouseDown(MouseEventArgs e) { if (e.Button == MouseButtons.Left) { s.Tick(clock.ElapsedMilliseconds); s.Click(e.X, e.Y); } }
        protected override void OnMouseWheel(MouseEventArgs e) { s.Tick(clock.ElapsedMilliseconds); int n = Math.Max(1, Math.Abs(e.Delta) / 120); for (int i = 0; i < n; i++) s.Wheel(e.X, e.Y, e.Delta < 0 ? 1 : -1); }
    }
}
