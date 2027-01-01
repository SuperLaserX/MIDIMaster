// Novation Bass Station II, its own system r554 (all functions of version 2.5). From the system itself, run in an emulator
// (tools/novation/m3/bs2_emu.py). Notes for every byte and message: docs/devices/novation-bass-station-2.md.
//
// F0 00 20 29 00 33 00 <type> <0, or the patch 0-127> [data] F7
//   00 a patch, played at once    01 a patch straight into memory    40 / 41 ask for them    44 asks for the settings (04)
//   47 01 <text> the text at power on (47 00: none)    48 keeps the tuning tables
// data: the 112 bytes of the sound as one stream of bits, highest first, 7 to a byte (128 bytes), then the name, 16 characters.
// Single values: CC, two CC, NRPN (Own oscillator: only with a whole patch); settings: NRPN 2000h up. Tuning: MIDI Tuning Standard, single notes.
// Never sent: 04 (it holds 8 of the 16 bytes that the unit takes: the calibration of the wheels would be lost), 45 and 46
// (test modes), 71, 72 (update), 74 with data and 75 (calibration).

import { startTransfer } from '../generic/dumpjob.js';
import { ROWS, PSIZE, TABLE_RPN, WHOLE, THIRD, THIRD_BIT, range, isThird, defaultPatch } from './novation-bass-station-2-data.js';
import { bassStationTranslator } from './novation-bass-station-2-translate.js';
import { TUNING_PARAMS, TUNING_LAYOUT, TUNING_PRESETS, TUNING_SIZE, tuningInit, keyPitch, setKeyPitch, tuningName, setTuningName, tuningToCommon, tuningFromCommon } from './oberheim-ob6-tuning.js';

const N = 'Bass Station II', ID = 'novation-bass-station-2', OS4 = 'Needs OS 4.14. From the public guide, not checked with that system';
const HEAD = [0xf0, 0x00, 0x20, 0x29, 0x00, 0x33, 0x00], SOUND = 112, NAME_AT = 112, PACKED = 128, SLOTS = 128, GSIZE = 8;
const CHANNEL = 0, SAFE = new Set([0x00, 0x01, 0x04, 0x40, 0x41, 0x44, 0x47, 0x48]);
export const slotName = (i) => String(i);

const starts = (raw) => !!raw && raw.length > 8 && HEAD.every((b, i) => raw[i] === b);
/** The type of a whole message of the unit, or null. 122: a patch without a name; 138: an empty memory whose name bytes (FF) the MIDI driver took out. */
export function kindOf(raw) {
  if (!starts(raw) || raw[raw.length - 1] !== 0xf7) return null;
  const t = raw[7], n = raw.length;
  if (t === 0x00 || t === 0x01) return [122, 138, 154].includes(n) && (t || raw[8] === 0) && raw[8] < SLOTS ? t : null;
  if (t === 0x04) return n === 18 ? t : null;
  if (t === 0x40 || t === 0x44 || t === 0x48) return n === 9 ? t : null;
  if (t === 0x41) return n === 10 ? t : null;
  return t === 0x47 && n > 9 ? t : null;
}
const pack = (d) => { const o = []; let acc = 0, bits = 0; for (let i = 0; i < SOUND; i++) { acc = (acc << 8) | d[i]; bits += 8; while (bits >= 7) { bits -= 7; o.push((acc >> bits) & 0x7f); } acc &= (1 << bits) - 1; } return o; };
const unpack = (p, n) => { const o = []; let acc = 0, bits = 0; for (const x of p) { acc = (acc << 7) | (x & 0x7f); bits += 7; if (bits >= 8 && o.length < n) { bits -= 8; o.push((acc >> bits) & 0xff); acc &= (1 << bits) - 1; } } return o; };
const nameBytes = (d) => Array.from(d.subarray(NAME_AT, PSIZE), (c) => (c >= 32 && c < 127 ? c : 32));
const msg = (type, ...data) => [...HEAD, type, ...data, 0xf7];
const nrpn = (ch, n, v, low) => [[0xb0 | ch, 99, n >> 7], [0xb0 | ch, 98, n & 0x7f], [0xb0 | ch, 6, v], ...(low === undefined ? [] : [[0xb0 | ch, 38, low]])];
export const M = {
  patch: (d) => msg(0, 0, ...pack(d), ...nameBytes(d)), store: (i, d) => msg(1, i, ...pack(d), ...nameBytes(d)),
  askPatch: () => msg(0x40), askStored: (i) => msg(0x41, i), askGlobal: () => msg(0x44),
  greeting: (t) => (t ? msg(0x47, 1, ...Array.from(t, (c) => c.charCodeAt(0) & 0x7f)) : msg(0x47, 0)), keepTunings: () => msg(0x48),
  table: (ch, n) => [[0xb0 | ch, 101, 0], [0xb0 | ch, 100, 3], [0xb0 | ch, 6, n]],
};
export function decodePatch(raw) {
  const d = new Uint8Array(PSIZE), n = raw.length - 10;
  d.set(unpack(raw.slice(9, 9 + Math.min(PACKED, n)), Math.min(SOUND, Math.floor((n * 7) / 8))));
  if (d[0] === 0xff && d[4] === 0xff && d[8] === 0xff) d.set(defaultPatch()); // an empty memory: what the unit plays for it
  else if (n >= PACKED + 16) d.set(Array.from(raw.slice(9 + PACKED, 9 + PACKED + 16), (c) => (c >= 32 && c < 127 ? c : 32)), NAME_AT);
  return d;
}
export const decodeGlobal = (raw) => Uint8Array.from(raw.slice(9, 9 + GSIZE));

