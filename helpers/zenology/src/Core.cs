// The helper's own logic: it finds the rows of a list in a picture, follows a list while it scrolls, and writes one
// preset after the other with the software's own buttons. It knows nothing of the software's files or memory.
// Everything it does goes through IDesk (pointer, wheel, pictures of the one window), so the same code runs against
// the real window (Desk.cs) and against the practice window in the tests (StandIn.cs).
// C# 5 only: Windows PowerShell 5.1 compiles this file with the compiler that is part of Windows.
using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Text;
using System.Web.Script.Serialization;

namespace ZenHelper
{
    public static class Product
    {
        /// <summary>The name of the software in the helper's texts.</summary>
        public const string Name = "ZENOLOGY";
    }

    /// <summary>The user stopped the run (Esc, mouse, the Stop button), or the window is not where it was.</summary>
    public class StopException : Exception
    {
        public StopException(string why) : base(why) { }
    }

    /// <summary>The window does not show what the helper expects. The run ends; nothing is tried another way.</summary>
    public class HelperException : Exception
    {
        public HelperException(string what) : base(what) { }
    }

    /// <summary>A picture: W x H pixels, 0xRRGGBB.</summary>
    public sealed class Pix
    {
        public int W, H;
        public int[] D;

        public Pix(int w, int h) { W = w; H = h; D = new int[w * h]; }

        public bool Same(Pix o)
        {
            if (o == null || o.W != W || o.H != H) return false;
            for (int i = 0; i < D.Length; i++) if (D[i] != o.D[i]) return false;
            return true;
        }

        public Pix Crop(int x, int y, int w, int h)
        {
            Pix p = new Pix(w, h);
            for (int r = 0; r < h; r++) Array.Copy(D, (y + r) * W + x, p.D, r * w, w);
            return p;
        }

        /// <summary>The share of pixels that are close to those of another picture of the same size.</summary>
        public double Like(Pix o, int tol)
        {
            if (o == null || o.W != W || o.H != H || D.Length == 0) return 0;
            int n = 0;
            for (int i = 0; i < D.Length; i++)
            {
                int a = D[i], b = o.D[i];
                if (Math.Abs(((a >> 16) & 255) - ((b >> 16) & 255)) <= tol && Math.Abs(((a >> 8) & 255) - ((b >> 8) & 255)) <= tol
                    && Math.Abs((a & 255) - (b & 255)) <= tol) n++;
            }
            return (double)n / D.Length;
        }
    }

    /// <summary>The one window: all positions are relative to its top left corner.</summary>
    public interface IDesk
    {
        int Width { get; }
        int Height { get; }
        long Now();
        /// <summary>Throws StopException when the user stops the run or the window is not in front and in its place.</summary>
        void Check();
        void Sleep(int ms);
        Pix Grab(int x, int y, int w, int h);
        void Move(int x, int y);
        void Click(int x, int y);
        /// <summary>Notches of the mouse wheel at a place. More than 0: towards the end of a list.</summary>
        void Wheel(int x, int y, int notches);
        /// <summary>Clicks in a separate message window of the same program, if one shows in time.</summary>
        bool DialogClick(ClickCal k, int wait);
        /// <summary>After a question to the user: the window comes to the front again, the pointer is ours again.</summary>
        void Resume();
        /// <summary>From the helper's own window: the run ends at its next step.</summary>
        void Stop();
    }

    /// <summary>What the helper's window needs from the system: the pointer, the windows under it, their pictures.</summary>
    public interface IWorld
    {
        long Now();
        uint MyPid { get; }
        System.Drawing.Point Cursor();
        bool LeftDown();
        IntPtr At(System.Drawing.Point screen);
        IntPtr Root(IntPtr window);
        IntPtr Parent(IntPtr window);
        System.Drawing.Rectangle Client(IntPtr window);
        string ClassOf(IntPtr window);
        string Title(IntPtr window);
        uint Pid(IntPtr window);
        bool Alive(IntPtr window);
        Pix Grab(int x, int y, int w, int h);
        IDesk Desk(IntPtr anchor, Timing timing);
        /// <summary>0: a step is done. 1: the helper asks.</summary>
        void Sound(int kind);
    }

    /// <summary>What the helper tells and asks the user.</summary>
    public interface IHost
    {
        void Status(string text);
        void Log(string line);
        void Save(Job job);
        /// <summary>Returns the number of the answer.</summary>
        int Ask(string text, string[] answers);
    }

    public sealed class Row
    {
        public int Top, Bottom;      // lines of the picture, Bottom is the first line below
        public int[] Prof;           // marked pixels in each column
        public int Ink;
        public ulong Hash;
        public int R, G, B;          // mean colour of the marked pixels
        public int Index = int.MinValue;
        public int Mid { get { return (Top + Bottom) / 2; } }
    }

    public static class Rows
    {
        public const int InkLevel = 28;

        /// <summary>The text rows of a list: runs of lines with marks, between lines without. Rows cut by the edge are left out.</summary>
        public static List<Row> Find(Pix p)
        {
            int W = p.W, H = p.H;
            List<Row> rows = new List<Row>();
            if (W < 8 || H < 8) return rows;
            bool[] ink = new bool[W * H];
            int[] hist = new int[256];
            int[] lum = new int[W];
            for (int y = 0; y < H; y++)
            {
                Array.Clear(hist, 0, 256);
                int o = y * W;
                for (int x = 0; x < W; x++)
                {
                    int c = p.D[o + x];
                    int l = (((c >> 16) & 255) * 77 + ((c >> 8) & 255) * 150 + (c & 255) * 29) >> 8;
                    lum[x] = l;
                    hist[l]++;
                }
                int acc = 0, med = 0;
                for (int i = 0; i < 256; i++) { acc += hist[i]; if (acc * 2 > W) { med = i; break; } }
                for (int x = 0; x < W; x++) ink[o + x] = Math.Abs(lum[x] - med) > InkLevel;
            }
            // A column that is marked on nearly every line is a border or a scroll bar, not text.
            for (int x = 0; x < W; x++)
            {
                int n = 0;
                for (int y = 0; y < H; y++) if (ink[y * W + x]) n++;
                if (n * 10 >= H * 9) for (int y = 0; y < H; y++) ink[y * W + x] = false;
            }
            bool[] on = new bool[H];
            for (int y = 0; y < H; y++)
            {
                int n = 0, o = y * W;
                for (int x = 0; x < W; x++) if (ink[o + x]) n++;
                on[y] = n >= 2;
            }
            for (int y = 1; y < H - 1; y++) if (!on[y] && on[y - 1] && on[y + 1]) on[y] = true;
            int a = -1;
            for (int y = 0; y <= H; y++)
            {
                bool m = y < H && on[y];
                if (m && a < 0) a = y;
                if (!m && a >= 0)
                {
                    if (a > 0 && y < H && y - a >= 3) rows.Add(Make(p, ink, a, y));
                    a = -1;
                }
            }
            return rows;
        }

