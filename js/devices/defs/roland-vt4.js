// Roland VT-4 (operating system 1.03). Values and texts in roland-vt4-data.js, backup files in roland-vt4-files.js;
// docs/devices/roland-vt4.md.
//
// - RQ1 (11h) and DT1 (12h), model 00 00 00 51, device ID 10h: no message can change it.
// - 10 00 is the scene in use, 11 00-07 the 8 scenes; 20-61 the variations of the five effects, in use and stored; 62 and 63 the
//   equalizer; 00 00 the settings. One message holds a whole memory. The addresses 70 and 71 are for service (probably the
//   update and the factory's test): the editor never sends them.
// - A DT1 to the number of a variation in the scene changes the number only. Its controller also
//   loads the variation, but only when the number changes: so the controller goes out first.
import { dt1, rq1, parseDt1, intToAddr, addrToInt, readBlock } from '../../core/midi/roland.js';
import { readParam, writeParam, byteLength } from '../../core/model/memmap.js';
import { emptyReport } from '../../core/mainlib/common.js';
import { pickFiles, downloadBlob, formDialog } from '../../core/ui/dom.js';
import { charRange } from '../generic/namefield.js';
import { programList } from '../generic/program-list.js';
import { hashBytes, tidy } from './translate-helpers.js';
import * as D from './roland-vt4-data.js';
import { readBackup, writeBackup, fileKind, fileText, fileName } from './roland-vt4-files.js';

const { upTo, G, EFFECTS } = D, UNIT = 'VT-4', DEV = 0x10, MODEL = [0, 0, 0, 0x51], PAGE = 1 << 14, COUNT = 8;
const hex = (b) => Array.from(b, (v) => v.toString(16).padStart(2, '0')).join(' '), at4 = (n) => intToAddr(n, 4), base = (hi, n = 0) => (hi * 128 + n) * PAGE;
const data = (address, bytes) => dt1(MODEL, DEV, at4(address), Array.from(bytes)), request = (address, size) => rq1(MODEL, DEV, at4(address), size);
const channelOf = (ctx) => (ctx?.channel ?? 0) & 15, two = (i) => String(i + 1);
const cap = (s) => s[0] + s.slice(1).toLowerCase();

// ------------------------------------------------------------------ the memories
const NAME_LENGTH = 8;
/** The name: 8 characters, each as two halves, high first. */
const nameAt = (o) => ({
  length: NAME_LENGTH, chars: charRange(32, 126), help: 'Letters, digits and punctuation, 8 at most.',
  codes: (d) => upTo(NAME_LENGTH).map((i) => (d[o + 2 * i] & 15) << 4 | d[o + 2 * i + 1] & 15),
  get(d) { return this.codes(d).map((c) => (c > 31 && c < 127 ? String.fromCharCode(c) : c ? ' ' : '')).join('').trimEnd(); },
  set: (d, text) => { const t = String(text ?? '').slice(0, NAME_LENGTH); for (const i of upTo(NAME_LENGTH)) { const c = i < t.length ? t.charCodeAt(i) & 127 : 32; d[o + 2 * i] = c >> 4; d[o + 2 * i + 1] = c & 15; } return d; },
});
function param([offset, bytes, key, label, group, what, def, help, { format, fader, knob, cc, raw, variation } = {}], address) {
  const p = {
    key, label, group, offset, ...(bytes > 1 ? { nibbles: bytes } : {}), min: 0, max: what.options ? Math.max(...what.options.map(([v]) => v)) : what, default: def, help,
    ...(what.options ? { options: what.options, control: knob ? 'knob' : 'list' } : {}), ...(format ? { format } : {}), ...(fader ? { control: 'fader' } : {}), ...(cc ? { ctl: { cc, raw } } : {}),
  };
  if (variation) Object.assign(p, programList({ object: variation, count: COUNT, label: two }), { control: 'list' });
  p.send = (_v, ctx, d) => { const own = data(address + offset, d.slice(offset, offset + byteLength(p))); return variation ? [select(variation, d[offset], ctx), own] : own; };
  return p;
}
/** The controller that puts a stored variation in use. */
const select = (kind, n, ctx) => [0xb0 | channelOf(ctx), EFFECTS.find((e) => e[0] === kind)[4], n];

