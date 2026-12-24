// A simulated RM50 (the demo and the tests): its memories, dumps, settings and refusals as its own program has them (docs/devices/yamaha-rm50.md,
// compared with it in tests/yamaha-rm50-emu.test.js). Names of the presets as the unit lists them; every sound setting is a plain one of our own.
import * as F from './yamaha-rm50-format.js';

const many = (n, f) => Array.from({ length: n }, (_, i) => f(i)), copy = (d) => Uint8Array.from(d);
// a wave, attack, decay and release for each kind of voice: bass drum, snare, tom, cymbal, percussion, effect
const KIND = [[2, 0, 38, 30], [20, 0, 36, 30], [58, 0, 34, 28], [44, 0, 40, 34], [71, 0, 38, 30], [108, 0, 30, 24]];
const DEMO = [['BD Demo', 0], ['SD Demo', 1], ['TM Demo', 2], ['CY Demo', 3], ['PC Demo', 4], ['FX Demo', 5]];
function sound(kind, n, name) {
  const d = F.setName('voice')(F.INIT.voice(), name), [wave, attack, decay, release] = KIND[kind];
  for (const w of [0, 1]) { const a = F.waveAt(w); d[a] = wave + ((n + 3 * w) % 12); d[a + 5] = attack; d[a + 6] = decay - (n % 9); d[a + 7] = release; }
  d[F.waveAt(0) + 3] = 34 + (n % 5); d[F.waveAt(1) + 1] = n % 3 ? 0 : 40;
  return d;
}
const demo = (n) => sound(DEMO[n % 6][1], n, n < 6 ? DEMO[n][0] : `${DEMO[n % 6][0].slice(0, 3)}Own${n + 1}`.slice(0, 8));
function demoKit(n, name) {
  const d = F.setName('kit')(F.INIT.kit(), name);
  // our own layout: bass drums, snares, percussion, cymbals, toms, one after another
  for (let k = 0; k < F.KEYS; k++) { const bank = [0, 1, 1, 4, 3, 2, 3][(k * 2 + (n % 3)) % 7]; F.setRef(d, F.keyAt(k) + 1, bank, (n * 7 + k) % F.COUNTS[bank]); }
  if (n % 2) F.setRef(d, F.secondAt(1), 6, n % 6);
  return d;
}
// where a setting of a wave lies: [offset, shift, width, highest value, or the values allowed]; of a value the unit reads 7 bits unless it needs 8
const signed = (v) => (v & 15) !== 8 && v < 16, WAVE = {
  1: [20, 0, 8, 144], 2: [24, 0, 8, (v) => v <= 120 || (v >= 136 && v < 256)], 3: [1, 0, 6, 63], 4: [2, 0, 8, 32], 7: [5, 6, 1, 1], 8: [5, 0, 6, 63], 9: [6, 0, 8, 63], 10: [7, 0, 8, 63], 11: [8, 3, 3, 7], 12: [8, 0, 3, 4], 13: [9, 0, 8, 127], 14: [10, 0, 8, 99],
  15: [11, 0, 8, 126], 16: [12, 0, 8, 63], 17: [13, 4, 4, signed], 18: [13, 0, 4, signed], 19: [14, 4, 4, signed], 20: [14, 0, 4, signed], 21: [15, 4, 3, 5], 22: [15, 0, 3, 7], 23: [16, 0, 8, 99], 24: [17, 0, 8, 99], 25: [18, 6, 2, 3], 26: [18, 0, 6, 63], 27: [19, 0, 8, 127],
  28: [21, 0, 8, 63], 29: [22, 7, 1, 1], 30: [22, 0, 7, 127], 31: [23, 5, 3, 7], 32: [23, 0, 5, (v) => v < 16 || (v > 240 && v < 256)], 33: [25, 0, 8, 11],
};
const put = (d, i, shift, width, v) => { const k = ((1 << width) - 1) << shift; d[i] = (d[i] & ~k) | ((v << shift) & k); return true; };
const WIDE = new Set([WAVE[1], WAVE[2], WAVE[32]]);
const place = (d, base, at, value) => {
  const [i, shift, width, ok] = at, v = WIDE.has(at) || ok > 127 ? value : value & 127;
  return (typeof ok === 'function' ? ok(v) : v <= ok) ? put(d, base + i, shift, width, v) : false;
};