        static Row Make(Pix p, bool[] ink, int top, int bottom)
        {
            int W = p.W;
            Row r = new Row();
            r.Top = top; r.Bottom = bottom; r.Prof = new int[W];
            ulong h = 1469598103934665603UL ^ (ulong)(bottom - top);
            long sr = 0, sg = 0, sb = 0;
            for (int y = top; y < bottom; y++)
            {
                int o = y * W;
                for (int x = 0; x < W; x++)
                {
                    bool m = ink[o + x];
                    h = (h ^ (m ? 1UL : 0UL)) * 1099511628211UL;
                    if (!m) continue;
                    r.Prof[x]++; r.Ink++;
                    int c = p.D[o + x];
                    sr += (c >> 16) & 255; sg += (c >> 8) & 255; sb += c & 255;
                }
            }
            r.Hash = h;
            if (r.Ink > 0) { r.R = (int)(sr / r.Ink); r.G = (int)(sg / r.Ink); r.B = (int)(sb / r.Ink); }
            return r;
        }

        /// <summary>The distance from one row to the next: the median, so that a missing row does not count.</summary>
        public static double Pitch(List<Row> rows)
        {
            if (rows.Count < 2) return 0;
            List<int> d = new List<int>();
            for (int i = 1; i < rows.Count; i++) d.Add(rows[i].Top - rows[i - 1].Top);
            d.Sort();
            return d[(d.Count - 1) / 2];
        }

        /// <summary>A row whose text colour is not that of the others: the list marks it as selected.</summary>
        public static bool IsMarked(Row r, List<Row> all)
        {
            if (all == null || all.Count < 3) return false;
            List<int> rs = new List<int>(), gs = new List<int>(), bs = new List<int>();
            foreach (Row x in all) { rs.Add(x.R); gs.Add(x.G); bs.Add(x.B); }
            rs.Sort(); gs.Sort(); bs.Sort();
            int m = all.Count / 2;
            return Math.Max(Math.Abs(r.R - rs[m]), Math.Max(Math.Abs(r.G - gs[m]), Math.Abs(r.B - bs[m]))) >= 40;
        }

        /// <summary>
        /// What a free slot looks like, from a list of mostly free slots: the columns that are alike in nearly all rows.
        /// The slot number at the start of a row differs from row to row, so those columns are left out.
        /// </summary>
        public static void LearnFree(ListCal L, List<Row> rows)
        {
            L.FreeProf = null; L.FreeCols = null;
            int n = rows.Count;
            if (n < 5) return;
            int W = rows[0].Prof.Length;
            int[] prof = new int[W];
            bool[] cols = new bool[W];
            int first = -1, lastVar = -1;
            Dictionary<int, int> cnt = new Dictionary<int, int>();
            for (int x = 0; x < W; x++)
            {
                cnt.Clear();
                foreach (Row r in rows) { int c; cnt.TryGetValue(r.Prof[x], out c); cnt[r.Prof[x]] = c + 1; }
                int best = 0, bestN = 0;
                foreach (KeyValuePair<int, int> kv in cnt) if (kv.Value > bestN) { bestN = kv.Value; best = kv.Key; }
                prof[x] = best;
                cols[x] = bestN * 10 >= n * 8;
                if (!cols[x]) lastVar = x;
                if (first < 0 && (best > 0 || !cols[x])) first = x;
            }
            if (lastVar >= 0) for (int x = Math.Max(0, first - 1); x <= Math.Min(W - 1, lastVar + 1); x++) cols[x] = false;
            int used = 0;
            for (int x = 0; x < W; x++) if (cols[x]) used++;
            if (used * 2 < W) return;
            L.FreeProf = prof; L.FreeCols = cols;
            int free = 0;
            foreach (Row r in rows) if (IsFree(L, r)) free++;
            if (free * 10 < n * 6) { L.FreeProf = null; L.FreeCols = null; }
        }

        public static bool IsFree(ListCal L, Row r)
        {
            if (L.FreeProf == null || r.Prof.Length != L.FreeProf.Length) return false;
            int s = 0, b = 0;
            for (int x = 0; x < r.Prof.Length; x++)
            {
                if (!L.FreeCols[x]) continue;
                s += Math.Abs(r.Prof[x] - L.FreeProf[x]);
                b += L.FreeProf[x];
            }
            return s <= 3 + b * 6 / 100;
        }
    }

    /// <summary>A small picture of a button as it looked when the user clicked it during the calibration.</summary>
    public sealed class Mark
    {
        public const int W = 56, H = 20;
        public int X, Y, Wd, Ht;     // the part of the window
        public int[] D;

        public static void Place(Mark m, int x, int y, int winW, int winH)
        {
            m.X = Math.Max(0, Math.Min(winW - W, x - W / 2));
            m.Y = Math.Max(0, Math.Min(winH - H, y - H / 2));
            m.Wd = Math.Min(W, winW); m.Ht = Math.Min(H, winH);
        }

        public bool Fits(Pix p)
        {
            if (D == null || p.W != Wd || p.H != Ht) return false;
            Pix q = new Pix(Wd, Ht);
            q.D = D;
            if (p.Like(q, 30) < 0.85) return false;
            // The text or symbol of the place must be the same too, in shape and in colour.
            return Kept(D, p.D) && Kept(p.D, D);
        }

        static int Lum(int c) { return (((c >> 16) & 255) * 77 + ((c >> 8) & 255) * 150 + (c & 255) * 29) >> 8; }

        // The pixels of a that stand out from its ground are close to those of b.
        static bool Kept(int[] a, int[] b)
        {
            int[] l = new int[a.Length];
            for (int i = 0; i < a.Length; i++) l[i] = Lum(a[i]);
            int[] sorted = (int[])l.Clone();
            Array.Sort(sorted);
            int ground = sorted[sorted.Length / 2], ink = 0, kept = 0;
            for (int i = 0; i < a.Length; i++)
            {
                if (Math.Abs(l[i] - ground) <= Rows.InkLevel) continue;
                ink++;
                int x = a[i], y = b[i];
                if (Math.Abs(((x >> 16) & 255) - ((y >> 16) & 255)) <= 60 && Math.Abs(((x >> 8) & 255) - ((y >> 8) & 255)) <= 60 && Math.Abs((x & 255) - (y & 255)) <= 60) kept++;
            }
            return ink < 12 || kept * 10 >= ink * 7;
        }
    }