// ------------------------------------------------------------------ single values
const heard = new WeakMap(); // settings whose channel was changed here: the channel the unit listened on before
const settingsOf = (ctx) => (ctx?.data?.global && ctx.loaded?.has?.('global') ? ctx.data.global : null);
export const channelOf = (ctx) => (settingsOf(ctx) ? (settingsOf(ctx)[CHANNEL] - 1) & 15 : ctx?.channel ?? 0);
/** The messages that set the byte v of number c (see ROWS); eight: the byte uses all 8 bits. */
function single(ch, c, v, eight) {
  if (c === TABLE_RPN) return M.table(ch, v);
  if (c >= 0x200) return [[0xb0 | ch, c - 0x200, v >> 1], [0xb0 | ch, c - 0x200 + 32, (v & 1) << 6]];
  if (c >= 0x100) return eight ? nrpn(ch, c - 0x100, v >> 1, (v & 1) << 6) : nrpn(ch, c - 0x100, v);
  return [[0xb0 | ch, c, v]];
}

const hex = (b) => b.toString(16).padStart(2, '0');
const isEight = ([, c, , , , t]) => c >= 0x100 && (t.max ?? 0) > 127;
export const PARAMS = (() => {
  const seen = {};
  const list = ROWS.map((r) => {
    const [byte, c, section, group, label, spec, help] = r;
    const p = { key: `p${hex(byte)}${spec.shift !== undefined ? `.${spec.shift}` : ''}`, offset: byte, section, group, label, ...(help ? { help } : {}), ...spec, send: (v, ctx) => single(channelOf(ctx), c, v, isEight(r)) };
    seen[byte] = (seen[byte] ?? 0) | (spec.bits ? ((1 << spec.bits) - 1) << spec.shift : 0xff);
    if (c === WHOLE) p.send = (_v, _ctx, d) => M.patch(d);
    if (isThird(r)) p.dynamic = (d) => ({ hidden: !(d[0x12] & THIRD_BIT) });
    if (byte === 0x15 || byte === 0x16) p.dynamic = (d) => (d[0x12] & THIRD_BIT ? { label: `${label} (${THIRD})` } : {});
    if (byte === 0x17 || byte === 0x18) p.dynamic = (d) => ({ hidden: !!(d[0x12] & THIRD_BIT) });
    if (byte === 0x32 || byte === 0x38) p.dynamic = (d) => ({ hidden: !!(d[byte + 2] & 1) });
    if (byte === 0x33 || byte === 0x39) p.dynamic = (d) => ({ hidden: !(d[byte + 1] & 1) });
    return p;
  });
  // bytes that the system reads for nothing: kept as they are
  for (let b = 0; b < NAME_AT; b++) {
    const mask = seen[b] ?? 0;
    for (let s = 0; s < 8; s++) {
      if (mask & (1 << s)) continue;
      let bits = 1;
      while (s + bits < 8 && !(mask & (1 << (s + bits)))) bits++;
      list.push({ key: `r${hex(b)}.${s}`, offset: b, shift: s, bits, section: 'voice', group: 'Reserved', label: `Byte ${hex(b).toUpperCase()}${mask ? `, bit ${s}` : ''}`, min: 0, max: (1 << bits) - 1, readOnly: true, hidden: true, generator: false, send: () => null });
      s += bits;
    }
  }
  return list;
})();