/** The four parameters of the megaphone, the vocoder or the reverb: name, text and limits follow the type. */
function typedParams(kind, address) {
  const { title, ...types } = D.TYPES[kind], label = `${title} type`;
  const type = param([0, 1, 'type', label, G.fxOne, { options: [[D.THRU, 'None'], ...Object.entries(types).map(([n, [name]]) => [n - 1, name])] }, D.THRU, 'The kind of effect. It gives the four settings their meaning.'], address);
  type.relayout = true;
  return [type, ...upTo(4).map((i) => {
    const p = param([D.FX_AT[i], 2, `p${i + 1}`, `PARAMETER ${i + 1}`, G.fxOne, 255, 0, 'Its meaning follows the type.'], address);
    p.dynamic = (d) => {
      const x = D.typeOf(kind, d)?.[1][i]; if (!x || x.unused) return { hidden: true };
      if (!x.list) return { label: x.label, help: x.help, ...(x.format ? { format: x.format } : {}) };
      const top = x.list.length - 1, v = readParam(d, p); // the unit takes a higher value as the last one
      return { label: x.label, help: x.help, control: 'list', options: [...x.list.map((t, n) => [n, t]), ...(v > top ? [[v, `${x.list[top]} (${v})`]] : [])] };
    };
    return p;
  })];
}
const PORT = /VT-?4/i;
const kinds = {};
function memory(key, { label, live, stored = null, count = COUNT, size, name = null, params }) {
  const first = () => { const d = new Uint8Array(size); for (const p of params) writeParam(d, p, p.default); return name === null ? d : nameAt(name).set(d, key === 'patch' ? '--------' : ''); };
  return kinds[key] = { key, label, live, stored, count, size, params, first, nameField: name === null ? null : nameAt(name) };
}
const list = (rows, address) => rows.map((r) => param(r, address));
memory('patch', { label: 'Scene', live: base(0x10), stored: base(0x11), size: D.PATCH_SIZE, name: D.PATCH_NAME, params: list(D.PATCH, base(0x10)) });
memory('robot', { label: 'Robot', live: base(0x20), stored: base(0x21), size: D.ROBOT_SIZE, params: list(D.ROBOT, base(0x20)) });
memory('harmony', { label: 'Harmony', live: base(0x30), stored: base(0x31), size: D.HARMONY_SIZE, name: D.HARMONY_NAME, params: list(D.HARMONY, base(0x30)) });
for (const [key, label, live, stored] of EFFECTS.slice(2)) memory(key, { label: cap(label), live: base(live), stored: base(stored), size: D.FX_SIZE, name: D.FX_NAME, params: typedParams(key, base(live)) });
memory('equalizer', { label: 'Equalizer', live: base(0x62), stored: base(0x63), count: 1, size: D.EQ_SIZE, name: D.EQ_NAME, params: list(D.EQUALIZER, base(0x62)) });
const eqOn = kinds.equalizer.params[0]; eqOn.get = (d) => d[0]; eqOn.set = (d, v) => { d[0] = v; d[D.EQ_ON2] = v; };
memory('system', { label: 'Settings', live: 0, count: 0, size: D.SYSTEM_SIZE, params: list(D.SYSTEM, 0) });

