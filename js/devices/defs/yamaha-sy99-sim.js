// A simulated SY99 (the demo and the tests): what its operating system does with the editor's messages (docs/devices/yamaha-sy99.md).
// Its voices, drum sets, multis and tables are plain ones of our own.
import * as F from './yamaha-sy99-format.js';
import { simulateSamples } from './yamaha-sy99-samples.js';
import { WAVES, WAVES2 } from './yamaha-sy99-data.js';
import { paramRange, readParam, writeParam } from '../../core/model/memmap.js';

const wave = (n) => (WAVES.includes(n) ? [0, WAVES.indexOf(n)] : [4, WAVES2.indexOf(n)]);
const DEMO = [['Demo FM', 3, []], ['Demo Pad', 6, ['Pad 1', 'Strings1']], ['Demo Mix', 8, [null, 'Choir']], ['Demo Bell', 4, []], ['Demo Bass', 5, ['E.Bass 1']], ['Demo Four', 7, ['AnlgSaw1', 'AnlgSaw2', 'Pulse 50', 'Tri']]];
function demoVoice(n) {
  const [name, mode, waves] = DEMO[n % DEMO.length], d = F.setName(F.voiceInit(), `${name}${n >= DEMO.length ? ` ${n + 1}` : ''}`);
  d[F.MODE] = mode;
  [...F.kinds(d)].forEach((k, e) => {
    d[F.mixAt(e)] = 110 - 10 * e; d[F.mixAt(e) + 1] = e & 1 ? 8 | 2 : 1;
    if (k === 'F') {
      F.setAlgorithm(d, e, (n * 7) % 45);
      for (let op = 1; op <= 6; op++) { const o = F.opAt(e, op); d[o + 0x1b] = F.ALGORITHMS[d[F.afmAt(e) + F.COMMON5]].carriers.includes(op) ? 105 : 60 + ((n * 5 + op * 9) % 30); d[o + 0x25] = [1, 1, 2, 3, 1, 7][(n + op) % 6]; d[o + 9] = 30; d[o + 8] = 45; }
      return;
    }
    const at = F.awmAt(e), f = at + F.AWM_FILTER;
    d.set(wave(waves[e] ?? 'Piano'), at);
    d.set([1, 80 + 6 * e, 0, 40, 30, 25, 20, 30, 40, 64, 100, 84, 76, 72, 64, 64], f); d[f + 50] = 20;
    d.set([0, n % 5 ? 60 : 30, 36, 28, 0, 34, 54, 46], at + 0x4f); d[at + 0x14] = 8;
  });
  d[F.EFFECT + 1] = (n * 5) % 63; F.effectStart(d, F.EFFECT, 0);
  return d;
}
function demoMulti(n) {
  const d = F.setName(F.multiInit(), `Demo ${n + 1}`, 0, F.MULTI_NAME);
  [[0, n % 61], [1, 3], [2, 2], [9, 61]].forEach(([part, voice]) => { d[F.PART_AT + F.PART_SIZE * part] = 0x43; d[F.PART_AT + F.PART_SIZE * part + 2] = voice; });
  return d;
}
function demoPan(n) { const d = F.setName(F.panInit(), n ? `Pan ${n + 1}` : 'Center', F.PAN_NAME); d[0] = n % 3; d[1] = n ? 40 : 0; d.set([32, 20 + (n % 24), 44 - (n % 24), 32, 32], 9); return d; }