    /// <summary>A place the helper clicks.</summary>
    public sealed class ClickCal
    {
        public int X, Y;
        public Mark M;               // null: clicked without a look
        public string Dialog;        // the class of a separate message window, or null
        public string Name = "";
    }

    public sealed class ListCal
    {
        public string Name = "";
        public int X, Y, W, H;       // the part of the window with the rows
        public double RowH;
        public double Top0;          // first line of row 0 when the list is at its top, from Y
        public int ClickX;           // where a row is clicked, from X
        public double NotchPx;       // lines for one notch of the wheel; 0: not measured yet
        public int[] FreeProf;       // slot list: what a free slot looks like
        public bool[] FreeCols;
    }

    public sealed class Timing
    {
        public int Hover = 45;       // pointer arrives > button down
        public int Hold = 45;        // button down > up
        public int NotchGap = 8;
        public int SettleStep = 45;
        public int SettleMax = 4000;
        public int SelectWait = 400; // after a preset is selected
        public int SelectMax = 8000; // the longest wait for the name of the new preset
        public int QuietMax = 4000;
        public int OpenWait = 3000;  // WRITE > the Manager shows
        public int WriteWait = 2500;
        public int MarkWait = 1500;
    }

    public sealed class Cal
    {
        public string WinClass = "";
        public int WinW, WinH;
        public ListCal Presets = new ListCal();
        public ListCal Slots = new ListCal();
        public ClickCal Write = new ClickCal();       // WRITE above the list of presets
        public ClickCal Store = new ClickCal();       // the Write button of the Manager
        public List<ClickCal> After = new List<ClickCal>();   // an answer, and the way back to the list of presets
        public int NameX, NameY, NameW, NameH;        // the name of the selected preset, at the top of the window
        public Timing T = new Timing();
        public string Made = "";

        /// <summary>All places move: they were measured from another window's corner.</summary>
        public void Shift(int dx, int dy)
        {
            Presets.X += dx; Presets.Y += dy; Slots.X += dx; Slots.Y += dy; NameX += dx; NameY += dy;
            List<ClickCal> all = new List<ClickCal>(After);
            all.Add(Write); all.Add(Store);
            foreach (ClickCal k in all)
            {
                if (k.Dialog != null) continue;
                k.X += dx; k.Y += dy;
                if (k.M != null) { k.M.X += dx; k.M.Y += dy; }
            }
        }

        public bool Complete { get { return Presets.RowH > 0 && Slots.RowH > 0 && Write.X > 0 && Store.X > 0; } }

        /// <summary>
        /// The kind of a window from its class name. Many programs put a number that changes with every start into the name,
        /// so digits and the letters of hexadecimal numbers do not count.
        /// </summary>
        public static string Kind(string cls)
        {
            StringBuilder b = new StringBuilder();
            foreach (char ch in cls ?? "")
                if (!((ch >= '0' && ch <= '9') || (ch >= 'a' && ch <= 'f') || (ch >= 'A' && ch <= 'F'))) b.Append(ch);
            return b.ToString();
        }

        // ---- file ----
        static Dictionary<string, object> ClickTo(ClickCal k)
        {
            Dictionary<string, object> d = new Dictionary<string, object>();
            d["x"] = k.X; d["y"] = k.Y; d["name"] = k.Name; d["dialog"] = k.Dialog;
            if (k.M != null) { d["mx"] = k.M.X; d["my"] = k.M.Y; d["mw"] = k.M.Wd; d["mh"] = k.M.Ht; d["mark"] = k.M.D; }
            return d;
        }

        static ClickCal ClickFrom(object o)
        {
            ClickCal k = new ClickCal();
            Dictionary<string, object> d = o as Dictionary<string, object>;
            if (d == null) return k;
            k.X = Json.Int(d, "x"); k.Y = Json.Int(d, "y"); k.Name = Json.Str(d, "name"); k.Dialog = Json.StrOrNull(d, "dialog");
            int[] m = Json.Ints(d, "mark");
            if (m != null)
            {
                k.M = new Mark();
                k.M.X = Json.Int(d, "mx"); k.M.Y = Json.Int(d, "my"); k.M.Wd = Json.Int(d, "mw"); k.M.Ht = Json.Int(d, "mh"); k.M.D = m;
                if (m.Length != k.M.Wd * k.M.Ht) k.M = null;
            }
            return k;
        }

        static Dictionary<string, object> ListTo(ListCal l)
        {
            Dictionary<string, object> d = new Dictionary<string, object>();
            d["name"] = l.Name; d["x"] = l.X; d["y"] = l.Y; d["w"] = l.W; d["h"] = l.H;
            d["rowH"] = l.RowH; d["top0"] = l.Top0; d["clickX"] = l.ClickX; d["notchPx"] = l.NotchPx;
            if (l.FreeProf != null)
            {
                d["freeProf"] = l.FreeProf;
                int[] c = new int[l.FreeCols.Length];
                for (int i = 0; i < c.Length; i++) c[i] = l.FreeCols[i] ? 1 : 0;
                d["freeCols"] = c;
            }
            return d;
        }

        static ListCal ListFrom(object o)
        {
            ListCal l = new ListCal();
            Dictionary<string, object> d = o as Dictionary<string, object>;
            if (d == null) return l;
            l.Name = Json.Str(d, "name"); l.X = Json.Int(d, "x"); l.Y = Json.Int(d, "y"); l.W = Json.Int(d, "w"); l.H = Json.Int(d, "h");
            l.RowH = Json.Num(d, "rowH"); l.Top0 = Json.Num(d, "top0"); l.ClickX = Json.Int(d, "clickX"); l.NotchPx = Json.Num(d, "notchPx");
            int[] p = Json.Ints(d, "freeProf"), c = Json.Ints(d, "freeCols");
            if (p != null && c != null && p.Length == l.W && c.Length == l.W)
            {
                l.FreeProf = p; l.FreeCols = new bool[c.Length];
                for (int i = 0; i < c.Length; i++) l.FreeCols[i] = c[i] != 0;
            }
            return l;
        }