// ------------------------------------------------------------------ what a message is
const parse = (raw) => (raw?.[0] === 0xf0 && raw.length > 13 && raw.at(-1) === 0xf7 ? parseDt1(raw, MODEL) : null);
const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && MODEL.every((v, i) => raw[3 + i] === v), isRequest = (raw) => isOwn(raw) && raw[7] === 0x11, addressOf = (raw) => Array.from(raw.slice(8, 12));
/** Where an address is: {kind, base, key, label, n (a stored entry)}. */
function place(addr) {
  const a = addrToInt(addr), start = a - a % PAGE;
  for (const k of Object.values(kinds)) {
    if (a - start >= k.size) continue;
    if (start === k.live) return { kind: k, base: start, key: k.key, label: k.key === 'system' ? k.label : `${k.label} in use` };
    const n = k.stored === null ? -1 : (start - k.stored) / PAGE;
    if (n >= 0 && n < k.count) return { kind: k, base: start, key: `${k.key}${n}`, n, label: k.count > 1 ? `${k.label} ${n + 1}` : `${k.label} stored` };
  }
  return null;
}
/** The addresses at which a value starts. The unit ignores a message to another one. */
const NAMES_AT = (k) => (k.nameField ? [0, 8].map((i) => i + (k.key === 'patch' ? D.PATCH_NAME : k.key === 'harmony' ? D.HARMONY_NAME : k.key === 'equalizer' ? D.EQ_NAME : D.FX_NAME)) : []);
const STARTS = Object.fromEntries(Object.values(kinds).map((k) => [k.key, new Set([...k.params.map((p) => p.offset), ...NAMES_AT(k)])]));
const known = (addr) => { const w = place(addr); return w && STARTS[w.kind.key].has(addrToInt(addr) - w.base) ? w : null; };
const skipOnSend = (raw) => {
  if (!isOwn(raw)) return null;
  const addr = addressOf(raw), w = known(addr);
  if (addr[0] === 0x70 || addr[0] === 0x71) return 'service messages of the unit';
  if (!w) return `messages to an address the ${UNIT} does not have`;
  return !isRequest(raw) && addrToInt(addr) - w.base + raw.length - 14 > w.kind.size ? 'messages longer than their memory' : null;
};
const describe = (raw) => {
  if (!isOwn(raw)) return null;
  const x = parse(raw), addr = addressOf(raw), w = place(addr), where = w ? w.label : `address ${hex(addr)}`;
  if (isRequest(raw)) return `${UNIT} request: ${where}`; if (!x) return `${UNIT} message`;
  const hit = w?.kind.params.find((p) => w.base + p.offset === addrToInt(addr) && byteLength(p) === x.data.length);
  return `${UNIT} ${where}${hit ? `: ${hit.label} ${x.data.reduce((v, n) => v << 4 | n, 0)}` : ''}${x.ok ? '' : ' (checksum error)'}`;
};
/** The bytes of a DT1 for the memory at `start`, into d. */
function put(d, start, x) { let hit = false; const a = addrToInt(x.addr) - start; x.data.forEach((v, i) => { if (a + i >= 0 && a + i < d.length) { d[a + i] = v; hit = true; } }); return hit; }
/** The first entry of a memory in a list of messages. */
function entryFrom(k, msgs) {
  let first = null; const d = k.first();
  for (const raw of msgs) { const x = parse(raw), w = x?.ok ? place(x.addr) : null; if (w?.kind !== k) continue; first ??= w; if (w.key === first.key) put(d, w.base, x); }
  return first ? d : null;
}
function libraryItems(msgs) {
  const items = new Map();
  for (const raw of msgs) {
    const x = parse(raw), w = (x?.ok && place(x.addr)) || { key: 'other', label: 'Other messages', kind: null };
    if (!items.has(w.key)) items.set(w.key, { key: w.key, label: w.label, object: w.kind?.key ?? null, name: '', msgs: [] });
    items.get(w.key).msgs.push(raw);
  }
  for (const item of items.values()) { const k = kinds[item.object]; if (k?.nameField) item.name = k.nameField.get(entryFrom(k, item.msgs)); }
  return [...items.values()];
}
const step = (label, entry, start, size) => ({ label, entry, group: entry, bytes: () => [request(start, size)], expect: 1, accept: (raw) => { const x = parse(raw); return !!x?.ok && addrToInt(x.addr) === start; } });
const many = (k) => (k.key === 'patch' ? 'Scenes' : k.count > 1 ? `${k.label} variations` : k.label);
const fullDump = Object.values(kinds).flatMap((k) => [...upTo(k.count).map((i) => step(k.count > 1 ? `${k.label} ${i + 1}` : `${k.label} stored`, many(k), k.stored + i * PAGE, k.size)), step(k.key === 'system' ? k.label : `${k.label} in use`, k.key === 'system' ? k.label : 'In use', k.live, k.size)]);

