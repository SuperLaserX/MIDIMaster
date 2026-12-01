// The microKorg panel in the emulated OS 1.03 (tools/korg/microkorg_machine.mjs): which EDIT SELECT page and knob
// shows which program / global byte, and the display text of every value of every editor parameter.
//
//   node tools/korg/microkorg_panel.mjs map [OUT] [--part=i/n]    every page x knob 1-5 turned over its range in a
//       Single, a Layer (timbre 2) and a Vocoder program (and with the tempo syncs on / OSC 1 DWGS): the bytes it
//       moves and the display at each step (re/microkorg/work/panel_map.json)
//   node tools/korg/microkorg_panel.mjs texts [OUT] [--part=i/n]  every value of every editor parameter that a knob
//       moves, put into the edit buffer (or the global) and shown by touching that knob on its page
//       (re/microkorg/work/panel_texts.json)
//   node tools/korg/microkorg_panel.mjs merge OUT IN...            join the parts
//   node tools/korg/microkorg_panel.mjs init [OUT]                 INIT PROGRAM (SHIFT + 3, then 3) on a Single, a
//       Layer and a Vocoder program, read back with 10 (re/microkorg/work/init_program.json)
//
// How a value is read from the display: the OS shows the stored value of a knob's parameter (blinking) when the
// knob is moved but has not reached the position of that value (the knobs catch the value, Owner's Manual p.12).
// The tool turns the knob to the far end on another page, puts the program (or global) with the value into the
// OS buffer, turns the dial to the page (the OS takes the value then), moves the knob a little at the far end and
// reads the characters the OS converted (MicrokorgMachine.text()); it checks the value was not changed.
import { writeFileSync, readFileSync, mkdirSync } from 'node:fs';
import { MicrokorgOs, RAM, PAGES, PANEL } from './microkorg_machine.mjs';
import { readParam, writeParam, paramRange } from '../../js/core/model/memmap.js';
import * as MK from '../../js/devices/defs/korg-microkorg.js';

const WORK = new URL('../../re/microkorg/work/', import.meta.url);
const VOC = 0x4029b4; // the vocoder program buffer (common 0-37, the vocoder 38-179); synth programs at RAM.edit
const BUFS = { s: RAM.edit, v: VOC, g: RAM.global };
const SIZE = { s: 254, v: 254, g: 200 };

/** The contexts: a flash program of a voice mode, changes put in before any page is entered, timbre 2 or not. */
const SYNC = (b) => [[b + 40, 0x80], [b + 43, 0x80], [19, 0x80]]; // LFO 1 / 2 and delay tempo sync on (or-ed)
export const CONTEXTS = {
  single: { mode: 0, pages: [...Array(22).keys()] },
  singleB: { mode: 0, pages: [2, 9, 10, 16], set: [[45, 5]], or: SYNC(38) },
  layer2: { mode: 2, timbre2: true, pages: [...Array(15).keys()] },
  layer2B: { mode: 2, timbre2: true, pages: [2, 9, 10], set: [[153, 5]], or: SYNC(146) },
  vocoder: { mode: 3, pages: [...Array(15).keys()] },
  vocoderB: { mode: 3, pages: [2, 9, 10], set: [[45, 5]], or: [[80, 0x80], [83, 0x80], [19, 0x80]] },
  // VOICE knobs 4 / 5 (Trigger, Unison Detune) show only with Assign Mono / Unison; the arpeggio TARGET only in Layer
  singleM: { mode: 0, pages: [0], fix: (d) => { d[39] &= 0x3f; } },
  singleU: { mode: 0, pages: [0], fix: (d) => { d[39] = (d[39] & 0x3f) | 0x80; } },
  vocoderM: { mode: 3, pages: [0], fix: (d) => { d[39] &= 0x3f; } },
  vocoderU: { mode: 3, pages: [0], fix: (d) => { d[39] = (d[39] & 0x3f) | 0x80; } },
  layer: { mode: 2, pages: [18, 19] },
  // the SHIFT functions with knobs: MIDI FILTER (SHIFT + 4: knobs 1-4), CONTROL CHANGE (SHIFT + 5: the dials pick the
  // control, its knob the control change number), WRITE PROTECT (SHIFT + 8: knob 1); page -1: the dials stay
  filter: { mode: 0, shift: 'program4', pages: [-1], knobs: 4 },
  cc: { mode: 0, shift: 'program5', pages: [...Array(22).keys()] },
  protect: { mode: 0, shift: 'program8', pages: [-1], knobs: 1 },
};
export const SHIFT_CONTEXTS = ['filter', 'cc', 'protect'];

