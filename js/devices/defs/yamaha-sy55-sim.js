// A simulated SY55 or TG55 (the demo and the tests): what the operating system does with the editor's messages (docs/devices/yamaha-sy55.md).
// Its voices, drum sets and multis are plain ones of our own.
import * as F from './yamaha-sy55-format.js';
import { paramRange, readParam, writeParam } from '../../core/model/memmap.js';

const DEMO = [['Demo Pad', 7, [29, 38, 30, 57]], ['Demo Keys', 6, [1, 0]], ['Demo Brass', 6, [18, 19]], ['Demo Bass', 5, [27]], ['Demo Bell', 6, [57, 34]]];
function demoVoice(n) {
  const [name, mode, waves] = DEMO[n % DEMO.length], d = F.setName(F.voiceInit(), `${name}${n >= DEMO.length ? ` ${n + 1}` : ''}`);
  d[F.MODE] = mode;
  waves.forEach((w, e) => {
    const at = F.elAt(e), m = F.mixAt(e);
    d[at + 1] = w; d[m] = 110 - 12 * e; d[m + 1] = e & 1 ? 8 | 2 : 1; d[m + 7] = 32 + (e & 1 ? 12 : -12) * (waves.length > 1 ? 1 : 0);
    d.set([1, 70 + 6 * e, 0, 40, 30, 25, 20, 30, 40, 64, 100, 84, 76, 72, 64, 64], at + 0x1a); d[at + 0x4c] = 20;
    d.set([0, n % 5 ? 60 : 30, 36, 28, 0, 34, 54, 46], at + 0x4f); d[at + 0x14] = 8;
  });
  d[F.EFFECT] = 1 + (n * 3) % 34; F.effectStart(d);
  return d;
}
function demoMulti(n) {
  const d = F.setName(F.multiInit(), `Demo ${n + 1}`, 0);
  [[0, n % 62], [1, 3], [2, 2], [9, 62]].forEach(([part, voice]) => { d[F.PART_AT + 9 * part] = 0x40; d[F.PART_AT + 9 * part + 2] = voice; });
  return d;
}