// ------------------------------------------------------------------ between devices: exact for a VT-4, level and times of a reverb or an echo for others
const FAMILY = 'roland-vt4', TITLE = { patch: 'Scene', robot: 'ROBOT', harmony: 'HARMONY', vocoder: 'VOCODER', megaphone: 'MEGAPHONE', reverb: 'REVERB' };
const ms = (c, ...keys) => keys.map((k) => c?.[k]).find(Number.isFinite);
function translator(k) {
  const nf = k.nameField;
  const get = (d, key) => readParam(d, k.params.find((p) => p.key === key)), set = (d, key, v) => writeParam(d, k.params.find((p) => p.key === key), v);
  const effects = (d) => {
    if (k.key === 'patch') return { reverb: { level: D.curve(get(d, 'reverbLevel')) } };
    if (k.key !== 'reverb') return {};
    const t = (d[0] + 1) & 127; if (!t) return {};
    return t === 3 || t === 4 ? { delay: { type: D.typeOf('reverb', d)[0], ...(t === 4 ? { feedback: D.curve(get(d, 'p2')) } : {}) } } : { reverb: { type: D.typeOf('reverb', d)[0], preDelayMs: get(d, 'p1') } };
  };
  return {
    toCommon: (d) => ({ model: 1, kind: 'effect', name: nf ? nf.get(d) : '', effects: effects(d), extra: { family: FAMILY, model: UNIT, object: k.key, data: Array.from(d), match: hashBytes(d) } }),
    fromCommon(c, now) {
      const r = emptyReport(), x = c?.extra;
      if (x?.family === FAMILY && x.object === k.key && Array.isArray(x.data) && x.data.length === k.size) { r.mapped.push(`${TITLE[k.key]} (exact)`); return { data: Uint8Array.from(x.data, (v) => v & 127), report: tidy(r) }; }
      const d = Uint8Array.from(now?.length === k.size ? now : k.first()), fx = c?.effects || {}, rv = fx.reverb, dl = fx.delay, back = (v) => 255 * Math.log10(1 + 9 * Math.max(0, Math.min(1, v)));
      const used = new Set();
      if (k.key === 'patch' && Number.isFinite(rv?.level)) { set(d, 'reverbLevel', back(rv.level)); used.add('reverb'); r.approximated.push('Reverb level'); }
      if (k.key === 'reverb' && rv) { set(d, 'type', 0); set(d, 'p1', Math.min(255, ms(rv, 'preDelayMs') ?? 0)); set(d, 'p2', 128); set(d, 'p3', 60); set(d, 'p4', 60); used.add('reverb'); r.approximated.push('Reverb: type and pre-delay'); }
      else if (k.key === 'reverb' && dl) { set(d, 'type', 3); set(d, 'p1', 0); set(d, 'p2', back(dl.feedback ?? 0.3)); set(d, 'p3', 60); set(d, 'p4', 60); used.add('delay'); r.approximated.push('Delay: as Dub echo with its feedback'); }
      if (!used.size) r.dropped.push(`Nothing in the source fits ${TITLE[k.key]}: it stays as it is`);
      for (const key of Object.keys(fx)) if (!used.has(key)) r.dropped.push(`Effect ${key}`);
      if (c?.name && nf) nf.set(d, String(c.name).replace(/[^ -~]/g, ' ').slice(0, NAME_LENGTH));
      return { data: d, report: tidy(r) };
    },
  };
}