const putText = (d, t) => { const o = Uint8Array.from(d); for (let i = 0; i < 16; i++) { const c = String(t).charCodeAt(i); o[NAME_AT + i] = c >= 32 && c < 127 ? c : 32; } return o; };
export const patchName = (d) => String.fromCharCode(...d.subarray(NAME_AT, PSIZE)).replace(/[^\x20-\x7e]/g, ' ').trimEnd();
/** A basic sound of our own: one sawtooth, open filter. */
export function initPatch() {
  const d = defaultPatch();
  for (const [b, v] of Object.entries({ 0x05: 64, 0x06: 66, 0x24: 2, 0x25: 60, 0x26: 127, 0x27: 12, 0x2b: 60, 0x2c: 64, 0x2d: 12, 0x3e: 31, 0x58: 100 })) d[b] = v;
  return putText(d, 'Init');
}

// ------------------------------------------------------------------ what the unit's own knobs send
/** One reader of CC, NRPN and RPN per page: (raw, channel) -> {c, v, low} or null. low: the second half of a value. */
function listener() {
  let msb = 0x7f, lsb = 0x7f, rpn = false;
  return (raw, ch) => {
    if ((raw[0] & 0xf0) !== 0xb0 || (raw[0] & 15) !== ch) return null;
    const [, c, v] = raw;
    if (c === 99 || c === 101) { msb = v; rpn = c === 101; return null; }
    if (c === 98 || c === 100) { lsb = v; rpn = c === 100; return null; }
    if (c === 6 || c === 38) {
      if (rpn) return msb === 0 && lsb === 3 && c === 6 ? { c: TABLE_RPN, v } : null;
      return msb === 0 ? { c: 0x100 + lsb, v, low: c === 38 } : msb === 0x40 ? { setting: lsb, v, low: c === 38 } : null;
    }
    return { c, v };
  };
}
const FIND = new Map(ROWS.map((r) => [r[1], r]));
/** A single value as the unit puts it into the patch that plays; sent: one that the unit sent itself, which it does for two numbers that it does not take. -> did it change d */
export function applyControl(d, { c, v, low }, sent = false) {
  if (sent && c === 0x100) c = TABLE_RPN;
  if (c >= 0x100 && !FIND.has(c)) return false;
  let r = FIND.get(c);
  if (!r && FIND.has(c + 0x200)) { r = FIND.get(c + 0x200); low = false; } else if (!r && FIND.has(c - 32 + 0x200)) { r = FIND.get(c - 32 + 0x200); low = true; }
  if (!r) return false;
  const [b, , , , , t] = r, eight = isEight(r);
  if ((low && !eight) || (c === WHOLE && !sent) || (c === 118 && v > 7)) return false; // the mode is the one value that is not limited but ignored
  const lo = t.options ? t.options[0][0] : t.min, hi = t.options ? t.options.at(-1)[0] : t.max;
  if (t.shift !== undefined) { const m = (1 << t.bits) - 1; d[b] = (d[b] & ~(m << t.shift)) | (Math.min(v, hi) << t.shift); return true; }
  const x = eight ? (low ? (d[b] & 0xfe) | (v >> 6) : v << 1) : v;
  d[b] = Math.max(lo, Math.min(hi, x));
  return true;
}