        public string ToJson()
        {
            Dictionary<string, object> d = new Dictionary<string, object>();
            d["version"] = 1; d["made"] = Made; d["winClass"] = WinClass; d["winW"] = WinW; d["winH"] = WinH;
            d["presets"] = ListTo(Presets); d["slots"] = ListTo(Slots);
            d["nameX"] = NameX; d["nameY"] = NameY; d["nameW"] = NameW; d["nameH"] = NameH;
            d["write"] = ClickTo(Write); d["store"] = ClickTo(Store);
            List<object> a = new List<object>();
            foreach (ClickCal k in After) a.Add(ClickTo(k));
            d["after"] = a;
            Dictionary<string, object> t = new Dictionary<string, object>();
            t["hover"] = T.Hover; t["hold"] = T.Hold; t["notchGap"] = T.NotchGap; t["settleStep"] = T.SettleStep; t["settleMax"] = T.SettleMax;
            t["selectWait"] = T.SelectWait; t["selectMax"] = T.SelectMax; t["quietMax"] = T.QuietMax; t["openWait"] = T.OpenWait; t["writeWait"] = T.WriteWait; t["markWait"] = T.MarkWait;
            d["timing"] = t;
            return Json.Write(d);
        }

        public static Cal FromJson(string text)
        {
            Dictionary<string, object> d = Json.Read(text);
            Cal c = new Cal();
            if (d == null || Json.Int(d, "version") != 1) return c;
            c.Made = Json.Str(d, "made"); c.WinClass = Json.Str(d, "winClass"); c.WinW = Json.Int(d, "winW"); c.WinH = Json.Int(d, "winH");
            c.NameX = Json.Int(d, "nameX"); c.NameY = Json.Int(d, "nameY"); c.NameW = Json.Int(d, "nameW"); c.NameH = Json.Int(d, "nameH");
            object o;
            if (d.TryGetValue("presets", out o)) c.Presets = ListFrom(o);
            if (d.TryGetValue("slots", out o)) c.Slots = ListFrom(o);
            if (d.TryGetValue("write", out o)) c.Write = ClickFrom(o);
            if (d.TryGetValue("store", out o)) c.Store = ClickFrom(o);
            if (d.TryGetValue("after", out o))
            {
                IEnumerable e = o as IEnumerable;
                if (e != null) foreach (object x in e) c.After.Add(ClickFrom(x));
            }
            Dictionary<string, object> t = d.ContainsKey("timing") ? d["timing"] as Dictionary<string, object> : null;
            if (t != null)
            {
                c.T.Hover = Json.Int(t, "hover", c.T.Hover); c.T.Hold = Json.Int(t, "hold", c.T.Hold); c.T.NotchGap = Json.Int(t, "notchGap", c.T.NotchGap);
                c.T.SettleStep = Json.Int(t, "settleStep", c.T.SettleStep); c.T.SettleMax = Json.Int(t, "settleMax", c.T.SettleMax);
                c.T.SelectWait = Json.Int(t, "selectWait", c.T.SelectWait); c.T.SelectMax = Json.Int(t, "selectMax", c.T.SelectMax);
                c.T.QuietMax = Json.Int(t, "quietMax", c.T.QuietMax);
                c.T.OpenWait = Json.Int(t, "openWait", c.T.OpenWait); c.T.WriteWait = Json.Int(t, "writeWait", c.T.WriteWait);
                c.T.MarkWait = Json.Int(t, "markWait", c.T.MarkWait);
            }
            return c;
        }
    }

    /// <summary>What to write, and how far the helper is.</summary>
    public sealed class Job
    {
        public int Preset = 1;       // the next preset of the list
        public int Last = 0;         // the last preset to write; 0: to the end of the list
        public int Slot = 1;         // the next slot of the user bank
        public int BankSize = 2048;
        public bool Replace = false; // write to used slots too
        public int Check = 3;        // stop for a look after this many presets; 0: no stop
        public int RedoSlot = 0;     // a stop came while this slot was written: it may hold the preset already
        public int Written = 0;
        public int Skipped = 0;

        public string ToJson()
        {
            Dictionary<string, object> d = new Dictionary<string, object>();
            d["preset"] = Preset; d["last"] = Last; d["slot"] = Slot; d["bankSize"] = BankSize; d["replace"] = Replace;
            d["redoSlot"] = RedoSlot; d["written"] = Written; d["skipped"] = Skipped;
            return Json.Write(d);
        }

        public static Job FromJson(string text)
        {
            Job j = new Job();
            Dictionary<string, object> d = Json.Read(text);
            if (d == null) return j;
            j.Preset = Math.Max(1, Json.Int(d, "preset", 1)); j.Last = Math.Max(0, Json.Int(d, "last", 0)); j.Slot = Math.Max(1, Json.Int(d, "slot", 1));
            j.BankSize = Math.Max(1, Json.Int(d, "bankSize", 2048)); j.RedoSlot = Json.Int(d, "redoSlot", 0);
            j.Written = Json.Int(d, "written", 0); j.Skipped = Json.Int(d, "skipped", 0);
            return j;
        }
    }

    public static class Json
    {
        public static string Write(object o)
        {
            JavaScriptSerializer s = new JavaScriptSerializer();
            s.MaxJsonLength = 32 * 1024 * 1024;
            return s.Serialize(o);
        }

        public static Dictionary<string, object> Read(string text)
        {
            try
            {
                JavaScriptSerializer s = new JavaScriptSerializer();
                s.MaxJsonLength = 32 * 1024 * 1024;
                return s.DeserializeObject(text) as Dictionary<string, object>;
            }
            catch (Exception) { return null; }
        }

        public static int Int(Dictionary<string, object> d, string k) { return Int(d, k, 0); }

        public static int Int(Dictionary<string, object> d, string k, int or)
        {
            object o;
            if (!d.TryGetValue(k, out o) || o == null) return or;
            try { return Convert.ToInt32(o, System.Globalization.CultureInfo.InvariantCulture); } catch (Exception) { return or; }
        }

        public static double Num(Dictionary<string, object> d, string k)
        {
            object o;
            if (!d.TryGetValue(k, out o) || o == null) return 0;
            try { return Convert.ToDouble(o, System.Globalization.CultureInfo.InvariantCulture); } catch (Exception) { return 0; }
        }

        public static string Str(Dictionary<string, object> d, string k) { return StrOrNull(d, k) ?? ""; }

