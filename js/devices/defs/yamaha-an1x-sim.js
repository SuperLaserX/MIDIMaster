// A simulated AN1x (the demo and the tests): what its operating system does with the messages of the editor (docs/devices/yamaha-an1x.md).
// Its voices and patterns are plain ones of our own.
import * as F from './yamaha-an1x-format.js';
import { paramRange, readParam, writeParam } from '../../core/model/memmap.js';
import { sampleShape } from './yamaha-an1x-shapes.js';

const AT = new Map();
for (const p of F.VOICE_PARAMS) if (p.curve === undefined) for (let i = 0; i < p.size; i++) AT.set(p.offset + i, p);
const SYS = new Map(F.SYSTEM_PARAMS.map((p) => [p.offset, p]));

/** Every value inside its range, as the unit repairs what a dump brings. */
function repair(d, params) {
  for (const p of params) {
    if (p.curve !== undefined) continue;
    const v = { ...p, ...(p.dynamic?.(d, {}) ?? {}) };
    if (v.hidden && !p.options) continue;
    writeParam(d, v, readParam(d, v));
  }
  return d;
}
function demoPattern(n) {
  const d = F.patternInit(), scale = [0, 3, 5, 7, 10, 12];
  for (let i = 0; i < 16; i++) { d[6 + i] = 48 + scale[(i * (n % 5 + 1) + n) % 6]; d[0x16 + i] = (i * 7 + n) % 5 ? 100 - (i % 4) * 12 : 0; d[0x26 + i] = 40 + (i % 3) * 12; d[0x36 + i] = (i * 8 + n) & 127; }
  return d;
}
function demoVoice(n) {
  const d = F.setName(F.voiceInit(), `Demo ${String(n + 1).padStart(3, '0')}`);
  d[F.CATEGORY] = n % 23;
  d.set(demoPattern(n), F.SEQ);
  if (n === 0) { // shows every page
    F.setName(d, 'Demo Move');
    d[F.LAYER] = 2; d[F.VARI] = 4; F.effectStart(d, F.VARI); d[F.SCENE[0] + 0x42] = 50; d[0x31] = 60; d[0x41] = 50; d[F.ARP_SEQ] = 1; d[F.SCENE[1] + 9] = 5; d[F.SCENE[1] + 0x32] = 3; d[F.SCENE[0] + 0x2e] = 50; d[F.SCENE[0] + 0x2f] = 60;
    [[43, 'sine', 2], [44, 'up', 1], [0, 'flat', 1], [0, 'flat', 1]].forEach(([param, shape, cycles], t) => { d[0x60 + 2 * t] = param; d[0x61 + 2 * t] = param ? 15 : 0; sampleShape(shape, new Array(F.POINTS).fill(128), cycles).forEach((v, i) => F.setPoint(d, t, i, v)); });
  }
  return d;
}

export function an1xSimulator() {
  const mem = { system: F.systemInit(), voices: Array.from({ length: 128 }, (_, i) => demoVoice(i)), patterns: Array.from({ length: 128 }, (_, i) => demoPattern(i)) };
  mem.edit = Uint8Array.from(mem.voices[0]);

  function change(m) {
    if (m.at < 0) return; // the mix of the two scenes: not kept in a voice
    const d = m.system ? mem.system : mem.edit;
    if (!m.system && m.at < F.NAME_LEN) { d[m.at] = m.bytes[0]; return; }
    const p = (m.system ? SYS : AT).get(m.at);
    if (!p || p.offset !== m.at || m.bytes.length < p.size) return;
    const was = Uint8Array.from(d), v = { ...p, ...(p.dynamic?.(d, {}) ?? {}) };
    if (v.hidden && !p.options) return;
    const raw = Uint8Array.from(d);
    m.bytes.slice(0, p.size).forEach((b, i) => { raw[m.at + i] = b; });
    const { min, max } = paramRange(v);
    d.set(was);
    writeParam(d, v, Math.max(min, Math.min(max, readParam(raw, p))));
    if (!m.system && [F.VARI, F.DELAY, F.REVERB].includes(m.at) && d[m.at] !== was[m.at]) F.effectStart(d, m.at);
  }

  return {
    mem,
    handle(raw) {
      const b = Array.from(raw);
      if ((b[0] & 0xf0) === 0xc0) { mem.edit = Uint8Array.from(mem.voices[b[1] & 127]); return []; }
      if (b[0] !== 0xf0) return null;
      if (b[1] === 0x7e && b[3] === 6 && b[4] === 1) return [[0xf0, 0x7e, 0x7f, 6, 2, 0x43, 0, 0x41, 0x1a, 2, 0, 0, 0, 0x7e, 0xf7]];
      if (b[1] !== F.YAMAHA || b[3] !== F.MODEL) return null;
      const ctx = { deviceId: b[2] & 15 };
      if ((b[2] & 0xf0) === 0x20) {
        const a = b.slice(4, 7), k = F.BLOCKS.find(([x]) => x[0] === a[0] && x[1] === a[1]);
        const d = a[0] === 0 ? mem.system : a[0] === 1 ? mem.patterns[a[1]] : a[0] === 0x11 ? mem.voices[a[1]] : k ? mem.edit.subarray(k[1], k[1] + k[2]) : null;
        return d ? [F.dumpMsg(ctx, a, d)] : [];
      }
      const x = F.parseDump(b);
      if (x) {
        if (x.kind === 'system') mem.system = repair(x.data, F.SYSTEM_PARAMS);
        else if (x.kind === 'pattern') mem.patterns[x.no] = repair(x.data, F.PATTERN_PARAMS);
        else if (x.kind === 'voice') mem.voices[x.no] = repair(x.data, F.VOICE_PARAMS);
        else if (x.kind === 'edit') { mem.edit.set(x.data, x.at); repair(mem.edit, F.VOICE_PARAMS); }
        return [];
      }
      const m = F.parseChange(b);
      if (m) change(m);
      return m ? [] : null;
    },
  };
}
