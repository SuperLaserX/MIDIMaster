// A Viscount Legend Soul for the tests: its own program 1.07 in an emulator (tools/viscount/legendsoul_emu.py). `available` is false where the program is not on this computer.
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const ROOT = new URL('../../', import.meta.url), TOOL = process.env.LEGENDSOUL_TOOL || fileURLToPath(new URL('tools/viscount/legendsoul_emu.py', ROOT)), OS = process.env.LEGENDSOUL_OS || fileURLToPath(new URL('re/triage/visc/soul/os.bin', ROOT));
export const available = fs.existsSync(TOOL) && fs.existsSync(OS);
const hex = (b) => Buffer.from(b).toString('hex'), bytes = (s) => Uint8Array.from(Buffer.from(s, 'hex'));
export async function openUnit(type) {
  const p = spawn('python', ['-I', TOOL, String(type)], { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, LEGENDSOUL_OS: OS } }), wait = [], ready = new Promise((ok, no) => { wait.push(ok); p.once('error', no); p.once('exit', () => no(new Error('the emulator ended'))); });
  createInterface({ input: p.stdout }).on('line', (l) => wait.shift()?.(JSON.parse(l))); await ready; const ask = async (q) => { const r = await new Promise((ok) => { wait.push(ok); p.stdin.write(`${JSON.stringify(q)}\n`); }); if (r.error) throw new Error(r.error); return r; };
  return { full: (...m) => ask({ send: m.map(hex) }), send: async (m) => (await ask({ send: [hex(m)] })).sent.map(bytes), restart: () => ask({ restart: true }), close: () => { p.removeAllListeners('exit'); p.stdin.end(); } };
}