/** A program change, run until the OS shows the program (it loads it for about 8 M cycles, the panel waits). */
function select(os, n) {
  os.send([0xc0 | os.channel, n]);
  os.m.run(10e6);
  for (let i = 0; i < 30 && os.m.text() !== MK.progLabel(n); i++) os.m.run(1e6);
  if (os.m.text() !== MK.progLabel(n)) throw new Error(`program ${n} not selected: ${os.m.text()}`);
}
const firstOf = (os, mode) => { const all = os.flashPrograms(); for (let i = 0; i < 128; i++) if (((all[i * 254 + 16] >> 4) & 3) === mode) return i; return -1; };
const read = (os, b) => os.m.mem.slice(BUFS[b], BUFS[b] + SIZE[b]);
function poke(os, b, d) { os.m.mem.set(d.subarray(0, SIZE[b]), BUFS[b]); }
/** A program into the OS buffers: a synth program into the synth buffer, a vocoder one into the vocoder buffer (the
 *  common bytes 0-37 into both). */
function pokeProgram(os, d) {
  const voc = ((d[16] >> 4) & 3) === 3;
  if (voc) { os.m.mem.set(d.subarray(0, 180), VOC); os.m.mem.set(d.subarray(0, 38), RAM.edit); } else { os.m.mem.set(d, RAM.edit); os.m.mem.set(d.subarray(0, 38), VOC); }
}
/** The program as the OS holds it now (the buffer of its kind). */
function heldProgram(os) {
  const s = read(os, 's');
  if (((s[16] >> 4) & 3) !== 3) return s;
  const v = read(os, 'v'); const d = new Uint8Array(254); d.set(v.subarray(0, 180)); return d;
}

/** A fresh OS with the context program in its edit buffer. */
export function setup(name) {
  const c = CONTEXTS[name];
  const os = new MicrokorgOs();
  const m = os.m;
  const n = firstOf(os, c.mode);
  select(os, n);
  const d = heldProgram(os);
  for (const [i, v] of c.set || []) d[i] = v;
  for (const [i, v] of c.or || []) d[i] |= v;
  c.fix?.(d);
  pokeProgram(os, d);
  if (c.timbre2) { m.press('timbreSelect', { hold: 0.6e6, after: 0.6e6 }); if (m.mem[0xfff128] !== 2) throw new Error('timbre 2 not selected'); }
  if (c.shift) {
    // the dials at a page first (the SHIFT functions keep the dial positions the OS has)
    m.editPage(c.pages[0] >= 0 ? c.pages[0] : 0, 1e6);
    m.contact(PANEL.keys.shift); m.run(1e6);
    m.press(c.shift, { hold: 1e6, after: 1e6 });
    m.contact(PANEL.keys.shift, false); m.run(1e6);
  }
  return { os, m, program: n };
}

// ------------------------------------------------------------------ map
function snapshot(os) { return { s: read(os, 's'), v: read(os, 'v'), g: read(os, 'g') }; }
function changes(a, b) { const out = []; for (const k of ['s', 'v', 'g']) for (let i = 0; i < a[k].length; i++) if (a[k][i] !== b[k][i]) out.push([`${k}${i}`, b[k][i]]); return out; }

export function sweep(name, page, knob, step = 8) {
  const { os, m, program } = setup(name);
  if (page >= 0) m.editPage(page, 1e6);
  const out = { ctx: name, program, page, name: PAGES[page] ?? CONTEXTS[name].shift, knob, editPage: m.mem[0xfff122], mode: m.mem[0xfff134], shown: m.text(), start: snapshot(os), steps: [] };
  out.start = { s: Array.from(out.start.s), v: Array.from(out.start.v), g: Array.from(out.start.g) };
  let prev = snapshot(os), text = m.text();
  const at = (a) => {
    m.ad[3 + knob] = a; m.run(0.25e6);
    const now = snapshot(os), t = m.text(), ch = changes(prev, now);
    if (ch.length || t !== text) out.steps.push([a, t, ch]);
    prev = now; text = t;
  };
  for (let a = 0; a <= 1023; a += step) at(a);
  at(1023);
  for (let a = 1023; a >= 0; a -= step) at(a);
  at(0);
  return out;
}

