// For the Nord Lead 4 tests: the unit's OS 1.32 in Unicorn (tools/clavia/nla1_emu.py l4) and random sounds. Not a test itself.
import { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import def from '../../js/devices/defs/clavia-nordlead4.js';
import { D, setChord } from '../../js/devices/defs/clavia-nordlead4-data.js';
import { step } from './random.js';

const EMU = 'tools/clavia/nla1_emu.py';
export const FACTORY = 're/clavia/nl4/factory4/restore.nl4b';
export const range = (n) => Array.from({ length: n }, (_, i) => i);
export const ctx = () => ({ channel: 0, data: {}, loaded: new Set() });
export const same = (a, b, what) => assert.equal([...a].flatMap((v, i) => (v === b[i] ? [] : [`${i}: ${v} / ${b[i]}`])).join(', '), '', what);

let seed = 41;
export const rnd = (n) => { seed = step(seed); return (seed >> 8) % n; };
/** Every value and up to the most morphs of all nine sources. */
export function randomProgram(name) {
  const d = D.initProgram();
  range(D.nV).forEach((i) => { if (D.real[i]) D.setValue(d, i, rnd(D.F[i][2] + 1)); });
  for (const [from, to, most] of [[0, D.nS, 88], [D.nS, D.nV, 25]]) for (let n = rnd(most); n > 0; n--) { const i = from + rnd(to - from), k = rnd(9), at = D.morphAt(i, k); if (at >= 0) d[at] = k < 2 ? rnd(2 * D.MAX[i] + 1) - D.MAX[i] : 1 + rnd(D.MAX[i] + 1); }
  if (rnd(2)) setChord(d, [1 + rnd(20), 21 + rnd(28)]);
  return D.withName(D.clean(d), D.BODY, name);
}
export function randomPerf(name) {
  const d = D.initPerf();
  for (const p of def.objects[1].params) if (p.perf != null) { const v = p.options ? p.options[rnd(p.options.length)][0] : p.min + rnd(p.max - p.min + 1); if (p.set) p.set(d, v); else if (p.bits) d[p.offset] = (d[p.offset] & ~(1 << p.shift)) | (v << p.shift); else d[p.offset] = v; }
  range(4).forEach((s) => d.set(randomProgram('').subarray(0, D.BODY), D.PERF_SOUND + s * D.BODY));
  return D.withName(d, D.PERF_NAME, name);
}

/** { opt, send, ask, edit, perfNow, call }: opt skips a test where the firmware or the emulator is missing. */
export function theUnit() {
  const ok = fs.existsSync('re/clavia/newer/img/Nord_Lead_4_v1.32_main_CODE.bin') && fs.existsSync(EMU) && spawnSync('python', ['-I', '-c', 'import unicorn']).status === 0;
  let proc; const waiting = [];
  const next = () => new Promise((r) => { waiting.push((l) => r(JSON.parse(l))); });
  before(async () => { if (!ok) return; proc = spawn('python', ['-I', EMU, 'l4'], { stdio: ['pipe', 'pipe', 'inherit'] }); createInterface({ input: proc.stdout }).on('line', (l) => waiting.shift()?.(l)); await next(); });
  after(() => { proc?.stdin.end(); });
  const call = (q) => { const p = next(); proc.stdin.write(`${JSON.stringify(q)}\n`); return p; };
  const send = async (m, t = 4) => (await call({ m: Array.isArray(m[0]) ? m : [m], t })).out;
  const ask = async (m, t = 4) => { const r = await send(m, t); assert.equal(r.length, 1, 'one answer'); return r[0]; };
  return {
    ok, opt: { skip: !ok }, call, send, ask, edit: async (s) => D.decodeProgram(await ask(D.ask(1, s))), perfNow: async () => D.decodePerf(await ask(D.ask(5, 0), 8)),
    /** Loading takes longer once in a while: look again, up to 3 s of the unit's time. */
    settled: async (want, read) => { let got = await read(); for (let k = 0; k < 6 && Buffer.compare(Buffer.from(got), Buffer.from(want)); k++) { await send([], 100); got = await read(); } return got; },
  };
}
/** Edits of the program page's controls that `which` picks, each read back from the unit: all values of a list (some of a long one), the ends of a knob. */
export async function liveEdits({ send, edit }, which, least) {
  const O = def.objects[0], c = ctx(), start = range(4).map((s) => { const d = randomProgram(`Slot ${s}`); d.fill(0, D.nV, D.nV + 9 * D.morphed.length); return d; }); let n = 0, messages = 0;
  for (const s of range(4)) await send(D.encodeProgram(s, start[s]), 6);
  for (const p of O.params) {
    if (p.view || !which(p)) continue;
    const s = n++ & 3, d = start[s]; def._test.unit.slot = s; if (/Impulse$/.test(p.key)) O.params.find((x) => x.key === 'impulse').set(d, n % 7);
    const last = p.options?.at(-1)[0], ends = p.min < 0 ? [p.min, p.max] : [1, p.max], values = !p.options ? (p.morph ? ends : [0, 1, 64, p.max]) : p.morph ? [1, last] : p.options.length > 20 ? [0, 1, last >> 1, last] : p.options.map(([v]) => v);
    const put = async (v) => { if (p.set) p.set(d, v); else d[p.offset] = v; await send(O.sendParam(p, v, d, c), 3); messages++; };
    for (const v of values) { await put(v); same(D.clean(d), await edit(s), `${p.key} = ${v}`); }
    if (p.morph) await put(0);
  }
  for (const s of range(4)) same(start[s], await edit(s), `slot ${s} at the end`);
  assert.ok(messages > least, String(messages)); def._test.unit.slot = 0;
}
const crc = (b) => { let r = 0xffff; for (const x of b) { r ^= x << 8; for (let i = 0; i < 8; i++) r = r & 0x8000 ? ((r << 1) ^ 0x1021) & 0xffff : (r << 1) & 0xffff; } return r >> 9; };
/** A stored-sound message with these bits after its version word, old format and all. */
export function rawMessage(like, version, bits) {
  const n = like.length - 45, all = [...range(16).map((i) => (version >> (15 - i)) & 1), ...bits].slice(0, Math.floor((n * 7) / 8) * 8), b = like.slice(0, 43);
  for (let i = 0; i < n; i++) { let v = 0; for (let k = 0; k < 7; k++) v = v * 2 + (all[i * 7 + k] || 0); b.push(v); }
  return [...b, crc(b), 0xf7];
}
export const bitsOf = (bytes) => [...bytes].flatMap((x) => [7, 6, 5, 4, 3, 2, 1, 0].map((k) => (x >> k) & 1));