// ------------------------------------------------------------------ the settings
const SETTING = { 4: 0, 6: 1, 7: 2, 0x1c: 3, 0x14: 4 }, LIMIT = { 0: [1, 16], 1: [14, 114], 2: [0, 12], 3: [0, 31], 4: [0, 1] };
/** The byte that setting n leaves for the value v. The tuning has no way below 0: the system adds 64 to what arrives. */
const settingByte = (n, v) => { const b = SETTING[n], [lo, hi] = LIMIT[b]; return Math.max(lo, Math.min(hi, n === 6 ? v + 64 : v)); };
const setting = (n) => (v, ctx) => nrpn(channelOf(ctx), 0x2000 + n, v);
const GLOBAL = [
  { key: 'channel', offset: 0, group: 'MIDI', label: 'MIDI channel', options: range(16, 1).map((i) => [i, String(i)]), set: (d, v) => { if (!heard.has(d)) heard.set(d, d[CHANNEL]); d[CHANNEL] = v; },
    send: (v, _ctx, d) => { const was = heard.get(d) ?? v; heard.delete(d); return nrpn((was - 1) & 15, 0x2004, v); } },
  { key: 'tune', offset: 1, group: 'Sound', label: 'Master tune', min: 14, max: 114, format: (v) => (v > 64 ? `+${v - 64}` : String(v - 64)), set: (d, v) => { d[1] = Math.max(64, v); }, help: 'Cents. MIDI reaches 0 to +50 only. Set a value below 0 on the unit', send: (_v, ctx, d) => setting(6)(d[1] - 64, ctx) },
  { key: 'gain', offset: 3, group: 'Sound', label: 'Input gain', min: 0, max: 31, format: (v) => String(2 * v), help: 'For the external input', send: setting(0x1c) },
  { key: 'dots', offset: 4, shift: 0, bits: 1, group: 'Display', label: 'USB dots', options: [[0, 'Off'], [1, 'On']], control: 'switch', help: 'The dots of the display are lit while USB is connected. Not in the manual', send: setting(0x14) },
  { key: 'r2', offset: 2, min: 0, max: 255 }, { key: 'r4', offset: 4, shift: 1, bits: 7, min: 0, max: 127 }, { key: 'r5', offset: 5, min: 0, max: 255 }, { key: 'r6', offset: 6, min: 0, max: 255 }, { key: 'r7', offset: 7, min: 0, max: 255 },
].map((p) => (p.label ? p : { ...p, group: 'Reserved', label: `Byte ${p.offset}`, readOnly: true, hidden: true, send: () => null }));
export const initGlobal = () => Uint8Array.from([1, 64, 0, 5, 1, 0, 16, 0]);

// ------------------------------------------------------------------ tuning: tables 1 to 8, kept by the unit, never sent back
const SHARE = 32; // notes in one message: the unit takes at most 256 bytes
export function tuningMessages(d, keys = range(128)) {
  const out = [];
  for (let i = 0; i < keys.length; i += SHARE) { const part = keys.slice(i, i + SHARE); out.push([0xf0, 0x7f, 0x7f, 0x08, 0x02, d[0], part.length, ...part.flatMap((k) => { const v = Math.min(keyPitch(d, k), 0x1fffc0); return [k, v >> 14, (v >> 7) & 0x7f, v & 0x7f]; }), 0xf7]); }
  return out;
}
const isTuning = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7f && raw[3] === 0x08 && raw[4] === 0x02 && raw[5] < 9 && raw.length === 8 + 4 * raw[6];
function addTuning(raw, d) {
  d[0] = raw[5];
  for (let i = 0; i < raw[6]; i++) { const [k, a, b, c] = raw.slice(7 + 4 * i, 11 + 4 * i); if ((a & b & c) !== 0x7f) setKeyPitch(d, k, (a << 14) | (b << 7) | c); }
  return d;
}
const tuningOf = (msgs) => { const all = msgs.filter(isTuning); return all.length ? all.reduce((d, m) => addTuning(m, d), setTuningName(tuningInit(), 'Tuning')) : null; };
const KEYS = TUNING_PARAMS.slice(1).map((p, k) => ({ ...p, send: (_v, _ctx, d) => tuningMessages(d, [k]) }));
const TABLES = range(8, 1).map((i) => [i, `Table ${i}`]);
const FAMILY = ID, OB = 'oberheim-ob6';
const tuningObj = {
  key: 'tuning', page: 'Tuning', icon: '♯', label: 'Tuning table', size: TUNING_SIZE, init: tuningInit, needs: 'sysex', fetchOnOpen: false, cols: 4, name: tuningName,
  nameField: { length: 16, help: 'The name goes with the tuning when it is saved here. The unit has none', get: tuningName, set: (d, t) => setTuningName(Uint8Array.from(d), t) },
  params: [{ key: 'slot', label: 'Table', group: 'Table', offset: 0, options: TABLES, send: () => null, help: 'The table of the unit that the keys below go to' }, ...KEYS],
  layout: [{ group: 'Table' }, ...TUNING_LAYOUT.slice(1)],
  note: 'The unit cannot send its tables. It keeps them at power off only after Keep the tables. A patch selects its table with Tuning table on the Patch page.',
  sendAll: { label: 'Send the table', title: 'Sends all 128 keys. Heard at once if the patch uses this table', memory: false, needs: 'sysex', build: (d) => tuningMessages(d) },
  toSyx: (d) => tuningMessages(d).flat(), fromSyx: tuningOf,
  actions: [
    ...TUNING_PRESETS.map(([label, title, make]) => ({ label, title, run: (api) => { const slot = api.data[0], d = make(api.data); d[0] = slot; api.setData(d); } })),
    { label: 'Use in the patch', title: 'The patch that plays takes this table', run: (api) => { api.send(M.table(channelOf(api.ctx), api.data[0])); } },
    { label: 'Keep the tables', title: 'The unit keeps all eight tables at power off, as they are now', needs: 'sysex', run: async (api) => { if (await api.confirm('Keep the tables', 'The unit replaces its stored tuning tables 1 to 8 with the ones it uses now. They cannot be read back.', 'Keep')) api.send(M.keepTunings()); } },
  ],
  patchKinds: ['tuning', 'microtuning', 'microtune-oct', 'microtune-full', 'temperament'],
  toCommon: (d) => { const c = tuningToCommon(d); return { ...c, extra: { ...c.extra, family: FAMILY, model: FAMILY } }; },
  fromCommon: (c, base) => tuningFromCommon(c?.extra?.family === FAMILY && c.extra.tuning ? { ...c, extra: { ...c.extra, family: OB } } : c, base || tuningInit()),
};