        public static string StrOrNull(Dictionary<string, object> d, string k)
        {
            object o;
            if (!d.TryGetValue(k, out o) || o == null) return null;
            return o as string;
        }

        public static int[] Ints(Dictionary<string, object> d, string k)
        {
            object o;
            if (!d.TryGetValue(k, out o) || o == null) return null;
            IEnumerable e = o as IEnumerable;
            if (e == null || o is string) return null;
            List<int> l = new List<int>();
            try { foreach (object x in e) l.Add(Convert.ToInt32(x, System.Globalization.CultureInfo.InvariantCulture)); } catch (Exception) { return null; }
            return l.ToArray();
        }
    }

    /// <summary>The numbers of a list from the picture taken during the calibration.</summary>
    public static class Calib
    {
        /// <summary>
        /// A list from its two corners, as the user pointed at them, with the list at its top. The first complete row is row 0.
        /// Returns null and says why when the picture does not show rows.
        /// </summary>
        public static ListCal BuildList(string name, Pix strip, int x, int y, out List<Row> rows, out string why)
        {
            why = null;
            rows = Rows.Find(strip);
            if (rows.Count < 3) { why = "rows"; return null; }
            double pitch = Rows.Pitch(rows);
            if (pitch < 6 || pitch > strip.H / 2.0) { why = "rows"; return null; }
            for (int i = 1; i < rows.Count; i++)
            {
                double k = (rows[i].Top - rows[i - 1].Top) / pitch;
                if (Math.Abs(k - Math.Round(k)) > 0.25 || k < 0.75) { why = "uneven"; return null; }
            }
            ListCal l = new ListCal();
            l.Name = name; l.X = x; l.Y = y; l.W = strip.W; l.H = strip.H;
            l.RowH = Refine(rows, pitch);
            l.Top0 = rows[0].Top;
            l.ClickX = Math.Min(strip.W - 4, Math.Max(4, strip.W / 4));
            for (int i = 0; i < rows.Count; i++) rows[i].Index = (int)Math.Round((rows[i].Top - l.Top0) / l.RowH);
            return l;
        }

        public static Mark MarkAt(int x, int y, int winW, int winH)
        {
            Mark m = new Mark();
            Mark.Place(m, x, y, winW, winH);
            return m;
        }

        /// <summary>The box around the place where the user pointed at the preset's name.</summary>
        public static void NameBox(Cal c, int x, int y, int winW, int winH)
        {
            // From the number in front of the name to well past the name: two presets can begin with the same letters.
            c.NameW = Math.Min(winW, Math.Max(220, winW * 2 / 5)); c.NameH = Math.Min(winH, Math.Max(28, winH / 22));
            c.NameX = Math.Max(0, Math.Min(winW - c.NameW, x - Math.Max(30, winW / 40)));
            c.NameY = Math.Max(0, Math.Min(winH - c.NameH, y - c.NameH / 2));
        }

        // The pitch from the first and the last row, which is more exact than the median of neighbours.
        static double Refine(List<Row> rows, double pitch)
        {
            int span = rows[rows.Count - 1].Top - rows[0].Top;
            int n = (int)Math.Round(span / pitch);
            return n > 0 ? (double)span / n : pitch;
        }
    }

    public enum Found { Ok, End }

    /// <summary>Finds a row of a list by its number: it scrolls with the wheel and follows the rows from picture to picture.</summary>
    public sealed class Walker
    {
        readonly IDesk d;
        public readonly ListCal L;
        readonly Timing t;
        List<Row> topMem;            // the rows at the top of the list, as last seen
        List<Row> mem;               // the rows where the last row was found
        int memNotches, memIdx;
        public List<Row> Seen;       // the rows of the last picture, with numbers
        public int Pictures;         // for the tests: how much work a row cost

        public Walker(IDesk desk, ListCal list, Timing timing) { d = desk; L = list; t = timing; }

        public void Reset() { topMem = null; mem = null; Seen = null; }

        void Park()
        {
            int x = L.X >= 16 ? L.X - 12 : Math.Min(d.Width - 2, L.X + L.W + 12);
            d.Move(x, L.Y + L.H / 2);
        }

        /// <summary>The list as it is now, pointer out of the way. No wait.</summary>
        public Pix Peek()
        {
            Park();
            d.Sleep(t.Hover);
            return d.Grab(L.X, L.Y, L.W, L.H);
        }

        Pix Settle()
        {
            long end = d.Now() + t.SettleMax;
            Pix a = d.Grab(L.X, L.Y, L.W, L.H);
            while (true)
            {
                d.Sleep(t.SettleStep);
                Pix b = d.Grab(L.X, L.Y, L.W, L.H);
                if (a.Same(b)) return b;
                a = b;
                if (d.Now() > end) throw new HelperException(L.Name + ": the picture does not stand still.");
            }
        }

        List<Row> View()
        {
            Park();
            d.Sleep(t.Hover);
            Pictures++;
            return Rows.Find(Settle());
        }

        bool LooksLikeList(List<Row> v)
        {
            if (v.Count < 3) return false;
            double p = Rows.Pitch(v);
            return Math.Abs(p - L.RowH) <= L.RowH * 0.2;
        }

        void WheelBy(int notches)
        {
            d.Wheel(L.X + L.W / 2, L.Y + L.H / 2, notches);
        }

        static bool SameRows(List<Row> a, List<Row> b)
        {
            if (a.Count != b.Count) return false;
            for (int i = 0; i < a.Count; i++) if (a[i].Top != b[i].Top || a[i].Hash != b[i].Hash) return false;
            return true;
        }

        // Numbers from the place, for a list at its top.
        bool AssignTop(List<Row> v)
        {
            bool zero = false;
            int last = int.MinValue;
            foreach (Row r in v)
            {
                int k = (int)Math.Round((r.Top - L.Top0) / L.RowH);
                if (Math.Abs(r.Top - (L.Top0 + k * L.RowH)) > L.RowH * 0.3) return false;
                if (k <= last) return false;
                r.Index = k; last = k;
                if (k == 0) zero = true;
            }
            return zero;
        }

        static double Dist(Row a, Row b, bool[] use)
        {
            int s = 0, na = 0, nb = 0;
            for (int x = 0; x < use.Length; x++)
            {
                if (!use[x]) continue;
                s += Math.Abs(a.Prof[x] - b.Prof[x]); na += a.Prof[x]; nb += b.Prof[x];
            }
            return (double)s / Math.Max(1, Math.Max(na, nb));
        }

