// Tests of the helper against the practice window, without a window on the screen and without the real pointer.
// Run: tests/zenology-helper.test.js (node --test), or helpers/zenology/test/run.ps1.
using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Text;

namespace ZenHelper
{
    public sealed class TestHost : IHost
    {
        public readonly List<string> Lines = new List<string>();
        public readonly List<string> Asked = new List<string>();
        public Func<string, int> Answer;
        public int Saves;
        public void Status(string text) { }
        public void Log(string line) { Lines.Add(line); }
        public void Save(Job job) { Saves++; }
        public int Ask(string text, string[] answers) { Asked.Add(text); return Answer == null ? answers.Length - 1 : Answer(text); }
    }

    /// <summary>The system as the helper's window sees it, without a screen: a host window with the practice window inside it.</summary>
    public sealed class FakeWorld : IWorld
    {
        public static readonly IntPtr RootWin = new IntPtr(7001), ChildWin = new IntPtr(7002);
        public readonly FakeDesk D;
        public Rectangle RootRect, ChildRect;
        public Point Pos = new Point(-9000, -9000);
        public bool Down;
        public int Sounds;
        public IntPtr DeskAnchor = IntPtr.Zero;
        public string ChildClass = "PracticeChild_1a2b3c";

        public FakeWorld(FakeDesk d)
        {
            D = d;
            RootRect = new Rectangle(-6000, -5000, d.Width + 16, d.Height + 60);
            ChildRect = new Rectangle(-6000 + 8, -5000 + 52, d.Width, d.Height);
        }

        public long Now() { return D.Now(); }
        public uint MyPid { get { return 1; } }
        public Point Cursor() { return Pos; }
        public bool LeftDown() { return Down; }
        public IntPtr At(Point p) { return ChildRect.Contains(p) ? ChildWin : RootRect.Contains(p) ? RootWin : IntPtr.Zero; }
        public IntPtr Root(IntPtr x) { return x == ChildWin ? RootWin : x; }
        public IntPtr Parent(IntPtr x) { return x == ChildWin ? RootWin : IntPtr.Zero; }
        public Rectangle Client(IntPtr x) { return x == ChildWin ? ChildRect : x == RootWin ? RootRect : Rectangle.Empty; }
        public string ClassOf(IntPtr x) { return x == ChildWin ? ChildClass : x == RootWin ? "PracticeRoot" : ""; }
        public string Title(IntPtr x) { return "Practice host"; }
        public uint Pid(IntPtr x) { return x == IntPtr.Zero ? 0u : 2u; }
        public bool Alive(IntPtr x) { return x == ChildWin || x == RootWin; }
        public Pix Grab(int x, int y, int w, int h) { return D.Grab(x - ChildRect.X, y - ChildRect.Y, w, h); }
        public IDesk Desk(IntPtr anchor, Timing timing) { DeskAnchor = anchor; return D; }
        public void Sound(int kind) { Sounds++; }

        /// <summary>The user's hand: the pointer goes to a place of the practice window.</summary>
        public void MoveTo(int x, int y) { Pos = new Point(ChildRect.X + x, ChildRect.Y + y); D.Move(x, y); }
    }

    public static class Tests
    {
        static StringBuilder outp;
        static int failed, passed;
        static string only;
        // quick: the short run. rest: what the short run leaves out, without the long tests. long: the long tests. all: everything.
        static string set;

        static void Ok(bool cond, string what)
        {
            if (!cond) throw new Exception(what);
        }

        static void Eq(object a, object b, string what)
        {
            if (!object.Equals(a, b)) throw new Exception(what + ": " + a + " is not " + b);
        }

        static void Test(string name, Action body) { Group("quick", name, body); }

        static void Slow(string name, Action body) { Group("long", name, body); }

        static void Group(string group, string name, Action body)
        {
            if (set != "all" && set != group) return;
            if (!string.IsNullOrEmpty(only) && !name.Contains(only)) return;
            System.Diagnostics.Stopwatch w = System.Diagnostics.Stopwatch.StartNew();
            try { body(); passed++; outp.AppendLine("ok - " + name + " (" + w.ElapsedMilliseconds + " ms)"); }
            catch (Exception e) { failed++; outp.AppendLine("not ok - " + name + " :: " + e.GetType().Name + ": " + e.Message); }
        }

        // ---- the calibration, as the window's wizard does it: the user writes the first preset by hand ----
        public static Cal Calibrate(FakeDesk d, int slot) { return Calibrate(d, slot, true); }