// ------------------------------------------------------------------ which knob moves which parameter
const P = MK.PROGRAM.filter((p) => p.size !== 4);
const G = MK.GLOBAL;
/** The bits of a parameter: [[buffer key, byte, mask]]. */
function bitsOf(p, isGlobal) {
  const out = [];
  const size = p.size || 1;
  const width = p.bits || size * 8;
  const offs = p.vocBand !== undefined ? [p.offset, p.offset + 1] : Array.from({ length: size }, (_, i) => p.offset + i);
  for (const o of offs) {
    const mask = width >= 8 ? 0xff : ((1 << width) - 1) << (p.shift || 0);
    out.push([isGlobal ? 'g' : p.vocoder ? 'v' : 's', o, mask]);
  }
  if (p.key === 'gVel') out.push(['g', 3, 0xff]);
  return out;
}
function valueMoves(r, p, isGlobal) {
  const k = isGlobal ? 'g' : p.vocoder ? 'v' : 's';
  const d = Uint8Array.from(r.start[k]);
  const first = readParam(d, p);
  for (const [, , ch] of r.steps) {
    for (const [kk, v] of ch) if (kk[0] === k) d[Number(kk.slice(1))] = v;
    if (readParam(d, p) !== first) return true;
  }
  return false;
}
/** Each parameter with the context, page and knob whose sweep moves its bits (the first found). */
export function knobsOf(map) {
  const moved = map.map((r) => {
    const bits = new Map();
    let last = new Map();
    for (const [, , ch] of r.steps) for (const [k, v] of ch) { const was = last.has(k) ? last.get(k) : r.start[k[0]][Number(k.slice(1))]; bits.set(k, (bits.get(k) || 0) | (was ^ v)); last.set(k, v); }
    return { r, bits };
  });
  const out = {};
  for (const [list, isGlobal] of [[P, false], [G, true]]) {
    for (const p of list) {
      const want = bitsOf(p, isGlobal);
      for (const { r, bits } of moved) {
        if (!isGlobal && (p.vocoder ? !r.ctx.startsWith('vocoder') : p.timbre === 1 ? !r.ctx.startsWith('layer2') : r.ctx.startsWith('layer2') || (p.timbre === 0 && r.ctx.startsWith('vocoder'))) ) continue;
        // a parameter read through its own get (the VOICE knobs over byte 16): the sweep changes its value
        const hit = p.get && p.key !== 'gVel' ? valueMoves(r, p, isGlobal)
          : want.every(([k, o, mask]) => ((bits.get(`${k}${o}`) || 0) & mask) !== 0) || (p.key === 'gVel' && ((bits.get('g4') || 0) || (bits.get('g3') || 0)));
        if (hit) { out[p.key] = { ctx: r.ctx, page: r.page, knob: r.knob, steps: r.steps.length }; break; }
      }
    }
  }
  return out;
}

// ------------------------------------------------------------------ texts
/** The knob positions (A/D) at which a sweep showed value v of p (after it caught). */
function positionsOf(r, p, isGlobal) {
  const d = Uint8Array.from(r.start[isGlobal ? 'g' : p.vocoder ? 'v' : 's']);
  const k = isGlobal ? 'g' : p.vocoder ? 'v' : 's';
  const pos = new Map();
  for (const [a, , ch] of r.steps) {
    for (const [key, v] of ch) if (key[0] === k) d[Number(key.slice(1))] = v;
    const v = readParam(d, p);
    if (!pos.has(v)) pos.set(v, []);
    pos.get(v).push(a);
  }
  return pos;
}

