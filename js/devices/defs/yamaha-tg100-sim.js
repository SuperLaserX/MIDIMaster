// A simulated TG100 (the demo and the tests): requests, changes and controllers, as its operating system answered them
// (docs/devices/yamaha-tg100.md). Its voices are our own; only their names are the unit's.

import * as T from './yamaha-tg100-common.js';

const limitOf = (p) => (p.options ? [Math.min(...p.options.map(([v]) => v)), Math.max(...p.options.map(([v]) => v))] : [p.min ?? 0, p.max ?? 127]);
const ranges = (list) => new Map(list.filter((p) => p.size !== 2).map((p) => [p.offset, limitOf(p)]));
const RANGE = {
  system: new Map([...ranges(T.SYSTEM), [13, [0, 0]], [14, [0, 0]], [15, [0, 0]]]),
  parts: new Map([...ranges(T.PARAMS.filter((p) => p.part === 0)), [0, [0, 127]], [1, [0, 127]]]),
  voice: ranges(T.VOICE),
  drums: new Map([[0, [0, 127]], [1, [0, 15]], [2, [0, 8]]]),
};
for (let i = 0; i < T.NAME_LENGTH; i++) RANGE.voice.set(T.NAME_AT + i, [32, 127]);
const PAIRS = new Map(T.VOICE.filter((p) => p.size === 2).map((p) => [p.offset, p.max]));
const limit = (v, [lo, hi]) => Math.max(lo, Math.min(hi, v));
const MODE_START = { [T.MODE.DO]: { bank: 0x70, program: 12, kit: 125, bend: 3 }, [T.MODE.CM]: { bank: 0x7f, program: 0, kit: 127, bend: 12 } };
/** The channels that the modes start with, part 1 first. */
const CHANNELS = { [T.MODE.DO]: [0, 1, 2, 3, 4, 5, 6, 7, 8, 14, 16, 16, 16, 16, 9, 16], [T.MODE.CM]: [16, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15] };

