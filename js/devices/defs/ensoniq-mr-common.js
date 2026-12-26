// The Ensoniq MR-Rack (1995), MR-61 / MR-76 (1996) and ZR-76 (1997): one family, one set of messages, the same sounds, drum
// kits, performances and effects. Everything here was read from the units' own software (rack 1.50 / 1.53, MR 2.10 / 2.11,
// ZR 3.00 / 3.03) and checked by running it in an emulator (tools/ensoniq/mr/board.mjs, check_editor.mjs): see
// docs/devices/ensoniq-mrrack.md. No unit was connected.
//
// SysEx F0 0F 09 <model> <device ID> <command> ... F7. Data go 4 bytes in 5 (a 32-bit word as 7-bit groups, the lowest first).
//   03 kind program bank: asks for a dump, answered by 43 kind program bank size(5) data sum(2)   7F 43: nothing there
//   02 kind program bank size(5) data sum(2): a dump to the unit, answered by 42, or 7F 01 when it cannot take it
//   05 kind program bank sub layer(2) offset(5) size 0 0 0 0 value(5): 1 to 4 bytes of what is there, answered by 45
//   09: asks for what the display shows and which buttons are lit, answered by 49 (ensoniq-mr-display.js)
//   kinds: 0 system, 1 sound, 2 performance, 3 drum kit. sub (of a sound): 1 its settings, 2 one layer
// Model 00 is answered by all of them (the keyboards also take 01). 07 erases memory and is never sent.
import { charRange } from '../generic/namefield.js';
import { writeParam } from '../../core/model/memmap.js';
import { mrTranslator } from './ensoniq-mr-translate.js';
import * as P from './ensoniq-mr-params.js';
import { displayPage, parseDisplay, demoDisplay } from './ensoniq-mr-display.js';

export const MODELS = {
  rack: { id: 'ensoniq-mrrack', name: 'MR-Rack', keys: false, member: 0, version: [1, 53] },
  mr: { id: 'ensoniq-mr61', name: 'MR-61/76', keys: true, member: 2, version: [2, 11] },
  zr76: { id: 'ensoniq-zr76', name: 'ZR-76', keys: true, zr: true, member: 2, version: [3, 3] },
};
export const KIND = { system: 0, sound: 1, performance: 2, kit: 3 };
const TAGS = { GBL1: 0, PRG1: 1, PRF1: 2, DRM1: 3 };
const EDIT = 127, PERF_SLOT = 32, PERFS = 32, USER = 1, KIT_BANK = 10;