/** The SHIFT functions: the texts the sweep showed for each value (their knobs set the value at once). */
function sweepTexts(map, w, key) {
  const isGlobal = key.startsWith('g');
  const p = (isGlobal ? G : P).find((x) => x.key === key);
  const r = map.find((x) => x.ctx === w.ctx && x.page === w.page && x.knob === w.knob);
  const k = isGlobal ? 'g' : p.vocoder ? 'v' : 's';
  const d = Uint8Array.from(r.start[k]);
  const seen = {};
  for (const [, t, ch] of r.steps) {
    for (const [kk, v] of ch) if (kk[0] === k) d[Number(kk.slice(1))] = v;
    const v = readParam(d, p);
    (seen[v] ??= new Set()).add(t);
  }
  const values = {};
  for (const [v, set] of Object.entries(seen)) values[v] = [...set].length === 1 ? [...set][0] : { texts: [...set] };
  return { ctx: w.ctx, page: w.page, name: PAGES[w.page] ?? CONTEXTS[w.ctx].shift, knob: w.knob + 1, fromSweep: true, values };
}

export function texts(map, keys, log = () => {}) {
  const where = knobsOf(map);
  const byCtx = new Map();
  for (const key of keys) { const w = where[key]; if (w) { if (!byCtx.has(w.ctx)) byCtx.set(w.ctx, []); byCtx.get(w.ctx).push(key); } }
  const out = {};
  for (const [ctx, list] of byCtx) {
    if (CONTEXTS[ctx].shift) { for (const key of list) out[key] = sweepTexts(map, where[key], key); continue; }
    const { os, m } = setup(ctx);
    const base = heldProgram(os), baseG = read(os, 'g');
    for (const key of list) {
      const isGlobal = key.startsWith('g');
      const p = (isGlobal ? G : P).find((x) => x.key === key);
      const w = where[key];
      // the global switches (Local, Position, Clock ...) follow their knob at once: the sweep shows every value
      if (isGlobal && p.options) {
        const sw = sweepTexts(map, w, key);
        if (p.options.every(([v]) => typeof sw.values[v] === 'string')) { out[key] = sw; log(key, p.label, 'sweep', Object.values(sw.values).join('|')); continue; }
      }
      const r = map.find((x) => x.ctx === ctx && x.page === w.page && x.knob === w.knob);
      const pos = positionsOf(r, p, isGlobal);
      const away = w.page === 5 ? 4 : w.page >= 20 ? 17 : 5;
      const { min, max } = paramRange({ ...p, readOnly: false });
      const values = p.options ? p.options.map((o) => o[0]) : Array.from({ length: max - min + 1 }, (_, i) => min + i);
      const res = { ctx, page: w.page, name: PAGES[w.page], knob: w.knob + 1, values: {} };
      const one = (v, settle) => {
        // the far end: away from every knob position that shows v
        const near0 = (pos.get(v) || []).some((a) => a < 64);
        const [s0, s1] = near0 ? [1023, 1000] : [0, 23];
        m.editPage(away, settle);
        m.ad[3 + w.knob] = s0; m.run(0.5e6);
        if (isGlobal) { const g = Uint8Array.from(baseG); writeParam(g, p, v); poke(os, 'g', g); } else { const d = Uint8Array.from(base); writeParam(d, p, v); pokeProgram(os, d); }
        m.editPage(w.page, settle);
        m.ad[3 + w.knob] = s1; m.run(0.5e6);
        const held = isGlobal ? readParam(read(os, 'g'), p) : readParam(heldProgram(os), p);
        return held === v ? m.text() : `!${held}`;
      };
      // each value read twice, in rising and in falling order (a read the OS had not taken yet shows the value
      // before it), and again with longer waits until two reads agree
      const up = new Map(values.map((v) => [v, one(v, 0.6e6)]));
      const down = new Map([...values].reverse().map((v) => [v, one(v, 0.6e6)]));
      for (const v of values) {
        let a = up.get(v), b = down.get(v);
        for (let n = 0; a !== b && n < 4; n++) { a = b; b = one(v, 2e6); }
        res.values[v] = a === b && !a.startsWith('!') ? a : { text: a, again: b };
      }
      // put the context back
      pokeProgram(os, base); poke(os, 'g', baseG);
      out[key] = res;
      log(key, p.label, PAGES[w.page], w.knob + 1, Object.values(res.values).slice(0, 6).map((x) => (typeof x === 'string' ? x : `!${x.text}`)).join('|'));
    }
  }
  return out;
}