export function tg100Simulator() {
  const mem = { system: T.systemInit(), parts: T.partsInit(), drums: T.drumsInit(), voices: Array.from({ length: T.VOICES }, (_, i) => T.voiceInit(T.PRESETS[i])) };
  const rpn = Array.from({ length: 16 }, () => [127, 127]);
  const mine = (n) => mem.system[3] === T.OFF || mem.system[3] === n;
  const loadKit = () => { for (let i = 0; i < T.NOTES; i++) { mem.drums[3 * i + 1] = 0; mem.drums[3 * i + 2] = 4; } };

  function startMode() {
    const s = MODE_START[mem.system[T.MODE_AT]];
    const start = T.systemInit(), stay = [3, 4, T.MODE_AT, 9]; // the settings that stay
    for (const at of stay) start[at] = mem.system[at];
    if (!mem.system[T.REVERB_AT]) start[T.REVERB_AT + 1] = mem.system[T.REVERB_AT + 1];
    mem.system.set(start); mem.parts = T.partsInit(); loadKit();
    if (!s) return;
    for (let p = 0; p < T.PARTS; p++) { const o = p * T.PART_SIZE; mem.parts[o] = s.bank; mem.parts[o + 1] = p === 9 ? s.kit : s.program; mem.parts[o + 0x12] = s.bend; mem.parts[o + 2] = CHANNELS[mem.system[T.MODE_AT]][p]; }
  }

  function take(m) {
    const was = mem.system[T.REVERB_AT];
    let mode = false, reverb = false;
    const hit = new Map(); // where the tune bytes, bank and program came from: only whole pairs count
    m.data.forEach((v, i) => {
      const p = T.placeOf(m.at + i);
      if (!p) return;
      const d = p.key === 'voice' ? mem.voices[p.slot] : mem[p.key], a = p.key === 'parts' ? p.at % T.PART_SIZE : p.key === 'drums' ? p.at % 3 : p.at;
      if ((p.key === 'system' && a < 2) || (p.key === 'parts' && (a < 2 || a === 4 || a === 5))) { hit.set(`${p.key}:${p.at}`, v); return; }
      if (p.key === 'voice') for (const [at, max] of PAIRS) if (a === at || a === at + 1) { d[a] = a === at ? Math.min(v, max >> 4) : v & 15; if (d[at] * 16 + d[at + 1] > max) d[at + 1] = max & 15; return; }
      d[p.at] = p.key === 'parts' && a === T.MONO && mem.system[T.MODE_AT] === T.MODE.DO ? 255 : limit(v, RANGE[p.key].get(a) ?? [0, 127]);
      if (p.key === 'system' && a === T.MODE_AT) mode = true;
      if (p.key === 'system' && a === T.REVERB_AT) reverb = true;
    });
    for (const [k, v] of hit) {
      const [key, s] = k.split(':'), at = Number(s), a = key === 'parts' ? at % T.PART_SIZE : at, d = mem[key];
      if (key === 'parts' && a < 2) {
        const gm = mem.system[T.MODE_AT] === T.MODE.GM;
        if (a === 0) { d[at] = gm ? v : 255; if (hit.has(`parts:${at + 1}`)) { d[at + 1] = !gm && at === 9 * T.PART_SIZE ? 255 : hit.get(`parts:${at + 1}`); } if (at === 9 * T.PART_SIZE) loadKit(); }
        continue;
      }
      if (a === (key === 'parts' ? 4 : 0) && hit.has(`${key}:${at + 1}`)) { const t = limit((v & 15) * 16 + (hit.get(`${key}:${at + 1}`) & 15), [0x1c, 0xe4]); d[at] = t >> 4; d[at + 1] = t & 15; }
    }
    if (mode) startMode();
    // the level always comes with the type, the time only with another type
    if (reverb) { const now = mem.system[T.REVERB_AT], [time, level] = T.REVERB_START[now]; if (now !== was) mem.system[T.REVERB_AT + 1] = time; mem.system[T.REVERB_AT + 2] = level; }
  }

  function answer(m) {
    const ctx = { deviceId: m.device }, out = [];
    if (m.at < 0) {
      const n = m.at + 0xc0000 - 0x90410;
      if (n === -16) return [T.message(ctx, m.at, Array.from('#0068  VER=1.10 ', (c) => c.charCodeAt(0)))];
      const i = Math.floor(n / T.VOICE_SIZE);
      return n >= 0 && i < T.PRESETS.length ? [T.message(ctx, m.at, T.voiceInit(T.PRESETS[i]).slice(n % T.VOICE_SIZE, (n % T.VOICE_SIZE) + m.count))] : [];
    }
    const first = T.placeOf(m.at), last = T.placeOf(m.at + m.count - 1);
    if (!first || last?.key !== first.key || (first.key === 'system' && first.at < T.REVERB_AT && last.at >= T.REVERB_AT)) return [];
    const size = { system: 99, parts: T.PART_SIZE, voice: T.VOICE_SIZE, drums: 3 }[first.key];
    const from = first.key === 'system' ? 0 : T.PLACES[first.key];
    for (let at = m.at; at < m.at + m.count;) {
      const end = Math.min(m.at + m.count, from + (Math.floor((at - from) / size) + 1) * size), bytes = [];
      for (let i = at; i < end; i++) { const p = T.placeOf(i); bytes.push((p.key === 'voice' ? mem.voices[p.slot] : mem[p.key])[p.at]); }
      out.push(T.message(ctx, at, bytes)); at = end;
    }
    return out;
  }

  function channel(raw) {
    const ch = raw[0] & 15, kind = raw[0] & 0xf0, mode = mem.system[T.MODE_AT];
    if (kind === 0xb0 && raw[1] === 101) rpn[ch][0] = raw[2];
    if (kind === 0xb0 && raw[1] === 100) rpn[ch][1] = raw[2];
    for (let p = 0; p < T.PARTS; p++) {
      const o = p * T.PART_SIZE, d = mem.parts;
      if (d[o + 2] !== ch) continue;
      if (kind === 0xc0 && mem.system[5]) { if (mode === T.MODE.GM) { d[o + 1] = raw[1]; if (p === 9) loadKit(); } else if (p !== 9 && T.voiceName(p, d[o] === 255 ? MODE_START[mode].bank : d[o], raw[1])) d[o + 1] = raw[1]; }
      if (kind !== 0xb0) continue;
      if (raw[1] === 7 && mem.system[6]) d[o + 7] = raw[2];
      if ((raw[1] === 126 || (raw[1] === 127 && !raw[2])) && p !== 9 && mode !== T.MODE.DO) d[o + 3] = raw[1] - 126;
      if (raw[1] === 6 && rpn[ch][0] === 0 && rpn[ch][1] === 0 && p !== 9) d[o + 0x12] = Math.min(24, raw[2]);
      if (raw[1] === 6 && rpn[ch][0] === 0 && rpn[ch][1] === 2) d[o + 6] = limit(raw[2], [0x28, 0x58]);
    }
  }
  function handle(raw) {
    const d = Array.from(raw);
    if (d[0] < 0xf0) { channel(d); return []; }
    const m = T.parse(d);
    if (!m?.ok || !mine(m.device) || !mem.system[4]) return [];
    if (m.request) return answer(m);
    take(m); return [];
  }
  return { mem, handle };
}
