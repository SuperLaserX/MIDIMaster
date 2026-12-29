// E-mu Proteus MPS: its messages (owner's manual p. 146-158) and the demo unit.
//
// SysEx F0 18 08 <device ID> <command> ... F7; a value is 14 bits (signed), low seven bits first. Product 04 is answered too, as a
// Proteus/1 would (its shorter presets); the editor speaks as 08.
//   00 n / 01 n ...     preset n: 155 values and the sum of the data bytes & 7F. 400h + b asks for the 100 presets of bank b
//   02 p / 03 p v       one parameter: 0-154 the preset, 1024-1512 the performance map in use, 256-399 master, 512-639 program map 1
//   04 t / 05           user tuning t; 06 m / 07 m program map m; 14 r / 15 r performance map r (0-4 internal, 5-9 card)
//   16 r / 17 r         the MIDI data a performance map sends (up to 320 bytes): only kept in a complete dump
//   08                  master settings, answered with messages 03; 0A-0F, 12, 13 version, what it holds, instruments, names
// Not in the manual: whether maps and tables count from 0 or 1, whether 05 carries its number, whether a sum follows. The editor asks
// for the first of each when it connects, keeps the form of the answer (formOf) and sends in no other one.
import { codecOf } from './emu-proteus-common.js';
import * as P from './emu-proteusmps-params.js';
import { word, setWord, initPreset, presetName } from './emu-proteus-params.js';

export const CMD = { askPreset: 0, preset: 1, ask: 2, set: 3, askTuning: 4, tuning: 5, askPrograms: 6, programs: 7, askMaster: 8, askVersion: 0x0a, version: 0x0b, askLayout: 0x0c, layout: 0x0d, askInstruments: 0x0e, instruments: 0x0f, askNames: 0x12, names: 0x13, askMap: 0x14, map: 0x15, askData: 0x16, data: 0x17 };
export const w14 = (v) => [v & 127, (v >> 7) & 127];
export const codec = codecOf(P.MODEL);
export const { message, isProteus: isMps, isPreset, presetData, presetMessage } = codec;
const sum = (d) => d.reduce((a, b) => a + b, 0) & 127;
export const body = (m) => Uint8Array.from(m).slice(5, -1);
/** One parameter to a message, as the manual prints it. */
export const setMessages = (dev, pairs) => codec.setMessages(dev, pairs, 1);
export const isSet = (m) => isMps(m, CMD.set) && m.length === 10;
export const pairOf = (m) => { const v = m[7] | (m[8] << 7); return [m[5] | (m[6] << 7), v > 8191 ? v - 16384 : v]; };
export const isMasterPart = (m) => isSet(m) && P.masterAt(pairOf(m)[0]) !== undefined;
export const masterFrom = (msgs, d = P.initMaster()) => { for (const m of msgs) { const [n, v] = pairOf(m); if (P.masterAt(n) !== undefined) setWord(d, P.masterAt(n), v); } return d; };

/** The three kinds of tables, and how long their data are. */
export const TABLES = { tuning: { ask: CMD.askTuning, is: CMD.tuning, size: P.TABLE_SIZE, count: P.TABLES }, programs: { ask: CMD.askPrograms, is: CMD.programs, size: P.TABLE_SIZE, count: P.TABLES }, map: { ask: CMD.askMap, is: CMD.map, size: 2 * P.MAP_WORDS, count: P.MAPS } };
/** { lead: its number comes first, sum: a sum follows } of a table's message, or null if its length fits none. */
export function formOf(kind, m) {
  if (!isMps(m, TABLES[kind].is)) return null;
  const x = body(m), extra = x.length - TABLES[kind].size;
  if (extra === 0) return { lead: false, sum: false };
  if (extra === 2) return { lead: true, sum: true };
  if (extra !== 1) return null;
  // (one byte more: the number in front, which the manual prints for 07 and 15, or a sum behind)
  return x[0] <= TABLES[kind].count && !(kind === 'tuning' && sum(x.slice(0, -1)) === x[x.length - 1] && x[0] !== 0) ? { lead: true, sum: false } : { lead: false, sum: true };
}
export const tableData = (kind, m) => { const f = formOf(kind, m), x = body(m), at = f.lead ? 1 : 0; return x.slice(at, at + TABLES[kind].size); };
/** Which one a message is, counted from 0; null if it does not say. */
export const tableNumber = (kind, m, form) => (formOf(kind, m)?.lead ? m[5] - (form?.base ?? 0) : null);
export const askTable = (kind, dev, n, form) => message(dev, TABLES[kind].ask, n + (form?.base ?? 0));
/** The message of table n in the unit's own form; [] when that is not known, or does not say which table it is. */
export function tableMessage(kind, dev, n, d, form) {
  if (!form) return [];
  if (!form.lead) return kind === 'tuning' && n === 0 ? [Uint8Array.from([0xf0, 0x18, 0x04, dev & 15, CMD.tuning, ...d.subarray(0, P.TABLE_SIZE), 0xf7])] : []; // (as a Proteus/1's: that is table 1)
  const x = d.subarray(0, TABLES[kind].size);
  return [message(dev, TABLES[kind].is, n + form.base, ...x, ...(form.sum ? [sum(x)] : []))];
}