// ------------------------------------------------------------------ OS 4: values this system does not know (NRPN only)
const OS4_ROWS = [
  ['Overlays (AFX mode)', 'Overlay bank', 112, range(9).map((i) => [i, i ? `Bank ${i}` : 'None'])], ['Overlays (AFX mode)', 'Write protect', 116, [[0, 'Off'], [1, 'On']]],
  ['Glide', 'Glide divergence', 113, range(16).map((i) => [i, String(i)]), 'Oscillator 2 glides more slowly than oscillator 1'],
  ['Envelopes', 'Amp: fixed length', 114, [[0, 'Off'], [1, 'On']], 'The decay slider sets how long a note is'], ['Envelopes', 'Modulation: fixed length', 115, [[0, 'Off'], [1, 'On']], 'The decay slider sets how long a note is'],
  ['Envelopes', 'Amp: retrigger count', 117, range(17).map((i) => [i, i ? String(i) : 'Endless'])], ['Envelopes', 'Modulation: retrigger count', 118, range(17).map((i) => [i, i ? String(i) : 'Endless'])],
];
const os4Obj = {
  key: 'os4', mainlib: false, page: 'OS 4', icon: '▷', label: 'OS 4 functions', size: OS4_ROWS.length, init: () => new Uint8Array(OS4_ROWS.length), cols: 3, fetchOnOpen: false,
  params: OS4_ROWS.map(([group, label, n, options, help], i) => ({ key: `n${n}`, offset: i, group, label, options, ...(options.length === 2 ? { control: 'switch' } : {}), ...(help ? { help } : {}), send: (v, ctx) => nrpn(channelOf(ctx), n, v) })),
  layout: [...new Set(OS4_ROWS.map((r) => r[0]))].map((group) => ({ group })),
  note: `${OS4}. The page cannot show what the unit holds; each change is sent at once. An older system ignores it.`,
  actions: [{ label: 'Save the overlays', title: `The unit keeps the overlay bank that is selected. ${OS4}`, needs: 'sysex', run: async (api) => { if (await api.confirm('Save the overlays', 'The unit replaces the stored overlay bank with the one it uses now.', 'Save')) api.send(msg(0x4a)); } }],
};