// ------------------------------------------------------------------ messages
export function pack(b) {
  const o = [];
  for (let i = 0; i < b.length; i += 4) { let v = ((b[i] << 24) | ((b[i + 1] ?? 0) << 16) | ((b[i + 2] ?? 0) << 8) | (b[i + 3] ?? 0)) >>> 0; for (let k = 0; k < 5; k++) { o.push(v & 127); v = Math.floor(v / 128); } }
  return o;
}
export function unpack(s) {
  const o = [];
  for (let i = 0; i + 4 < s.length; i += 5) { const v = (s[i] | (s[i + 1] << 7) | (s[i + 2] << 14) | (s[i + 3] << 21) | ((s[i + 4] & 15) << 28)) >>> 0; o.push(v >>> 24, (v >>> 16) & 255, (v >>> 8) & 255, v & 255); }
  return Uint8Array.from(o);
}
const long = (v) => [v >>> 24, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
const u32 = (d, o) => ((d[o] << 24) | (d[o + 1] << 16) | (d[o + 2] << 8) | d[o + 3]) >>> 0;
const frame = (dev, ...x) => Uint8Array.from([0xf0, 0x0f, 0x09, 0x00, dev & 127, ...x, 0xf7]);
export const isMr = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x0f && raw[2] === 0x09 && raw.length > 6 && raw[raw.length - 1] === 0xf7;
export const ask = (dev, kind, prog = 0, bank = 0) => frame(dev, 3, kind, prog, bank);
export function dump(dev, kind, prog, bank, data) {
  const s = pack(data);
  let sum = 0;
  for (const x of s) sum += x;
  return frame(dev, 2, kind, prog, bank, ...pack(long(data.length)), ...s, sum & 127, (sum >> 7) & 127);
}
export const change = (dev, kind, prog, bank, sub, layer, offset, bytes) => frame(dev, 5, kind, prog, bank, sub, layer, 0, ...pack(long(offset)), bytes.length, 0, 0, 0, 0, ...pack([...bytes, 0, 0, 0].slice(0, 4)));
/** A dump: { kind (by what it holds), prog, bank, data }, or null when it is none, damaged or not whole. */
export function parse(raw) {
  if (!isMr(raw) || (raw[5] !== 0x43 && raw[5] !== 2) || raw.length < 40) return null;
  const body = raw.subarray ? raw.subarray(14, raw.length - 3) : raw.slice(14, raw.length - 3), size = u32(unpack(raw.slice(9, 14)), 0);
  let sum = 0;
  for (const x of body) sum += x;
  if ((sum & 127) !== raw[raw.length - 3] || ((sum >> 7) & 127) !== raw[raw.length - 2] || body.length * 4 < size * 5 - 4 || body.length * 4 > size * 5 + 19) return null;
  const data = unpack(body).slice(0, size), kind = TAGS[String.fromCharCode(...data.subarray(4, 8))];
  if (kind === undefined || (kind === 2 && size !== P.PERF_SIZE) || (kind === 3 && size !== P.KIT_SIZE) || (kind === 0 && size < 28) || (kind === 1 && !soundFits(data))) return null;
  return { kind, prog: raw[7], bank: raw[8], data };
}
const refused = (raw, cmd) => isMr(raw) && raw[5] === 0x7f && (raw[6] === cmd || raw[6] === 1);

/** Bank Select and Program Change. */
export const recallFrames = (ch, bank, n) => [[0xb0 | ch, 0, 0], [0xb0 | ch, 0x20, bank], [0xc0 | ch, n]];
/** The pause a unit needs after a message (ms), so that its queue never fills: messages past that are lost, and it takes none for
 * some seconds. Measured in the emulator with a row of the same message (docs/devices/ensoniq-mrrack.md), with some room. */
const pauses = (keys) => (b) => {
  if ((b[0] & 0xf0) === 0xc0) return 60;
  if (!isMr(b)) return 0;
  if (b[5] === 2) return keys ? [100, 1100, 100, 350][b[6]] ?? 0 : [100, 350, 100, 500][b[6]] ?? 0;
  if (b[5] === 5) return keys ? [45, 1000, 45, 350][b[6]] ?? 0 : [70, 360, 95, 480][b[6]] ?? 0;
  return 0;
};

// ------------------------------------------------------------------ a sound on the wire and in the editor
const HEAD = 0x20, FIRST = 0x8c;
const tag = (d, o, t) => { for (let i = 0; i < 4; i++) d[o + i] = t.charCodeAt(i); };
const setLong = (d, o, v) => d.set(long(v), o);
function soundFits(d) {
  if (d.length < FIRST + P.LAYER) return false;
  let n = 0;
  while (n < P.LAYERS && u32(d, 0x4c + 4 * n) === FIRST + n * P.LAYER) n++;
  const fx = u32(d, 0x10), end = FIRST + n * P.LAYER;
  return n > 0 && u32(d, 0x14) === HEAD && d.length >= end && (fx === 0 || (fx === end && d.length >= end + 0x2a && d.length >= end + u32(d, fx) && u32(d, fx) <= P.INSERT_SIZE));
}
/** The dump of a sound -> the editor's bytes (always P.SOUND_SIZE). */
export function decodeSound(d) {
  const out = new Uint8Array(P.SOUND_SIZE), fx = u32(d, 0x10);
  out.set(d.subarray(HEAD, HEAD + 0x24));
  let n = 0;
  while (n < P.LAYERS && u32(d, 0x4c + 4 * n)) { out.set(d.subarray(FIRST + n * P.LAYER, FIRST + (n + 1) * P.LAYER), P.layerAt(n)); n++; }
  out[P.COUNT] = n;
  if (fx) { out[P.HAS_INSERT] = 1; out.set(d.subarray(fx, fx + u32(d, fx)), P.INSERT); }
  return out;
}
/** The editor's bytes -> the dump. */
export function encodeSound(s) {
  const n = Math.max(1, Math.min(P.LAYERS, s[P.COUNT])), end = FIRST + n * P.LAYER, fx = s[P.HAS_INSERT] ? u32(s, P.INSERT) : 0, d = new Uint8Array(end + fx);
  setLong(d, 0, d.length); tag(d, 4, 'PRG1'); setLong(d, 8, 0x18); tag(d, 12, 'OFST'); setLong(d, 0x10, fx ? end : 0); setLong(d, 0x14, HEAD); setLong(d, 0x18, 0x44);
  d.set(s.subarray(0, 0x24), HEAD);
  setLong(d, 0x44, 0x48); tag(d, 0x48, 'OFST');
  for (let i = 0; i < n; i++) { setLong(d, 0x4c + 4 * i, FIRST + i * P.LAYER); d.set(s.subarray(P.layerAt(i), P.layerAt(i + 1)), FIRST + i * P.LAYER); }
  if (fx) d.set(s.subarray(P.INSERT, P.INSERT + fx), end);
  return d;
}
export const nameOf = (d) => P.getText(d, P.NAME);
export function setName(d, text) { const out = Uint8Array.from(d); P.putText(out, P.NAME, String(text).slice(0, P.NAME_LENGTH).padEnd(P.NAME_LENGTH)); return out; }

// ------------------------------------------------------------------ first values, our own
function initLayer(d, n, wave) {
  const o = P.layerAt(n);
  setLong(d, o, P.LAYER); tag(d, o + 4, 'LYR1'); tag(d, o + 0x68, 'ENV1'); tag(d, o + 0x7c, 'ENV1'); tag(d, o + 0x90, 'ENV1'); tag(d, o + 0xa4, 'LFO1');
  const set = { 9: n, 0x0a: 1, 0x0c: 127, 0x0e: 0x90, 0x0f: 108, 0x10: 21, 0x11: 127, 0x32: 8, 0x35: 1, 0x37: 3, 0x39: 127, 0x3f: 60, 0x42: 127, 0x48: 60, 0x5d: 60, 0x65: 0xff, 0xaa: 60, 0xb1: 1 };
  for (const [k, v] of Object.entries(set)) d[o + Number(k)] = v;
  for (const e of [0x6c, 0x80, 0x94]) { d.set([127, 0, 127, 0, 127, 0, 127, 20, 0, 0, 0, 0, 4], o + e + 2); }
  d[o + 0x94 + 10] = 40;
  P.putText(d, o + 0x20, 'Layer');
  P.setWave(d, o, wave);
}
const waveBy = (re) => { for (const [, w] of P.CLASSES.rack) for (const [v, n] of w) if (re.test(n)) return v; return P.CLASSES.rack[0][1][0][0]; };
const SAW = waveBy(/^SAW|SAWTOOTH/), PIANO = P.CLASSES.rack[0][1][0][0];
export function initSound(name = 'Init', wave = SAW) {
  const d = new Uint8Array(P.SOUND_SIZE);
  setLong(d, 0, 0x24); tag(d, 4, 'PGP1');
  d.set([0, 2, 2], 0x18); d[0x23] = 8; d[P.COUNT] = 1;
  initLayer(d, 0, wave);
  return setName(d, name);
}
const DRUMS = 11;
export function initKit(keys, name = 'Init Kit') {
  const d = new Uint8Array(P.KIT_SIZE);
  setLong(d, 0, P.KIT_SIZE); tag(d, 4, 'DRM1'); d.set([38, P.FIRST_KEY, P.KEYS, P.KEY_SIZE], 0x18);
  for (let k = 0; k < P.KEYS; k++) { const bank = DRUMS + (k >> 3), all = P.romNames(keys, bank).flatMap((n, i) => (n && !P.isKitName(n) ? [i] : [])); d.set([bank, all[(k * 5) % all.length], 0, 0, 0, 5], P.KEY_AT + P.KEY_SIZE * k); }
  P.putText(d, P.NAME, name.padEnd(P.NAME_LENGTH));
  return d;
}
export function initPerformance(keys, name = 'Init') {
  const d = new Uint8Array(P.PERF_SIZE);
  setLong(d, 0, P.PERF_SIZE); tag(d, 4, 'PRF1'); P.putText(d, P.NAME, name.padEnd(16));
  for (let t = 0; t < P.PARTS; t++) {
    const o = P.PART_AT + t * P.PART;
    d.set([t, 4, 0, 0, 100, 64, 0xff, 0x3f, 64, 0, 0, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 0, 0, 0, 0, 0, 21, 108, 0, 127, 0, 0, 64, t ? 3 : 0, 127, 0, t ? 0 : 1, 0, 0], o);
    if (t === 9) d.set([9, 0], o + 1);
  }
  const fx = P.FX;
  tag(d, fx, 'EFX1');
  [0x1e, 0x72, 0xc6, 0xea].forEach((v, i) => setLong(d, fx + 0x0e + 4 * i, v));
  d.set([0, 26, 0, 0], fx + 0x1e); P.putText(d, fx + 0x22, 'System Shell');
  // the shell as the unit has it: outputs, mixes, sends, levels
  [0, 0, 0, 0, 0, 64, 0, 44, 39, 64, 80, 100, 100, 127, 64, 0, 0, 0, 100, 100, 127, 64, 0, 0, 0, 100, 100, 127, 64, 0, 0, 0].forEach((v, i) => { d[fx + 0x33 + 2 * i] = v; });
  P.setPerfInsert(d, 9);
  d.set([0, 4, 0, 0], 0x392); P.putText(d, 0x396, 'Global Chorus'); [7, 12, 86, 0, 0].forEach((v, i) => { d[0x3a7 + 2 * i] = v; });
  d.set([0, 1, 0, 0], 0x3b6); P.putText(d, 0x3ba, 'Global Reverb'); [20, 61, 71, 67, 72, 96].forEach((v, i) => { d[0x3cb + 2 * i] = v; });
  d.set(initKit(keys, keys ? 'SongEditKit' : 'PerfEditKit'), P.EDIT_KIT);
  return d;
}
export function initSystem(M) {
  const d = new Uint8Array(M.keys ? 40 : 28);
  setLong(d, 0, d.length); tag(d, 4, 'GBL1');
  d.set([2, 2, 0, 0, 0, 120, 0, 0, 1, 1, 0, 12, 70, 71, 111, 0x6f, 0, 0, 0, 2], 8);
  if (M.keys) { d[0x0d] = 0; d[0x10] = 0; d.set([0, 1, 1, 0, 0, 0, 0, 0, 127, 0, 0, 0], 0x1c); }
  return d;
}

// ------------------------------------------------------------------ the unit
const three = (v) => String(v).padStart(3, '0');
export async function busy(api, text, run) {
  api.g.setBusy?.(1, text);
  try { return await run(); } finally { api.g.setBusy?.(0); }
}
/** What a place holds, or null when it is empty. */
async function read(api, kind, prog, bank, timeout = 5000) {
  const r = await api.g.client.request(ask(api.g.ctx?.deviceId ?? 0, kind, prog, bank), { match: (_m, raw) => (parse(raw) && raw[7] === prog && raw[8] === bank) || refused(raw, 0x43), timeout });
  return parse(r.raw ?? r);
}
/** A dump to the unit; throws when it does not take it. */
async function write(api, M, kind, prog, bank, data) {
  const r = await api.g.client.request(dump(api.g.ctx?.deviceId ?? 0, kind, prog, bank, data), { match: (_m, raw) => (isMr(raw) && raw[5] === 0x42) || refused(raw, 2), timeout: 8000 }), raw = r.raw ?? r;
  if (raw[5] === 0x7f) throw new Error(`The ${M.name} did not take it. Its sound memory may be full: a sound needs room for each of its layers.`);
}

// ------------------------------------------------------------------ demo mode and tests: the unit's side of the messages
const nack = (cmd) => frame(0, 0x7f, cmd);
function simulate(M) {
  const st = { sounds: new Map(), perfs: new Map(), system: initSystem(M), edit: initPerformance(M.keys, M.keys ? 'Song' : 'Demo'), channels: new Map() };
  const classes = P.CLASSES[M.keys ? 'keys' : 'rack'];
  const demo = (n, name) => { const [, w] = classes[n % P.BUILT_IN.rack], d = initSound(name, w[(n * 7) % w.length][0]); if (n % 3) P.setLayers(d, 1 + (n % 4)); for (let i = 1; i < d[P.COUNT]; i++) d[P.layerAt(i) + 0x18] = 9 * i; if (n % 4 === 1) P.setSoundInsert(d, n % 40); d[P.layerAt(0) + 0x39] = 127 - ((n * 11) % 80); return d; };
  for (let n = 0; n < 24; n++) st.sounds.set(`1:${n}`, encodeSound(demo(n, `Demo ${three(n)}`)));
  st.sounds.set('1:24', initKit(M.keys, 'Demo Kit'));
  if (!M.keys) for (let n = 0; n < 4; n++) st.perfs.set(PERF_SLOT + n, setName(initPerformance(false), `Demo Perf ${n + 1}`));
  const place = (prog, bank) => {
    if (bank === KIT_BANK && prog === 0) return st.edit.subarray(P.EDIT_KIT, P.EDIT_KIT + P.KIT_SIZE);
    const k = `${bank}:${prog}`;
    if (!st.sounds.has(k) && bank !== USER) { const name = P.romNames(M.keys, bank)?.[prog]; if (name) st.sounds.set(k, P.isKitName(name) ? initKit(M.keys, name.slice(1).trim()) : encodeSound(demo(prog, name))); }
    return st.sounds.get(k) ?? null;
  };
  const perf = (prog, bank) => (prog === EDIT && bank === EDIT ? st.edit : !M.keys && bank === 0 ? st.perfs.get(prog) ?? null : null);
  const held = (kind, prog, bank) => (kind === 0 ? st.system : kind === 2 ? perf(prog, bank) : kind === 1 || kind === 3 ? place(prog, bank) : null);
  return {
    state: st,
    handle(raw) {
      const d = Uint8Array.from(raw);
      if (d[0] === 0xf0 && d[1] === 0x7e && d[3] === 6 && d[4] === 1) return [[0xf0, 0x7e, 0, 6, 2, 0x0f, 9, 0, M.member, 0, 0, 0, 0, 0, 0xf7]];
      if ((d[0] & 0xf0) === 0xb0 || (d[0] & 0xf0) === 0xc0) { if (d[1] === 0x20 || (d[0] & 0xf0) === 0xc0) st.channels.set(d[0], d[(d[0] & 0xf0) === 0xc0 ? 1 : 2]); return []; }
      if (!isMr(d)) return null;
      if (d[5] === 9) return [d.length === 7 ? frame(0, 0x49, ...demoDisplay(M.keys, nameOf(st.edit))) : nack(1)];
      const [kind, prog, bank] = d.subarray(6, 9);
      if (d[5] === 3) { const x = held(kind, prog, bank); if (!x) return [nack(0x43)]; const m = dump(0, kind, prog, bank, x); m[5] = 0x43; return [m]; }
      if (d[5] === 2) {
        const p = parse(d);
        if (!p) return [nack(1)];
        if (p.kind === 0) st.system = p.data; else if (p.kind === 2) { if (prog === EDIT && bank === EDIT) st.edit = p.data; else if (!M.keys && bank === 0 && prog >= PERF_SLOT && prog < PERF_SLOT + PERFS) st.perfs.set(prog, p.data); else return [nack(1)]; } else if (bank === KIT_BANK && p.kind === 3) st.edit.set(p.data, P.EDIT_KIT); else if (bank === USER) st.sounds.set(`${bank}:${prog}`, p.data); else return [nack(1)];
        return [frame(0, 0x42, kind, prog, bank)];
      }
      if (d[5] === 5) {
        const x = held(kind, prog, bank), at = u32(unpack(d.subarray(12, 17)), 0), n = d[17], v = unpack(d.subarray(22, 27)).subarray(0, n);
        if (!x || (kind !== 0 && kind !== 2 && bank !== USER && bank !== KIT_BANK)) return [nack(1)];
        x.set(v, at + (kind !== 1 ? 0 : d[9] === 2 ? FIRST + d[10] * P.LAYER : HEAD));
        return [frame(0, 0x45, kind, prog, bank)];
      }
      return [];
    },
  };
}

// ------------------------------------------------------------------ the definition of one model
const NAME_HELP = 'Up to 11 letters, digits and signs, as the display shows';
export function mrDevice(model) {
  const M = MODELS[model], { keys } = M, N = M.name, ram = P.bankLabel(USER, keys);
  const devOf = (ctx) => ctx?.deviceId ?? 0, chOf = (ctx) => (ctx?.channel ?? 0) & 15;
  const key = (p) => (p.whole ? 'whole' : p.key);
  const params = P.soundParams(keys).map((p) => ({ ...p, sendKey: key(p) })), kitList = P.kitParams(keys), perf = P.perfParams(M).map((p) => ({ ...p, sendKey: key(p) })), system = P.systemParams(M);
  const TR = mrTranslator(M, params, kitList, perf);
  const groups = (list) => [...new Set(list.map((p) => p.group))].map((group) => ({ group }));
  const spans = (p, d) => p.spans?.(d) ?? (p.spot ? [[p.spot(d), 2]] : [[p.offset, p.size ?? 1]]);
  const chars = charRange(32, 95);
  const place = (b, i) => `${P.bankLabel(b, keys)}:${three(i)}`;

  // where the sound page puts a sound to play it: a program of the unit's own memory (it has no edit buffer for sounds)
  const st = { slot: EDIT, hear: null };
  const soundAt = (dev, slot, p, d) => (p.whole ? [dump(dev, KIND.sound, slot, USER, encodeSound(d))] : spans(p, d).filter(([o]) => o !== null).map(([o, n]) => { const layer = p.layer; return layer === undefined ? change(dev, KIND.sound, slot, USER, 1, 0, o, d.subarray(o, o + n)) : change(dev, KIND.sound, slot, USER, 2, layer, o - P.layerAt(layer), d.subarray(o, o + n)); }));
  const play = (d, slot, ctx) => [dump(devOf(ctx), KIND.sound, slot, USER, encodeSound(d)), ...recallFrames(chOf(ctx), USER, slot)];
  const inUse = (g, slot) => g?.slotNames?.sound?.get?.(`${USER}:${slot}`) ?? '';
  async function hearOn(api) {
    const slot = st.slot, dev = devOf(api.g.ctx);
    const was = await read(api, KIND.sound, slot, USER); // nothing is written to a unit that cannot be read
    if (!(await api.confirm('Hear edits', `The ${N} has no edit buffer for sounds. Every change here goes into ${place(USER, slot)}${was ? ` "${nameOf(was.kind === 1 ? was.data.subarray(HEAD) : was.data)}"` : ' (empty now)'} and plays from the next note on MIDI channel ${chOf(api.g.ctx) + 1}. ${was ? 'What it holds now comes back when you stop. Stop before you close the browser.' : 'What you hear last stays there.'}`, 'Hear edits'))) return;
    await write(api, M, KIND.sound, slot, USER, encodeSound(api.data));
    st.hear = { slot, was };
    for (const m of recallFrames(chOf(api.g.ctx), USER, slot)) api.g.client.send(Uint8Array.from(m));
    api.g.leaveGuards?.set('mr-hear', { asks: () => !!st.hear, ask: async () => { await hearOff(api, dev); return true; } });
    api.refresh?.();
  }
  async function hearOff(api) {
    const { slot, was } = st.hear;
    if (was) await write(api, M, was.kind, slot, USER, was.data);
    st.hear = null; api.g.leaveGuards?.delete('mr-hear');
    api.toast(was ? `${place(USER, slot)} is as it was.` : `The sound stays in ${place(USER, slot)}.`, 'good', 3000);
    api.refresh?.();
  }

  const soundsIn = (b) => { const n = P.romNames(keys, b); return !n || n.some((x) => x && !P.isKitName(x)); };
  const kitsIn = (b) => { const n = P.romNames(keys, b); return !n || n.some(P.isKitName); };
  const banks = [USER, ...P.ROM_BANKS(keys), ...Array.from({ length: 12 }, (_, i) => i + (keys ? 23 : 19)), 96];
  const bankText = (b) => `${P.bankLabel(b, keys)}${b === USER ? ' (yours)' : b === 96 ? ' (card)' : b >= (keys ? 23 : 19) ? ' (expansion board)' : ''}`;
  const slots = (kind, label, name) => ({
    label, count: 128, name, slotLabel: place,
    banks: banks.filter(kind === KIND.kit ? kitsIn : soundsIn).map((b) => [b, bankText(b)]),
    names: (b) => { const rom = P.romNames(keys, b); return rom ? Array.from({ length: 128 }, (_, i) => { const n = rom[i] ?? ''; return n && P.isKitName(n) === (kind === KIND.kit) ? n.replace(/^\*/, '').trim() : ''; }) : null; },
    namesOnOpen: false,
    async scanBank(api, b, onName, stop) {
      const other = kind === KIND.kit ? 'sound' : 'kit';
      for (let i = 0; i < 128; i++) {
        if (stop?.()) return;
        const r = await read(api, kind, i, b), text = !r ? '' : nameOf(r.kind === KIND.kit ? r.data : r.data.subarray(HEAD));
        onName(i, r?.kind === kind ? text : '');
        api.g.setSlotName?.(other, b, i, r && r.kind !== kind ? text : '');
      }
    },
    async fetch(api, b, i) {
      const r = await read(api, kind, i, b);
      if (!r) throw new Error(`${place(b, i)} is empty.`);
      if (r.kind !== kind) throw new Error(`${place(b, i)} holds a ${r.kind === KIND.kit ? 'drum kit: open it on the Drum kit page' : 'sound: open it on the Sound page'}.`);
      return kind === KIND.kit ? r.data : decodeSound(r.data);
    },
    writable: (b) => b === USER,
    store: (b, i, ctx, d) => [dump(devOf(ctx), kind, i, b, kind === KIND.kit ? d : encodeSound(d))],
    storeQuestion: (b, i, ctx) => `Store in ${place(b, i)}? This replaces ${ctx?.names?.sound?.get?.(`${b}:${i}`) || ctx?.names?.kit?.get?.(`${b}:${i}`) || 'what is there'}.`,
    recall: (b, i, ctx) => recallFrames(chOf(ctx), b, i),
  });

  const env = (n, e) => ({ envelope: { times: ['t0', 't1', 't2', 't3', 't4'].map((k) => `l${n}e${e}${k}`), levels: ['l1', 'l2', 'l3', 'l4'].map((k) => `l${n}e${e}${k}`).concat(0), sustain: 3 } });
  const layerNames = Array.from({ length: P.LAYERS }, (_, n) => ({ label: `Layer ${n + 1} name`, section: 'sound', card: 'Layer names', length: 16, chars, get: (d) => P.getText(d, P.layerAt(n) + 0x20, 16), set: (d, t) => { const o = Uint8Array.from(d); P.putText(o, P.layerAt(n) + 0x20, t); return o; }, help: 'Up to 16 letters, digits and signs. The unit does not show it. Sent only with a layer the sound has.' }));
  const sound = {
    key: 'sound', page: 'Sound', icon: '◆', label: 'Sound', size: P.SOUND_SIZE, init: () => initSound(), autoLoad: false,
    params, cols: 4, layout: groups(params),
    ...(keys ? { notLive: true } : { warning: () => (st.hear ? null : 'Changes are not heard yet: press Hear edits, or Send when done.') }),
    sendParam: (p, _v, d, ctx) => (!keys && st.hear ? soundAt(devOf(ctx), st.hear.slot, p, d) : null),
    sections: [{ key: 'sound', label: 'Sound' }, { key: 'effect', label: 'Insert effect' }, ...Array.from({ length: P.LAYERS }, (_, n) => ({ key: `layer${n + 1}`, label: `Layer ${n + 1}` }))],
    groupInfo: Object.fromEntries(Array.from({ length: P.LAYERS }, (_, n) => [1, 2, 3].map((e) => [P.envGroup(n, e), env(n + 1, e)])).flat()),
    name: nameOf, setName,
    nameField: [{ length: P.NAME_LENGTH, get: nameOf, set: setName, chars, help: NAME_HELP, ...(keys ? {} : { send: (d, ctx) => (st.hear ? [0, 4, 8].map((k) => change(devOf(ctx), KIND.sound, st.hear.slot, USER, 1, 0, P.NAME + k, d.subarray(P.NAME + k, P.NAME + k + 4))) : null) }) }, ...layerNames],
    note: keys ? `The ${N} has no edit buffer for sounds: Send puts the sound into the program selected under "Send to" and plays it.` : `The ${N} has no edit buffer for sounds: Hear edits plays every change through the program selected under "Send to" and puts that back afterwards.`,
    target: { label: 'Send to', options: (ctx) => Array.from({ length: 128 }, (_, i) => [i, `${place(USER, i)} ${ctx?.names?.sound?.get?.(`${USER}:${i}`) || ctx?.names?.kit?.get?.(`${USER}:${i}`) || ''}`.trim()]), value: () => st.slot, set: (v) => { st.slot = Number(v) & 127; } },
    sendAll: {
      label: 'Send', title: `Put the sound into the program selected and play it. This replaces that program of ${ram}.`,
      question: (_d, ctx) => (st.hear?.slot === st.slot ? null : `Put it into ${place(USER, st.slot)}? This replaces ${ctx?.names?.sound?.get?.(`${USER}:${st.slot}`) || ctx?.names?.kit?.get?.(`${USER}:${st.slot}`) || 'what is there'}.`),
      build: (d, ctx) => play(d, st.slot, ctx),
    },
    toSyx: (d, ctx) => dump(devOf(ctx), KIND.sound, st.slot, USER, encodeSound(d)),
    fromSyx: (msgs) => { for (const m of msgs) { const x = parse(m); if (x?.kind === KIND.sound) return decodeSound(x.data); } return null; },
    actions: [
      { label: 'Init', title: 'One layer, a sawtooth', run: (api) => api.setData(initSound()) },
      ...(keys ? [] : [
        { label: 'Hear edits', title: 'Play every change, through the program selected', needs: 'reply', available: () => !st.hear, run: hearOn },
        { label: 'Stop hearing edits', title: 'Put that program back as it was', needs: 'reply', available: () => !!st.hear, run: hearOff },
      ]),
      {
        label: 'Copy layer…', title: 'Copy one layer onto another',
        run: async (api) => {
          const n = api.data[P.COUNT], options = Array.from({ length: n }, (_, v) => ({ value: v, label: `Layer ${v + 1} ${P.waveName(P.waveValue(api.data, P.layerAt(v)))}` }));
          const f = await api.form('Copy layer', [{ key: 'from', label: 'From', type: 'select', value: 0, options }, { key: 'to', label: 'To', type: 'select', value: Math.min(1, n - 1), options }], 'Copy', 'This replaces all settings of the second layer.');
          if (!f) return;
          const d = Uint8Array.from(api.data), a = P.layerAt(Number(f.from)), b = P.layerAt(Number(f.to));
          d.set(d.slice(a, a + P.LAYER), b); d[b + 9] = Number(f.to);
          api.setData(d);
        },
      },
    ],
    slots: { ...slots(KIND.sound, 'Sounds', nameOf), note: `${ram} is yours, the others are ROM. Its names take about a minute to read.${keys ? ' Play: the unit in Sound mode, on its base MIDI channel.' : ' Play: a part on this MIDI channel.'}` },
    generator: { playInto: { slot: () => st.slot, bank: USER, label: () => place(USER, st.slot), read: async (api) => { const r = await read(api, KIND.sound, st.slot, USER); return r?.kind === KIND.sound ? decodeSound(r.data) : initSound(); }, write: (d, slot, ctx) => play(d, slot ?? st.slot, ctx) } },
    toCommon: TR.toCommon, fromCommon: TR.fromCommon,
  };

  const nameTo = (ctx, d, at) => [0, 4, 8].map((k) => change(devOf(ctx), KIND.performance, EDIT, EDIT, 0, 0, at + P.NAME + k, d.subarray(P.NAME + k, P.NAME + k + 4)));
  const kitName = keys ? 'SongEditKit' : 'PerfEditKit';
  const kitView = (base) => ({
    label: 'Drum kit', ...(base ? { section: 'kit' } : {}),
    maps: (d) => [{ key: 'kit', label: nameOf(d.subarray(base)) || 'Drum kit', kit: { label: nameOf(d.subarray(base)), notes: Array.from({ length: P.KEYS }, (_, i) => ({ note: P.FIRST_KEY + i, label: P.keyName(P.FIRST_KEY + i) })) } }],
    columns: [{ key: 'bank', label: 'Bank' }, { key: 'program', label: 'Sound' }, { key: 'pan', label: 'Pan' }, { key: 'vol', label: 'Volume' }, { key: 'tune', label: 'Tuning' }, { key: 'bus', label: 'FX Bus' }],
    param: (_m, col, note) => (base ? perf : kitList).find((p) => p.key === `k${col}${note}`),
    channel: (_m, g) => chOf(g.ctx),
  });
  const kit = {
    key: 'kit', page: 'Drum kit', icon: '▦', label: 'Drum kit', size: P.KIT_SIZE, init: () => initKit(keys), autoLoad: false,
    request: (ctx) => ask(devOf(ctx), KIND.kit, 0, KIT_BANK), match: (raw) => { const x = parse(raw); return x?.kind === KIND.kit && x.bank === KIT_BANK; }, decode: (raw) => parse(raw).data,
    params: kitList, cols: 4, layout: groups(kitList), kit: kitView(0), namesFrom: ['sound', 'kit'],
    // the edit kit is also the end of the edit performance, where a change takes a fifth of the time
    sendParam: (p, _v, d, ctx) => spans(p, d).map(([o, n]) => change(devOf(ctx), KIND.performance, EDIT, EDIT, 0, 0, P.EDIT_KIT + o, d.subarray(o, o + n))),
    name: nameOf, setName, nameField: { length: P.NAME_LENGTH, get: nameOf, set: setName, chars, help: NAME_HELP, send: (d, ctx) => nameTo(ctx, d, P.EDIT_KIT) },
    note: `The kit edited here is the ${N}'s own ${kitName}: select it (EDIT010:000) for a ${keys ? 'track' : 'part'} to hear it. Store keeps a kit in ${ram}.`,
    sendAll: { label: 'Send', title: `Send all of it to the ${kitName}`, build: (d, ctx) => dump(devOf(ctx), KIND.kit, 0, KIT_BANK, d) },
    actions: [{ label: 'Init', title: 'A drum sound on each key', run: (api) => api.setData(initKit(keys)) }],
    slots: { ...slots(KIND.kit, 'Drum kits', nameOf), note: `Edit opens a kit into the ${kitName}. ${ram} is yours, the others are ROM.` },
    toSyx: (d, ctx) => dump(devOf(ctx), KIND.kit, 0, KIT_BANK, d), fromSyx: (msgs) => { for (const m of msgs) { const x = parse(m); if (x?.kind === KIND.kit) return x.data; } return null; },
    generator: false, toCommon: TR.kitToCommon, fromCommon: TR.kitFromCommon,
  };

  const part = keys ? 'Track' : 'Part';
  const performance = {
    key: 'performance', page: keys ? 'Tracks' : 'Performance', icon: '☰', label: keys ? 'Track setup' : 'Performance', size: P.PERF_SIZE, init: () => initPerformance(keys), autoLoad: false,
    request: (ctx) => ask(devOf(ctx), KIND.performance, EDIT, EDIT), match: (raw) => parse(raw)?.kind === KIND.performance, decode: (raw) => parse(raw).data,
    params: perf, cols: 4, layout: groups(perf), namesFrom: ['sound', 'kit'], kit: kitView(P.EDIT_KIT),
    sections: [...Array.from({ length: P.PARTS }, (_, t) => ({ key: `part${t + 1}`, label: `${part} ${t + 1}` })), { key: 'effects', label: 'Effects' }, { key: 'kit', label: kitName }],
    sendParam: (p, _v, d, ctx) => (p.whole ? dump(devOf(ctx), KIND.performance, EDIT, EDIT, d) : spans(p, d).filter(([o]) => o !== null).map(([o, n]) => change(devOf(ctx), KIND.performance, EDIT, EDIT, 0, 0, o, d.subarray(o, o + n)))),
    name: nameOf, setName, nameField: { length: P.NAME_LENGTH, get: nameOf, set: setName, chars, help: NAME_HELP, send: (d, ctx) => nameTo(ctx, d, 0) },
    note: keys ? `The 16 tracks and the effects that play now. Select a track on the ${N} first: in Sound mode it ignores this, and selecting a song brings the song's own setup.` : 'What plays now. Changes are heard at once and are not stored: use Store.',
    sendAll: { label: 'Send', title: 'Send all of it (heard at once, not stored)', build: (d, ctx) => dump(devOf(ctx), KIND.performance, EDIT, EDIT, d) },
    actions: [{ label: 'Init', title: `One sound on ${part.toLowerCase()} 1`, run: (api) => api.setData(initPerformance(keys)) }],
    multi: {
      page: 'MIDI channels', label: `${part}s`, count: P.PARTS, section: (i) => `part${i + 1}`, partLabel: (i) => `${part} ${i + 1}`, on: (i, d) => d[P.PART_AT + i * P.PART + 0x27] !== 0,
      columns: [{ label: 'On', params: ['Part Enable'] }, { label: 'Bank', params: ['Bank'] }, { label: 'Sound', params: ['Sound'], role: 'patch' }, { label: 'MIDI channel', params: ['Part MIDI Chan'], role: 'channel' }, { label: 'Volume', params: ['Part Volume'] }, { label: 'Pan', params: ['Part Pan'] }, { label: 'FX Bus', params: ['FX Bus'] }, { label: 'Keys', params: ['Key Range Lo', 'Key Range Hi'] }],
      note: keys ? 'The tracks and the channels they answer on.' : 'Stak: the part plays on the Stak MIDI Channel of the System page, with all others set to it.',
    },
    ...(keys ? {} : {
      slots: {
        label: 'Performances', banks: [[0, 'RAM performances']], count: PERFS, slotLabel: (_b, i) => `RAM000:${three(PERF_SLOT + i)}`, name: nameOf, namesOnOpen: false,
        async fetch(api, _b, i) { const r = await read(api, KIND.performance, PERF_SLOT + i, 0); if (!r) throw new Error('That place is empty.'); return r.data; },
        async scanBank(api, _b, onName, stop) { for (let i = 0; i < PERFS && !stop?.(); i++) { const r = await read(api, KIND.performance, PERF_SLOT + i, 0); onName(i, r ? nameOf(r.data) : ''); } },
        store: (_b, i, ctx, d) => [dump(devOf(ctx), KIND.performance, PERF_SLOT + i, 0, d)],
        storeQuestion: (_b, i, ctx) => `Store in RAM000:${three(PERF_SLOT + i)}? This replaces ${ctx?.names?.performance?.get?.(`0:${i}`) || 'what is there'}.`,
        note: `The ${N} does not send its ROM performances. Select one on the unit, then Get from device.`,
      },
    }),
    toSyx: (d, ctx) => dump(devOf(ctx), KIND.performance, EDIT, EDIT, d), fromSyx: (msgs) => { for (const m of msgs) { const x = parse(m); if (x?.kind === KIND.performance) return x.data; } return null; },
    generator: false, toCommon: TR.perfToCommon, fromCommon: TR.perfFromCommon,
  };

  const sysSize = keys ? 40 : 28;
  const sys = {
    key: 'system', page: 'System', icon: '⚙', label: 'System', size: sysSize, init: () => initSystem(M), autoLoad: false,
    request: (ctx) => ask(devOf(ctx), KIND.system), match: (raw) => { const x = parse(raw); return x?.kind === KIND.system && x.data.length === sysSize; }, decode: (raw) => parse(raw).data,
    params: system, cols: 4, layout: groups(system),
    sendParam: (p, _v, d, ctx) => { const [o, n] = p.key === 'tempo' ? [0x0c, 2] : [p.offset, 1]; return change(devOf(ctx), KIND.system, 0, 0, 0, 0, o, d.subarray(o, o + n)); },
    name: () => '', note: 'Changes are heard at once and kept.',
    toSyx: (d, ctx) => dump(devOf(ctx), KIND.system, 0, 0, d), fromSyx: (msgs) => { for (const m of msgs) { const x = parse(m); if (x?.kind === KIND.system && x.data.length === sysSize) return x.data; } return null; },
    generator: false,
  };

  const KINDS = ['system settings', 'sound', 'performance', 'drum kit'], objects = [sys, sound, performance, kit];
  const step = (kind, prog, bank, entry, seconds) => ({ label: `${entry} ${three(prog)}`, group: entry, entry, bytes: (ctx) => ask(devOf(ctx), kind, prog, bank), expect: 1, timeout: 5000, seconds, silentOk: true, accept: (raw) => { const x = parse(raw); return !!x && x.prog === prog && x.bank === bank; }, end: (raw) => refused(raw, 0x43) });
  return {
    simulate: () => simulate(M),
    coverage: `Edits every setting of the ${N}'s sounds, drum kits, ${keys ? 'the setup of its 16 tracks' : 'performances'}, effects and system. Reads all sounds and kits, stores the 128 of ${ram}${keys ? '' : ' and the 32 RAM performances'}. Not covered: ${keys ? 'songs, drum machine and Idea Pad, which the unit does not send' : 'ROM performances, which the unit does not send'}. Checked with its own OS ${M.version[0]}.${String(M.version[1]).padStart(2, '0')} in an emulator, not on hardware.`,
    unitSetup: [
      { name: 'SysEx Recv', value: 'On', where: 'System pages', required: true, need: 'everything: the unit neither takes nor sends SysEx otherwise.', more: 'It is On when the unit leaves the factory.' },
      { name: 'SysEx Device ID', value: 'the number set here', where: 'System pages', need: 'everything, when it is not 0.' },
      { name: 'Bank&ProgChgRecv', value: 'On', where: 'System pages', need: 'selecting sounds from here.' },
    ],
    sysex: { manufacturer: [0x0f], deviceIdDefault: 0 },
    minGap: 20,
    gapAfter: pauses(keys),
    deviceIds: [M.id],
    recognise: (raw) => isMr(raw),
    describe(raw) {
      if (!isMr(raw)) return null;
      const x = parse(raw), who = 'Ensoniq MR / ZR';
      if (x) return `${who} ${KINDS[x.kind]}${x.kind ? ` ${x.bank}:${three(x.prog)} "${nameOf(x.kind === 1 ? x.data.subarray(HEAD) : x.data)}"` : ''}`;
      const k = KINDS[raw[6]] ?? '';
      return `${who} ${{ 2: `${k}, damaged`, 3: `request: ${k}${raw[6] ? ` ${raw[8]}:${three(raw[7])}` : ''}`, 5: `change: ${k}`, 6: 'request: waves of a board', 9: 'request: display', 0x42: 'answer: taken', 0x43: `${k}, damaged`, 0x45: 'answer: changed', 0x46: 'waves of a board', 0x49: 'display', 0x7f: raw[6] === 0x43 ? 'answer: nothing there' : 'answer: not taken' }[raw[5]] ?? `message ${raw[5]}`}`;
    },
    objects: [sound, kit, performance, sys],
    pages: [{ key: 'display', label: 'Unit display', icon: '▭', view: displayPage({ unit: N, keys, request: (ctx) => frame(devOf(ctx), 9) }) }],
    libraryItems: (msgs) => msgs.flatMap((m, k) => {
      const x = parse(m);
      if (!x) return [];
      const o = objects[x.kind], data = x.kind === 1 ? decodeSound(x.data) : x.data;
      if (data.length !== o.size) return []; // the system of another model
      const user = x.kind !== KIND.system && (x.kind === KIND.performance ? !keys && x.bank === 0 : x.bank === USER);
      const [prog, bank] = user ? [x.prog, x.bank] : x.kind === KIND.performance ? [EDIT, EDIT] : x.kind === KIND.kit ? [0, KIT_BANK] : x.kind === KIND.system ? [0, 0] : [st.slot, USER];
      return [{ key: `m${k}`, label: x.kind ? `${o.label} ${x.kind === KIND.performance ? '' : place(x.bank, x.prog)}`.trim() : 'System settings', name: x.kind ? nameOf(data) : '', object: o.key, data, msgs: [dump(m[4], x.kind, prog, bank, x.data)] }];
    }),
    fullDump: [
      { label: 'System settings', entry: 'System settings', bytes: (ctx) => ask(devOf(ctx), KIND.system), expect: 1, timeout: 4000, seconds: 0.5, accept: (raw) => parse(raw)?.kind === KIND.system },
      { label: keys ? 'Track setup' : 'Edit performance', entry: keys ? 'Track setup' : 'Edit performance', bytes: (ctx) => ask(devOf(ctx), KIND.performance, EDIT, EDIT), expect: 1, timeout: 4000, seconds: 0.7, accept: (raw) => parse(raw)?.kind === KIND.performance },
      ...(keys ? [] : Array.from({ length: PERFS }, (_, i) => step(KIND.performance, PERF_SLOT + i, 0, 'RAM performances', 0.65))),
      ...Array.from({ length: 128 }, (_, i) => step(KIND.sound, i, USER, `Sounds and kits ${ram}`, 0.5)),
    ],
    requests: [
      { label: 'System settings', bytes: (ctx) => ask(devOf(ctx), KIND.system) },
      { label: keys ? 'Track setup' : 'Edit performance', bytes: (ctx) => ask(devOf(ctx), KIND.performance, EDIT, EDIT) },
      { label: kitName, bytes: (ctx) => ask(devOf(ctx), KIND.kit, 0, KIT_BANK) },
    ],
    midiNotes: [
      `Bank Select (controller 0 = 0, controller 32 = bank) and a program change select a sound: bank 1 is ${ram}, 4${keys ? ', 5 and 6' : ' and 5'} ROM, 8 and 9 General MIDI, 11 on single drums.`,
      ...(keys ? [`In Sound mode the ${N} listens on its base MIDI channel, with a track selected on each track's own.`] : ['A program change on the Stak MIDI Channel selects a performance when Perf ProgChgRecv is On.']),
    ],
    _model: M, _test: { st, parse, parseDisplay, encodeSound, decodeSound, writeParam, soundAt, spans, PIANO },
  };
}