// ------------------------------------------------------------------ demo mode and tests
export function simulate({ base = 0, tuningLead = true, withSum = false } = {}) {
  const M = P.MODEL, L = M.layout, words = (d, n, count) => d.slice(2 * n, 2 * (n + count));
  const presets = Array.from({ length: L.presets }, (_, n) => {
    const d = P.mpsInit(M.presets[n]); if (n % P.BANK === P.BANK - 1) return d;
    setWord(d, 23, L.list[(n * 7) % L.list.length][0]); if (n % 3 === 1) setWord(d, 41, L.list[(n * 11 + 4) % L.list.length][0]);
    setWord(d, 130, [8, 1, 9, 13][n % 4]); setWord(d, 131, 40); [[200], [150], [120, 200, 180, 200, 60], [40, 60, 20, 30, 50]][n % 4].forEach((v, i) => setWord(d, 132 + i, v));
    return d;
  });
  const maps = Array.from({ length: P.MAPS }, (_, n) => { const d = P.initPerf(`Map ${n}`); setWord(d, P.MAP_FX, 8); setWord(d, P.MAP_FX + 1, 30); setWord(d, P.MAP_FX + 2, 180); return d; });
  const st = { presets, maps, map: maps[0].slice(), master: P.initMaster(), programs: P.initPrograms(), tuning: P.initTunings(), edit: null };
  const mw = (n) => word(st.master, P.masterAt(n)), load = () => { st.edit = st.presets[mw(259)].slice(); }; load();
  const where = (n) => (n >= 0 && n < P.PRESET_WORDS ? [st.edit, n] : P.masterAt(n) !== undefined ? [st.master, P.masterAt(n)] : n >= 512 && n < 640 ? [st.programs, n - 512] : n >= P.MAP_FIRST && n < P.MAP_FIRST + P.MAP_WORDS ? [st.map, n - P.MAP_FIRST] : null);
  const table = (kind, dev, n) => { const { is, size } = TABLES[kind], all = kind === 'map' ? st.maps[n] : words(st[kind], 128 * n, 128); return [message(dev, is, ...(kind === 'tuning' && !tuningLead ? [] : [n + base]), ...all.subarray(0, size), ...(withSum ? [sum(all)] : []))]; };
  const put = (kind, m) => { const f = formOf(kind, m), n = f?.lead ? m[5] - base : 0; if (!f || n < 0 || n >= TABLES[kind].count) return []; const d = tableData(kind, m); if (kind === 'map') st.maps[n] = d; else st[kind].set(d, P.TABLE_SIZE * n); return []; };
  const has = (kind, m) => m[5] - base >= 0 && m[5] - base < TABLES[kind].count;
  return {
    state: st,
    handle(raw) {
      const m = Uint8Array.from(raw), dev = mw(P.DEVICE_ID);
      if ((m[0] & 0xf0) === 0xb0) { if (m[1] === 80 && m[2] < P.MAPS) st.map = st.maps[m[2]].slice(); return []; }
      if ((m[0] & 0xf0) === 0xc0) { if ((m[0] & 15) === mw(256)) { setWord(st.master, P.masterAt(259), m[1]); load(); } return []; }
      if (m[0] === 0xf0 && m[1] === 0x7e && m[3] === 6 && m[4] === 1) return [Uint8Array.from([0xf0, 0x7e, 0, 6, 2, 0x18, 4, 3, 8, dev, 0x30, 0x32, 0x31, 0x31, 0xf7])];
      if (m[1] === 0x18 && m[2] === 0x04 && m[4] === CMD.tuning && m.length === P.TABLE_SIZE + 6) { st.tuning.set(m.slice(5, -1), 0); return []; }
      if (!isMps(m)) return null;
      if (m[3] !== dev) return [];
      const n = m.length > 7 ? m[5] | (m[6] << 7) : 0;
      switch (m[4]) {
        case CMD.askPreset: { const b = n - 0x400; if (b >= 0) return (b + 1) * P.BANK <= L.presets ? Array.from({ length: P.BANK }, (_, i) => presetMessage(dev, b * P.BANK + i, st.presets[b * P.BANK + i])) : []; return st.presets[n] ? [presetMessage(dev, n, st.presets[n])] : []; }
        case CMD.preset: if (isPreset(m) && n >= P.BANK && n < L.presets) { st.presets[n] = presetData(m); if (n === mw(259)) load(); } return [];
        case CMD.ask: { const w = where(n); return w ? setMessages(dev, [[n, word(...w)]]) : []; }
        case CMD.set: { const [p, v] = pairOf(m), w = where(p); if (w && p !== P.DEVICE_ID) { setWord(...w, v); if (p === 259) load(); const fx = [130, 142, 1475, 1487].includes(p); if (fx) for (let i = 2; i < 12; i++) setWord(w[0], w[1] + i, 0); } return []; }
        case CMD.askTuning: return has('tuning', m) ? table('tuning', dev, m[5] - base) : [];
        case CMD.askPrograms: return has('programs', m) ? table('programs', dev, m[5] - base) : [];
        case CMD.askMap: return has('map', m) ? table('map', dev, m[5] - base) : [];
        case CMD.tuning: return put('tuning', m);
        case CMD.programs: return put('programs', m);
        case CMD.map: return put('map', m);
        case CMD.askData: return has('map', m) ? [message(dev, CMD.data, m[5], 0, 0, 0, 0, 0)] : [];
        case CMD.askMaster: return P.MASTER.flatMap((p) => setMessages(dev, [[p, mw(p)]]));
        case CMD.askVersion: return [message(dev, CMD.version, 0, 0x32, 0x31, 0x31)];
        case CMD.askLayout: return [message(dev, CMD.layout, ...w14(L.presets), 0, ...w14(L.list.length), 0x7f, 0, 0)];
        case CMD.askInstruments: return [message(dev, CMD.instruments, ...L.list.flatMap(([v, name]) => [...w14(v), ...[...name.padEnd(11)].map((c) => c.charCodeAt(0)), 0]))];
        case CMD.askNames: return [message(dev, CMD.names, ...st.presets.flatMap((d) => [...presetName(d).padEnd(12)].map((c) => c.charCodeAt(0)).concat(0)))];
        default: return [];
      }
    },
  };
}
