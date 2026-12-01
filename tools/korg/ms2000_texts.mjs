// Runs the MS2000 OS 1.05 (tools/korg/ms2000_machine.mjs) as the receiver of the editor's parameter changes
// and records what it does with each one: the reply, the screen the OS shows (page and value text) and
// where the value lands in the edit buffer (read back with a 10 request), for every value in the
// editor's range and one step beyond each end (the receiver's limits).
//
//   node tools/korg/ms2000_texts.mjs run OUT.json [PART/PARTS]    sweep (a part of) the program parameters
//   node tools/korg/ms2000_texts.mjs merge OUT.json IN.json...      join the parts
//   node tools/korg/ms2000_texts.mjs probe ID VALUE...              one change each, screen and reply
//
// Contexts: common and timbre 1 on the unit program A01 (Single), timbre 2 in Dual, the vocoder in
// Vocoder; DWGS with OSC1 Wave DWGS, OSC1 Control 1 / 2 for each OSC1 wave, Unison Detune with Assign
// Unison, motion steps with the lane Knob on Pitch, Step Length and Cutoff.
import { writeFileSync, readFileSync } from 'node:fs';
import { Ms2000Machine } from './ms2000_machine.mjs';
import { readParam, paramRange } from '../../js/core/model/memmap.js';
import { PROGRAM, unpack } from '../../js/devices/defs/korg-ms2000.js';

const BS = String.fromCharCode(92);
const ch = (c) => (c >= 32 && c < 127 ? String.fromCharCode(c) : c < 16 ? BS + (c & 7) : `{${c.toString(16)}}`);

export class Ms2000Os {
  constructor(opt) {
    this.m = new Ms2000Machine(opt);
    this.m.boot();
  }
  /** The screen as the OS has built it (the text buffer over what the LCD already shows). */
  screen() {
    const b = this.m.mem.subarray(0x402d92, 0x402db2);
    const t = Array.from(this.m.lcd, (c, i) => ch(b[i] ? b[i] & 0x7f : c));
    return [t.slice(0, 16).join(''), t.slice(16).join('')];
  }
  /** Send one message, wait for the reply and for the screen to settle. */
  send(bytes, { settle = true, want = null } = {}) {
    const m = this.m;
    m.send(bytes);
    const c0 = m.cycles;
    const replies = [];
    while (m.cycles - c0 < 60e6) {
      m.run(30e6, (mm) => mm.midiIn.length === 0 && mm.midiOut.includes(0xf7));
      replies.push(...m.takeSysex());
      if (want === null ? replies.length : replies.some((r) => r[4] === want)) break;
    }
    if (!settle) return { replies };
    let last = this.screen().join('|'), same = 0;
    while (same < 3 || m.cycles - c0 < 400000) {
      m.run(100000);
      const s = this.screen().join('|');
      if (s === last) same++; else { same = 0; last = s; }
      if (m.cycles - c0 > 20e6) break;
    }
    return { replies, screen: last.split('|') };
  }
  sx(...b) { return [0xf0, 0x42, 0x30 | (this.m.mem[0x40320f] & 15), 0x58, ...b, 0xf7]; }
  param(id, v) { const x = v & 0x3fff; return this.send(this.sx(0x41, id & 0x7f, (id >> 7) & 0x7f, x & 0x7f, x >> 7)); }
  mode(v) { return this.send(this.sx(0x4e, v, 0)); }
  program() {
    const r = this.send(this.sx(0x10), { settle: false, want: 0x40 }).replies.find((x) => x[4] === 0x40);
    return r ? unpack(r.slice(5, -1)).slice(0, 254) : null;
  }
  load(d) { return this.send([...this.sx(0x40), ...packFor(d)].slice(0, -1).concat([0xf7]), { settle: false }); }
}

function packFor(d) {
  const out = [];
  for (let k = 0; k < d.length; k += 7) {
    const g = Array.from(d.slice(k, k + 7));
    out.push(g.reduce((a, x, i) => a | (((x >> 7) & 1) << i), 0), ...g.map((x) => x & 0x7f));
  }
  return out;
}

/**
 * The value text of a screen line as the editor writes it: the part after the label (patch pages "SRC>DEST":
 * the source or the destination), custom characters as text (2 = "-1", 3 = note), the LCD padding (one space
 * kept, "Hz" after a space) and leading zeros left out, "[%]" as "%", "[cent]" as " cent", the "G" mark of a channel equal to the global one dropped.
 */
export function shownValue(line, p) {
  let t = line.split(BS + '2').join('-1').split(BS + '3').join('♪');
  if (t.includes('>') && p.patchSlot !== undefined) {
    const [src, dst] = t.split('>');
    t = p.label === 'Source' ? src : dst;
  } else {
    const i = t.indexOf(':');
    if (i >= 0) t = t.slice(i + 1);
  }
  t = t.trim().replace(/^♪=/, '').replace('[%]', '%').replace('[cent]', ' cent').replace(/\s+/g, ' ').replace(/(\d)Hz$/, '$1 Hz');
  if (/^[A-H]\d\d$/.test(t)) return t; // a program number
  t = t.replace(/(^|[^\d.])0+(?=\d)/g, '$1');
  if (p.label === 'MIDI Ch') t = t.replace(/^(\d+)G$/, '$1');
  return t;
}

const BY_KEY = new Map(PROGRAM.map((p) => [p.key, p]));
const idOf = (key) => BY_KEY.get(key).id;

/** The values to send for a parameter: its whole range and one step beyond each end. */
function valuesFor(p, d) {
  const q = p.dynamic ? { ...p, ...p.dynamic(d) } : p;
  const { min, max } = paramRange({ ...q, readOnly: false });
  const out = [];
  for (let v = min - 1; v <= max + 1; v++) out.push(v);
  return { min, max, values: out };
}

