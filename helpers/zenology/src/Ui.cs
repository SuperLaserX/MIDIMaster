// The helper's window: the calibration (the user writes the first preset by hand, the helper notes the places),
// the job (next preset, next slot), Start and Stop, the questions of a run.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Threading;
using System.Windows.Forms;

namespace ZenHelper
{
    public static class App
    {
        public const string Soft = Product.Name;

        public static void Run(string baseDir)
        {
            Win.DpiAware();
            Application.EnableVisualStyles();
            Application.Run(new MainForm(baseDir));
        }

        public static void Practice(string[] args)
        {
            Win.DpiAware();
            StandInOptions o = new StandInOptions();
            o.Presets = 60;
            foreach (string a in args ?? new string[0])
            {
                string[] kv = a.Split('=');
                int v = 0;
                if (kv.Length == 2) int.TryParse(kv[1], out v);
                switch (kv[0].ToLowerInvariant())
                {
                    case "presets": if (v > 2) o.Presets = v; break;
                    case "slots": if (v > 2) o.Slots = v; break;
                    case "question": o.Confirm = v; break;
                    case "stay": o.ManagerCloses = false; break;
                    case "keep": o.ResetTop = false; break;
                    case "glide": o.Smooth = true; break;
                    case "preselect": o.Preselect = v; break;
                    case "refuse": o.Refuse.Add(v); break;
                    case "used": o.Used.Add(v); break;
                }
            }
            Application.EnableVisualStyles();
            Application.Run(new PracticeForm(o));
        }
    }

    public sealed class MainForm : Form, IHost
    {
        const string S = App.Soft;
        const int DwellMs = 1500;

        readonly string dataDir, calPath, jobPath, logPath;
        Cal cal = new Cal();
        Job job = new Job();
        IntPtr anchor = IntPtr.Zero;
        IDesk desk;
        readonly IWorld w;
        Thread worker;
        volatile bool closing;
        readonly object gate = new object();     // the tests have no window: its work is done under this lock
        volatile int askResult = -2;
        bool running;

        readonly Label lblStatus = new Label(), lblGuide = new Label();
        readonly ProgressBar bar = new ProgressBar();
        readonly FlowLayoutPanel answers = new FlowLayoutPanel();
        readonly PictureBox pic = new PictureBox();
        readonly GroupBox grp = new GroupBox();
        readonly NumericUpDown nPreset = new NumericUpDown(), nLast = new NumericUpDown(), nSlot = new NumericUpDown(), nBank = new NumericUpDown();
        readonly CheckBox cReplace = new CheckBox(), cCheck = new CheckBox();
        readonly Button bCal = new Button(), bPlaces = new Button(), bLog = new Button(), bStart = new Button(), bStop = new Button();
        readonly ToolTip tips = new ToolTip();
        readonly System.Windows.Forms.Timer timer = new System.Windows.Forms.Timer();

        // pointing and clicking, watched by the timer
        string step = "";                    // "" none, "attach", or a step of the calibration
        Point lastPos, armPos;
        long stillSince;
        bool armed, wasDown;
        Pix hoverPix; Point hoverPos; IntPtr hoverRoot; long hoverAt;
        bool rested;                         // the last noted click had a picture of its place from before the click

        // the calibration in work: places from the top left corner of the window the user pointed at
        IntPtr wRoot, wDeep;
        Rectangle wHome;
        Cal wCal;
        Point wP1, wS1;
        List<Row> wRows, wTopRows;
        int wSlot;

        public MainForm(string baseDir) : this(baseDir, new RealWorld()) { }

        public MainForm(string baseDir, IWorld world)
        {
            w = world;
            dataDir = Path.Combine(baseDir, "data");
            try { Directory.CreateDirectory(dataDir); File.WriteAllText(Path.Combine(dataDir, "write.test"), "x"); File.Delete(Path.Combine(dataDir, "write.test")); }
            catch (Exception)
            {
                dataDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "MIDIMaster", "zenology-helper");
                Directory.CreateDirectory(dataDir);
            }
            calPath = Path.Combine(dataDir, "calibration.json");
            jobPath = Path.Combine(dataDir, "job.json");
            logPath = Path.Combine(dataDir, "log.txt");
            try { if (File.Exists(calPath)) cal = Cal.FromJson(File.ReadAllText(calPath)); } catch (Exception) { cal = new Cal(); }
            try { if (File.Exists(jobPath)) job = Job.FromJson(File.ReadAllText(jobPath)); } catch (Exception) { job = new Job(); }
            Build();
            ToControls();
            if (cal.Complete) Attach();
            else Guide("Click Calibrate. The helper learns the places while you write the first preset by hand.");
            SetStatus(cal.Complete ? "Calibrated " + cal.Made : "Not calibrated");
            timer.Interval = 10;
            timer.Tick += delegate { Tick(); };
            timer.Start();
        }

