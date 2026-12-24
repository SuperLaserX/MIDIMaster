// The helper that writes the presets of a pack to a user bank with the software's own buttons (helpers/zenology):
// the limits it must keep, and its own tests against a practice window of ours (quick set, about 1 minute).
// No window opens, and the real pointer is not used. The PowerShell part is skipped where Windows PowerShell is not there.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { here, helperTests } from './helpers/zenology-helper.js';

const dir = here('helpers/zenology');
const walk = (d) => readdirSync(d).flatMap((n) => (n === 'data' ? [] : statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]));
const sources = () => walk(join(dir, 'src')).map((f) => readFileSync(f, 'utf8')).join('\n');

test('ZENOLOGY helper: the folder holds only our own text files', () => {
  const files = walk(dir).map((f) => f.slice(dir.length + 1).replace(/\\/g, '/')).sort();
  assert.deepEqual(files, ['.gitignore', 'README.md', 'practice.cmd', 'src/Core.cs', 'src/Desk.cs', 'src/StandIn.cs', 'src/Ui.cs', 'test/Tests.cs', 'test/run.ps1',
    'zenology-helper.cmd', 'zenology-helper.ps1']);
});

test('ZENOLOGY helper: only pointer, wheel, window and screen calls of Windows', () => {
  const src = sources();
  const calls = [...src.matchAll(/\[DllImport\("(\w+)\.dll"[^\]]*\)\]\s*(?:public\s+)?static extern\s+\w+\s+(\w+)\(/g)].map((m) => `${m[1]}:${m[2]}`).sort();
  assert.deepEqual(calls, ['shcore:SetProcessDpiAwareness', 'user32:ClientToScreen', 'user32:GetAncestor', 'user32:GetAsyncKeyState', 'user32:GetClassName',
    'user32:GetClientRect', 'user32:GetCursorPos', 'user32:GetForegroundWindow', 'user32:GetSystemMetrics', 'user32:GetWindowText', 'user32:GetWindowThreadProcessId',
    'user32:IsIconic', 'user32:IsWindow', 'user32:IsWindowVisible', 'user32:SendInput', 'user32:SetCursorPos', 'user32:SetForegroundWindow',
    'user32:SetProcessDPIAware', 'user32:SetProcessDpiAwarenessContext', 'user32:SetThreadDpiAwarenessContext', 'user32:WindowFromPoint']);
  assert.equal((src.match(/DllImport/g) || []).length, calls.length, 'every DllImport is in the list');
  // no memory of another program, no code in it, no keys sent, no file of a pack
  for (const word of ['ReadProcessMemory', 'WriteProcessMemory', 'OpenProcess', 'CreateRemoteThread', 'VirtualAllocEx', 'SetWindowsHookEx', 'keybd_event', 'SendKeys',
    'GetProcesses', '.exz', '.sdz', '.svz', 'WebClient', 'HttpWeb', 'Socket']) assert.ok(!src.includes(word), word);
  // mouse input only: the one input record the helper builds is of type 0
  assert.deepEqual([...src.matchAll(/\.type = (\d+);/g)].map((m) => m[1]), ['0']);
});

test('ZENOLOGY helper: the only files it reads and writes are its calibration, job and log', () => {
  const src = sources();
  const uses = [...src.matchAll(/\bFile\.\w+\(([^,)]+)/g)].map((m) => m[1].trim());
  assert.ok(uses.length > 5);
  for (const u of uses) assert.match(u, /^(calPath|jobPath|logPath|Path\.Combine\(dataDir)$/, u);
  assert.deepEqual([...src.matchAll(/Process\.Start\(([^,)]+)/g)].map((m) => m[1]), ['"notepad.exe"']);
  assert.ok(!/FileStream|StreamReader|BinaryReader|ReadAllBytes/.test(src));
});

test('ZENOLOGY helper: its own tests, quick set', { timeout: 420000 }, (t) => {
  const n = helperTests(t, ['-Set', 'quick']);
  if (n >= 0) assert.ok(n >= 30, `tests that ran: ${n}`);
});