// ------------------------------------------------------------------ INIT PROGRAM
export function initProgram(mode) {
  const os = new MicrokorgOs();
  const m = os.m;
  const n = firstOf(os, mode);
  select(os, n);
  m.contact(PANEL.keys.shift);
  m.run(1e6);
  m.press('program3', { hold: 1e6, after: 1e6 });
  m.contact(PANEL.keys.shift, false);
  m.run(1e6);
  const shown = m.text();
  m.press('program3', { hold: 1e6, after: 1e6 });
  for (let i = 0; i < 30 && m.text() !== MK.progLabel(n); i++) m.run(1e6);
  m.run(1e6);
  const d = os.program();
  if (!d) throw new Error(`no program after INIT (${m.text()}, mode ${m.mem[0xfff134]})`);
  return { mode, from: n, shown, after: m.text(), program: Array.from(d) };
}

// ------------------------------------------------------------------ command line
const isMain = process.argv[1]?.replace(/\\/g, '/').endsWith('tools/korg/microkorg_panel.mjs');
if (isMain) {
  const [cmd, ...rest] = process.argv.slice(2);
  const args = rest.filter((a) => !a.startsWith('--'));
  const part = rest.find((a) => a.startsWith('--part='))?.slice(7).split('/').map(Number) || [0, 1];
  const mine = (i) => i % part[1] === part[0];
  mkdirSync(WORK, { recursive: true });
  const outFile = (def) => args[0] || new URL(def, WORK).pathname.replace(/^\/(\w:)/, '$1');
  if (cmd === 'map') {
    const jobs = [];
    const only = rest.find((a) => a.startsWith('--ctx='))?.slice(6).split(',');
    for (const [name, c] of Object.entries(CONTEXTS)) if (only ? only.includes(name) : !SHIFT_CONTEXTS.includes(name)) for (const page of c.pages) for (let k = 0; k < (c.knobs ?? 5); k++) jobs.push([name, page, k]);
    const out = [];
    jobs.forEach(([name, page, k], i) => {
      if (!mine(i)) return;
      const r = sweep(name, page, k);
      out.push(r);
      console.log(name, PAGES[page], k + 1, r.steps.filter((s) => s[2].length).length, 'changes', [...new Set(r.steps.map((s) => s[1]))].slice(0, 8).join('|'));
    });
    writeFileSync(outFile('panel_map.json'), JSON.stringify(out));
  } else if (cmd === 'texts') {
    const map = (args.length > 1 ? args.slice(1) : ['panel_map.json', 'panel_map_more.json', 'panel_map_shift.json'].map((f) => new URL(f, WORK))).flatMap((f) => JSON.parse(readFileSync(f, 'utf8')));
    const where = knobsOf(map);
    const only = rest.find((a) => a.startsWith('--keys='))?.slice(7).split(',');
    const keys = Object.keys(where).filter((k, i) => (only ? only.includes(k) : mine(i)));
    const out = texts(map, keys, (...x) => console.log(...x));
    const missing = [...P, ...G].filter((p) => !where[p.key] && !p.readOnly).map((p) => `${p.key} ${p.label}`);
    writeFileSync(outFile('panel_texts.json'), JSON.stringify({ where, texts: out, missing }));
    console.log('no knob found for', missing.length, missing.join(', '));
  } else if (cmd === 'merge') {
    const [out, ...ins] = args;
    const parts = ins.map((f) => JSON.parse(readFileSync(f, 'utf8')));
    if (Array.isArray(parts[0])) writeFileSync(out, JSON.stringify(parts.flat()));
    else writeFileSync(out, JSON.stringify({ where: Object.assign({}, ...parts.map((x) => x.where)), missing: parts[parts.length - 1].missing, texts: Object.assign({}, ...parts.map((x) => x.texts)) }));
    console.log('merged', ins.length, '->', out);
  } else if (cmd === 'init') {
    const res = [0, 2, 3].map(initProgram);
    for (const r of res) console.log(r.mode, r.from, r.shown, r.after, Buffer.from(r.program).toString('hex'));
    writeFileSync(outFile('init_program.json'), JSON.stringify(res));
  } else {
    console.log('usage: map | texts | merge | init');
  }
}