        // ---- the window ----
        void Build()
        {
            Text = S + " helper";
            AutoScaleDimensions = new SizeF(96f, 96f);
            AutoScaleMode = AutoScaleMode.Dpi;
            FormBorderStyle = FormBorderStyle.FixedSingle;
            MaximizeBox = false;
            StartPosition = FormStartPosition.Manual;
            Rectangle wa = Screen.PrimaryScreen.WorkingArea;
            ClientSize = new Size(400, 452);
            Location = new Point(wa.Right - Width - 12, wa.Top + 12);
            TopMost = true;
            Font = new Font("Segoe UI", 9f);

            lblStatus.SetBounds(12, 10, 376, 22);
            lblStatus.Font = new Font("Segoe UI", 10f, FontStyle.Bold);
            lblGuide.SetBounds(12, 36, 376, 104);
            bar.SetBounds(12, 142, 376, 6);
            bar.Maximum = DwellMs;
            answers.SetBounds(8, 150, 384, 34);
            answers.WrapContents = false;
            pic.SetBounds(12, 188, 376, 200);
            pic.SizeMode = PictureBoxSizeMode.Normal;
            pic.BorderStyle = BorderStyle.FixedSingle;
            pic.Visible = false;

            grp.Text = "Job";
            grp.SetBounds(12, 188, 376, 168);
            Field(nPreset, "Next preset", 12, 24, 1, 9999, "The number of the next preset in the list. 1 is the first row.");
            Field(nLast, "Last preset", 196, 24, 0, 9999, "The helper stops after this preset. 0: it stops at the end of the list.");
            Field(nSlot, "Next slot", 12, 56, 1, 2048, "The slot of the user bank that takes the next preset.");
            Field(nBank, "Slots in a bank", 196, 56, 1, 2048, "The helper stops when the next slot is above this number. " + S + " takes 2,048 tones or less in a bank.");
            cReplace.Text = "Replace used slots";
            cReplace.SetBounds(12, 94, 350, 22);
            tips.SetToolTip(cReplace, "Unticked: the helper asks before it writes to a slot that is not free.");
            cCheck.Text = "Stop after 3 presets for a check";
            cCheck.SetBounds(12, 120, 350, 22);
            cCheck.Checked = true;
            tips.SetToolTip(cCheck, "The helper stops after 3 presets, so that you can look at the slots.");
            grp.Controls.Add(cReplace);
            grp.Controls.Add(cCheck);

            Btn(bCal, "Calibrate", 12, 366, 118, 28, delegate { StartWizard(); });
            Btn(bPlaces, "Show places", 141, 366, 118, 28, delegate { ShowPlaces(); });
            Btn(bLog, "Open log", 270, 366, 118, 28, delegate { OpenLog(); });
            Btn(bStart, "Start", 12, 404, 247, 36, delegate { Start(); });
            Btn(bStop, "Stop", 270, 404, 118, 36, delegate { StopRun(); });
            bStart.Font = new Font("Segoe UI", 10f, FontStyle.Bold);
            bStop.Enabled = false;
            tips.SetToolTip(bCal, "The helper notes where the list, WRITE and the slots are in " + S + "'s window.");
            tips.SetToolTip(bPlaces, "The pointer goes to each noted place. Nothing is clicked.");
            tips.SetToolTip(bStop, "Esc and a move of the mouse stop the helper too.");
            Controls.AddRange(new Control[] { lblStatus, lblGuide, bar, answers, grp, pic });
            FormClosing += delegate { closing = true; timer.Stop(); if (desk != null) desk.Stop(); };
            Shown += delegate { Rectangle area = Screen.PrimaryScreen.WorkingArea; Location = new Point(area.Right - Width - 12, area.Top + 12); };
        }

        void Field(NumericUpDown n, string label, int x, int y, int min, int max, string tip)
        {
            Label l = new Label();
            l.Text = label;
            l.SetBounds(x, y + 3, 96, 20);
            n.SetBounds(x + 98, y, 70, 23);
            n.Minimum = min; n.Maximum = max;
            tips.SetToolTip(n, tip);
            tips.SetToolTip(l, tip);
            grp.Controls.Add(l);
            grp.Controls.Add(n);
        }

