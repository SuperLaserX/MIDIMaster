// A Line 6 M13 for the tests: its own program 2.04 in an emulator (tools/line6/m13_unit.py). `available` is false where the program is not on this computer.
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const ROOT = new URL('../../', import.meta.url), TOOL = new URL('tools/line6/m13_unit.py', ROOT), CODE = new URL('re/triage/m13/main.bin', ROOT);
export const available = fs.existsSync(TOOL) && fs.existsSync(CODE);
const hex = (b) => Buffer.from(b).toString('hex'), bytes = (s) => Uint8Array.from(Buffer.from(s, 'hex'));

export async function openUnit() {
  const p = spawn('python', ['-I', fileURLToPath(TOOL)], { stdio: ['pipe', 'pipe', 'inherit'] }), wait = [], ready = new Promise((ok, no) => { wait.push(ok); p.once('error', no); p.once('exit', () => no(new Error('the emulator ended'))); });
  createInterface({ input: p.stdout }).on('line', (l) => wait.shift()?.(JSON.parse(l))); await ready; const ask = (q) => new Promise((ok) => { wait.push(ok); p.stdin.write(`${JSON.stringify(q)}\n`); });
  return {
    send: async (b, ms = 60) => (await ask({ send: hex(b), ms })).out.map(bytes), scene: async () => { const r = await ask({ scene: 1 }); return { scene: bytes(r.scene), setup: bytes(r.setup) }; },
    follow: async () => bytes((await ask({ follow: 1 })).scene), model: async (id) => bytes((await ask({ model: id })).slot), close: () => { p.removeAllListeners('exit'); p.stdin.end(); },
  };
}
