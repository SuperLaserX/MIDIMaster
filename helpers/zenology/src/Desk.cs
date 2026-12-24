// The real window: pointer, wheel and pictures through the ordinary Windows input and screen functions.
// Nothing here reads another program's memory or files; the only things read are pixels of the one window the user
// pointed at, and they stay in memory.
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

namespace ZenHelper
{
    public static class Win
    {
        [StructLayout(LayoutKind.Sequential)]
        public struct POINT { public int X, Y; }

        [StructLayout(LayoutKind.Sequential)]
        public struct RECT { public int Left, Top, Right, Bottom; }

        [StructLayout(LayoutKind.Sequential)]
        public struct MOUSEINPUT { public int dx, dy; public uint mouseData, dwFlags, time; public IntPtr dwExtraInfo; }

        // Mouse input only: on 64-bit Windows this is 40 bytes, the size the system wants for any input.
        [StructLayout(LayoutKind.Sequential)]
        public struct INPUT { public uint type; public MOUSEINPUT mi; }

        [DllImport("user32.dll")] static extern bool GetCursorPos(out POINT p);
        [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
        [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(POINT p);
        [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint flags);
        [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr h, out RECT r);
        [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr h, ref POINT p);
        [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);
        [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
        [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
        [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
        [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
        [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int max);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int max);
        [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
        [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint n, INPUT[] inputs, int size);
        [DllImport("user32.dll")] static extern int GetSystemMetrics(int index);
        [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
        [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr value);
        [DllImport("shcore.dll")] static extern int SetProcessDpiAwareness(int value);
        [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr value);

        public const int VK_ESCAPE = 0x1B, VK_LBUTTON = 0x01, VK_RBUTTON = 0x02;
        const uint LEFTDOWN = 0x0002, LEFTUP = 0x0004, RIGHTDOWN = 0x0008, RIGHTUP = 0x0010, WHEEL = 0x0800;

        /// <summary>Windows is set for a left-handed mouse: the button that clicks is the other one.</summary>
        public static bool Swapped { get { return GetSystemMetrics(23) != 0; } }

        /// <summary>The button that clicks is down.</summary>
        public static bool ClickDown() { return KeyDown(Swapped ? VK_RBUTTON : VK_LBUTTON); }

        /// <summary>Positions in real screen pixels on every monitor. Call before the first window is made.</summary>
        public static string DpiAware()
        {
            string how = "as set";
            try { if (SetProcessDpiAwarenessContext(new IntPtr(-4))) how = "per monitor 2"; } catch (Exception) { }
            if (how == "as set") try { if (SetProcessDpiAwareness(2) == 0) how = "per monitor"; } catch (Exception) { }
            if (how == "as set") try { if (SetProcessDPIAware()) how = "system"; } catch (Exception) { }
            DpiThread();
            return how;
        }

        /// <summary>Where the process was set another way before: at least this thread works in real screen pixels.</summary>
        public static void DpiThread()
        {
            try { SetThreadDpiAwarenessContext(new IntPtr(-4)); } catch (Exception) { }
        }

        public static int InputSize { get { return Marshal.SizeOf(typeof(INPUT)); } }

        public static Point Cursor()
        {
            POINT p;
            GetCursorPos(out p);
            return new Point(p.X, p.Y);
        }

        public static void SetCursor(int x, int y) { SetCursorPos(x, y); }

        public static bool KeyDown(int key) { return (GetAsyncKeyState(key) & 0x8000) != 0; }

        public static IntPtr At(Point p)
        {
            POINT q; q.X = p.X; q.Y = p.Y;
            return WindowFromPoint(q);
        }

        public static IntPtr Root(IntPtr h) { return h == IntPtr.Zero ? IntPtr.Zero : GetAncestor(h, 2); }

        public static IntPtr Parent(IntPtr h) { return h == IntPtr.Zero ? IntPtr.Zero : GetAncestor(h, 1); }

        /// <summary>The inside of a window, in screen pixels.</summary>
        public static Rectangle Client(IntPtr h)
        {
            RECT r;
            if (h == IntPtr.Zero || !GetClientRect(h, out r)) return Rectangle.Empty;
            POINT p; p.X = 0; p.Y = 0;
            ClientToScreen(h, ref p);
            return new Rectangle(p.X, p.Y, r.Right - r.Left, r.Bottom - r.Top);
        }

        public static string ClassOf(IntPtr h)
        {
            StringBuilder s = new StringBuilder(256);
            GetClassName(h, s, 256);
            return s.ToString();
        }

        public static string Title(IntPtr h)
        {
            StringBuilder s = new StringBuilder(256);
            GetWindowText(h, s, 256);
            return s.ToString();
        }

        public static uint Pid(IntPtr h)
        {
            uint pid;
            GetWindowThreadProcessId(h, out pid);
            return pid;
        }

        static void Send(uint flags, int data)
        {
            INPUT[] a = new INPUT[1];
            a[0].type = 0;
            a[0].mi.dwFlags = flags;
            a[0].mi.mouseData = unchecked((uint)data);
            if (SendInput(1, a, Marshal.SizeOf(typeof(INPUT))) != 1) throw new StopException("Windows did not take the input. If " + Product.Name + "'s host runs as administrator, start the helper as administrator too.");
        }

        public static void LeftDown() { Send(Swapped ? RIGHTDOWN : LEFTDOWN, 0); }
        public static void LeftUp() { Send(Swapped ? RIGHTUP : LEFTUP, 0); }
        public static void WheelNotch(bool towardsEnd) { Send(WHEEL, towardsEnd ? -120 : 120); }

        /// <summary>A part of the screen as a picture. The pointer is not in it.</summary>
        public static Pix Grab(int x, int y, int w, int h)
        {
            Pix p = new Pix(w, h);
            using (Bitmap bmp = new Bitmap(w, h, PixelFormat.Format32bppRgb))
            {
                using (Graphics g = Graphics.FromImage(bmp)) g.CopyFromScreen(x, y, 0, 0, new Size(w, h), CopyPixelOperation.SourceCopy);
                FromBitmap(bmp, p);
            }
            return p;
        }

        public static void FromBitmap(Bitmap bmp, Pix p)
        {
            BitmapData bd = bmp.LockBits(new Rectangle(0, 0, p.W, p.H), ImageLockMode.ReadOnly, PixelFormat.Format32bppRgb);
            try
            {
                if (bd.Stride == p.W * 4) Marshal.Copy(bd.Scan0, p.D, 0, p.W * p.H);
                else for (int r = 0; r < p.H; r++) Marshal.Copy(new IntPtr(bd.Scan0.ToInt64() + (long)r * bd.Stride), p.D, r * p.W, p.W);
            }
            finally { bmp.UnlockBits(bd); }
            for (int i = 0; i < p.D.Length; i++) p.D[i] &= 0xFFFFFF;
        }

        public static Bitmap ToBitmap(Pix p)
        {
            Bitmap bmp = new Bitmap(p.W, p.H, PixelFormat.Format32bppRgb);
            BitmapData bd = bmp.LockBits(new Rectangle(0, 0, p.W, p.H), ImageLockMode.WriteOnly, PixelFormat.Format32bppRgb);
            try { for (int r = 0; r < p.H; r++) Marshal.Copy(p.D, r * p.W, new IntPtr(bd.Scan0.ToInt64() + (long)r * bd.Stride), p.W); }
            finally { bmp.UnlockBits(bd); }
            return bmp;
        }

    }

    public sealed class RealWorld : IWorld
    {
        readonly System.Diagnostics.Stopwatch clock = System.Diagnostics.Stopwatch.StartNew();
        readonly uint pid = (uint)System.Diagnostics.Process.GetCurrentProcess().Id;
        public long Now() { return clock.ElapsedMilliseconds; }
        public uint MyPid { get { return pid; } }
        public Point Cursor() { return Win.Cursor(); }
        public bool LeftDown() { return Win.ClickDown(); }
        public IntPtr At(Point screen) { return Win.At(screen); }
        public IntPtr Root(IntPtr window) { return Win.Root(window); }
        public IntPtr Parent(IntPtr window) { return Win.Parent(window); }
        public Rectangle Client(IntPtr window) { return Win.Client(window); }
        public string ClassOf(IntPtr window) { return Win.ClassOf(window); }
        public string Title(IntPtr window) { return Win.Title(window); }
        public uint Pid(IntPtr window) { return Win.Pid(window); }
        public bool Alive(IntPtr window) { return Win.IsWindow(window) && Win.IsWindowVisible(window); }
        public Pix Grab(int x, int y, int w, int h) { return Win.Grab(x, y, w, h); }
        public IDesk Desk(IntPtr anchor, Timing timing) { return new RealDesk(anchor, timing); }
        public void Sound(int kind) { if (kind == 1) System.Media.SystemSounds.Exclamation.Play(); else System.Media.SystemSounds.Asterisk.Play(); }
    }

    /// <summary>The window of the software, driven with the real pointer.</summary>
    public sealed class RealDesk : IDesk
    {
        readonly IntPtr anchor, root;
        readonly uint pid;
        readonly Timing t;
        Rectangle home;              // the inside of the window on the screen, at the start
        bool hasLast;
        Point last;                  // where the helper put the pointer
        string dialogClass;          // a message window that may be in front for a moment
        public volatile bool StopNow;

        public void Stop() { StopNow = true; }
        public string App = Product.Name;

        public RealDesk(IntPtr anchorWindow, Timing timing)
        {
            anchor = anchorWindow; root = Win.Root(anchorWindow); pid = Win.Pid(root); t = timing;
            home = Win.Client(anchor);
        }

        public int Width { get { return home.Width; } }
        public int Height { get { return home.Height; } }

        static readonly System.Diagnostics.Stopwatch clock = System.Diagnostics.Stopwatch.StartNew();

        public long Now() { return clock.ElapsedMilliseconds; }

        /// <summary>Brings the window to the front. The pointer is the user's until the first move.</summary>
        public void Resume()
        {
            Win.DpiThread();
            StopNow = false;
            hasLast = false;
            if (!Win.IsWindow(anchor) || !Win.IsWindowVisible(anchor)) throw new StopException(App + "'s window is gone.");
            if (Win.IsIconic(root)) throw new StopException(App + "'s window is minimized.");
            home = Win.Client(anchor);
            Win.SetForegroundWindow(root);
            bool front = false;
            for (int i = 0; i < 150 && !front; i++)
            {
                front = Win.GetForegroundWindow() == root;
                if (!front) Thread.Sleep(10);
            }
            if (!front) throw new StopException(App + " is not in front. Click its window once, then start again.");
            // The user has just clicked in the helper's window: wait until the hand is off the mouse.
            Point p = Win.Cursor();
            long t0 = Now(), still = Now();
            while (Now() - still < 700)
            {
                if (StopNow || Win.KeyDown(Win.VK_ESCAPE)) throw new StopException("Stopped.");
                if (Now() - t0 > 15000) throw new StopException("Stopped: the mouse did not rest.");
                Thread.Sleep(20);
                Point q = Win.Cursor();
                if (q != p) { p = q; still = Now(); }
            }
            if (Win.GetForegroundWindow() != root) throw new StopException(App + " is not in front.");
        }

        public void Check()
        {
            if (StopNow) throw new StopException("Stopped.");
            if (Win.KeyDown(Win.VK_ESCAPE)) throw new StopException("Stopped: Esc.");
            if (hasLast)
            {
                Point p = Win.Cursor();
                if (Math.Abs(p.X - last.X) > 3 || Math.Abs(p.Y - last.Y) > 3) throw new StopException("Stopped: the mouse moved.");
            }
            IntPtr f = Win.GetForegroundWindow();
            if (f != root && !(dialogClass != null && f != IntPtr.Zero && Win.Pid(f) == pid && Cal.Kind(Win.ClassOf(f)) == Cal.Kind(dialogClass)))
                throw new StopException("Stopped: " + App + " is not in front.");
            if (!Win.IsWindow(anchor) || Win.Client(anchor) != home) throw new StopException("Stopped: " + App + "'s window moved or changed its size.");
        }

        public void Sleep(int ms)
        {
            long end = Now() + ms;
            while (true)
            {
                Check();
                long left = end - Now();
                if (left <= 0) return;
                Thread.Sleep((int)Math.Min(10, left));
            }
        }

        public Pix Grab(int x, int y, int w, int h)
        {
            Check();
            if (x < 0 || y < 0 || x + w > home.Width || y + h > home.Height) throw new HelperException("A place is outside " + App + "'s window.");
            try { return Win.Grab(home.X + x, home.Y + y, w, h); }
            catch (System.ComponentModel.Win32Exception) { throw new StopException("Stopped: the screen cannot be read now."); }
        }

        void Put(int sx, int sy)
        {
            Check();
            Win.SetCursor(sx, sy);
            last = Win.Cursor();
            hasLast = true;
            if (Math.Abs(last.X - sx) > 3 || Math.Abs(last.Y - sy) > 3) throw new StopException("Stopped: the pointer did not go where the helper put it.");
        }

        public void Move(int x, int y)
        {
            if (x < 0 || y < 0 || x >= home.Width || y >= home.Height) throw new HelperException("A place is outside " + App + "'s window.");
            Put(home.X + x, home.Y + y);
        }

        void Press()
        {
            Sleep(t.Hover);
            Win.LeftDown();
            try { Sleep(t.Hold); }
            finally { Win.LeftUp(); }
            Sleep(30);
        }

        public void Click(int x, int y)
        {
            Move(x, y);
            Press();
        }

        public void Wheel(int x, int y, int notches)
        {
            Move(x, y);
            Sleep(t.Hover);
            for (int i = 0; i < Math.Abs(notches); i++)
            {
                Check();
                Win.WheelNotch(notches > 0);
                Sleep(t.NotchGap);
            }
            Sleep(30);
        }

        /// <summary>
        /// A message window of the same program, as the user answered it during the calibration: if it comes to the front in time and
        /// looks the same at the place, the helper clicks there. Then the main window must be in front again.
        /// </summary>
        public bool DialogClick(ClickCal k, int wait)
        {
            dialogClass = k.Dialog;
            try
            {
                long end = Now() + wait;
                IntPtr f;
                while (true)
                {
                    f = Win.GetForegroundWindow();
                    if (f != root && f != IntPtr.Zero && Win.Pid(f) == pid && Cal.Kind(Win.ClassOf(f)) == Cal.Kind(k.Dialog)) break;
                    if (Now() >= end) return false;
                    Sleep(20);
                }
                Sleep(150);
                Rectangle c = Win.Client(f);
                if (k.X < 0 || k.Y < 0 || k.X >= c.Width || k.Y >= c.Height) return false;
                Put(c.X + k.X, c.Y + k.Y);
                Sleep(t.Hover + 60);
                if (k.M != null)
                {
                    Pix p;
                    try { p = Win.Grab(c.X + k.M.X, c.Y + k.M.Y, k.M.Wd, k.M.Ht); }
                    catch (Exception) { return false; }
                    if (!k.M.Fits(p)) throw new StopException("Stopped: " + App + " shows a message that the helper does not know.");
                }
                Press();
                for (int i = 0; i < 200; i++)
                {
                    if (Win.GetForegroundWindow() == root) break;
                    Sleep(15);
                }
                return true;
            }
            finally { dialogClass = null; }
        }
    }
}