        void Btn(Button b, string text, int x, int y, int wd, int ht, EventHandler click)
        {
            b.Text = text;
            b.SetBounds(x, y, wd, ht);
            b.Click += click;
            Controls.Add(b);
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing) { closing = true; timer.Dispose(); tips.Dispose(); if (pic.Image != null) pic.Image.Dispose(); }
            base.Dispose(disposing);
        }

        /// <summary>For the tests: waits until the run has ended.</summary>
        public bool WaitRun(int ms)
        {
            Thread t = worker;
            return t == null || t.Join(ms);
        }

        void SetStatus(string s) { lblStatus.Text = s; }

        void Guide(string s) { lblGuide.Text = s; }

        string[] choiceNames;
        Action<int> choiceAction;

        /// <summary>For the tests: the answer buttons that show now, and a click on one of them.</summary>
        public string[] ChoiceNames { get { return choiceNames ?? new string[0]; } }

        public bool Choose(string name)
        {
            lock (gate)
            {
                string[] n = choiceNames;
                Action<int> a = choiceAction;
                if (n == null || a == null) return false;
                for (int i = 0; i < n.Length; i++) if (n[i] == name) { a(i); return true; }
                return false;
            }
        }

        public string GuideText { get { return lblGuide.Text; } }
        public string StatusText { get { return lblStatus.Text; } }
        public string StepName { get { return step; } }
        public bool Running { get { return running; } }
        public Job TheJob { get { return job; } }
        public Cal TheCal { get { return cal; } }
        public void SetJob(int preset, int last, int slot, bool replace, bool check)
        {
            nPreset.Value = preset; nLast.Value = last; nSlot.Value = slot; cReplace.Checked = replace; cCheck.Checked = check;
        }

        void Choices(string[] names, Action<int> chosen)
        {
            choiceNames = names; choiceAction = chosen;
            answers.Controls.Clear();
            if (names == null) return;
            for (int i = 0; i < names.Length; i++)
            {
                int k = i;
                Button b = new Button();
                b.Text = names[i];
                b.AutoSize = true;
                b.AutoSizeMode = AutoSizeMode.GrowAndShrink;
                b.Padding = new Padding(6, 1, 6, 1);
                b.Click += delegate { chosen(k); };
                answers.Controls.Add(b);
            }
        }

        void ToControls()
        {
            nPreset.Value = Math.Max(1, Math.Min(9999, job.Preset));
            nLast.Value = Math.Max(0, Math.Min(9999, job.Last));
            nSlot.Value = Math.Max(1, Math.Min(2048, job.Slot));
            nBank.Value = Math.Max(1, Math.Min(2048, job.BankSize));
            cReplace.Checked = job.Replace;
        }

        void FromControls()
        {
            int slot = (int)nSlot.Value, preset = (int)nPreset.Value;
            if (slot != job.Slot || preset != job.Preset) job.RedoSlot = 0;
            job.Preset = preset; job.Last = (int)nLast.Value; job.Slot = slot; job.BankSize = (int)nBank.Value;
            job.Replace = cReplace.Checked; job.Check = cCheck.Checked ? 3 : 0;
        }

        void Busy(bool on)
        {
            running = on;
            bStart.Enabled = !on; bCal.Enabled = !on; bPlaces.Enabled = !on; grp.Enabled = !on; bStop.Enabled = on;
        }

        // ---- IHost: called by the run, from its own thread ----
        void Ui(MethodInvoker m)
        {
            if (closing || IsDisposed) return;
            if (!IsHandleCreated) { lock (gate) m(); return; }     // the tests: no window on the screen
            try { BeginInvoke(m); } catch (Exception) { }
        }

        public void Status(string text) { Ui(delegate { SetStatus(text); }); }

        public void Log(string line)
        {
            lock (logPath)
            {
                try { File.AppendAllText(logPath, DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + "  " + line + "\r\n"); } catch (Exception) { }
            }
        }

        public void Save(Job j)
        {
            try { File.WriteAllText(jobPath, j.ToJson()); } catch (Exception) { }
            int p = j.Preset, s = j.Slot;
            bool r = j.Replace;
            Ui(delegate { nPreset.Value = Math.Min(9999, p); nSlot.Value = Math.Min(2048, s); cReplace.Checked = r; });
        }

        public int Ask(string text, string[] names)
        {
            askResult = -2;
            Ui(delegate
            {
                Guide(text);
                Choices(names, delegate(int i)
                {
                    Choices(null, null);
                    Guide("Take your hand off the mouse. Esc or a move of the mouse stops the helper.");
                    askResult = i;
                });
                w.Sound(1);
                Activate();
            });
            while (askResult == -2)
            {
                if (closing) return -1;
                Thread.Sleep(50);
            }
            return askResult;
        }

        // ---- a run ----
        List<KeyValuePair<string, Rectangle>> Places(Cal c)
        {
            List<KeyValuePair<string, Rectangle>> l = new List<KeyValuePair<string, Rectangle>>();
            l.Add(new KeyValuePair<string, Rectangle>("First preset", new Rectangle(c.Presets.X, c.Presets.Y, c.Presets.W, c.Presets.H)));
            if (c.NameW > 0) l.Add(new KeyValuePair<string, Rectangle>("Name of the preset", new Rectangle(c.NameX, c.NameY, c.NameW, c.NameH)));
            l.Add(new KeyValuePair<string, Rectangle>("WRITE", MarkRect(c.Write)));
            l.Add(new KeyValuePair<string, Rectangle>("First slot", new Rectangle(c.Slots.X, c.Slots.Y, c.Slots.W, c.Slots.H)));
            l.Add(new KeyValuePair<string, Rectangle>("Write button of the Manager", MarkRect(c.Store)));
            int n = 1;
            foreach (ClickCal k in c.After) if (k.Dialog == null) l.Add(new KeyValuePair<string, Rectangle>("After the write: click " + n++, MarkRect(k)));
            return l;
        }

        static Rectangle MarkRect(ClickCal k)
        {
            if (k.M != null) return Rectangle.Union(new Rectangle(k.M.X, k.M.Y, k.M.Wd, k.M.Ht), new Rectangle(k.X, k.Y, 1, 1));
            return new Rectangle(k.X - 2, k.Y - 2, 4, 4);
        }

        // This window must not lie on a place that the helper reads or clicks.
        bool OutOfTheWay(Rectangle home, Cal c)
        {
            List<Rectangle> need = new List<Rectangle>();
            foreach (KeyValuePair<string, Rectangle> p in Places(c)) need.Add(new Rectangle(home.X + p.Value.X, home.Y + p.Value.Y, p.Value.Width, p.Value.Height));
            Func<Rectangle, bool> free = delegate(Rectangle b) { foreach (Rectangle r in need) if (r.IntersectsWith(b)) return false; return true; };
            if (free(Bounds)) return true;
            foreach (Screen sc in Screen.AllScreens)
            {
                Rectangle wa = sc.WorkingArea;
                Point[] tries = {
                    new Point(home.Right + 8, home.Top), new Point(home.Left - Width - 8, home.Top), new Point(home.Left, home.Bottom + 8), new Point(home.Left, home.Top - Height - 8),
                    new Point(wa.Right - Width - 8, wa.Top + 8), new Point(wa.Left + 8, wa.Top + 8), new Point(wa.Right - Width - 8, wa.Bottom - Height - 8), new Point(wa.Left + 8, wa.Bottom - Height - 8) };
                foreach (Point t in tries)
                {
                    Rectangle b = new Rectangle(t, Size);
                    if (wa.Contains(b) && free(b)) { Location = t; return true; }
                }
            }
            return false;
        }

        bool AnchorOk()
        {
            if (anchor == IntPtr.Zero || !w.Alive(anchor)) return false;
            Rectangle c = w.Client(anchor);
            return Cal.Kind(w.ClassOf(anchor)) == Cal.Kind(cal.WinClass) && c.Width == cal.WinW && c.Height == cal.WinH;
        }

        // The window that holds the calibrated places: from the window under the pointer up to the one with the noted class and size.
        IntPtr FindAnchor(Point screen)
        {
            IntPtr x = w.At(screen);
            IntPtr root = w.Root(x);
            for (int i = 0; i < 64 && x != IntPtr.Zero; i++)
            {
                Rectangle c = w.Client(x);
                if (Cal.Kind(w.ClassOf(x)) == Cal.Kind(cal.WinClass) && c.Width == cal.WinW && c.Height == cal.WinH) return x;
                if (x == root) break;
                x = w.Parent(x);
            }
            return IntPtr.Zero;
        }

        void Attach()
        {
            anchor = IntPtr.Zero;
            step = "attach";
            Arm();
            Guide("Point at " + S + ". Hold the mouse still for 2 s.");
        }

        public void Start()
        {
            if (running || IsWizard) return;
            if (!cal.Complete) { Guide("Click Calibrate first."); return; }
            if (!AnchorOk()) { Attach(); return; }
            FromControls();
            if (cal.Slots.FreeProf == null && !job.Replace)
            {
                Guide("On this screen the helper cannot see whether a slot is used. If slots " + job.Slot + " and up are free, tick Replace used slots. Then click Start.");
                return;
            }
            if (job.Last > 0 && job.Preset > job.Last) { Guide("Next preset is above Last preset. Change one of them."); return; }
            if (!OutOfTheWay(w.Client(anchor), cal)) { Guide("Move this window. It covers a place of " + S + " that the helper needs. Then click Start."); return; }
            step = "";
            Choices(null, null);
            pic.Visible = false; grp.Visible = true;
            Busy(true);
            Guide("Take your hand off the mouse. Esc or a move of the mouse stops the helper.");
            Save(job);
            Log("start: preset " + job.Preset + ", slot " + job.Slot + (job.Last > 0 ? ", last preset " + job.Last : ""));
            desk = w.Desk(anchor, cal.T);
            Job j = job;
            Cal c = cal;
            IDesk d = desk;
            worker = new Thread(delegate()
            {
                string end = null, err = null;
                try
                {
                    d.Resume();
                    Runner r = new Runner(d, c, j, this);
                    end = r.Run();
                }
                catch (StopException e) { err = e.Message; }
                catch (HelperException e) { err = e.Message; }
                catch (Exception e) { err = "The helper stopped: " + e.Message; }
                try { File.WriteAllText(calPath, c.ToJson()); } catch (Exception) { }
                Log(end != null ? "end: " + end : "stop: " + err);
                Save(j);
                Ui(delegate { Finished(end, err); });
            });
            worker.IsBackground = true;
            worker.Start();
        }

        public void StopRun()
        {
            if (desk != null) desk.Stop();
            if (askResult == -2 && running) askResult = -1;
        }

        void Finished(string end, string err)
        {
            Busy(false);
            Choices(null, null);
            ToControls();
            Activate();
            w.Sound(0);
            int next = job.Preset, slot = job.Slot;
            if (end == "check")
            {
                SetStatus("Check the 3 presets");
                Guide("Look at slots " + (slot - 3) + " to " + (slot - 1) + " in " + S + ": click WRITE there. They must hold presets " + (next - 3) + " to " + (next - 1)
                    + ". Then show the list of presets at its top again.");
                Choices(new string[] { "Correct: go on", "Not correct" }, delegate(int i)
                {
                    Choices(null, null);
                    if (i == 0) { cCheck.Checked = false; Start(); }
                    else Guide("Click Calibrate and do the steps again. The slots of the 3 presets can be used again: set Next preset and Next slot.");
                });
            }
            else if (end == "done" || end == "end")
            {
                SetStatus("Done: " + job.Written + " presets written" + (job.Skipped > 0 ? ", " + job.Skipped + " skipped" : ""));
                Guide("The last slot is " + (slot - 1) + ". Look at it: the helper does not check the last preset. To export the bank: click WRITE, EXPORT, For Plug-in in " + S + ". Open the .bin file on the Sound files page of MIDIMaster.");
            }
            else if (end == "full")
            {
                SetStatus("The user bank is full");
                Guide("Export the bank in " + S + ": EXPORT, For Plug-in. Then click NEW and select the new bank. Show the list of presets at its top. Click Start.");
                job.Slot = 1; job.RedoSlot = 0;
                ToControls();
                Save(job);
            }
            else
            {
                SetStatus("Stopped at preset " + next);
                Guide((err ?? "") + " To go on: show the list of presets at its top, then click Start.");
            }
        }

        public void ShowPlaces()
        {
            if (running || IsWizard) return;
            if (!cal.Complete) { Guide("Click Calibrate first."); return; }
            if (!AnchorOk()) { Attach(); return; }
            if (!OutOfTheWay(w.Client(anchor), cal)) { Guide("Move this window. It covers a place of " + S + " that the helper needs."); return; }
            Busy(true);
            Guide("The pointer goes to each place. Nothing is clicked. Esc stops.");
            desk = w.Desk(anchor, cal.T);
            IDesk d = desk;
            Cal c = cal;
            worker = new Thread(delegate()
            {
                string err = null;
                try
                {
                    d.Resume();
                    foreach (KeyValuePair<string, Rectangle> p in Places(c))
                    {
                        int x = p.Value.X + p.Value.Width / 2, y = p.Value.Y + p.Value.Height / 2;
                        if (p.Key == "First preset") { x = c.Presets.X + c.Presets.ClickX; y = c.Presets.Y + (int)(c.Presets.Top0 + c.Presets.RowH / 3); }
                        if (p.Key == "First slot") { x = c.Slots.X + c.Slots.ClickX; y = c.Slots.Y + (int)(c.Slots.Top0 + c.Slots.RowH / 3); }
                        if (p.Key == "WRITE") { x = c.Write.X; y = c.Write.Y; }
                        if (p.Key.StartsWith("Write button")) { x = c.Store.X; y = c.Store.Y; }
                        Status(p.Key);
                        d.Move(x, y);
                        d.Sleep(1400);
                    }
                }
                catch (StopException e) { err = e.Message; }
                catch (HelperException e) { err = e.Message; }
                Ui(delegate { Busy(false); Activate(); SetStatus("Places shown"); Guide(err ?? "These are the places of the calibration. If one is wrong, click Calibrate."); });
            });
            worker.IsBackground = true;
            worker.Start();
        }

        void OpenLog()
        {
            try
            {
                if (!File.Exists(logPath)) File.WriteAllText(logPath, "");
                Process.Start("notepad.exe", "\"" + logPath + "\"");
            }
            catch (Exception) { Guide("The log is the file " + logPath); }
        }

        // ---- pointing and clicking ----
        bool IsWizard { get { return step != "" && step != "attach"; } }

        void Arm()
        {
            armPos = w.Cursor();
            armed = false;
            stillSince = w.Now();
            bar.Value = 0;
        }

        bool Mine(IntPtr root) { return root == IntPtr.Zero || w.Pid(root) == w.MyPid; }

        bool Pointing { get { return step == "attach" || step == "win" || step == "name" || step == "p1" || step == "p2" || step == "s1" || step == "s2"; } }
        bool Clicking { get { return step == "pclick" || step == "write" || step == "slot" || step == "store" || step == "after"; } }

        public void Tick()
        {
            if (running || step == "") { wasDown = w.LeftDown(); return; }
            long now = w.Now();
            Point cur = w.Cursor();
            IntPtr root = w.Root(w.At(cur));
            bool down = w.LeftDown();
            if (Math.Abs(cur.X - lastPos.X) > 2 || Math.Abs(cur.Y - lastPos.Y) > 2) { lastPos = cur; stillSince = now; }
            if (Math.Abs(cur.X - armPos.X) > 8 || Math.Abs(cur.Y - armPos.Y) > 8) armed = true;

            if (IsWizard && step != "prep" && step != "win" && wRoot != IntPtr.Zero && w.Client(wRoot) != wHome)
            {
                EndWizard(S + "'s window moved or changed its size. Click Calibrate and start again.");
                return;
            }

            if (Pointing)
            {
                bool ok = !Mine(root) && !down && armed && (step == "attach" || step == "win" || (root == wRoot && wHome.Contains(cur)));
                long still = ok ? now - stillSince : 0;
                bar.Value = (int)Math.Max(0, Math.Min(DwellMs, still));
                if (ok && still >= DwellMs)
                {
                    w.Sound(0);
                    Arm();
                    Pointed(cur);
                }
            }
            else if (Clicking)
            {
                bar.Value = 0;
                // The look of the place under a resting pointer: what the helper compares before it clicks there itself.
                if (!down && !Mine(root) && now - stillSince >= 80 && (hoverPix == null || hoverPos != cur || now - hoverAt > 150))
                {
                    Rectangle c = w.Client(root);
                    if (c.Contains(cur) && c.Width >= Mark.W && c.Height >= Mark.H)
                    {
                        Mark m = Calib.MarkAt(cur.X - c.X, cur.Y - c.Y, c.Width, c.Height);
                        try { hoverPix = w.Grab(c.X + m.X, c.Y + m.Y, m.Wd, m.Ht); hoverPos = cur; hoverRoot = root; hoverAt = now; } catch (Exception) { hoverPix = null; }
                    }
                }
                if (down && !wasDown && !Mine(root)) Clicked(cur, root);
            }
            wasDown = down;
        }

        ClickCal MakeClick(Point cur, IntPtr root, string name)
        {
            Rectangle c = w.Client(root);
            ClickCal k = new ClickCal();
            rested = false;
            k.Name = name;
            k.X = cur.X - c.X; k.Y = cur.Y - c.Y;
            if (c.Width >= Mark.W && c.Height >= Mark.H)
            {
                k.M = Calib.MarkAt(k.X, k.Y, c.Width, c.Height);
                Pix p = null;
                rested = hoverPix != null && hoverRoot == root && Math.Abs(hoverPos.X - cur.X) <= 2 && Math.Abs(hoverPos.Y - cur.Y) <= 2 && hoverPix.W == k.M.Wd;
                if (rested) p = hoverPix;
                else try { p = w.Grab(c.X + k.M.X, c.Y + k.M.Y, k.M.Wd, k.M.Ht); } catch (Exception) { }
                if (p != null) k.M.D = p.D; else k.M = null;
            }
            if (root != wRoot) k.Dialog = w.ClassOf(root);
            return k;
        }

        // ---- the calibration ----
        public void StartWizard()
        {
            if (running) return;
            wCal = new Cal();
            wCal.T = cal.T;
            wRoot = IntPtr.Zero;
            grp.Visible = false; pic.Visible = false;
            SetStatus("Calibration");
            step = "prep";
            Guide("Prepare " + S + ". Make a new user bank: click WRITE, then NEW. Click BROWSE. Select the pack in the BANK list. The list of presets must be at its top.");
            Choices(new string[] { "Next", "Cancel" }, delegate(int i) { if (i == 0) Go("win"); else EndWizard(null); });
        }

        void EndWizard(string why)
        {
            step = "";
            Choices(null, null);
            pic.Visible = false; grp.Visible = true;
            bar.Value = 0;
            SetStatus(cal.Complete ? "Calibrated " + cal.Made : "Not calibrated");
            Guide(why ?? (cal.Complete ? "The calibration is as it was." : "Click Calibrate."));
        }

        void Go(string s)
        {
            step = s;
            Arm();
            hoverPix = null;
            pic.Visible = false;
            string[] cancel = { "Cancel" };
            Action<int> stop = delegate { EndWizard(null); };
            switch (s)
            {
                case "win":
                    Guide("Point at " + S + ". Hold the mouse still for 2 s."); Choices(cancel, stop); break;
                case "name":
                    Guide("Point at the number in front of the preset's name, at the top of " + S + ". Hold still."); Choices(cancel, stop); break;
                case "p1":
                    Guide("Point at the top left corner of the first row of the list of presets. Hold still."); Choices(cancel, stop); break;
                case "p2":
                    Guide("Point at the bottom right corner of the list. Stay left of the scroll bar. Hold still."); Choices(cancel, stop); break;
                case "pclick":
                    Guide("Rest the pointer on the first preset of the list. Then click it."); Choices(cancel, stop); break;
                case "write":
                    Guide("Rest the pointer on WRITE. Then click it."); Choices(cancel, stop); break;
                case "s1":
                    Guide("The Manager shows. The user bank for the presets must be selected at the left. The slot list must be at its top. Point at the top left corner of slot 001. Hold still."); Choices(cancel, stop); break;
                case "s2":
                    Guide("Point at the bottom right corner of the slot list. Stay left of the scroll bar. Hold still."); Choices(cancel, stop); break;
                case "slot":
                    Guide("Click the slot for the first preset. It must be free. If " + S + " shows it as selected already, do not click it: click Next here.");
                    Choices(new string[] { "Next", "Cancel" }, delegate(int i)
                    {
                        if (i != 0) { EndWizard(null); return; }
                        wSlot = -1;
                        foreach (Row r in wRows) if (Rows.IsMarked(r, wRows)) { wSlot = r.Index; break; }
                        if (wSlot < 0) { Guide("The helper sees no selected slot. Click the slot for the first preset."); return; }
                        Go("store");
                    });
                    break;
                case "store":
                    Guide("Slot " + (wSlot + 1) + " takes the first preset. Rest the pointer on the Write button above the slot list. Then click it."); Choices(cancel, stop); break;
                case "after":
                    Guide("If " + S + " asks a question, rest the pointer on its answer, then click it. The list of presets must show as before the write. If it does not, click what brings it back, in the same way. Then click Done here.");
                    Choices(new string[] { "Done", "Cancel" }, delegate(int i) { if (i == 0) FinishWizard(); else EndWizard(null); });
                    break;
            }
        }

        Rectangle StripFrom(Point a, Point b)
        {
            int y = Math.Max(0, a.Y - 5);
            return new Rectangle(a.X, y, b.X - a.X, b.Y - y);
        }

        // A list from its two corners; the picture shows what the helper took for rows.
        bool BuildList(string name, Point a, Point b, out ListCal list)
        {
            list = null;
            Rectangle r = StripFrom(a, b);
            if (r.Width < 60 || r.Height < 60) { Guide("The second corner must be right of the first and below it. Point at the two corners again."); return false; }
            Rectangle scr = new Rectangle(wHome.X + r.X, wHome.Y + r.Y, r.Width, r.Height);
            if (scr.IntersectsWith(Bounds)) { Guide("Move this window off the list. Then point at the two corners again."); return false; }
            Pix p;
            try { p = w.Grab(scr.X, scr.Y, scr.Width, scr.Height); }
            catch (Exception) { Guide("The screen cannot be read now. Point at the two corners again."); return false; }
            string why;
            list = Calib.BuildList(name, p, r.X, r.Y, out wRows, out why);
            if (list == null)
            {
                Guide(why == "uneven" ? "The rows there are not evenly spaced. Point at the two corners again: only rows, no title line, no scroll bar."
                    : "The helper cannot see rows there. Point at the two corners again: only rows, no scroll bar.");
                return false;
            }
            // the top left part, with a line through each row the helper found
            int pw = Math.Min(p.W, pic.ClientSize.Width), ph = Math.Min(p.H, pic.ClientSize.Height);
            Bitmap bmp = Win.ToBitmap(p.Crop(0, 0, pw, ph));
            using (Graphics g = Graphics.FromImage(bmp))
            using (Pen pen = new Pen(Color.FromArgb(255, 80, 60)))
            using (SolidBrush br = new SolidBrush(Color.FromArgb(255, 80, 60)))
            using (Font f = new Font("Segoe UI", 7f))
                foreach (Row row in wRows)
                {
                    if (row.Mid >= ph) break;
                    g.DrawLine(pen, 0, row.Mid, pw, row.Mid);
                    g.DrawString((row.Index + 1).ToString(), f, br, pw - 26, row.Top - 2);
                }
            if (pic.Image != null) pic.Image.Dispose();
            pic.Image = bmp;
            pic.Visible = true;
            return true;
        }

        void Pointed(Point cur)
        {
            if (step == "attach")
            {
                IntPtr a = FindAnchor(cur);
                if (a == IntPtr.Zero) { Guide("This window does not fit the calibration. Point at " + S + " again, or click Calibrate."); return; }
                anchor = a;
                step = "";
                bar.Value = 0;
                SetStatus("Ready");
                Guide("Window: " + Short(w.Title(w.Root(a))) + ". Show the list of presets at its top. Then click Start.");
                return;
            }
            if (step == "win")
            {
                wRoot = w.Root(w.At(cur));
                wHome = w.Client(wRoot);
                if (wHome.Width < 200 || wHome.Height < 150) { Guide("That is not a window of " + S + ". Point at " + S + " again."); return; }
                SetStatus("Calibration: " + Short(w.Title(wRoot)));
                Go("name");
                return;
            }
            Point p = new Point(cur.X - wHome.X, cur.Y - wHome.Y);
            if (step == "name") { Calib.NameBox(wCal, p.X, p.Y, wHome.Width, wHome.Height); Go("p1"); }
            else if (step == "p1") { wP1 = p; Go("p2"); }
            else if (step == "s1") { wS1 = p; Go("s2"); }
            else if (step == "p2" || step == "s2")
            {
                bool slots = step == "s2";
                ListCal l;
                if (!BuildList(slots ? "The slot list" : "The list of presets", slots ? wS1 : wP1, p, out l)) { step = slots ? "s1" : "p1"; Arm(); return; }
                if (slots) { Rows.LearnFree(l, wRows); wCal.Slots = l; } else { wCal.Presets = l; wTopRows = wRows; }
                step = slots ? "sOk" : "pOk";
                Guide("The helper sees " + wRows.Count + " rows. The picture must show one line through each row, and number 1 at the first row."
                    + (slots ? (l.FreeProf != null ? " Free slots: seen." : " Free slots: not seen. The helper cannot tell a used slot from a free one here.") : ""));
                Choices(new string[] { "Correct", "Again", "Cancel" }, delegate(int i)
                {
                    if (i == 0) Go(slots ? "slot" : "pclick");
                    else if (i == 1) Go(slots ? "s1" : "p1");
                    else EndWizard(null);
                });
            }
        }

        static string Short(string s) { return s.Length > 40 ? s.Substring(0, 40) : s; }

        static int RowAt(List<Row> rows, int y)
        {
            foreach (Row r in rows) if (y >= r.Top - 3 && y < r.Bottom + 3) return r.Index;
            return -1;
        }

        void Clicked(Point cur, IntPtr root)
        {
            if (wRoot == IntPtr.Zero) return;
            bool inside = root == wRoot && wHome.Contains(cur);
            bool sameApp = w.Pid(root) == w.Pid(wRoot);
            Point p = new Point(cur.X - wHome.X, cur.Y - wHome.Y);
            if (step == "pclick")
            {
                if (!inside) return;
                ListCal l = wCal.Presets;
                if (p.X < l.X || p.X >= l.X + l.W || RowAt(wRows, p.Y - l.Y) != 0)
                {
                    Go("p1");
                    Guide("That click was not on row 1 of the picture. Point at the top left corner of the first row again. Hold still.");
                    return;
                }
                l.ClickX = p.X - l.X;
                Go("write");
            }
            else if (step == "write")
            {
                if (!inside) return;
                ClickCal k = MakeClick(cur, root, "WRITE");
                if (k.M == null || !rested)
                {
                    Guide("The helper did not see WRITE before the click. Show the list of presets again. Rest the pointer on WRITE for 1 s. Then click it.");
                    return;
                }
                wCal.Write = k;
                wDeep = w.At(cur);
                Go("s1");
            }
            else if (step == "slot")
            {
                if (!inside) return;
                ListCal l = wCal.Slots;
                int i = p.X >= l.X && p.X < l.X + l.W ? RowAt(wRows, p.Y - l.Y) : -1;
                if (i < 0) { Guide("That click was not on a slot of the picture. Click the slot for the first preset."); return; }
                l.ClickX = p.X - l.X;
                wSlot = i;
                Go("store");
            }
            else if (step == "store")
            {
                if (!inside) return;
                wCal.Store = MakeClick(cur, root, "Write");
                wCal.Store.M = null;         // its text changes with every preset
                Go("after");
            }
            else if (step == "after")
            {
                if (!sameApp || (!inside && root == wRoot)) return;
                if (wCal.After.Count >= 4) return;
                ClickCal k = MakeClick(cur, root, "after " + (wCal.After.Count + 1));
                if (k.M == null || !rested) { Guide("The helper did not see that place before the click. Click Cancel and calibrate again. Rest the pointer for 1 s before each click."); return; }
                wCal.After.Add(k);
                Guide("Noted: " + wCal.After.Count + (wCal.After.Count == 1 ? " click" : " clicks") + ". When the list of presets shows again, click Done here.");
            }
        }

        // The list of presets as it was before the write: the same rows at the same places.
        bool ListIsBack()
        {
            ListCal l = wCal.Presets;
            if (l == null || wTopRows == null) return true;
            List<Row> now;
            try { now = Rows.Find(w.Grab(wHome.X + l.X, wHome.Y + l.Y, l.W, l.H)); }
            catch (Exception) { return true; }
            int same = 0;
            foreach (Row a in wTopRows)
                foreach (Row b in now)
                    if (Math.Abs(a.Top - b.Top) <= 1) { if (a.Hash == b.Hash) same++; break; }
            return same * 2 >= wTopRows.Count;
        }

        void FinishWizard()
        {
            if (!ListIsBack())
            {
                Guide("The list of presets does not show as before the write. Show it at its top. If that needs a click, rest the pointer on the place first. Then click Done here.");
                return;
            }
            // The window that holds all places: the deepest one from WRITE upwards. Its class and size are checked at every start.
            List<Rectangle> need = new List<Rectangle>();
            foreach (KeyValuePair<string, Rectangle> p in Places(wCal)) need.Add(new Rectangle(wHome.X + p.Value.X, wHome.Y + p.Value.Y, p.Value.Width, p.Value.Height));
            IntPtr pick = wRoot, a = wDeep;
            for (int i = 0; i < 64 && a != IntPtr.Zero; i++)
            {
                Rectangle c = w.Client(a);
                bool all = true;
                foreach (Rectangle r in need) if (!c.Contains(r)) { all = false; break; }
                if (all) { pick = a; break; }
                if (a == wRoot) break;
                a = w.Parent(a);
            }
            Rectangle home = w.Client(pick);
            wCal.Shift(wHome.X - home.X, wHome.Y - home.Y);
            wCal.WinClass = w.ClassOf(pick); wCal.WinW = home.Width; wCal.WinH = home.Height;
            wCal.Made = DateTime.Now.ToString("yyyy-MM-dd HH:mm");
            if (!wCal.Complete) { EndWizard("The calibration is not complete. Click Calibrate and do all steps."); return; }
            cal = wCal;
            anchor = pick;
            try { File.WriteAllText(calPath, cal.ToJson()); } catch (Exception) { }
            job = new Job();
            job.Preset = 2; job.Slot = wSlot + 2; job.BankSize = (int)nBank.Value; job.Last = (int)nLast.Value;
            Log("calibrated: window " + cal.WinW + " x " + cal.WinH + ", preset 1 written by hand to slot " + (wSlot + 1));
            Save(job);
            ToControls();
            cCheck.Checked = true;
            step = "";
            Choices(null, null);
            pic.Visible = false; grp.Visible = true;
            SetStatus("Ready");
            Guide("Calibration saved. Preset 1 is in slot " + (wSlot + 1) + ". Show the list of presets at its top. Click Start: the helper writes 3 presets, then you check them.");
        }
    }
}