        /// <summary>How far the rows moved up from picture a to picture b. False when the pictures do not show the same rows.</summary>
        public static bool Match(List<Row> a, List<Row> b, out int delta)
        {
            delta = 0;
            if (a == null || b == null || a.Count < 2 || b.Count < 2) return false;
            Dictionary<int, int> votes = new Dictionary<int, int>();
            foreach (Row x in a)
                foreach (Row y in b)
                    if (x.Hash == y.Hash && x.Ink == y.Ink)
                    {
                        int n;
                        votes.TryGetValue(x.Top - y.Top, out n);
                        votes[x.Top - y.Top] = n + 1;
                    }
            int best = 0, bestN = 0, secondN = 0;
            foreach (KeyValuePair<int, int> kv in votes)
            {
                if (kv.Value > bestN) { secondN = bestN; bestN = kv.Value; best = kv.Key; }
                else if (kv.Value > secondN) secondN = kv.Value;
            }
            if (bestN >= 2 && bestN >= 2 * secondN) { delta = best; return true; }
            return Soft(a, b, out delta);
        }

        // For a window that the system draws enlarged: rows are then not alike to the pixel. Only the columns that tell
        // rows apart count, and the best shift must be far better than the second best.
        static bool Soft(List<Row> a, List<Row> b, out int delta)
        {
            delta = 0;
            if (a.Count < 3 || b.Count < 3) return false;
            int W = a[0].Prof.Length;
            if (b[0].Prof.Length != W) return false;
            int[] lo = new int[W], hi = new int[W];
            for (int x = 0; x < W; x++) { lo[x] = int.MaxValue; hi[x] = int.MinValue; }
            foreach (List<Row> l in new List<Row>[] { a, b })
                foreach (Row r in l)
                    for (int x = 0; x < W; x++) { if (r.Prof[x] < lo[x]) lo[x] = r.Prof[x]; if (r.Prof[x] > hi[x]) hi[x] = r.Prof[x]; }
            bool[] use = new bool[W];
            int used = 0;
            for (int x = 0; x < W; x++) if (hi[x] - lo[x] >= 2) { use[x] = true; used++; }
            if (used < 8) return false;
            List<int> cands = new List<int>();
            foreach (Row x in a) foreach (Row y in b) if (!cands.Contains(x.Top - y.Top)) cands.Add(x.Top - y.Top);
            List<KeyValuePair<int, double>> scored = new List<KeyValuePair<int, double>>();
            Dictionary<int, int> size = new Dictionary<int, int>();
            foreach (int c in cands)
            {
                List<double> ds = new List<double>();
                foreach (Row y in b)
                    foreach (Row x in a)
                        if (Math.Abs(x.Top - y.Top - c) <= 1) { ds.Add(Dist(x, y, use)); break; }
                if (ds.Count < 2) continue;
                ds.Sort();
                scored.Add(new KeyValuePair<int, double>(c, ds[ds.Count / 2]));
                size[c] = ds.Count;
            }
            if (scored.Count == 0) return false;
            scored.Sort(delegate(KeyValuePair<int, double> p, KeyValuePair<int, double> q) { return p.Value.CompareTo(q.Value); });
            KeyValuePair<int, double> first = scored[0];
            if (size[first.Key] < 3 || first.Value > 0.35) return false;
            foreach (KeyValuePair<int, double> s in scored)
            {
                if (Math.Abs(s.Key - first.Key) <= 2) continue;
                if (s.Value < 2 * first.Value + 0.2) return false;
                break;
            }
            delta = first.Key;
            return true;
        }

        // The numbers of picture a go to the same rows of picture b; the other rows of b count on from them.
        bool Carry(List<Row> a, List<Row> b, out int delta)
        {
            foreach (Row y in b) y.Index = int.MinValue;
            if (!Match(a, b, out delta)) return false;
            List<Row> carried = new List<Row>();
            foreach (Row y in b)
                foreach (Row x in a)
                    if (x.Index != int.MinValue && Math.Abs(x.Top - y.Top - delta) <= 1) { y.Index = x.Index; carried.Add(y); break; }
            if (carried.Count == 0) return false;
            foreach (Row y in b)
            {
                if (y.Index != int.MinValue) continue;
                Row near = carried[0];
                foreach (Row r in carried) if (Math.Abs(r.Top - y.Top) < Math.Abs(near.Top - y.Top)) near = r;
                y.Index = near.Index + (int)Math.Round((y.Top - near.Top) / L.RowH);
            }
            for (int i = 1; i < b.Count; i++) if (b[i].Index <= b[i - 1].Index) return false;
            return true;
        }

        static Row Pick(List<Row> v, int idx)
        {
            foreach (Row r in v) if (r.Index == idx) return r;
            return null;
        }

        List<Row> GoTop()
        {
            List<Row> v = View();
            if (!LooksLikeList(v)) throw new HelperException(L.Name + " does not show.");
            bool atTop = false;
            int dl;
            if (topMem != null && Match(topMem, v, out dl) && dl == 0 && AssignTop(v)) atTop = true;
            if (!atTop)
            {
                int burst = 10;
                for (int i = 0; ; i++)
                {
                    WheelBy(-burst);
                    List<Row> n = View();
                    if (!LooksLikeList(n)) throw new HelperException(L.Name + " does not show.");
                    bool same = SameRows(v, n);
                    v = n;
                    if (same) break;
                    if (i >= 12) throw new HelperException(L.Name + " does not come to its top.");
                    burst = Math.Min(burst * 3, 300);
                }
                if (!AssignTop(v)) throw new HelperException(L.Name + " is not at its top, or its rows are not where they were.");
            }
            if (topMem != null)
            {
                int same = 0;
                foreach (Row r in v)
                {
                    Row o = Pick(topMem, r.Index);
                    if (o != null && o.Hash == r.Hash) same++;
                }
                if (same * 2 < Math.Min(v.Count, topMem.Count)) throw new HelperException(L.Name + " shows other rows than before.");
            }
            topMem = v;
            return v;
        }

        // Notches for the next step: the row comes to the middle, and three rows of this picture stay in the next.
        int StepFor(List<Row> v, int idx)
        {
            if (L.NotchPx < 1 || v.Count < 5) return 1;
            Row last = v[v.Count - 1];
            double want = last.Top + (idx - last.Index) * L.RowH - L.H / 2.0;
            double max = v[v.Count - 3].Top - v[0].Top;
            return Math.Max(1, (int)Math.Floor(Math.Min(want, max) / L.NotchPx));
        }