export function rm50Simulator() {
  const bodies = many(F.OFF, (b) => many(F.COUNTS[b], (n) => (F.presetNames(b) ? sound(b % 7, n, F.presetNames(b)[n]) : b >= F.WAVE_BANK ? F.setName('voice')(F.INIT.voice(), `Wave ${n + 1}`) : demo(n))));
  const kits = [many(F.KITS, (n) => demoKit(n, F.kitChoices(null, 0)[n][1].replace(/^\d+ /, ''))), many(F.KITS, (n) => demoKit(n, n < 3 ? `Demo Kit ${n + 1}` : `Own Kit${n + 1}`)), null];
  const mem = { voices: bodies, kits, multi: F.INIT.multi(), system: F.INIT.system(), programs: F.INIT.programs() };
  mem.multi[F.channelAt(0) + 3] = 0x42; F.setRef(mem.multi, F.channelAt(0) + 1, 5, 49); // channel 1: a bass over the keyboard
  const S = F.SYS, voiceOk = (bank, no) => bank < F.OFF && no < F.COUNTS[bank], refOk = (bank, no) => voiceOk(bank, no) || bank === F.OFF;
  const setRef = (d, i, v) => { if (!refOk(v >> 7, v & 127)) return false; d[i] = (d[i] & 0xf0) | (v >> 8); d[i + 1] = v & 255; return true; };
  const all = (list) => { const out = new Uint8Array(list.length * list[0].length); list.forEach((d, i) => out.set(d, i * d.length)); return out; };
  const copies = () => many(6, (i) => bodies[7 + i]).flat();
  function voice({ bank, no, part, setting: s, value: v }) {
    if (!voiceOk(bank, no)) return false;
    const d = bodies[bank][no];
    if (part === 0) return F.isWhole(bank) || F.isPresetCopy(bank) ? place(d, 0, [[0, 0, 8, 127], [1, 0, 8, 64], ...many(4, (i) => [2 + i, 0, 8, 128])][s] ?? [0, 0, 8, -1], v) : false;
    if (!F.isWhole(bank)) return false;
    if (part === 1) return s < 8 ? place(d, 9, [s, 0, 8, (x) => x > 31 && x < 128], v) : place(d, 0, { 8: [7, 4, 3, 7], 9: [7, 0, 4, 6], 10: [8, 6, 2, 3], 11: [8, 0, 6, 63] }[s] ?? [0, 0, 8, -1], v);
    if (part > 3) return false;
    const a = F.waveAt(part - 2);
    if (s === 0) { if (v > 132) return false; d[a] = v; return put(d, a + 1, 6, 2, 0); }
    if (s === 5) { v &= 127; if (v > 72 || (v === 72 && d[a + 4])) return false; d[a + 3] = v; return true; }
    if (s === 6) { v &= 127; if (v > 99 || (v && d[a + 3] === 72)) return false; d[a + 4] = v; return true; }
    return WAVE[s] ? place(d, a, WAVE[s], v) : false;
  }
  function kit({ bank, no, part, setting: s, value: v }) {
    if (bank !== 1 || no >= F.KITS || part > F.KEYS) return false;
    const d = kits[1][no], k = part - 1;
    if (!part) return place(d, s, s < 10 ? [0, 0, 8, (x) => x > 31 && x < 128] : s === 10 ? [0, 0, 8, 12] : [0, 0, 8, s < 17 ? 48 : -1], v);
    const a = F.keyAt(k), b = F.secondAt(k);
    if (s === 0) return setRef(d, a + 1, v);
    if (s === 1) return place(d, a + 1, [0, 4, 4, 15], v);
    if (s < 10) return place(d, a, [0, 9 - s, 1, 1], v);
    if (k >= F.SECOND) return false;
    return s === 10 ? setRef(d, b, v) : s === 11 ? place(d, b, [0, 4, 4, 15], v) : false;
  }
  function multi({ part, setting: s, value: v }) {
    if (part >= F.CHANNELS) return false;
    const d = mem.multi, a = F.channelAt(part);
    if (s === 0) return place(d, a + 3, [0, 6, 2, 2], v);
    if (s === 1) { if (v >> 7 > 2 || (v & 127) >= F.KITS) return false; d[a + 4] = ((v >> 7) << 6) | (v & 63); return true; }
    if (s === 2) return setRef(d, a + 1, v);
    if (s === 3) return place(d, a + 1, [0, 4, 4, 15], v);
    return s < 12 ? place(d, a, [0, 11 - s, 1, 1], v) : s === 12 ? place(d, a + 3, [0, 0, 6, 12], v) : false;
  }
  function system({ part, setting: s, value: v }) {
    const d = mem.system;
    if (part < 6) return place(d, 6 * part, [[0, 0, 7, 99], [1, 0, 7, 98], [2, 4, 4, 9], [2, 0, 4, 9], [3, 4, 4, 4], [3, 0, 4, 15], [4, 0, 8, 127], [5, 0, 8, (x) => x > 0 && x < 100], [0, 7, 1, 1], [1, 7, 1, 1]][s] ?? [0, 0, 8, -1], v);
    if (part === 6) {
      if (s === 0) { if (!voiceOk(v >> 7, v & 127)) return false; d[S.click] = v >> 7; d[S.click + 1] = v & 127; return true; }
      return place(d, 0, [null, [S.click + 2, 0, 8, 127], [S.click + 3, 0, 8, 210], [S.click + 4, 0, 8, 2], [S.click + 5, 0, 8, 55], [S.velocity, 0, 8, 126], [S.velocity + 1, 0, 8, 1], [S.velocity + 2, 0, 8, 1]][s] ?? [0, 0, 8, -1], v);
    }
    if (part !== 7 || s > 0x25) return false;
    return place(d, S.mode + s, [0, 0, 8, s < 16 ? 2 : s === 16 ? 1 : s < 24 ? (x) => x > 0 && x < 123 && x !== 32 : s < 0x24 ? 127 : s === 0x24 ? 15 : 17], v);
  }
  function programs({ part, setting: s, value: v }) {
    const d = mem.programs, a = 2 * part;
    if (s === 0) return place(d, a, [0, 7, 1, 1], v);
    if (s === 1) return place(d, a + 1, [0, 7, 1, 1], v);
    if (s === 2) { if (v >> 7 > 2 || (v & 127) >= F.KITS) return false; d[a] = (d[a] & 0x9f) | ((v >> 7) << 5); }
    else if (s === 3) { if (!voiceOk(v >> 7, v & 127)) return false; d[a] = (d[a] & 0xe0) | (v >> 7); } else return false;
    d[a + 1] = (d[a + 1] & 128) | (v & 127);
    return true;
  }
  const GROUP = { 1: multi, 2: kit, 3: voice, 4: system, 5: programs };
  return {
    mem,
    handle(raw) {
      const b = Array.from(raw);
      if (b[0] !== 0xf0) return b[0] >= 0x80 && b[0] < 0xf0 ? [] : null;
      if (b[1] !== F.YAMAHA) return null;
      const ctx = { deviceId: b[2] & 15 }, own = mem.system[S.device];
      if (own !== 17 && own !== ctx.deviceId + 1) return [];
      if ((b[2] & 0xf0) === 0x20) {
        const q = F.parseAsk(b);
        if (!q) return [];
        const data = { voice: () => mem.voices[q.bank]?.[q.no], kit: () => mem.kits[q.bank]?.[q.no], voices: () => all(bodies[6]), waves: () => all([...bodies[20], ...bodies[21], ...bodies[22]]), presets: () => all(copies().map((d) => d.subarray(0, 6))), kits: () => all(kits[1]), multi: () => mem.multi, system: () => mem.system, programs: () => mem.programs }[q.kind]();
        return data ? [F.dumpMsg(ctx, q.kind, q.place, data)] : [];
      }
      const x = F.parseDump(b);
      if (x) {
        if (x.kind === 'voice') bodies[6][x.no] = copy(x.data); else if (x.kind === 'kit') { if (x.no < F.KITS) kits[1][x.no] = copy(x.data); }
        else if (x.kind === 'presets') copies().forEach((d, i) => d.set(x.data.subarray(6 * i, 6 * i + 6)));
        else if (mem[x.kind] instanceof Uint8Array) mem[x.kind] = copy(x.data);
        else for (const it of F.itemsOf(x)) (x.kind === 'kits' ? kits[1] : bodies[it.bank])[it.no] = copy(it.data);
        return [];
      }
      const m = F.parseChange(b);
      if (!m) return null;
      GROUP[m.group]?.(m);
      return [];
    },
  };
}