function contexts(p) {
  const t = p.timbre;
  const tb = t === 1 ? 0xd0 : 0x40;
  const k = p.key;
  const base = p.vocoder ? [[0x010, 3]] : t === 1 ? [[0x010, 2]] : [[0x010, 0]];
  if (p.vocoder && /^v1[123]$/.test(k)) return k === 'v13' ? [[...base, [0x170, 5]]] : [0, 1, 2, 3, 4, 6, 7].map((w) => [...base, [0x170, w]]);
  if (p.vocoder) {
    const n = p.id - 0x160;
    if (n === 0x01) return [[...base, [0x160, 0]]]; // Trigger: Mono
    if (n === 0x02) return [[...base, [0x160, 2]]]; // Detune: Unison
    if (n === 0x3a || n === 0x42) return [[...base, [p.id + 1, 1]]]; // Sync Note: with Tempo Sync on
  }
  if (t !== undefined) {
    const n = p.id - tb;
    if (n === 0x0c) return [[...base, [tb + 0x09, 5]]];
    if (n === 0x0a || n === 0x0b) return [0, 1, 2, 3, 4, 6, 7].map((w) => [...base, [tb + 0x09, w]]);
    if (n === 0x2a || n === 0x2f) return [[...base, [p.id + 1, 1]]]; // Sync Note: with Tempo Sync on
    if (n === 0x01) return [[...base, [tb + 0x00, 0]]]; // Trigger: Mono
    if (n === 0x02) return [[...base, [0x40, t ? 0 : 2], [tb + 0x00, 2]]]; // Detune: Unison (timbre 2: its page shows with timbre 1 Mono)
    if (p.motionType) return [1, 2, 11].map((kn) => [...base, [tb + 0x46 + p.seqLane * 0x12, kn]]);
    if (p.seqStep !== undefined) return [1, 2, 11].map((kn) => [...base, [tb + 0x46 + p.seqLane * 0x12, kn]]);
  }
  if (k === 'c11') return [[[0x010, 1]]];
  if (k === 'c2a') return [[...base, [0x029, 1]]]; // Time Base: with Tempo Sync on
  if (k === 'c12' || k === 'c21') return [[[0x010, 2]]];
  return [base];
}

export function sweep(part, parts, keys = null, first = null) {
  let os = first || new Ms2000Os();
  os.mode(1);
  const a01 = os.program();
  const list = PROGRAM.filter((p) => p.id !== undefined && p.key !== 'c10');
  const mine = keys ? list.filter((p) => keys.includes(p.key)) : list.filter((_p, i) => i % parts === part);
  const out = {};
  let crashes = 0;
  // a fresh start in a context: A01 in the edit buffer, LCD Edit, the context changes
  const setup = (ctx) => {
    os.load(a01);
    os.mode(1);
    for (const [id, v] of ctx) os.param(id, v);
  };
  // one change; an OS crash (some out of range values) is recorded and the OS started again
  const one = (p, v, ctx) => {
    try {
      const r = os.param(p.id, v);
      const d = os.program();
      return { reply: r.replies.map((x) => x[4]), page: r.screen[0], text: r.screen[1], got: d ? readParam(d, p) : null };
    } catch (e) {
      crashes++;
      os = new Ms2000Os();
      setup(ctx);
      return { crash: e.message };
    }
  };
  for (const p of mine) {
    const rec = { id: p.id, label: p.label, runs: [] };
    for (const ctx of contexts(p)) {
      setup(ctx);
      const d0 = os.program();
      const { min, max, values } = valuesFor(p, d0);
      const run = { ctx, min, max, values: {} };
      // the range first, then each value beyond it on a fresh start
      for (const v of values.filter((x) => x >= min && x <= max)) run.values[v] = one(p, v, ctx);
      for (const v of [min - 1, max + 1]) { setup(ctx); run.values[v] = one(p, v, ctx); }
      rec.runs.push(run);
    }
    out[p.key] = rec;
    process.stderr.write(`${p.key} `);
  }
  // Voice Mode last (it swaps the sound data)
  if (part === 0 && !keys) {
    const p = BY_KEY.get('c10');
    const rec = { id: p.id, label: p.label, runs: [{ ctx: [], min: 0, max: 3, values: {} }] };
    setup([]);
    for (const v of [0, 1, 2, 3, 0]) rec.runs[0].values[v] = one(p, v, []);
    for (const v of [-1, 4]) { setup([]); rec.runs[0].values[v] = one(p, v, []); }
    out.c10 = rec;
  }
  process.stderr.write(`
crashes ${crashes}
`);
  return out;
}

const [cmd, ...args] = import.meta.url.endsWith(process.argv[1]?.split(/[\\/]/).pop()) ? process.argv.slice(2) : [];
if (cmd === 'run') {
  const [file, pp = '0/1'] = args;
  const [part, parts] = pp.split('/').map(Number);
  writeFileSync(file, JSON.stringify(sweep(part, parts)));
} else if (cmd === 'merge') {
  const [file, ...ins] = args;
  const all = Object.assign({}, ...ins.map((f) => JSON.parse(readFileSync(f, 'utf8'))));
  writeFileSync(file, JSON.stringify(all, null, 1));
  console.log(Object.keys(all).length, 'parameters');
} else if (cmd === 'probe') {
  const os = new Ms2000Os();
  os.mode(1);
  for (let i = 0; i + 1 < args.length; i += 2) {
    const r = os.param(Number(args[i]), Number(args[i + 1]));
    console.log(args[i], args[i + 1], r.replies.map((x) => x[4].toString(16)), r.screen);
  }
}