// ------------------------------------------------------------------ the unit's side of the messages, for demo mode
/** A fader or a controller of 0-127 as the unit takes it: twice the value, plus 1 above 64. */
export const ccValue = (v) => 2 * v + (v > 64 ? 1 : 0);
const LIVE_CC = new Map(kinds.patch.params.filter((p) => p.ctl).map((p) => [p.ctl.cc, p])), PITCH = kinds.patch.params.find((p) => p.key === 'pitch');
/** A controller or the pitch bend of the unit into the scene d; null when it holds nothing for the page. */
function fromPanel(b, d, exact) {
  let p = null, v = 0;
  if ((b[0] & 0xf0) === 0xe0) { p = PITCH; v = b[2] << 1 | b[1] >> 6 & 1; } else if ((b[0] & 0xf0) === 0xb0 && LIVE_CC.has(b[1])) { p = LIVE_CC.get(b[1]); v = p.ctl.raw ? b[2] : ccValue(b[2]); }
  if (!p || v > p.max) return null;
  const now = readParam(d, p); if (now === v || (!exact && !p.ctl?.raw && p !== PITCH && now >> 1 === b[2])) return null; // the page is finer than a controller
  const out = Uint8Array.from(d); writeParam(out, p, v); return out;
}
function simulate() {
  const mk = (kind, name, values = {}) => { const k = kinds[kind], d = k.first(); for (const [key, v] of Object.entries(values)) writeParam(d, k.params.find((p) => p.key === key), v); return k.nameField?.set(d, name) ?? d; };
  const store = {
    robot: [mk('robot', 'Metal'), mk('robot', 'Low', { octave: 1 }), mk('robot', 'High', { octave: 3 }), mk('robot', 'Ringing', { fdbSwitch: 1 }), mk('robot', 'Deep', { octave: 0 }), mk('robot', 'Low ring', { octave: 1, fdbSwitch: 1, fdbLevel: 120 }), mk('robot', 'Hum', { fdbSwitch: 1, fdbResonance: 240 }), mk('robot', 'Alien', { octave: 3, fdbSwitch: 1 })],
    harmony: upTo(COUNT).map((i) => mk('harmony', ['Third', 'Fifth', 'Low', 'Choir', 'Wide', 'Duo', 'Octaves', 'Stack'][i], { key1: [6, 7, 3, 6, 0, 5, 0, 6][i], key2: [5, 5, 5, 7, 10, 5, 10, 7][i], key3: [5, 5, 5, 3, 5, 5, 5, 10][i], level1: 180, level2: i > 2 ? 150 : 0, level3: i === 3 || i === 7 ? 120 : 0, gender1: 118 + 3 * i })),
    vocoder: upTo(COUNT).map((i) => mk('vocoder', ['Clear', 'Strings', 'Talker', 'Toy', 'Breath', 'Slow', 'Mouth', 'Dark toy'][i], { type: i % 4, p1: 40 + 20 * (i % 5), p2: [120, 128, 180, 60, 200, 150, 90, 200][i], p3: 190, p4: 150 })),
    megaphone: upTo(COUNT).map((i) => mk('megaphone', ['Loud', 'Small', 'Chorus', 'Strobe', 'Crushed', 'Far away', 'Wide', 'Fast'][i], { type: i % 4, p1: i % 4 === 2 ? i >> 2 : 90 + 20 * i, p2: 160, p3: 170, p4: 100 })),
    reverb: upTo(COUNT).map((i) => mk('reverb', ['Room', 'Hall', 'Tempo', 'Dub', 'Plate', 'Long', 'Dotted', 'Tunnel'][i], { type: [0, 1, 2, 3, 4, 5, 2, 3][i], p1: [10, 25, 1, 0, 5, 60, 2, 3][i], p2: [130, 150, 7, 120, 140, 180, 9, 200][i], p3: 60, p4: 70 })),
    equalizer: [mk('equalizer', '', { lowF: 30, lowMidF: 60, lowMidQ: 60, highMidF: 85, highMidQ: 60, highF: 115 })],
    patch: ['Soft', 'Robots', 'Choir', 'Radio', 'Talk', 'Duet', 'Giant', 'Echo'].map((n, i) => mk('patch', n, { robot: i === 1 ? 1 : 0, harmony: i === 2 || i === 5 ? 1 : 0, vocoder: i === 4 ? 1 : 0, megaphone: i === 3 ? 1 : 0, robotType: i, harmonyType: 7 - i, vocoderType: i, megaphoneType: i, reverbType: i, formant: 128 + [0, -20, 0, 10, 0, 6, -90, 0][i], pitch: i === 6 ? 60 : 128, reverbLevel: 40 + 20 * i, autoPitch: 30 * i, key: i })),
  };
  const st = { store, now: Object.fromEntries(Object.keys(store).map((k) => [k, store[k][0].slice()])) }; st.now.system = kinds.system.first();
  const load = () => { for (const [key, , , , , at] of EFFECTS) st.now[key] = store[key][st.now.patch[at]].slice(); };
  return {
    state: st,
    /** The answers to one message: a list, empty when the unit says nothing. */
    handle(b) {
      const ch = st.now.system[0], on = ch === 17 || (b[0] & 15) === ch - 1, high = b[0] & 0xf0;
      if (b[0] < 0xf0) {
        if (!on) return [];
        const e = high === 0xb0 ? EFFECTS.find((x) => x[4] === b[1]) : null;
        if (e && b[2] < COUNT && st.now.patch[e[5]] !== b[2]) { st.now.patch[e[5]] = b[2]; st.now[e[0]] = store[e[0]][b[2]].slice(); }
        else if (high === 0xc0 && b[1] <= COUNT) { st.now.patch = b[1] ? store.patch[b[1] - 1].slice() : kinds.patch.first(); load(); }
        else st.now.patch = fromPanel(b, st.now.patch, true) ?? st.now.patch;
        return [];
      }
      if (b[0] !== 0xf0) return null;
      if (b[1] === 0x7e && b[3] === 6 && b[4] === 1) return b[2] === DEV || b[2] === 0x7f ? [Uint8Array.from([0xf0, 0x7e, DEV, 6, 2, 0x41, 0x51, 3, 0, 0, 0, 3, 0, 0, 0xf7])] : [];
      const x = isOwn(b) && b[2] === DEV ? parseDt1(b, MODEL, 4, [0x11, 0x12]) : null, w = x?.ok ? known(x.addr) : null;
      if (!w) return [];
      const m = w.n === undefined ? st.now[w.kind.key] : store[w.kind.key][w.n], at = addrToInt(x.addr) - w.base;
      if (isRequest(b)) return [Uint8Array.from(dt1(MODEL, DEV, x.addr, Array.from(m.slice(at, at + addrToInt(x.data)))))];
      x.data.forEach((v, i) => { if (at + i < m.length) m[at + i] = v; });
      if (w.n !== undefined && (w.kind.key === 'equalizer' || st.now.patch[EFFECTS.find((e) => e[0] === w.kind.key)?.[5]] === w.n)) st.now[w.kind.key] = m.slice();
      return [];
    },
  };
}