        public static Cal Calibrate(FakeDesk d, int slot, bool bringBack)
        {
            StandIn s = d.S;
            float k = s.O.Scale;
            Func<int, int> P = delegate(int v) { return (int)Math.Round(v * k); };
            Cal c = new Cal();
            c.WinW = d.Width; c.WinH = d.Height; c.WinClass = "test";
            string why;
            List<Row> rows;

            // the name of the preset, the two corners of the list, a click on the first preset
            Calib.NameBox(c, P(150), P(68), d.Width, d.Height);
            Rectangle2 a = Corners(P(StandIn.BrowseList.Left + 2), P(StandIn.BrowseList.Top + 1), P(StandIn.BrowseList.Right - 4), P(StandIn.BrowseList.Bottom - 3));
            c.Presets = Calib.BuildList("The list of presets", d.Grab(a.X, a.Y, a.W, a.H), a.X, a.Y, out rows, out why);
            Ok(c.Presets != null, "list of presets: " + why);
            int cx = P(StandIn.BrowseList.Left + 250), cy = P(StandIn.BrowseList.Top + 9);
            c.Presets.ClickX = cx - c.Presets.X;
            Eq(RowAt(rows, cy - c.Presets.Y), 0, "the click on the first preset is in row");
            d.Click(cx, cy);
            d.Sleep(600 + s.O.LoadMs);

            // WRITE, as it looks under the pointer
            c.Write = Hovered(d, P(StandIn.BtnWrite.Left + 40), P(StandIn.BtnWrite.Top + 11), true);
            d.Click(c.Write.X, c.Write.Y);
            d.Sleep(300);

            // the two corners of the slot list (parked pointer), a click on the first slot
            d.Move(P(60), P(400));
            Rectangle2 b = Corners(P(StandIn.SlotList.Left + 2), P(StandIn.SlotList.Top + 1), P(StandIn.SlotList.Right - 4), P(StandIn.SlotList.Bottom - 3));
            c.Slots = Calib.BuildList("The slot list", d.Grab(b.X, b.Y, b.W, b.H), b.X, b.Y, out rows, out why);
            Ok(c.Slots != null, "slot list: " + why);
            Rows.LearnFree(c.Slots, rows);
            int sx = P(StandIn.SlotList.Left + 120), sy = P(StandIn.SlotList.Top + (slot - 1) * StandIn.RowH + 9);
            c.Slots.ClickX = sx - c.Slots.X;
            Eq(RowAt(rows, sy - c.Slots.Y), slot - 1, "the click on the slot is in row");
            if (s.MgrSel != slot - 1) d.Click(sx, sy);
            d.Sleep(200);

            // the Write button of the Manager, then whatever the window needs to show the list of presets again
            c.Store = Hovered(d, P(StandIn.BtnStore.Left + 300), P(StandIn.BtnStore.Top + 12), false);
            d.Click(c.Store.X, c.Store.Y);
            d.Sleep(300);
            if (s.Dialog == 1)
            {
                ClickCal ok = Hovered(d, P(StandIn.DlgOk.Left + 30), P(StandIn.DlgOk.Top + 13), true);
                d.Click(ok.X, ok.Y);
                d.Sleep(300);
                c.After.Add(ok);
            }
            if (s.Screen != 0)
            {
                ClickCal back = Hovered(d, P(StandIn.TabBrowse.Left + 40), P(StandIn.TabBrowse.Top + 11), true);
                d.Click(back.X, back.Y);
                d.Sleep(300);
                c.After.Add(back);
            }
            if (bringBack && s.Screen == 0 && s.BrowseBank != 0)
            {
                ClickCal pack = Hovered(d, P(40), P(118 + 11), true);
                d.Click(pack.X, pack.Y);
                d.Sleep(300);
                c.After.Add(pack);
            }
            d.Move(P(60), P(400));
            // the file and back, as the window keeps it
            return Cal.FromJson(c.ToJson());
        }

        struct Rectangle2 { public int X, Y, W, H; }

        static Rectangle2 Corners(int x1, int y1, int x2, int y2)
        {
            Rectangle2 r;
            r.X = x1; r.Y = Math.Max(0, y1 - 5); r.W = x2 - x1; r.H = y2 - r.Y;
            return r;
        }

        static int RowAt(List<Row> rows, int y)
        {
            foreach (Row r in rows) if (y >= r.Top - 3 && y < r.Bottom + 3) return r.Index;
            return -1;
        }

        static ClickCal Hovered(FakeDesk d, int x, int y, bool look)
        {
            ClickCal k = new ClickCal();
            k.X = x; k.Y = y;
            d.Move(x, y);
            d.Sleep(120);
            if (look)
            {
                k.M = Calib.MarkAt(x, y, d.Width, d.Height);
                k.M.D = d.Grab(k.M.X, k.M.Y, k.M.Wd, k.M.Ht).D;
            }
            return k;
        }

        sealed class Rig
        {
            public StandIn S; public FakeDesk D; public Cal C; public Job J = new Job(); public TestHost H = new TestHost();
            public Runner R;
            public string End, Error;
        }

        static Rig Make(StandInOptions o, int slot) { return Make(o, slot, true); }

        static Rig Make(StandInOptions o, int slot, bool bringBack)
        {
            Rig g = new Rig();
            g.S = new StandIn(o);
            g.D = new FakeDesk(g.S);
            g.C = Calibrate(g.D, slot, bringBack);
            g.J.Preset = 2; g.J.Slot = slot + 1; g.J.Check = 0; g.J.Last = 0; g.J.BankSize = 2048;
            return g;
        }

        static void Go(Rig g)
        {
            g.End = null; g.Error = null;
            g.R = new Runner(g.D, g.C, g.J, g.H);
            try { g.End = g.R.Run(); }
            catch (StopException e) { g.Error = "stop: " + e.Message; }
            catch (HelperException e) { g.Error = "helper: " + e.Message; }
        }

        // What the user bank must hold: preset p in slot p + shift, for the presets from..to.
        static void Holds(Rig g, int bank, int from, int to, int shift)
        {
            for (int p = from; p <= to; p++)
                Eq(g.S.Users[bank][p + shift - 1], g.S.Packs[0][p - 1], "slot " + (p + shift) + " of user bank " + (bank + 1));
        }

        static void Clean(Rig g)
        {
            Eq(g.S.Renames, 0, "renames");
            Eq(g.S.Stray, 0, "clicks on nothing");
            Eq(g.S.KnobEdits, 0, "wheel on a control");
            Eq(g.S.TooEarly, 0, "WRITE before the preset was loaded");
            Eq(g.S.NoSlot, 0, "Write without a slot");
            Eq(g.S.Reselect, 0, "clicks on a bank that is selected already");
        }

