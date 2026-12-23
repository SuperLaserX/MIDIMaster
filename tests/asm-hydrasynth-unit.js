// The Hydrasynth's own OS as a unit for the tests: re/asm/emu/serve.py (stays on this computer).
import fs from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';

const SERVE = 're/asm/emu/serve.py';
export const present = (model = 'Explorer') => fs.existsSync(SERVE) && fs.existsSync(`re/asm/${model}/A5_code.bin`) && spawnSync('python', ['-I', '-c', 'import unicorn']).status === 0;
export const hex = (d) => Buffer.from(d).toString('hex');
export const bytes = (h) => Uint8Array.from(Buffer.from(h, 'hex'));
export const list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o);

export async function unit(model = 'Explorer') {
  const waiting = [];
  const proc = spawn('python', ['-I', SERVE, model], { stdio: ['pipe', 'pipe', 'inherit'] });
  createInterface({ input: proc.stdout }).on('line', (l) => waiting.shift()?.(JSON.parse(l)));
  const next = () => new Promise((resolve) => { waiting.push(resolve); });
  const ready = await next();
  const call = async (q) => { const p = next(); proc.stdin.write(`${JSON.stringify(q)}\n`); const r = await p; if (r.error) throw new Error(r.error); return r; };
  return {
    ready, call,
    /** Sends messages; the unit's answers. */
    send: async (m, edit = false) => { const r = await call({ op: 'send', data: list(m).map((x) => Array.from(x)), edit }); return { out: r.out.map((x) => Uint8Array.from(x)), edit: r.hex ? bytes(r.hex) : null }; },
    edit: async () => bytes((await call({ op: 'edit' })).hex),
    slot: async (n) => bytes((await call({ op: 'slot', n })).hex),
    put: (n, d) => call({ op: 'put', n, hex: hex(d) }),
    close: () => new Promise((r) => { proc.on('exit', r); proc.stdin.end(); }),
  };
}