// ------------------------------------------------------------------ the pages
const read = (k) => (api, n) => readBlock(api.g.client, MODEL, DEV, at4(n === undefined ? k.live : k.stored + n * PAGE), k.size);
function fileActions(k) {
  const obj = { params: k.params, nameField: k.nameField };
  return [
    { label: 'Open .PRM', title: 'A file from the BACKUP folder of the unit', run: async (api) => {
      const [f] = await (api.pickFiles ?? pickFiles)('.prm', false) ?? []; if (!f) return;
      const text = fileText(new Uint8Array(await f.arrayBuffer()));
      if (fileKind(text, f.name) !== k.key) throw new Error(`"${f.name}" is not a ${fileName(k.key, '')} file of the ${UNIT}.`);
      api.setData(readBackup(text, k.key, obj, k.first)); api.toast(`The file is on this page. Send it to the ${UNIT} to hear it.`, 'good', 4000);
    } },
    { label: 'Save .PRM', title: 'A file for the RESTORE folder of the unit', run: async (api) => {
      const r = k.count > 1 ? await (api.formDialog ?? formDialog)('Save a backup file', [{ key: 'n', label: 'Number', type: 'select', value: '1', options: upTo(k.count).map((i) => ({ value: two(i), label: two(i) })) }], 'Save', `The ${UNIT} restores the file to the memory with this number. Hold VOCODER while you turn the ${UNIT} on: it is a drive then. Copy the file into its RESTORE folder.`) : { n: 1 };
      if (r) (api.download ?? downloadBlob)(writeBackup(api.data, k.key, obj, readParam), fileName(k.key, r.n));
    } },
  ];
}
function page(k, more) {
  const nf = k.nameField, load = read(k), nameOf = nf ? (d) => nf.get(d) : () => '', name = nf && NAMES_AT(k)[0];
  return {
    key: k.key, page: k.label, label: k.label, size: k.size, params: k.params, init: k.first, cols: 3, autoLoad: true, fetch: (api) => load(api), name: nameOf,
    receive: (raw, d) => { const x = parse(raw), w = x?.ok ? place(x.addr) : null, out = Uint8Array.from(d); return w?.key === k.key && put(out, w.base, x) ? out : null; },
    sendAll: { label: `Send to ${UNIT}`, title: 'Uses it without storing it', memory: false, build: (d) => [data(k.live, d)] },
    toSyx: (d) => Array.from(data(k.live, d)), fromSyx: (msgs) => entryFrom(k, msgs),
    ...(nf ? { nameField: { ...nf, send: (d) => [data(k.live + name, d.slice(name, name + 2 * NAME_LENGTH))] } } : {}), ...(k.count ? { actions: fileActions(k) } : {}),
    ...(k.count ? { slots: {
      label: many(k), banks: [[0, many(k)]], count: k.count, slotLabel: (_b, i) => two(i), name: nameOf, fetch: (api, _b, i) => load(api, i), writable: () => true, store: (_b, i, _ctx, d) => [data(k.stored + i * PAGE, d)],
      ...(k.key === 'patch' ? { recall: (_b, i, ctx) => [[0xc0 | channelOf(ctx), i + 1]] } : TITLE[k.key] ? { recall: (_b, i, ctx) => [select(k.key, i ^ 1, ctx), select(k.key, i, ctx)] /* the number that is in use already loads nothing */ } : {}),
    } } : {}),
    ...(TITLE[k.key] ? translator(k) : { mainlib: false, generator: false }), ...more,
  };
}
const fileTitle = (text, k) => kinds[k].nameField?.get(readBackup(text, k, kinds[k], kinds[k].first)) ?? '';
const rows = (group, ...lists) => ({ group, rows: lists.map((keys) => ({ label: '', keys })) });
const scene = page(kinds.patch, {
  icon: '◆', namesFrom: EFFECTS.map((e) => e[0]),
  layout: [{ ...rows(G.faders, ['pitch', 'formant', 'balance', 'reverbLevel'], ['autoPitch', 'key', 'level']), wide: true }, { group: G.fx, wide: true, rows: [...EFFECTS.map(([key, name]) => ({ label: name, keys: [...(key === 'reverb' ? [] : [key]), `${key}Type`] }))] }],
  sendAll: { label: `Send to ${UNIT}`, title: 'Uses the scene without storing it', memory: false, build: (d, ctx) => [...EFFECTS.map((e) => select(e[0], d[e[5]], ctx)), data(kinds.patch.live, d)] },
  receive: (raw, d, ctx) => {
    if (raw[0] < 0xf0) return (raw[0] & 15) === channelOf(ctx) ? fromPanel(raw, d, false) : null;
    const x = parse(raw), w = x?.ok ? place(x.addr) : null, out = Uint8Array.from(d); return w?.key === 'patch' && put(out, w.base, x) ? out : null;
  },
  note: `A scene keeps the switches, the panel settings and one variation of each effect. The faders of the ${UNIT} move this page too. After a scene change on the ${UNIT}, select Get from device.`,
});
const NO_NAME = 'No message holds the name of a robot variation.';
const FX_NOTE = (what) => `This is the ${what} in use. Changes play at once. Store it in one of the 8 variations to keep it. Every scene with that variation then uses it.`;
const robot = page(kinds.robot, { icon: '⚄', layout: [rows(G.robot, ['octave']), rows(G.feedback, ['fdbSwitch', 'fdbResonance', 'fdbLevel'])], note: `${FX_NOTE('robot voice')} ${NO_NAME}` });
const harmony = page(kinds.harmony, { icon: '⚄', layout: [1, 2, 3].map((n) => rows(G[`h${n}`], [`key${n}`, `level${n}`, `gender${n}`])), note: FX_NOTE('harmony') });
const typed = ['vocoder', 'megaphone', 'reverb'].map((key) => page(kinds[key], {
  icon: '◎', layout: [{ ...rows(G.fxOne, ['type'], ['p1', 'p2', 'p3', 'p4']), wide: true }], note: `${FX_NOTE(key)} The unit calls the four settings PARAMETER 1-4. The names here are from Roland's documents.`,
}));
const equalizer = page(kinds.equalizer, {
  icon: '⟋', groupInfo: { [G.eq]: { eq: { range: 20, bands: [['lowshelf', 'low', 'Low'], ['peak', 'lowMid', 'Low mid'], ['peak', 'highMid', 'High mid'], ['highshelf', 'high', 'High']].map(([type, k, label]) => ({ type, freq: `${k}F`, gain: `${k}G`, ...(type === 'peak' ? { q: `${k}Q` } : {}), on: 'on', label })) } } },
  layout: [{ ...rows(G.eq, ['on']), wide: true }, rows(G.lowShelf, ['lowF', 'lowG']), rows(G.lowMid, ['lowMidF', 'lowMidQ', 'lowMidG']), rows(G.highMid, ['highMidF', 'highMidQ', 'highMidG']), rows(G.highShelf, ['highF', 'highG'])], note: `The ${UNIT} has one equalizer. Changes play at once. Store it to keep it.` });