        // ---- the helper's own window, driven as the user drives it ----
        sealed class UiRig
        {
            public StandIn S; public FakeDesk D; public FakeWorld W; public MainForm F; public string Dir;
        }

        static UiRig UiMake(StandInOptions o)
        {
            UiRig u = new UiRig();
            u.S = new StandIn(o); u.D = new FakeDesk(u.S); u.W = new FakeWorld(u.D);
            u.Dir = Path.Combine(Path.GetTempPath(), "zenhelper-test-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(u.Dir);
            u.F = new MainForm(u.Dir, u.W);
            return u;
        }

        static int shown;    // windows of the helper that a test made: there must be none

        static void UiDrop(UiRig u)
        {
            if (u.F.IsHandleCreated) shown++;
            try { u.F.StopRun(); u.F.WaitRun(20000); u.F.Dispose(); } catch (Exception) { }
            try { Directory.Delete(u.Dir, true); } catch (Exception) { }
        }

        static void Ticks(UiRig u, int ms)
        {
            for (int t = 0; t < ms; t += 50) { u.F.Tick(); u.D.Sleep(50); }
            u.F.Tick();
        }

        static void PointAt(UiRig u, int x, int y) { u.W.MoveTo(x, y); Ticks(u, 1700); }

        static void ClickAt(UiRig u, int x, int y)
        {
            u.W.MoveTo(x, y);
            Ticks(u, 300);
            u.W.Down = true; u.F.Tick();
            u.D.UserClick(x, y);
            u.D.Sleep(60);
            u.W.Down = false;
            Ticks(u, 250);
        }

        static void Step(UiRig u, string want) { Eq(u.F.StepName, want, "step (" + u.F.GuideText + ")"); }

        static void Press(UiRig u, string name) { Ok(u.F.Choose(name), "no button '" + name + "' (" + u.F.GuideText + ")"); }

        // The calibration as the user does it: point, click, answer. The first preset goes to its slot by hand.
        static void Wizard(UiRig u, int slot)
        {
            StandIn s = u.S; MainForm f = u.F;
            Rectangle bl = StandIn.BrowseList, sl = StandIn.SlotList;
            f.StartWizard(); Step(u, "prep");
            Press(u, "Next"); Step(u, "win");
            PointAt(u, 500, 20); Step(u, "name");
            PointAt(u, 150, 68); Step(u, "p1");
            PointAt(u, bl.Left + 2, bl.Top + 1); Step(u, "p2");
            PointAt(u, bl.Right - 4, bl.Bottom - 3); Step(u, "pOk");
            Ok(f.GuideText.StartsWith("The helper sees " + Math.Min(26, s.O.Presets) + " rows"), f.GuideText);
            Press(u, "Correct"); Step(u, "pclick");
            ClickAt(u, bl.Left + 250, bl.Top + 9); Step(u, "write");
            Ticks(u, 600 + s.O.LoadMs);
            ClickAt(u, StandIn.BtnWrite.Left + 40, StandIn.BtnWrite.Top + 11); Step(u, "s1");
            Eq(s.Screen, 2, "the Manager shows");
            PointAt(u, sl.Left + 2, sl.Top + 1); Step(u, "s2");
            PointAt(u, sl.Right - 4, sl.Bottom - 3); Step(u, "sOk");
            Ok(f.GuideText.Contains("Free slots: seen"), f.GuideText);
            Press(u, "Correct"); Step(u, "slot");
            if (s.MgrSel == slot - 1) Press(u, "Next");
            else ClickAt(u, sl.Left + 120, sl.Top + (slot - 1) * StandIn.RowH + 9);
            Step(u, "store");
            Ok(f.GuideText.StartsWith("Slot " + slot + " takes"), f.GuideText);
            ClickAt(u, StandIn.BtnStore.Left + 300, StandIn.BtnStore.Top + 12); Step(u, "after");
            if (s.Dialog == 1) ClickAt(u, StandIn.DlgOk.Left + 30, StandIn.DlgOk.Top + 13);
            if (s.Screen != 0) ClickAt(u, StandIn.TabBrowse.Left + 40, StandIn.TabBrowse.Top + 11);
            if (s.BrowseBank != 0)
            {
                Press(u, "Done"); Step(u, "after");
                Ok(f.GuideText.StartsWith("The list of presets does not show as before"), f.GuideText);
                ClickAt(u, 40, 118 + 11);
            }
            Eq(s.Writes.Count, 1, "written by hand");
            Eq(u.D.Clicks, 0, "clicks of the helper during the calibration");
            Press(u, "Done"); Step(u, "");
            Eq(f.StatusText, "Ready", "status (" + f.GuideText + ")");
            Eq(f.TheJob.Preset, 2, "next preset"); Eq(f.TheJob.Slot, slot + 1, "next slot");
        }

        static void UiHolds(UiRig u, int n)
        {
            for (int q = 1; q <= n; q++) Eq(u.S.Users[0][q - 1], u.S.Packs[0][q - 1], "slot " + q);
            Eq(u.S.Renames, 0, "renames"); Eq(u.S.Stray, 0, "clicks on nothing"); Eq(u.S.KnobEdits, 0, "wheel on a control");
            Eq(u.S.TooEarly, 0, "WRITE before the preset was loaded"); Eq(u.S.NoSlot, 0, "Write without a slot");
            Eq(u.S.Reselect, 0, "clicks on a bank that is selected already");
        }

        static void Whole(string name, StandInOptions o, bool slow)
        {
            Group(slow ? "rest" : "quick", name, delegate
            {
                Rig g = Make(o, 1);
                Go(g);
                Eq(g.Error, null, "error");
                Eq(g.End, "end", "ended");
                Holds(g, 0, 1, o.Presets, 0);
                Eq(g.S.Writes.Count, o.Presets, "writes");
                Eq(g.J.Preset, o.Presets + 1, "next preset");
                Clean(g);
            });
        }

        public static string Run(string part, string setName)
        {
            outp = new StringBuilder(); failed = 0; passed = 0; shown = 0; only = part; set = string.IsNullOrEmpty(setName) ? "all" : setName;
            Action<string, Action> T = Test;

            T("input record is the size Windows wants", delegate
            {
                Eq(Win.InputSize, IntPtr.Size == 8 ? 40 : 28, "bytes");
            });

            T("rows of a list are found, cut rows are left out", delegate
            {
                StandIn s = new StandIn(new StandInOptions());
                FakeDesk d = new FakeDesk(s);
                List<Row> rows = Rows.Find(d.Grab(StandIn.BrowseList.Left, StandIn.BrowseList.Top - 4, StandIn.BrowseList.Width - 4, StandIn.BrowseList.Height + 8));
                Eq(rows.Count, 27, "rows");
                Eq(Rows.Pitch(rows), 19.0, "pitch");
                Ok(Rows.IsMarked(rows[0], rows), "the selected row is seen");
                Ok(!Rows.IsMarked(rows[5], rows), "another row is not");
                Ok(rows[3].Hash != rows[4].Hash, "rows differ");
            });

            T("calibration file keeps every value", delegate
            {
                Rig g = Make(new StandInOptions(), 1);
                Cal c = Cal.FromJson(g.C.ToJson());
                Eq(c.ToJson(), g.C.ToJson(), "file");
                Ok(c.Complete, "complete");
                Ok(c.Slots.FreeProf != null, "free slots are known");
                Ok(c.Write.M != null && c.Write.M.D.Length == Mark.W * Mark.H, "the look of WRITE");
                Job j = new Job(); j.Preset = 17; j.Slot = 9; j.Last = 300; j.RedoSlot = 9; j.Written = 16;
                Eq(Job.FromJson(j.ToJson()).ToJson(), j.ToJson(), "job");
                c.Shift(-7, 11);
                Eq(c.Presets.X, g.C.Presets.X - 7, "shift x"); Eq(c.Write.M.Y, g.C.Write.M.Y + 11, "shift mark");
            });

            StandInOptions o;
            Whole("writes a pack of 40 to slots 1-40 and sees the end of the list", new StandInOptions(), false);
            o = new StandInOptions(); o.ManagerCloses = false;
            Whole("manager that stays open: goes back with the recorded click", o, true);
            o = new StandInOptions(); o.ResetTop = false;
            Whole("lists that keep their place", o, true);
            o = new StandInOptions(); o.Smooth = true;
            Whole("lists that glide", o, true);
            o = new StandInOptions(); o.Confirm = 1;
            Whole("a question before every write is answered as in the calibration", o, true);
            o = new StandInOptions(); o.Confirm = 1; o.ManagerCloses = false; o.Smooth = true;
            Whole("question, open manager and gliding lists together", o, false);
            o = new StandInOptions(); o.Preselect = 2;
            Whole("a slot that is selected already is not clicked (no rename)", o, false);
            o = new StandInOptions(); o.Preselect = 1;
            Whole("manager that opens with slot 1 selected", o, true);
            o = new StandInOptions(); o.NotchPx = 19;
            Whole("wheel of one row", o, true);
            o = new StandInOptions(); o.NotchPx = 100;
            Whole("wheel of 100 lines", o, true);
            o = new StandInOptions(); o.NotchPx = 7;
            Whole("wheel of 7 lines", o, false);
            o = new StandInOptions(); o.LoadMs = 1500;
            Whole("a preset that loads slowly is not written too early", o, false);
            o = new StandInOptions(); o.Presets = 5;
            Whole("a pack shorter than the window", o, false);

            Slow("a pack of 300: every preset in its slot", delegate
            {
                StandInOptions p = new StandInOptions(); p.Presets = 300; p.Slots = 512;
                Rig g = Make(p, 1);
                Go(g);
                Eq(g.Error, null, "error"); Eq(g.End, "end", "ended");
                Holds(g, 0, 1, 300, 0);
                Clean(g);
                outp.AppendLine("# 300 presets: " + g.D.Now() / 1000 + " s on the practice clock, " + g.R.Pictures + " looks at the lists, " + g.D.Wheels + " notches");
            });

            T("last preset given: stops there", delegate
            {
                Rig g = Make(new StandInOptions(), 1);
                g.J.Last = 12;
                Go(g);
                Eq(g.End, "done", "ended"); Eq(g.S.Writes.Count, 12, "writes"); Holds(g, 0, 1, 12, 0); Clean(g);
            });

            T("first run stops after 3 presets, then goes on", delegate
            {
                Rig g = Make(new StandInOptions(), 1);
                g.J.Check = 3;
                Go(g);
                Eq(g.End, "check", "ended"); Eq(g.S.Writes.Count, 4, "writes"); Eq(g.J.Preset, 5, "next preset"); Eq(g.J.Slot, 5, "next slot");
                g.J.Check = 0;
                Go(g);
                Eq(g.End, "end", "ended"); Holds(g, 0, 1, 40, 0); Clean(g);
            });

            T("start at a later slot of the bank", delegate
            {
                StandInOptions p = new StandInOptions(); p.Presets = 30;
                Rig g = Make(p, 1);
                g.J.Slot = 101;
                Go(g);
                Eq(g.End, "end", "ended"); Holds(g, 0, 2, 30, 99); Clean(g);
            });

            T("used slot: the helper asks, 'Use next slot' keeps the tone", delegate
            {
                StandInOptions p = new StandInOptions(); p.Used.Add(5); p.Used.Add(6);
                Rig g = Make(p, 1);
                g.H.Answer = delegate(string q) { return 2; };
                Go(g);
                Eq(g.Error, null, "error");
                Eq(g.H.Asked.Count, 2, "questions");
                Eq(g.S.Users[0][4], "Kept 5", "slot 5"); Eq(g.S.Users[0][5], "Kept 6", "slot 6");
                Holds(g, 0, 1, 4, 0); Holds(g, 0, 5, 40, 2); Clean(g);
            });

            T("used slot: 'Replace' writes to that slot only", delegate
            {
                StandInOptions p = new StandInOptions(); p.Used.Add(5); p.Used.Add(9);
                Rig g = Make(p, 1);
                int n = 0;
                g.H.Answer = delegate(string q) { return n++ == 0 ? 0 : 2; };
                Go(g);
                Eq(g.Error, null, "error");
                Eq(g.S.Users[0][4], g.S.Packs[0][4], "slot 5"); Eq(g.S.Users[0][8], "Kept 9", "slot 9");
                Holds(g, 0, 1, 8, 0); Holds(g, 0, 9, 40, 1); Clean(g);
            });

            T("used slot: 'Stop' writes nothing more", delegate
            {
                StandInOptions p = new StandInOptions(); p.Used.Add(5);
                Rig g = Make(p, 1);
                g.H.Answer = delegate(string q) { return 3; };
                Go(g);
                Ok(g.Error != null && g.Error.StartsWith("stop"), "stopped: " + g.Error);
                Eq(g.S.Users[0][4], "Kept 5", "slot 5"); Eq(g.S.Writes.Count, 4, "writes"); Eq(g.J.Preset, 5, "next preset");
            });

            T("with 'Replace used slots' the helper does not ask", delegate
            {
                StandInOptions p = new StandInOptions(); p.Used.Add(5);
                Rig g = Make(p, 1);
                g.J.Replace = true;
                Go(g);
                Eq(g.H.Asked.Count, 0, "questions"); Holds(g, 0, 1, 40, 0); Clean(g);
            });

            T("full user bank: stops, goes on in a new bank from slot 1", delegate
            {
                StandInOptions p = new StandInOptions(); p.Slots = 20;
                Rig g = Make(p, 1);
                Go(g);
                Eq(g.End, "full", "ended"); Eq(g.J.Preset, 21, "next preset"); Holds(g, 0, 1, 20, 0);
                // the user: NEW, back to the list of presets
                g.S.Click(StandIn.BtnNew.Left + 5, StandIn.BtnNew.Top + 5);
                g.S.Click(StandIn.TabBrowse.Left + 5, StandIn.TabBrowse.Top + 5);
                g.J.Slot = 1;
                Go(g);
                Eq(g.End, "end", "ended again"); Eq(g.J.Preset, 41, "next preset");
                for (int q = 21; q <= 40; q++) Eq(g.S.Users[2][q - 21], g.S.Packs[0][q - 1], "new bank, slot " + (q - 20));
                Clean(g);
            });

            T("bank size given: stops before the next slot", delegate
            {
                Rig g = Make(new StandInOptions(), 1);
                g.J.BankSize = 10;
                Go(g);
                Eq(g.End, "full", "ended"); Eq(g.S.Writes.Count, 10, "writes"); Clean(g);
            });

            T("a preset that the software refuses: asked, skipped, noted", delegate
            {
                StandInOptions p = new StandInOptions(); p.Refuse.Add(7); p.Refuse.Add(8);
                Rig g = Make(p, 1);
                g.H.Answer = delegate(string q)
                {
                    // the user closes the message and shows the list of presets again
                    g.S.Click(StandIn.DlgOk.Left + 5, StandIn.DlgOk.Top + 5);
                    g.S.Click(StandIn.TabBrowse.Left + 5, StandIn.TabBrowse.Top + 5);
                    return 1;
                };
                Go(g);
                Eq(g.Error, null, "error"); Eq(g.End, "end", "ended");
                Eq(g.H.Asked.Count, 2, "questions"); Eq(g.J.Skipped, 2, "skipped");
                Holds(g, 0, 1, 6, 0); Holds(g, 0, 9, 40, -2);
                Ok(g.H.Lines.Contains("preset 7: skipped") && g.H.Lines.Contains("preset 8: skipped"), "noted");
                Eq(g.S.Stray, 0, "clicks on nothing"); Eq(g.S.Renames, 0, "renames");
            });

            bool every = set != "quick";
            Group(every ? "rest" : "quick", "a stop at " + (every ? "any" : "every fifth") + " click, then resume: every preset once in its slot", delegate
            {
                for (int at = 1; at <= 26; at += every ? 1 : 5)
                {
                    StandInOptions p = new StandInOptions(); p.Presets = 12; p.ManagerCloses = at % 2 == 0;
                    Rig g = Make(p, 1);
                    int c0 = g.D.Clicks;
                    g.D.StopAtClick = c0 + at;
                    Go(g);
                    if (g.Error == null) { Eq(g.End, "end", "ended"); continue; }
                    Ok(g.Error.StartsWith("stop"), "stop at click " + at + ": " + g.Error);
                    // the user shows the list of presets again
                    g.S.Click(StandIn.TabBrowse.Left + 5, StandIn.TabBrowse.Top + 5);
                    Go(g);
                    Eq(g.Error, null, "after the stop at click " + at);
                    Eq(g.End, "end", "ended after the stop at click " + at);
                    Holds(g, 0, 1, 12, 0);
                    for (int q = 12; q < 30; q++) Eq(g.S.Users[0][q], null, "slot " + (q + 1) + " after the stop at click " + at);
                    Eq(g.S.Renames, 0, "renames after the stop at click " + at);
                }
            });

            T("wrong page at the start: no click, no wheel", delegate
            {
                Rig g = Make(new StandInOptions(), 1);
                g.S.Click(StandIn.TabBasic.Left + 5, StandIn.TabBasic.Top + 5);
                int w = g.D.Wheels, c = g.D.Clicks;
                Go(g);
                Ok(g.Error != null && g.Error.StartsWith("helper"), "refused: " + g.Error);
                Eq(g.D.Wheels, w, "wheel"); Eq(g.D.Clicks, c, "clicks"); Eq(g.S.KnobEdits, 0, "wheel on a control"); Eq(g.S.Writes.Count, 1, "writes");
            });

            T("manager open at the start: no click on its rows", delegate
            {
                Rig g = Make(new StandInOptions(), 1);
                g.S.Click(StandIn.BtnWrite.Left + 5, StandIn.BtnWrite.Top + 5);
                Go(g);
                Ok(g.Error != null, "refused: " + g.End);
                Eq(g.S.Writes.Count, 1, "writes"); Eq(g.S.Renames, 0, "renames");
            });

            T("the list shows another bank after a write: the helper asks, no wrong write", delegate
            {
                StandInOptions p = new StandInOptions(); p.FollowUser = true;
                Rig g = Make(p, 1, false);
                // the calibration's own write moved the browser to the user bank; the user selects the pack again
                g.S.Click(20, 118 + 5);
                Go(g);
                Ok(g.Error != null && g.Error.StartsWith("stop"), "stopped: " + g.Error + " / " + g.End);
                Eq(g.H.Asked.Count, 1, "questions");
                Ok(g.H.Asked[0].Contains("does not show the list of presets"), g.H.Asked[0]);
                Eq(g.S.Writes.Count, 2, "writes");
                foreach (string w in g.S.Writes) Ok(w.StartsWith("A:"), "a tone of the pack: " + w);
                // "Try again" after the user selected the pack and removed the cause: the same preset to the same slot, then on
                g.S.Click(20, 118 + 5);
                g.H.Answer = delegate(string q) { g.S.O.FollowUser = false; g.S.Click(20, 118 + 5); return 0; };
                g.J.Last = 5;
                Go(g);
                Eq(g.End, "done", "ended (" + g.Error + ")");
                Eq(g.H.Asked.Count, 2, "questions");
                Holds(g, 0, 1, 5, 0);
                foreach (string w in g.S.Writes) Ok(w.StartsWith("A:"), "a tone of the pack: " + w);
                Eq(g.S.Renames, 0, "renames");
            });

            T("the list shows the user bank after a write: the click on the pack from the calibration brings it back", delegate
            {
                StandInOptions p = new StandInOptions(); p.FollowUser = true; p.Presets = 30;
                Rig g = Make(p, 1);
                Eq(g.C.After.Count, 1, "clicks after the write");
                Go(g);
                Eq(g.Error, null, "error"); Eq(g.End, "end", "ended");
                Holds(g, 0, 1, 30, 0); Clean(g);
            });

            T("a recorded click is not made when its place looks different", delegate
            {
                // the pack is selected already: its name shows in another colour, and a click would deselect it
                StandInOptions p = new StandInOptions(); p.FollowUser = true; p.Presets = 8;
                Rig g = Make(p, 1);
                g.S.O.FollowUser = false;
                Go(g);
                Eq(g.Error, null, "error"); Eq(g.End, "end", "ended");
                Holds(g, 0, 1, 8, 0); Clean(g);
            });

            T("WRITE looks different: no click", delegate
            {
                Rig g = Make(new StandInOptions(), 1);
                for (int i = 0; i < g.C.Write.M.D.Length; i++) g.C.Write.M.D[i] = 0xFFFFFF;
                Go(g);
                Ok(g.Error != null && g.Error.Contains("WRITE"), "refused: " + g.Error);
                Eq(g.S.Writes.Count, 1, "writes"); Eq(g.S.Screen, 0, "page");
            });

            T("a write that never arrives is seen at the next slot", delegate
            {
                // The Manager closes after a write, so the slot is checked when the next preset opens the Manager.
                StandInOptions p = new StandInOptions(); p.Refuse.Add(4);
                Rig g = Make(p, 1);
                g.H.Answer = delegate(string q)
                {
                    g.S.Click(StandIn.DlgOk.Left + 5, StandIn.DlgOk.Top + 5);
                    g.S.Click(StandIn.TabBrowse.Left + 5, StandIn.TabBrowse.Top + 5);
                    return 2;
                };
                Go(g);
                Ok(g.Error != null, "stopped: " + g.End);
                Eq(g.S.Users[0][3], null, "slot 4"); Eq(g.J.Preset, 4, "next preset"); Eq(g.J.Slot, 4, "next slot");
            });

            T("the window: calibration by hand, 3 presets, a check, the rest, the next day", delegate
            {
                UiRig u = UiMake(new StandInOptions());
                try
                {
                    Ok(u.F.GuideText.StartsWith("Click Calibrate"), u.F.GuideText);
                    u.F.Start();
                    Eq(u.F.Running, false, "no start without a calibration");
                    Wizard(u, 1);
                    u.F.ShowPlaces();
                    Ok(u.F.WaitRun(120000), "the places are shown");
                    Eq(u.F.StatusText, "Places shown", "status (" + u.F.GuideText + ")");
                    Eq(u.D.Clicks, 0, "clicks while the places are shown"); Eq(u.D.Wheels, 0, "wheel while the places are shown");
                    u.F.Start();
                    Ok(u.F.WaitRun(120000), "the run ends");
                    Eq(u.F.StatusText, "Check the 3 presets", "status (" + u.F.GuideText + ")");
                    Eq(u.W.DeskAnchor, FakeWorld.ChildWin, "the window that holds the places");
                    Eq(u.S.Writes.Count, 4, "writes");
                    Ok(u.F.GuideText.StartsWith("Look at slots 2 to 4"), u.F.GuideText);
                    Press(u, "Correct: go on");
                    Ok(u.F.WaitRun(120000), "the run ends");
                    Ok(u.F.StatusText.StartsWith("Done: 39 presets written"), u.F.StatusText + " / " + u.F.GuideText);
                    UiHolds(u, 40);
                    string data = Path.Combine(u.Dir, "data");
                    string log = File.ReadAllText(Path.Combine(data, "log.txt"));
                    Ok(log.Contains("preset 40 > slot 40"), "the log has the last preset");
                    foreach (string name in u.S.Packs[0]) Ok(!log.Contains(name), "the log has no names");
                    Eq(Job.FromJson(File.ReadAllText(Path.Combine(data, "job.json"))).Preset, 41, "the saved job");
                    Ok(Cal.FromJson(File.ReadAllText(Path.Combine(data, "calibration.json"))).Complete, "the saved calibration");

                    // the next day: the helper again, the saved calibration, a window that was resized, then the right one
                    u.F.Dispose();
                    u.F = new MainForm(u.Dir, u.W);
                    Step(u, "attach");
                    u.W.ChildRect.Width += 10;
                    PointAt(u, 400, 300);
                    Ok(u.F.GuideText.Contains("does not fit the calibration"), u.F.GuideText);
                    u.F.Start();
                    Eq(u.F.Running, false, "no start on a window that does not fit");
                    u.W.ChildRect.Width -= 10;
                    u.W.ChildClass = "OtherChild_1a2b3c";
                    PointAt(u, 460, 280);
                    Ok(u.F.GuideText.Contains("does not fit the calibration"), "another kind of window: " + u.F.GuideText);
                    // the number in the name of the window's kind changes with every start of the program
                    u.W.ChildClass = "PracticeChild_9f8e7d";
                    PointAt(u, 520, 330);
                    Eq(u.F.StatusText, "Ready", "status (" + u.F.GuideText + ")");
                    Eq(u.F.TheJob.Preset, 41, "next preset");
                    u.F.Start();
                    Ok(u.F.WaitRun(120000), "the run ends");
                    Ok(u.F.StatusText.StartsWith("Done"), u.F.StatusText);
                    Eq(u.S.Writes.Count, 40, "writes");
                }
                finally { UiDrop(u); }
            });

            T("the window: question, open manager, preselected slot, Stop button, then on", delegate
            {
                StandInOptions p = new StandInOptions(); p.Confirm = 1; p.ManagerCloses = false; p.Preselect = 2; p.Presets = 30;
                UiRig u = UiMake(p);
                try
                {
                    Wizard(u, 1);
                    Eq(u.F.TheCal.After.Count, 2, "clicks after the write");
                    u.F.SetJob(2, 0, 2, false, false);
                    u.F.Start();
                    for (int i = 0; i < 4000 && u.F.Running && u.F.TheJob.Preset < 8; i++) System.Threading.Thread.Sleep(5);
                    u.F.StopRun();
                    Ok(u.F.WaitRun(120000), "the run ends");
                    Ok(u.F.StatusText.StartsWith("Stopped at preset"), u.F.StatusText);
                    Ok(u.F.GuideText.Contains("To go on"), u.F.GuideText);
                    int at = u.F.TheJob.Preset;
                    Ok(at >= 8 && at < 30, "stopped in the middle: " + at);
                    // the user closes the question and shows the list of presets
                    if (u.S.Dialog != 0) u.D.UserClick(StandIn.DlgCancel.Left + 5, StandIn.DlgCancel.Top + 5);
                    u.D.UserClick(StandIn.TabBrowse.Left + 5, StandIn.TabBrowse.Top + 5);
                    u.F.Start();
                    Ok(u.F.WaitRun(120000), "the run ends");
                    Ok(u.F.StatusText.StartsWith("Done"), u.F.StatusText + " / " + u.F.GuideText);
                    UiHolds(u, 30);
                }
                finally { UiDrop(u); }
            });

            T("the window: the list shows the user bank after the write, Done waits for the click that brings it back", delegate
            {
                StandInOptions p = new StandInOptions(); p.FollowUser = true; p.Presets = 12;
                UiRig u = UiMake(p);
                try
                {
                    Wizard(u, 1);
                    Eq(u.F.TheCal.After.Count, 1, "clicks after the write");
                    u.F.SetJob(2, 0, 2, false, false);
                    u.F.Start();
                    Ok(u.F.WaitRun(120000), "the run ends");
                    Ok(u.F.StatusText.StartsWith("Done: 11 presets written"), u.F.StatusText + " / " + u.F.GuideText);
                    UiHolds(u, 12);
                }
                finally { UiDrop(u); }
            });

            T("the window: a used slot is asked about in the window", delegate
            {
                StandInOptions p = new StandInOptions(); p.Used.Add(4); p.Presets = 8;
                UiRig u = UiMake(p);
                try
                {
                    Wizard(u, 1);
                    u.F.SetJob(2, 0, 2, false, false);
                    u.F.Start();
                    for (int i = 0; i < 4000 && u.F.ChoiceNames.Length == 0 && u.F.Running; i++) System.Threading.Thread.Sleep(5);
                    Ok(u.F.GuideText.StartsWith("Slot 4 is used"), u.F.GuideText);
                    Eq(string.Join("|", u.F.ChoiceNames), "Replace|Replace all used|Use next slot|Stop", "answers");
                    Press(u, "Use next slot");
                    Ok(u.F.WaitRun(120000), "the run ends");
                    Ok(u.F.StatusText.StartsWith("Done: 7 presets written"), u.F.StatusText + " / " + u.F.GuideText);
                    Eq(u.S.Users[0][3], "Kept 4", "slot 4");
                    for (int q = 4; q <= 8; q++) Eq(u.S.Users[0][q], u.S.Packs[0][q - 1], "slot " + (q + 1));
                    Eq(u.S.Renames, 0, "renames"); Eq(u.S.Stray, 0, "clicks on nothing");
                }
                finally { UiDrop(u); }
            });

            T("the window: a click on WRITE without a rest is not taken", delegate
            {
                UiRig u = UiMake(new StandInOptions());
                try
                {
                    Rectangle bl = StandIn.BrowseList;
                    u.F.StartWizard(); Press(u, "Next");
                    PointAt(u, 500, 20); PointAt(u, 150, 68);
                    PointAt(u, bl.Left + 2, bl.Top + 1); PointAt(u, bl.Right - 4, bl.Bottom - 3);
                    Press(u, "Correct");
                    ClickAt(u, bl.Left + 250, bl.Top + 9); Step(u, "write");
                    // the pointer comes and clicks at once
                    u.W.MoveTo(StandIn.BtnWrite.Left + 40, StandIn.BtnWrite.Top + 11);
                    u.F.Tick();
                    u.W.Down = true; u.F.Tick(); u.W.Down = false; u.F.Tick();
                    Step(u, "write");
                    Ok(u.F.GuideText.StartsWith("The helper did not see WRITE before the click"), u.F.GuideText);
                    ClickAt(u, StandIn.BtnWrite.Left + 40, StandIn.BtnWrite.Top + 11); Step(u, "s1");
                    Press(u, "Cancel"); Step(u, "");
                    Eq(u.F.StatusText, "Not calibrated", "status");
                }
                finally { UiDrop(u); }
            });

            T("Windows answers the read-only calls about a window", delegate
            {
                // A plain control that never shows. Not the helper's own window: that one would come to the front, and no
                // test may take the user's active window, the pointer or a picture of the screen.
                using (System.Windows.Forms.Control c = new System.Windows.Forms.Control())
                {
                    c.Text = "probe"; c.Size = new Size(120, 40);
                    IntPtr front = Win.GetForegroundWindow();
                    IntPtr hw = c.Handle;
                    RealWorld w = new RealWorld();
                    Eq(w.Pid(hw), w.MyPid, "the window is ours");
                    Eq(w.Title(hw), "probe", "title");
                    Ok(w.ClassOf(hw).Length > 0, "class");
                    Eq(w.Client(hw).Size, new Size(120, 40), "inside size");
                    Ok(w.Root(hw) != IntPtr.Zero && w.Root(hw) == w.Parent(hw), "root and parent");
                    Eq(w.Alive(hw), false, "a window that does not show is not taken");
                    w.Cursor(); w.LeftDown();        // read only: where the pointer is, whether the button is down
                    Eq(Win.GetForegroundWindow(), front, "the user's active window");
                }
                Eq(Cal.Kind("VSTGUI000001A2B3C4"), Cal.Kind("VSTGUI00000209F8E7"), "the kind of a window without its number");
                Ok(Cal.Kind("JUCE_18d4a3") != Cal.Kind("Qt5QWindowIcon"), "two kinds");
            });

            T("no test made a window of the helper", delegate
            {
                // Such a window would come to the front and take the user's active window for a moment.
                Eq(shown, 0, "windows");
            });

            foreach (float sc in new float[] { 1.25f, 1.5f, 1.75f, 2f })
            {
                float scale = sc;
                Slow("window drawn at " + (int)(scale * 100) + " %: right slots or a stop, never a wrong write", delegate
                {
                    StandInOptions p = new StandInOptions(); p.Scale = scale; p.Presets = 60;
                    Rig g = Make(p, 1);
                    Go(g);
                    for (int i = 0; i < g.S.Writes.Count; i++)
                    {
                        string w = g.S.Writes[i];
                        string[] parts = w.Split('>');
                        Eq(parts[1], "U1:" + parts[0].Substring(2), "write " + w);
                    }
                    Eq(g.S.Renames, 0, "renames"); Eq(g.S.KnobEdits, 0, "wheel on a control");
                    outp.AppendLine("# " + (int)(scale * 100) + " %: " + g.S.Writes.Count + " of 60 written, " + (g.Error ?? g.End)
                        + ", free slots " + (g.C.Slots.FreeProf != null ? "seen" : "not seen"));
                });
            }

            outp.AppendLine("# passed " + passed + ", failed " + failed);
            return outp.ToString();
        }
    }
}