        /// <summary>Scrolls until the row with this number (0 is the first) shows. End: the list has no such row.</summary>
        public Found Locate(int idx, out Row row)
        {
            row = null;
            for (int attempt = 0; attempt < 3; attempt++)
            {
                List<Row> v = GoTop();
                int notches = 0;
                Row r = Pick(v, idx);
                if (r != null) { Keep(v, 0, idx); row = r; return Found.Ok; }
                if (attempt == 0 && mem != null && memNotches > 0 && idx >= memIdx && idx - memIdx <= 3)
                {
                    // the same number of notches as last time, in one go, then a look whether the rows are the known ones
                    WheelBy(memNotches);
                    notches = memNotches;
                    List<Row> f = View();
                    int dl;
                    if (!LooksLikeList(f) || !Carry(mem, f, out dl)) continue;
                    v = f;
                    r = Pick(v, idx);
                    if (r != null) { Keep(v, notches, idx); row = r; return Found.Ok; }
                    if (v[0].Index > idx) continue;
                }
                bool again = false;
                for (int pages = 0; pages < 6000; pages++)
                {
                    int step = attempt == 2 ? 1 : StepFor(v, idx);
                    WheelBy(step);
                    notches += step;
                    List<Row> n = View();
                    if (SameRows(v, n))
                    {
                        // Nothing moved. Once more, in case the wheel was not taken: then the list is at its end.
                        WheelBy(3);
                        n = View();
                        if (SameRows(v, n)) { Seen = v; return Found.End; }
                        step = 3;
                    }
                    int delta;
                    if (!LooksLikeList(n) || !Carry(v, n, out delta) || delta <= 0)
                    {
                        if (step == 1) throw new HelperException(L.Name + ": the helper cannot follow the rows.");
                        L.NotchPx = 0; again = true;
                        break;
                    }
                    if (step == 1 && delta > L.NotchPx) L.NotchPx = delta;
                    v = n;
                    r = Pick(v, idx);
                    if (r != null) { Keep(v, notches, idx); row = r; return Found.Ok; }
                    if (v[0].Index > idx) { L.NotchPx = 0; again = true; break; }
                }
                if (!again) break;
            }
            throw new HelperException(L.Name + ": the helper cannot follow the rows.");
        }

        void Keep(List<Row> v, int notches, int idx)
        {
            mem = v; memNotches = notches; memIdx = idx; Seen = v;
        }

        /// <summary>A row by its number without a turn of the wheel. Null when the list or the row does not show.</summary>
        public Row Find(int idx)
        {
            List<Row> v;
            try { v = View(); }
            catch (HelperException) { return null; }
            if (!LooksLikeList(v)) return null;
            int dl;
            if (Seen != null && Carry(Seen, v, out dl)) { Seen = v; return Pick(v, idx); }
            foreach (Row r in v) r.Index = int.MinValue;
            if (topMem == null || !AssignTop(v)) { foreach (Row r in v) r.Index = int.MinValue; return null; }
            int same = 0;
            foreach (Row r in v)
            {
                Row o = Pick(topMem, r.Index);
                if (o != null && o.Hash == r.Hash) same++;
            }
            if (same * 2 < Math.Min(v.Count, topMem.Count)) return null;
            Seen = v;
            return Pick(v, idx);
        }

        /// <summary>True when the list shows, as far as the helper can tell without the wheel: its known rows, or its top.</summary>
        public bool Shows()
        {
            List<Row> v;
            try { v = View(); }
            catch (HelperException) { return false; }
            if (!LooksLikeList(v)) return false;
            int dl;
            if (Seen != null && Carry(Seen, v, out dl)) { Seen = v; return true; }
            if (topMem == null || !AssignTop(v)) return false;
            int same = 0;
            foreach (Row r in v)
            {
                Row o = Pick(topMem, r.Index);
                if (o != null && o.Hash == r.Hash) same++;
            }
            return same * 2 >= Math.Min(v.Count, topMem.Count);
        }

        public void Click(Row r)
        {
            d.Click(L.X + L.ClickX, L.Y + r.Mid);
        }
    }

    /// <summary>Writes presets: select the next preset, WRITE, select the next slot, Write. One after the other.</summary>
    public sealed class Runner
    {
        readonly IDesk d;
        readonly Cal c;
        readonly Job j;
        readonly IHost h;
        readonly Walker presets, slots;
        int pendIdx = -1;
        ulong pendHash;
        int pendPreset;
        bool first;
        public string App = Product.Name;

        public Runner(IDesk desk, Cal cal, Job job, IHost host)
        {
            d = desk; c = cal; j = job; h = host;
            presets = new Walker(d, c.Presets, c.T);
            slots = new Walker(d, c.Slots, c.T);
        }

        public int Pictures { get { return presets.Pictures + slots.Pictures; } }

        /// <summary>Returns why the run ended: "done", "end" (the list of presets ended), "full" (user bank), "check".</summary>
        public string Run()
        {
            int n = 0;
            while (true)
            {
                if (j.Last > 0 && j.Preset > j.Last) return "done";
                if (j.Slot > j.BankSize) return "full";
                if (j.Check > 0 && n >= j.Check) return "check";
                d.Check();
                first = n == 0;
                string r = One();
                if (r == "again") continue;
                if (r != null) return r;
                n++;
            }
        }

        // After a question about a write. The lists are not forgotten: a list that shows other rows than before still stops the run.
        void Fresh()
        {
            pendIdx = -1;
            d.Resume();
        }

        // Waits until nothing in the window changes any more: the preset is loaded.
        void Quiet()
        {
            d.Sleep(c.T.SelectWait);
            long end = d.Now() + c.T.QuietMax;
            Pix a = d.Grab(0, 0, d.Width, d.Height);
            while (d.Now() < end)
            {
                d.Sleep(120);
                Pix b = d.Grab(0, 0, d.Width, d.Height);
                if (a.Same(b)) return;
                a = b;
            }
        }

        bool WaitMark(ClickCal k, int wait)
        {
            d.Move(k.X, k.Y);
            long end = d.Now() + wait;
            while (true)
            {
                d.Sleep(c.T.Hover);
                if (k.M == null) return true;
                if (k.M.Fits(d.Grab(k.M.X, k.M.Y, k.M.Wd, k.M.Ht))) return true;
                if (d.Now() >= end) return false;
            }
        }