// ------------------------------------------------------------------ demo mode: a unit in memory
function simulator() {
  const names = ['Round bass', 'Square lead', 'Slow sweep', 'Deep sub', 'Noise drop', 'Ring bell', 'Acid line', 'Fifth stack'];
  const make = (i) => {
    const d = initPatch();
    d[0x08] = i % 4; d[0x0d] = (i * 3) % 4; d[0x1a] = (i * 37) % 200; d[0x1b] = (i * 53) % 220; d[0x1f] = 70 + ((i * 29) % 180); d[0x20] = (i * 17) % 90; d[0x54] = 64 + ((i * 13) % 60); d[0x25] = 20 + ((i * 11) % 100); d[0x2b] = 20 + ((i * 7) % 90); d[0x22] = i % 8 === 6 ? 4 : 8; d[0x32] = (i * 23) % 200; d[0x10] = 128 + (i % 5) * 20;
    return putText(d, `${names[i % 8]} ${i}`);
  };
  const st = { mem: range(SLOTS).map(make), edit: make(0), global: initGlobal(), tunings: range(9).map(tuningInit), greeting: '' };
  const hear = listener();
  return {
    state: st,
    handle(m) {
      const s = m[0] & 0xf0, ch = st.global[CHANNEL] - 1;
      if (s === 0xc0) { if ((m[0] & 15) === ch) st.edit = Uint8Array.from(st.mem[m[1]]); return []; }
      if (s === 0xb0) {
        const x = hear(m, ch);
        if (x?.setting !== undefined) { const b = SETTING[x.setting]; if (b !== undefined && !x.low) st.global[b] = settingByte(x.setting, x.v); } else if (x) applyControl(st.edit, x);
        return [];
      }
      if (isTuning(m)) { addTuning(m, st.tunings[m[5]]); return []; }
      if (!starts(m)) return m[0] === 0xf0 && m[1] !== 0x7e && m[1] !== 0x7f ? null : [];
      const k = kindOf(m);
      if (k === 0x40) return [M.patch(st.edit)];
      if (k === 0x41) return [M.store(m[8], st.mem[m[8]])];
      if (k === 0x44) return [msg(0x04, 0, ...st.global)];
      if (k === 0x00) st.edit = decodePatch(m);
      if (k === 0x01) st.mem[m[8]] = decodePatch(m);
      if (k === 0x47) st.greeting = m[8] ? String.fromCharCode(...m.slice(9, -1)) : '';
      return [];
    },
  };
}

// ------------------------------------------------------------------ storing: a copy first, a check after
const readStored = (api, i) => api.request(M.askStored(i), (raw) => kindOf(raw) === 1 && raw[8] === i, decodePatch);
const kept = { saved: new Set(), last: null };
/** def.beforeWrite: the patches that these messages replace go into the Branch Library first. */
async function beforeWrite(api, msgs, { dumpAsked } = {}) {
  const at = [...new Set(msgs.filter((m) => kindOf(m) === 1).map((m) => m[8]))];
  if (!at.length) return true;
  const old = [], add = (i, d) => old.push({ i, m: M.store(i, d) });
  try {
    if (at.length < 4) for (const i of at) add(i, await readStored(api, i));
    else {
      const got = await startTransfer(api.g, { title: `Copying ${at.length} patches first`, direction: 'read', done: () => null, stopped: 'Stopped. Nothing was stored.', run: async (io) => {
        for (const [k, i] of at.entries()) {
          if (io.signal?.aborted) return false;
          io.progress(k, at.length, `Patch ${i}`);
          let raw = null;
          for (let t = 0; t < 3 && !raw; t++) { const w = io.waitFor((r) => kindOf(r) === 1 && r[8] === i, 2000); io.send(M.askStored(i)); raw = await w; }
          if (!raw) throw new Error(`No answer for patch ${i}.`);
          add(i, decodePatch(raw));
        }
        return true;
      } });
      if (!got) return false;
    }
  } catch (err) {
    if (err?.cancelled) throw err;
    if (!(await api.confirm('Store without a copy?', `The editor could not read what this replaces: ${err?.message || err} What is there will be lost.`, 'Store without a copy', true))) return false;
  }
  kept.last = old.length ? old.map((x) => x.m) : null;
  const fresh = dumpAsked ? [] : old.filter((x) => !kept.saved.has(x.i));
  if (fresh.length && api.g?.host?.library?.put) {
    try {
      await api.g.host.library.put({ device: api.g.entry.id, name: `Backup of ${fresh.length > 1 ? `${fresh.length} patches` : `patch ${fresh[0].i}`} before a store`, bytes: Uint8Array.from(fresh.flatMap((x) => x.m)), kind: 'sysex', notes: `${N}, ${new Date().toLocaleString()}: what the unit held before it was replaced.` });
      for (const x of fresh) kept.saved.add(x.i);
      api.g.emit?.('library');
    } catch (err) { api.g.error?.(err, 'Keeping a copy in the Branch Library'); }
  }
  return true;
}
const putBack = {
  label: 'Put back', title: 'Stores again what the last store replaced', available: () => !!kept.last,
  run: async (api) => {
    const back = kept.last;
    if (!back || !(await api.confirm('Put back', `Store again what the last store replaced (${back.length === 1 ? 'one patch' : `${back.length} patches`})?`, 'Put back'))) return false;
    for (const m of back) await api.g.client.send(m);
    kept.last = null;
    api.toast('What was there before the last store is back.', 'good');
    api.g.emit?.('refresh');
    return false;
  },
};