export function sy55Simulator(tg = false) {
  const drums = [0, 1].map((n) => F.setName(F.drumInit(), `Demo Set ${n + 1}`));
  const voices = [...Array.from({ length: 62 }, (_, i) => demoVoice(i)), ...drums], multis = Array.from({ length: 16 }, (_, i) => demoMulti(i));
  const mem = { voices, multis, presets: voices.map((d) => Uint8Array.from(d)), presetMultis: multis.map((d) => Uint8Array.from(d)), system: F.systemInit(), voice: Uint8Array.from(voices[0]), multi: Uint8Array.from(multis[0]), playing: 'voice', bank: 0 };
  const LISTS = { voice: F.VOICE_PARAMS, drum: F.drumParams(tg), multi: F.multiParams(tg), system: F.systemParams(tg) };
  const byAt = Object.fromEntries(Object.entries(LISTS).map(([k, list]) => { const m = new Map(); for (const p of list) m.set(p.offset, [...(m.get(p.offset) ?? []), p]); return [k, m]; }));
  const kindNow = () => (mem.playing === 'multi' ? 'multi' : mem.voice[F.MODE] === F.DRUM_MODE ? 'drum' : 'voice');

  function set(kind, d, at, value) {
    const name = kind === 'multi' ? at < 10 : kind !== 'system' && at >= 1 && at < 11;
    if (name) { d[at] = Math.max(32, value); return; }
    const was = Uint8Array.from(d), raw = Uint8Array.from(d);
    const from = kind === 'drum' && at >= F.KEY_AT ? at - ((at - F.KEY_AT) & 7) : kind === 'multi' && at >= F.PART_AT ? at - ((at - F.PART_AT) % 9) : at;
    if (at !== from && !(d[from] & (kind === 'drum' ? F.KEY_ON : F.PART_ON))) return; // off: only its switch is taken
    raw[at] = value;
    for (const p of byAt[kind].get(at) ?? []) {
      const v = { ...p, ...(p.dynamic?.(was, {}) ?? {}) };
      if (v.hidden) continue;
      const { min, max } = paramRange(v);
      writeParam(d, v, Math.max(min, Math.min(max, readParam(raw, p))));
    }
    if (kind !== 'system' && at === F.EFFECT && d[at] !== was[at]) F.effectStart(d);
  }
  const mode = (to) => { mem.playing = to; };

  return {
    mem, kindNow,
    handle(raw) {
      const b = Array.from(raw), sys = mem.system;
      if ((b[0] & 0xf0) === 0xc0) {
        if (sys[F.PROGRAM_AT] === 0) return [];
        if (sys[F.PROGRAM_AT] === 2 && b[1] >= 0x7a) { mem.bank = b[1]; return []; }
        const from = { 0x7c: mem.presets, 0x7d: mem.multis, 0x7f: mem.presetMultis }[mem.bank] ?? mem.voices;
        if (from === mem.multis || from === mem.presetMultis) { if (b[1] >= 0x40 && b[1] < 0x50) { mode('multi'); mem.multi = Uint8Array.from(from[b[1] - 0x40]); } } else if (b[1] < 64) { mode('voice'); mem.voice = Uint8Array.from(from[b[1]]); }
        return [];
      }
      if (b[0] !== 0xf0 || b[1] !== F.YAMAHA) return null;
      const ctx = { deviceId: b[2] & 15 };
      if (sys[F.DEVICE_AT] !== 17 && sys[F.DEVICE_AT] !== ctx.deviceId + 1) return [];
      if ((b[2] & 0xf0) === 0x20) {
        const id = String.fromCharCode(...b.slice(4, 14)), from = b[28], no = b[29], edit = from === F.EDIT, kind = { 'LM  8103VC': 'voice', 'LM  8103MU': 'multi', 'LM  8103SY': 'system' }[id];
        const d = kind === 'system' ? sys : kind === 'voice' ? (edit ? mem.voice : (from === F.PRESET ? mem.presets : mem.voices)[no]) : kind === 'multi' ? (edit ? mem.multi : (from === F.PRESET ? mem.presetMultis : mem.multis)[no]) : null;
        return d ? [F.dumpMsg(ctx, kind === 'voice' && d[F.MODE] === F.DRUM_MODE ? 'drum' : kind, from, no, d)] : [];
      }
      const x = F.parseDump(b);
      if (x) {
        const report = (code) => [0xf0, F.YAMAHA, 0x10 | ctx.deviceId, F.MODEL, 0x7f, 0, 0, 0, 0, code, 0xf7];
        if (x.kind === 'system') { if (sys[F.PROTECT_AT]) return [report(6)]; mem.system = x.data; return [report(0x1f), report(0x1e)]; }
        if (x.from === F.EDIT) { if (x.kind === 'multi') { if (mem.playing === 'multi') mem.multi = x.data; } else if (mem.playing === 'voice') mem.voice = x.data; return [report(0x1f), report(0x1e)]; }
        if (sys[F.PROTECT_AT]) return [report(6)];
        if (x.kind === 'multi') mem.multis[x.no & 15] = x.data;
        else if ((x.kind === 'drum') !== x.no > 61) return [report(0x19)];
        else mem.voices[x.no] = x.data;
        return [report(0x1f), report(0x1e)];
      }
      const m = F.parseChange(b);
      if (!m) return null;
      if (m.tune !== undefined) { sys[1] = m.tune; return []; }
      if (m.group === 0x0d) { if (m.value === 0x40) { if (m.param === F.KEY.voice) mode('voice'); if (m.param === F.KEY.multi) mode('multi'); } return []; }
      if (m.group === 0x0f) { if (m.param < F.SYSTEM_SIZE) set('system', sys, m.param, m.value); return []; }
      const kind = kindNow(), at = { voice: F.voiceAt, drum: F.drumAt, multi: F.multiAt }[kind](m);
      if (at >= 0) set(kind, kind === 'multi' ? mem.multi : mem.voice, at, m.value);
      return [];
    },
  };
}