const system = page(kinds.system, {
  icon: '⚙', layout: ['MIDI', 'Microphone', 'Voice', 'Output'].map((group) => ({ group })), sendAll: { label: `Send to ${UNIT}`, build: (d) => [data(0, d)] },
  note: `MIDI channel must be the one chosen for the ${UNIT} in this app, or All (OMNI).`,
});
const objects = [scene, robot, harmony, ...typed, equalizer, system];

export default {
  simulate,
  coverage: 'Edits every value of a scene, the variations of the five effects, the equalizer and the settings live. Reads and stores all 8 scenes, 40 variations and the equalizer. Checked with its own OS 1.03 in an emulator, not on hardware.',
  sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: DEV },
  deviceId: false, identity: { family: [0x51, 3], model: [0, 0] }, // F0 7E 10 06 02 41 51 03 00 00 ...
  // the unit saves a stored entry to flash after the message. The pauses are chosen, not measured
  gapAfter: (b) => (b[0] === 0xf0 ? (isOwn(b) && b[7] === 0x12 && [0x11, 0x21, 0x31, 0x41, 0x51, 0x61, 0x63].includes(b[8]) ? 60 : 5) : (b[0] & 0xf0) === 0xc0 ? 60 : 0),
  ports: { input: PORT, output: PORT },
  // the jack is a MIDI IN: what the unit has to say goes out at USB only
  link: ({ input = '', output = '' } = {}) => (PORT.test(output)
    ? { key: 'usb', label: 'USB', can: ['sysex', 'cc', 'pc', 'notes', ...(PORT.test(input) ? ['reply'] : [])], note: PORT.test(input) ? 'Everything works here.' : `Select the USB port of the ${UNIT} as the input too. Then you can read its memories.` }
    : { key: 'din', label: 'MIDI', can: ['sysex', 'cc', 'pc', 'notes'], note: `The ${UNIT} has no MIDI OUT. You can edit and store. Reading needs USB.` }),
  linkNeeds: { reply: 'the USB connection' },
  speedTest: { target: { object: 'patch', label: 'Scene in use' } },
  unitSetup: [{ name: 'MIDI channel', value: 'the channel chosen here, or OMNI', need: 'scene changes, variations and the faders from here.', more: 'A new unit receives on every channel. The Settings page sets the channel. Reading, editing and storing work on any channel.' }],
  recognise: (raw) => !!parse(raw)?.ok, isOwn, isRequest, describe, libraryItems, fullDump, skipOnSend,
  files: [{
    kind: 'vt4-prm', label: 'VT-4 backup file', accept: '.prm', ext: '.PRM',
    identify: (bytes, name) => { const t = fileText(bytes), k = fileKind(t, name); return k ? { name: fileTitle(t, k), notes: `${kinds[k].label} from a backup of the unit` } : null; },
    patches: (bytes, name) => { const t = fileText(bytes), k = fileKind(t, name); if (!k) return []; const d = readBackup(t, k, kinds[k], kinds[k].first); return [{ object: k, name: kinds[k].nameField?.get(d) || name || kinds[k].label, data: d }]; },
  }],
  objects,
  midiNotes: [
    'Backup files: connect USB and hold VOCODER while you turn the unit on. Copy files from the BACKUP folder of the drive "VT-4".',
    'To restore: copy the files into the RESTORE folder and eject the drive. Press MANUAL. When its light goes dark, turn the unit off and on.',
    'Program change 1 is MANUAL, 2 to 9 are the scenes 1-8.',
    'Pitch bend moves PITCH. Controllers: 54 FORMANT, 55 AUTO PITCH, 56 BALANCE, 57 REVERB, 48 KEY, 46 volume, 47 microphone.',
    'Controllers 49 ROBOT, 50 MEGAPHONE, 52 VOCODER and 53 HARMONY switch the effects, 51 is bypass. Above 64 is on.',
    'Controllers 79 to 83 select the variation (0-7) of ROBOT, MEGAPHONE, VOCODER, HARMONY and REVERB.',
  ],
  _test: { MODEL, DEV, kinds, place, known, parse, fromPanel, data, request },
};