        // An answer or a way back that the user clicked during the calibration: clicked only when it shows again.
        bool ClickIfThere(ClickCal k)
        {
            if (k.Dialog != null) return d.DialogClick(k, c.T.MarkWait);
            if (k.M == null) return false;
            if (!WaitMark(k, c.T.MarkWait)) return false;
            d.Click(k.X, k.Y);
            d.Sleep(150);
            return true;
        }

        // 1: the slot shows another name now. 0: it shows what it showed. 2: the list or the row does not show.
        int Verify(int idx, ulong h0, int wait)
        {
            long end = d.Now() + wait;
            while (true)
            {
                Row r = slots.Find(idx);
                if (r == null) return 2;
                if (r.Hash != h0) return 1;
                if (d.Now() >= end) return 0;
                d.Sleep(120);
            }
        }

        string One()
        {
            int p = j.Preset;
            bool redo = j.RedoSlot == j.Slot;
            h.Status("Writing preset " + p + (j.Last > 0 ? " of " + j.Last : "") + " to slot " + j.Slot);

            Row src;
            if (presets.Locate(p - 1, out src) == Found.End)
            {
                if (j.Last > 0) throw new HelperException("The list of presets ends before preset " + p + ".");
                return "end";
            }
            // The name at the top of the window must change: then the software has taken the preset.
            Pix name = null;
            if (c.NameW > 0)
            {
                d.Move(c.Presets.X + c.Presets.ClickX, c.Presets.Y + src.Mid);
                d.Sleep(c.T.Hover);
                name = d.Grab(c.NameX, c.NameY, c.NameW, c.NameH);
            }
            presets.Click(src);
            if (name != null)
            {
                long until = d.Now() + (first ? 2000 : c.T.SelectMax);
                while (name.Same(d.Grab(c.NameX, c.NameY, c.NameW, c.NameH)))
                {
                    if (d.Now() > until)
                    {
                        // The first preset of a run can be the one that is selected already.
                        if (first) break;
                        throw new HelperException(App + " did not show another preset after the click on preset " + p + ".");
                    }
                    d.Sleep(40);
                }
            }
            Quiet();

            Pix before = slots.Peek();
            if (!WaitMark(c.Write, c.T.MarkWait)) throw new HelperException(App + " does not show WRITE where it was.");
            d.Click(c.Write.X, c.Write.Y);
            long end = d.Now() + c.T.OpenWait;
            while (slots.Peek().Same(before))
                if (d.Now() > end) throw new HelperException("WRITE did not open the Manager.");

            int allow = 0;
            Row dst;
            int s;
            while (true)
            {
                s = j.Slot;
                if (s > j.BankSize) return "full";
                if (slots.Locate(s - 1, out dst) == Found.End) return "full";
                if (pendIdx >= 0)
                {
                    foreach (Row r in slots.Seen)
                        if (r.Index == pendIdx)
                        {
                            if (r.Hash == pendHash)
                            {
                                j.Preset = pendPreset; j.Slot = pendIdx + 1; j.Written--; h.Save(j);
                                h.Log("preset " + pendPreset + ": not in slot " + (pendIdx + 1));
                                pendIdx = -1;
                                throw new HelperException("Preset " + j.Preset + " is not in slot " + j.Slot + ". " + App + " did not write it.");
                            }
                            h.Log("slot " + (pendIdx + 1) + ": checked");
                        }
                    pendIdx = -1;
                }
                if (j.Replace || redo || allow == s || c.Slots.FreeProf == null || Rows.IsFree(c.Slots, dst)) break;
                int a = h.Ask("Slot " + s + " is used. If the helper writes to it, its tone is lost.",
                    new string[] { "Replace", "Replace all used", "Use next slot", "Stop" });
                if (a == 3 || a < 0) throw new StopException("Stopped at a used slot.");
                d.Resume();
                if (a == 0) allow = s;
                if (a == 1) { j.Replace = true; h.Log("used slots are replaced from slot " + s); }
                if (a == 2) { j.Slot = s + 1; h.Log("slot " + s + ": used, left as it is"); h.Save(j); }
            }

            bool marked = Rows.IsMarked(dst, slots.Seen);
            ulong h0 = dst.Hash;
            int st = 0;
            for (int tries = 0; tries < 2; tries++)
            {
                // A slot that the Manager shows as selected is not clicked: a click on it starts a rename.
                if (!marked || tries > 0) { slots.Click(dst); d.Sleep(150); }
                j.RedoSlot = s; h.Save(j);
                d.Click(c.Store.X, c.Store.Y);
                d.Sleep(120);
                st = Verify(s - 1, h0, 500);
                foreach (ClickCal k in c.After)
                {
                    bool did = ClickIfThere(k);
                    if (st != 1) st = Verify(s - 1, h0, did ? 600 : 0);
                }
                if (st == 0) st = Verify(s - 1, h0, c.T.WriteWait);
                if (st != 0 || redo || !marked) break;
                if (slots.Locate(s - 1, out dst) == Found.End) break;
            }
            // The slot list is gone. Then the list of presets must show again; if not, something else is in front.
            if (st == 2 && !presets.Shows()) st = 3;
            if ((st == 0 && !redo) || st == 3)
            {
                h.Log("preset " + p + (st == 0 ? ": not written" : ": no way back to the list of presets"));
                int a = h.Ask(st == 0
                    ? App + " did not write preset " + p + " to slot " + s + ". Close its message, if it shows one. Show the list of presets again."
                    : App + " does not show the list of presets after the write of preset " + p + ". Close its message, if it shows one. Show the list of presets again.",
                    new string[] { "Try again", "Skip preset", "Stop" });
                if (a == 2 || a < 0) throw new StopException("Stopped: preset " + p + " is not written.");
                Fresh();
                // After a message the slot can hold the preset or not: "Try again" may write to it once more.
                j.RedoSlot = st == 3 ? s : 0;
                if (a == 1) { j.RedoSlot = 0; j.Preset = p + 1; j.Skipped++; h.Log("preset " + p + ": skipped"); h.Save(j); return null; }
                h.Save(j);
                return "again";
            }
            if (st == 2 && !redo) { pendIdx = s - 1; pendHash = h0; pendPreset = p; } else pendIdx = -1;
            h.Log("preset " + p + " > slot " + s + (st == 1 ? "" : redo && st == 0 ? " (again)" : " (not checked yet)"));
            j.Preset = p + 1; j.Slot = s + 1; j.RedoSlot = 0; j.Written++;
            h.Save(j);
            return null;
        }
    }
}
