// A Korg volca's own MIDI receiver in an emulator (tools/korg/volca/machine.py): there when its image is in re/korg/volca/gh.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const hex = (b) => Buffer.from(b).toString('hex'), unhex = (t) => new Uint8Array(Buffer.from(t, 'hex'));
export const haveVolca = (which) => fs.existsSync(path.join(ROOT, `re/korg/volca/gh/${which}.bin`));
export const volcaWav = (which) => { const d = path.join(ROOT, 're/korg/volca', which), f = fs.existsSync(d) && fs.readdirSync(d).find((x) => /\.wav$/i.test(x)); return f ? new Uint8Array(fs.readFileSync(path.join(d, f))) : null; };
export function volcaUnit(which, tool = 'volca') {
  const p = spawn('python', ['-I', path.join(ROOT, `tools/korg/${tool}/machine.py`), which], { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true }), lines = readline.createInterface({ input: p.stdout })[Symbol.asyncIterator]();
  let last = Promise.resolve();
  const ask = (q) => { last = last.then(async () => { p.stdin.write(`${JSON.stringify(q)}\n`); const { value, done } = await lines.next(); if (done) throw new Error('The emulator ended'); const r = JSON.parse(value); if (r.error) throw new Error(r.error); return r; }); return last; };
  return {
    ask, end: () => p.stdin.end(), send: (list) => ask({ send: hex(list.flatMap((m) => [...m])) }),
    get: async (...names) => { const r = await ask({ get: names }); return names.length > 1 ? names.map((n) => unhex(r[n])) : unhex(r[names[0]]); },
  };
}
/** What differs, short. */
export const differs = (a, b) => [...a].flatMap((v, i) => (v === b[i] ? [] : [`${i.toString(16)}: ${v}, not ${b[i]}`])).slice(0, 12).join('; ');
/** Numbers that come out the same every time. */
export function dice(seed = 1) { let s = seed; return (n) => { s = Math.imul(s ^ s >>> 15, 0x2c1b3c6d) + 0x9e3779b9 | 0; return ((s ^ s >>> 13) >>> 0) % n; }; }