// ------------------------------------------------------------------ the definition
const TR = bassStationTranslator(PARAMS, { initPatch, patchName, putText });
const isPatch = (raw) => [0, 1].includes(kindOf(raw));
const hearPatch = listener(), hearGlobal = listener();
const groups = [...new Set(PARAMS.map((p) => p.group))];
const labelOf = (raw) => ({ 0: () => 'Patch that plays', 1: () => `Patch ${raw[8]}`, 4: () => 'Settings', 0x47: () => 'Text at power on', 0x48: () => 'Keep the tuning tables' }[kindOf(raw)]?.() ?? null);

const def = {
  coverage: `Edits every value of a patch, the settings and the tuning tables, reads and stores the 128 patches, for the system with the functions of version 2.5. Checked with that system in an emulator, not on hardware. The functions of OS 4.14 are from the public guide, and its overlays cannot be read or edited here.`,
  sysex: { manufacturer: [0x00, 0x20, 0x29], model: 0x33 },
  unitSetup: [{ name: 'MIDI channel', value: '1', where: 'Hold Function, press the upper G# key (MIDI Channel), then use the Patch keys', need: 'changes of single values: the channel set here must be the same.', more: 'Patches are read and stored on every channel.' }],
  minGap: 12,
  // into memory: one page of the flash is erased and written (the tuning tables: two)
  gapAfter: (m) => ({ 0: 20, 1: 120, 0x47: 120, 0x48: 250 }[kindOf(m)] ?? 0),
  recognise: (raw) => kindOf(raw) !== null, isOwn: starts,
  isRequest: (raw) => [0x40, 0x41, 0x44].includes(kindOf(raw)),
  describe: (raw) => {
    const k = kindOf(raw);
    if (k === null) return null;
    return [0x40, 0x41, 0x44].includes(k) ? `${N} request: ${{ 0x40: 'patch that plays', 0x41: `patch ${raw[8]}`, 0x44: 'settings' }[k]}` : `${N} ${labelOf(raw)}`;
  },
  skipOnSend: (raw) => {
    if (raw?.[0] !== 0xf0 || raw[1] !== 0 || raw[2] !== 0x20 || raw[3] !== 0x29 || raw[4] !== 0) return null;
    if (raw[5] >= 0x71 && raw[5] <= 0x75) return 'it belongs to an update or to the calibration';
    if (!starts(raw)) return null;
    if (raw[7] === 0x04) return 'a settings message damages the calibration of the wheels';
    return SAFE.has(raw[7]) || (raw[7] >= 0x49 && raw[7] <= 0x4f) ? null : 'it starts a test mode';
  },
  simulate: simulator, beforeWrite,
  libraryItems: (msgs) => msgs.map((m, i) => {
    const k = kindOf(m), base = { key: String(i), label: labelOf(m), msgs: [m] };
    if (k === 4) return { ...base, name: '', object: 'global', msgs: [] };
    if (k === 0 || k === 1) { const data = decodePatch(m); return { ...base, name: patchName(data), object: 'patch', data, msgs: [k ? M.store(m[8], data) : M.patch(data)] }; }
    return isTuning(m) ? { ...base, label: `Tuning table ${m[5]}`, name: '' } : null;
  }).filter(Boolean),
  objects: [
    {
      key: 'patch', page: 'Patch', icon: '◆', label: 'Patch', size: PSIZE, autoLoad: true, init: initPatch, params: PARAMS, cols: 3, name: patchName,
      nameField: { length: 16, get: patchName, set: putText, help: 'The unit keeps the name but does not show it. It goes with Send and Store' },
      sections: [{ key: 'osc', label: 'Oscillators' }, { key: 'mix', label: 'Mixer and filter' }, { key: 'env', label: 'Envelopes' }, { key: 'lfo', label: 'LFOs' }, { key: 'mod', label: 'Modulation' }, { key: 'arp', label: 'Arpeggiator' }, { key: 'voice', label: 'Voice' }],
      layout: groups.map((group) => ({ group })),
      groupInfo: { [THIRD]: { note: 'Not in the manual. With Own oscillator on, the sub oscillator has its own wave, pitch and modulation; its level stays Sub oscillator in the mixer. Tried on the 2.5 system only.' } },
      note: 'Changes are heard at once and are not stored: use Store on a patch to keep them. The notes of the four arpeggiator sequences exist only on the unit.',
      request: () => M.askPatch(), match: (raw) => kindOf(raw) === 0, decode: decodePatch,
      sendAll: { label: `Send to the ${N}`, title: 'Send the whole patch to the edit buffer (heard at once, not stored)', memory: false, build: (d) => M.patch(d) },
      toSyx: (d) => M.patch(d),
      fromSyx: (msgs) => { const m = msgs.find(isPatch); return m ? decodePatch(m) : null; },
      receive: (raw, d, ctx) => {
        if (kindOf(raw) === 0) return decodePatch(raw);
        const x = hearPatch(raw, channelOf(ctx)), o = Uint8Array.from(d);
        return x && x.setting === undefined && applyControl(o, x, true) ? o : null;
      },
      actions: [{ label: 'Init', title: 'Start from a basic sound (not sent until you change something or press Send)', run: (api) => api.setData(initPatch()) }, putBack],
      slots: {
        label: 'Patches', banks: [[0, 'Patches']], count: () => SLOTS, slotLabel: (_b, i) => slotName(i), name: patchName,
        recall: (_bank, i, ctx) => [[0xc0 | channelOf(ctx), i]],
        fetch: async (api, _bank, i) => { const d = await readStored(api, i); api.send(M.patch(d)); return d; },
        fetchName: async (api, _bank, i) => patchName(await readStored(api, i)), // fetch also plays what it read
        store: (_bank, i, _ctx, d) => M.store(i, d),
        stored: async (api, _bank, i, d) => { const held = await readStored(api, i), want = decodePatch(M.store(i, d)); return held.every((x, k) => x === want[k]); },
      },
      generator: true,
      toCommon: (d) => TR.toCommon(d), fromCommon: (c, base) => TR.fromCommon(c, base),
    },
    {
      key: 'global', mainlib: false, page: 'Global', icon: '⚙', label: 'Settings', size: GSIZE, autoLoad: true, init: initGlobal, cols: 3, params: GLOBAL,
      layout: ['MIDI', 'Sound', 'Display', 'Reserved'].map((group) => ({ group })),
      note: 'Changes work at once. The unit keeps them the next time you use its Function key.',
      request: () => M.askGlobal(), match: (raw) => kindOf(raw) === 4, decode: decodeGlobal,
      receive: (raw, d, ctx) => {
        if (kindOf(raw) === 4) return decodeGlobal(raw);
        const x = hearGlobal(raw, channelOf(ctx)), b = SETTING[x?.setting];
        if (b === undefined || x.low) return null;
        const o = Uint8Array.from(d);
        o[b] = x.v; // what the unit sends is the byte itself, the tuning too
        return o;
      },
      actions: [
        { label: 'Keyboard off', title: 'Local Off: the keyboard and the knobs of the unit do not play its sound. Lost at power off', run: (api) => { api.send([0xb0 | channelOf(api.ctx), 122, 33]); } },
        { label: 'Keyboard on', title: 'Local On: the keyboard and the knobs of the unit play its sound', run: (api) => { api.send([0xb0 | channelOf(api.ctx), 122, 99]); } },
        { label: 'Text at power on...', title: 'The text that the display shows after power on', needs: 'sysex', async run(api) {
          const f = await api.form('Text at power on', [{ key: 'text', label: 'Text', value: '', maxlength: 64 }], 'Send', 'The unit keeps it. Leave it empty for no text. At least 3 characters.');
          if (!f) return;
          const t = String(f.text ?? '').replace(/[^\x20-\x7e]/g, '');
          if (t && t.length < 3) { api.toast('The text needs at least 3 characters.', 'bad'); return; }
          api.send(M.greeting(t));
        } },
      ],
    },
    tuningObj, os4Obj,
  ],
  requests: [{ label: 'Patch that plays', bytes: () => M.askPatch() }, { label: 'Settings', bytes: () => M.askGlobal() }],
  fullDump: [
    ...range(SLOTS).map((i) => ({ label: `Patch ${i}`, entry: 'Patches', group: 'Patches', bytes: () => M.askStored(i), expect: 1, timeout: 3000, seconds: 0.1, accept: (raw) => kindOf(raw) === 1 && raw[8] === i })),
    { request: 'Settings', expect: 1, accept: (raw) => kindOf(raw) === 4 },
  ],
  // an empty memory is saved as the sound the unit plays for it, without bytes that MIDI files do not hold
  afterFullDump: async ({ results }) => { for (const r of results) r.messages = (r.messages || []).map((m) => (kindOf(m) === 1 ? Uint8Array.from(M.store(m[8], decodePatch(m))) : m)); },
  midiNotes: ['One channel for everything (Global, MIDI channel).', 'A program change 0-127 selects a patch.'],
};
export default def;