export function sy99Simulator({ kb = 512 } = {}) {
  const copy = (l) => l.map((d) => Uint8Array.from(d));
  const voices = Array.from({ length: 64 }, (_, i) => (i > 60 ? F.setName(F.drumInit(), `Demo Set ${i - 60}`) : demoVoice(i < 48 && i % 6 === 5 ? i + 1 : i))), multis = Array.from({ length: 16 }, (_, i) => demoMulti(i)), pans = Array.from({ length: 32 }, (_, i) => demoPan(i));
  const mem = { voices, multis, pans, tunings: [0, 1].map((i) => F.setName(F.tuningInit(), `User ${i + 1}`, F.TUNING_NAME)), system: F.systemInit(), voice: Uint8Array.from(voices[0]), multi: Uint8Array.from(multis[0]), playing: 'voice', bank: 0, half: 0 };
  const samples = simulateSamples({ kb, dev: () => (mem.system[F.DEVICE_AT] === 17 ? null : mem.system[F.DEVICE_AT] - 1), protect: () => !!mem.system[F.PROTECT_AT] });
  const presets = { 2: { voice: copy(voices), multi: copy(multis), pan: Array.from({ length: 64 }, (_, i) => demoPan(i)) }, 3: { voice: copy(voices) } };
  const LISTS = { voice: F.VOICE_PARAMS, drum: F.DRUM_PARAMS, multi: F.MULTI_PARAMS, pan: F.PAN_PARAMS, system: F.systemParams(false) };
  const byAt = Object.fromEntries(Object.entries(LISTS).map(([k, list]) => { const m = new Map(); for (const p of list) m.set(p.offset, [...(m.get(p.offset) ?? []), p]); return [k, m]; }));
  const kindNow = () => (mem.playing === 'multi' ? 'multi' : mem.voice[F.MODE] === F.DRUM_MODE ? 'drum' : 'voice');
  const fxAt = { voice: F.EFFECT, drum: F.EFFECT, multi: F.MULTI_FX };
  let half = null, key = null, left = null;

  function set(kind, d, at, value) {
    const name = { voice: at >= 1 && at < 11, drum: at >= 1 && at < 11, multi: at < F.MULTI_NAME, pan: at >= F.PAN_NAME, system: at < 40 }[kind];
    if (name) { d[at] = Math.max(32, value); return; }
    const o = at - F.AFM, tap = kind === 'voice' && o >= 0 && at < F.AWM && o % F.AFM_SIZE < F.COMMON5 && o % F.AFM_SIZE % F.OP_SIZE === 0x14;
    if (tap) { // a feedback path moves by two messages: the operator it leaves, then the one it goes to
      const k = value & 3;
      if (!k) left = d[at] & 3 ? { at, k: d[at] & 3 } : null;
      else if (left?.k === k && !(d[at] & 3)) { d[left.at] &= 0xfc; d[at] |= k; left = null; }
      return;
    }
    const was = Uint8Array.from(d), raw = Uint8Array.from(d);
    if (kind === 'multi' && at >= F.PART_AT && (at - F.PART_AT) % F.PART_SIZE && !(d[at - ((at - F.PART_AT) % F.PART_SIZE)] & F.PART_ON)) return;
    if (kind in fxAt) F.putByte(kind, raw, at, value); else raw[at] = value;
    // bytes that hold several settings, and those the page has no control for, go as they are
    const list = (byAt[kind].get(at) ?? []).map((p) => ({ ...p, ...(p.dynamic?.(raw, {}) ?? {}) }));
    if (list.length !== 1 || list[0].hidden || list[0].get && !(kind in fxAt && at >= fxAt[kind] && at < fxAt[kind] + F.FX_SIZE)) { if (!list.length || !list.every((p) => p.hidden)) d.set(raw); } else {
      const { min, max } = paramRange(list[0]);
      writeParam(d, list[0], Math.max(min, Math.min(max, readParam(raw, list[0]))));
    }
    if (kind === 'voice') for (let e = 0; e < 4; e++) { const c = F.afmAt(e) + F.COMMON5; if (at === c && F.kinds(d)[e] === 'F') F.setAlgorithm(d, e, d[c]); }
    if (kind in fxAt) for (const [n, o] of [[0, 1], [1, 0x18]]) if (at === fxAt[kind] + o && d[at] !== was[at]) F.effectStart(d, fxAt[kind], n);
  }
  function press(code) {
    const K = F.KEY;
    if (code === K.voice) mem.playing = 'voice';
    if (code === K.multi) mem.playing = 'multi';
    if (code === K.internal) mem.from = F.INTERNAL;
    if (code === K.preset1) mem.from = F.PRESET1;
    if (code === K.preset2) mem.from = F.PRESET2;
    if (code >= K.bank && code < K.bank + 4) mem.bank = code - K.bank;
    if (code >= K.number && code < K.number + 16) {
      const from = mem.from ?? F.INTERNAL, n = code - K.number;
      if (mem.playing === 'multi') mem.multi = Uint8Array.from((from ? presets[2].multi : mem.multis)[n]);
      else mem.voice = Uint8Array.from((from ? presets[from].voice : mem.voices)[16 * mem.bank + n]);
    }
  }

  return {
    mem, kindNow, samples: samples.list,
    handle(raw) {
      const b = Array.from(raw), sys = mem.system;
      if ((b[0] & 0xf0) === 0xc0) { if (sys[F.PROGRAM_AT] && b[1] < 64) { mem.playing = 'voice'; mem.voice = Uint8Array.from(mem.voices[b[1]]); } return []; }
      if (b[0] === 0xf0 && b[1] === 0x7e) return samples.handle(b);
      if (b[0] !== 0xf0 || b[1] !== F.YAMAHA) return null;
      const ctx = { deviceId: b[2] & 15 };
      if (sys[F.DEVICE_AT] !== 17 && sys[F.DEVICE_AT] !== ctx.deviceId + 1) return [];
      if ((b[2] & 0xf0) === 0x20) {
        const id = String.fromCharCode(...b.slice(4, 14)), from = b[28], no = b[29], kind = { 'LM  0040VC': 'voice', 'LM  0040MU': 'multi', 'LM  8101PN': 'pan', 'LM  8101MT': 'tuning', 'LM  8101SY': 'system' }[id];
        if (id === 'LM  0040SA') { const m = from === 0 ? samples.info(ctx, no) : null; return m ? [m] : []; }
        if (kind === 'system') return F.dumpMsgs(ctx, kind, from, no, sys);
        const d = kind && (from === F.INTERNAL ? { voice: mem.voices, multi: mem.multis, pan: mem.pans, tuning: mem.tunings } : presets[from])?.[kind]?.[no]; // what plays is never sent
        return d ? F.dumpMsgs(ctx, kind === 'voice' && d[F.MODE] === F.DRUM_MODE ? 'drum' : kind, from, no, d) : [];
      }
      const m = F.parseMsg(b);
      if (m) {
        if (m.id === 'VC' || m.id === 'MU') { if (!m.add) { half = b; return []; } if (!half) return []; }
        const [x] = F.things(m.add ? [half, b] : [b]);
        half = null;
        if (!x?.kind) return [];
        if (x.kind === 'system') { if (!sys[F.PROTECT_AT]) mem.system = x.data; return []; }
        if (x.from === F.EDIT) { if (x.kind === 'multi') { mem.playing = 'multi'; mem.multi = x.data; } else { mem.playing = 'voice'; mem.voice = x.data; } return []; }
        if (sys[F.PROTECT_AT] || x.from !== F.INTERNAL || ((x.kind === 'voice' || x.kind === 'drum') && !F.fits(x.data, x.no))) return [];
        ({ voice: mem.voices, drum: mem.voices, multi: mem.multis, pan: mem.pans, tuning: mem.tunings })[x.kind][x.no] = x.data;
        return [];
      }
      const c = F.parseChange(b);
      if (!c) return null;
      if (c.tune !== undefined) { sys[0x29] = c.tune; return []; }
      if (c.group === 0x0d) { if (c.value === 0) key = c.param; else if (key === c.param) press(key); return []; }
      if (c.group === 0x0f) { if (c.param < F.SYSTEM_SIZE) set('system', sys, c.param, c.value); return []; }
      if (c.group === 0x0a) { if (mem.pans[c.sub] && c.param < F.PAN_SIZE) set('pan', mem.pans[c.sub], c.param, c.value); return []; }
      if (c.group === 0x0b) { const d = mem.tunings[c.sub]; if (d && c.param < F.TUNING_NAME) { if (!(c.param & 1)) { const v = Math.min(10794, c.value); d[c.param] = v >> 7; d[c.param + 1] = v & 127; } } else if (d && c.param < F.TUNING_SIZE) d[c.param] = Math.max(32, c.value); return []; }
      const kind = kindNow(), d = kind === 'multi' ? mem.multi : mem.voice, at = F.AT[kind](c, d);
      if (at >= 0) set(kind, d, at, c.value);
      return [];
    },
  };
}
