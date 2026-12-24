// The Ensoniq Fizmo (1998): 64 presets of four sounds, each of two layers of Transwaves, with an arpeggiator and an insert effect. Read from
// the unit's own software 1.10 and checked by running it in an emulator (tools/ensoniq/fizmo/): see docs/devices/ensoniq-fizmo.md.
// No unit was connected.
//
// SysEx F0 0F 11 01 <device ID> <command> ... F7. Data go 4 bytes in 5, as on the MR units (ensoniq-mr-common.js).
//   01 kind number(2)                          asks for a dump, answered by 41 kind number(2) size(5) data sum(2), or 7F: nothing there
//   02 kind number(2) size(5) data sum(2)      a dump to the unit, answered by 42, or 7F
//   05 kind number(2) part layer(2) offset(5) size(5) bytes   up to 128 bytes of what is there, answered by 45. part: 0 all, 1 settings, 2 a layer
//   kinds: 0 system, 1 sound (0-3 the preset's in the edit buffer, 256 on stored, 1024 on factory), 7 preset (0 edit, 64 on stored, 256 on
//   factory), 23 a preset with its four sounds (0, 64 on), 8 factory arpeggios (0-117)
// 07 erases memory and is never sent.
import { charRange } from '../generic/namefield.js';
import { pack, unpack, busy } from './ensoniq-mr-common.js';
import { PRESETS, SOUNDS, ARPS, REVERB } from './ensoniq-fizmo-fw.js';
import { fizmoTranslator } from './ensoniq-fizmo-translate.js';
import * as P from './ensoniq-fizmo-params.js';

export const KIND = { system: 0, sound: 1, preset: 7, arp: 8, whole: 23 };
const SIZE = { [KIND.system]: P.SYSTEM_SIZE, [KIND.sound]: P.SOUND_SIZE, [KIND.preset]: P.OWN, [KIND.arp]: 0x58, [KIND.whole]: P.PRESET_SIZE };
const TAG = { [KIND.system]: 'GBL1', [KIND.sound]: 'PRG1', [KIND.preset]: 'PST1', [KIND.arp]: 'ARP1', [KIND.whole]: 'PST1' };
const STORED = { [KIND.sound]: 256, [KIND.preset]: 64, [KIND.whole]: 64 }, FACTORY = { [KIND.sound]: 1024, [KIND.preset]: 256 }, PLACES = 64;

// ------------------------------------------------------------------ messages
const long = (v) => [v >>> 24, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
const num = (v) => [v & 127, v >> 7];
const frame = (dev, ...x) => Uint8Array.from([0xf0, 0x0f, 0x11, 1, dev & 127, ...x, 0xf7]);
const padded = (b) => [...b, 0, 0, 0].slice(0, Math.ceil(b.length / 4) * 4);
export const isFizmo = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x0f && raw[2] === 0x11 && raw[3] === 1 && raw.length > 6 && raw[raw.length - 1] === 0xf7;
export const ask = (dev, kind, n = 0) => frame(dev, 1, kind, ...num(n));
export function dump(dev, kind, n, data) {
  const s = pack(padded(data));
  let sum = 0;
  for (const x of s) sum += x;
  return frame(dev, 2, kind, ...num(n), ...pack(long(data.length)), ...s, sum & 127, (sum >> 7) & 127);
}
export const change = (dev, kind, n, part, layer, offset, bytes) => frame(dev, 5, kind, ...num(n), part, ...num(layer), ...pack(long(offset)), ...pack(long(bytes.length)), ...pack(padded(bytes)));
/** A dump: { kind, n, data }, or null when it is none, damaged or not whole. */
export function parse(raw) {
  if (!isFizmo(raw) || (raw[5] !== 0x41 && raw[5] !== 2) || !(raw[6] in SIZE) || raw.length < 40) return null;
  const kind = raw[6], body = raw.slice(14, raw.length - 3), z = unpack(raw.slice(9, 14)), size = (z[2] << 8) | z[3];
  let sum = 0;
  for (const x of body) sum += x;
  if (size !== SIZE[kind] || (sum & 127) !== raw[raw.length - 3] || ((sum >> 7) & 127) !== raw[raw.length - 2] || body.length !== Math.ceil(size / 4) * 5) return null;
  const data = unpack(body).slice(0, size);
  return String.fromCharCode(...data.subarray(4, 8)) === TAG[kind] ? { kind, n: raw[7] | (raw[8] << 7), data } : null;
}
const refused = (raw) => isFizmo(raw) && raw[5] === 0x7f;
/** The changes that bring bytes [offset, length] of the preset's or a sound's data to the edit buffer. */
export function presetChanges(dev, d, spans) {
  return spans.map(([o, n]) => {
    const bytes = d.subarray(o, o + n);
    if (o < P.OWN) return change(dev, KIND.preset, 0, 0, 0, o, bytes);
    const s = Math.floor((o - P.OWN) / P.STRIDE);
    return soundChange(dev, s, o - P.soundAt(s), bytes);
  });
}
function soundChange(dev, s, o, bytes) {
  const l = Math.floor((o - P.LAYER_AT) / P.LAYER);
  return o < P.LAYER_AT ? change(dev, KIND.sound, s, 1, 0, o - P.PROGRAM, bytes) : change(dev, KIND.sound, s, 2, l, o - P.LAYER_AT - l * P.LAYER, bytes);
}
/** Pause after a message (ms). With every change of the preset the unit loads its insert effect anew, 385 ms in the emulator, and at the
 * end puts back the effect's settings as they were at its start: a second change in that time would not be heard. Sounds and the system
 * it takes as fast as MIDI brings them. The time its flash needs is not known: what stores gets a second. */
const pause = (b) => {
  if ((b[0] & 0xf0) === 0xc0) return 100;
  if (!isFizmo(b)) return 0;
  if (b[5] === 5) return b[6] === KIND.preset ? 450 : 2;
  if (b[5] === 2) return b[6] === KIND.system || b[8] || b[7] >= 64 ? 1000 : b[6] === KIND.sound ? 20 : 450;
  return 0;
};

// ------------------------------------------------------------------ first values, our own
const setLong = (d, o, v) => d.set(long(v), o);
const tag = (d, o, t) => { for (let i = 0; i < 4; i++) d[o + i] = t.charCodeAt(i); };
const wave = (re) => (P.WAVE_LIST.find(([, n]) => re.test(n)) ?? P.WAVE_LIST[0])[0];
const SAW = wave(/SAWTOOTH/);
export function initSound(name = 'Init', w = SAW) {
  const d = new Uint8Array(P.SOUND_SIZE);
  setLong(d, 0, P.SOUND_SIZE); tag(d, 4, 'PRG1'); setLong(d, 8, 0x18); tag(d, 12, 'OFST'); setLong(d, 0x14, P.PROGRAM); setLong(d, 0x18, 0x44);
  setLong(d, 0x20, 0x24); tag(d, 0x24, 'PGP1'); P.putText(d, P.PROGRAM + P.NAME, name);
  d.set([0, 2, 2], P.PROGRAM + 0x18); d[P.PROGRAM + 0x1d] = 255; d[P.PROGRAM + 0x23] = 0x80 | 25;
  setLong(d, 0x44, 0x48); tag(d, 0x48, 'OFST');
  for (let l = 0; l < P.LAYERS; l++) {
    const o = P.LAYER_AT + l * P.LAYER;
    setLong(d, 0x4c + 4 * l, o); setLong(d, o, P.LAYER); tag(d, o + 4, 'LYR1'); tag(d, o + 0x68, 'ENV1'); tag(d, o + 0x7c, 'ENV1'); tag(d, o + 0x90, 'ENV1'); tag(d, o + 0xa4, 'LFO1');
    for (const [k, v] of Object.entries({ 9: l, 0x0a: l ? 0 : 1, 0x0c: 127, 0x0e: 0x90, 0x0f: 127, 0x11: 127, 0x32: 8, 0x35: 1, 0x37: 4, 0x38: 1, 0x39: 127, 0x3f: 60, 0x42: 127, 0x48: 60, 0x5d: 60, 0x65: 0xff, 0xaa: 60, 0xb1: 1 })) d[o + Number(k)] = v;
    for (const e of [0x6c, 0x80, 0x94]) d.set([127, 0, 127, 0, 127, 0, 127, 20, 0, 0, 0, 0, 4], o + e + 2);
    d[o + 0x94 + 10] = 40;
    P.putText(d, o + 0x20, 'Layer');
    P.setWave(d, o, w);
  }
  return d;
}
const ARP_INIT = [1, 0, 1, 1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 12, 0, 12, 21, 108, 21, 108];
export function initPreset(name = 'Init') {
  const d = new Uint8Array(P.PRESET_SIZE), fx = 0x3c;
  setLong(d, 0, P.OWN); tag(d, 4, 'PST1'); P.putText(d, P.NAME, name); d[0x19] = 2; d[0x1b] = 1;
  for (let n = 0; n < P.SOUNDS_IN; n++) { d.set([0, 127, 1, 1, 0, n], P.PART_AT + 8 * n); d.set(initSound(`Init ${n + 1}`), P.soundAt(n)); }
  for (const [k, [o]] of Object.entries(P.KNOBS)) d[o] = k === 'F' ? 0 : 64;
  tag(d, fx, 'EFX1'); [0x1e, 0x72, 0xc6, 0xea].forEach((v, i) => setLong(d, fx + 0x0e + 4 * i, v));
  d[0x5b] = 26; P.putText(d, 0x5e, 'Shell');
  // the shell as the unit has it: outputs, mixes, sends, levels
  [0, 0, 0, 0, 0, 64, 0, 44, 39, 64, 80, 100, 100, 127, 64, 0, 0, 0, 100, 100, 127, 64, 0, 0, 0, 100, 100, 127, 64, 0, 0, 0].forEach((v, i) => { d[P.FX.shell + 2 * i + 1] = v; });
  P.setInsert(d, 9);
  d[0x103] = 4; P.putText(d, 0x106, 'Chorus');
  P.setReverbVariation(d, -1); P.setReverbVariation(d, 1);
  P.putText(d, 0x14e, 'Default Arp');
  d.set(ARP_INIT, P.ARP); d[P.ARP + 0x23] = 192; d.fill(255, P.ARP + 0x28, P.ARP + 0x2e); d[P.ARP + 0x28] = 0; d[P.ARP + 0x29] = 89; // "Up": without an order pattern no arpeggio plays
  setLong(d, P.ARP + 0x30, 384); setLong(d, P.ARP + 0x34, 96); setLong(d, P.ARP + 0x38, 120);
  return d;
}
export function initSystem() {
  const d = new Uint8Array(P.SYSTEM_SIZE);
  setLong(d, 0, d.length); tag(d, 4, 'GBL1');
  d.set([1, 2, 2, 0, 0, 0, 0, 120, 0, 0, 3, 0, 0, 1, 7, 74, 71, 0x4f, 0, 0, 1, 0, 1, 0, 1, 1, 2, 0, 0, 0, 0, 127, 0, 0, 1, 1, 0, 0, 4, 1, 255, 255], 8);
  return d;
}
const nameOf = (d) => P.getText(d, P.NAME, P.NAME_LENGTH), soundName = (d) => P.getText(d, P.PROGRAM + P.NAME, P.NAME_LENGTH);
const text = (at) => (d, t) => { const o = Uint8Array.from(d); P.putText(o, at, String(t).slice(0, P.NAME_LENGTH)); return o; };
export const split = (d) => ({ preset: d.slice(0, P.OWN), sounds: [0, 1, 2, 3].map((n) => d.slice(P.soundAt(n), P.soundAt(n) + P.SOUND_SIZE)) });
export function join(preset, sounds) { const d = new Uint8Array(P.PRESET_SIZE); d.set(preset); sounds.forEach((s, n) => d.set(s, P.soundAt(n))); return d; }

// ------------------------------------------------------------------ the unit
/** What a place holds, or null when nothing was stored there. */
async function read(api, kind, n, timeout = 5000) {
  const r = await api.g.client.request(ask(api.g.ctx?.deviceId ?? 0, kind, n), { match: (_m, raw) => { const x = parse(raw); return (x && x.kind === kind && x.n === n) || refused(raw); }, timeout });
  return parse(r.raw ?? r)?.data ?? null;
}
const soundPlace = async (api, i) => (await read(api, KIND.sound, STORED[1] + i)) ?? read(api, KIND.sound, FACTORY[1] + i); // the unit too plays the factory's where nothing is stored
async function wholePreset(api, i, factory) {
  if (!factory) { const d = await read(api, KIND.whole, STORED[23] + i); if (d) return d; }
  const preset = (factory ? null : await read(api, KIND.preset, STORED[7] + i)) ?? await read(api, KIND.preset, FACTORY[7] + i), sounds = [];
  if (!preset) throw new Error('The Fizmo does not send that preset.');
  for (let n = 0; n < 4; n++) sounds.push(factory ? await read(api, KIND.sound, FACTORY[1] + 4 * i + n) : await soundPlace(api, 4 * i + n));
  if (sounds.some((s) => !s)) throw new Error('The Fizmo does not send all sounds of that preset.');
  return join(preset, sounds);
}

// ------------------------------------------------------------------ demo mode and tests: the unit's side of the messages
function simulate() {
  const demo = (i, name) => { const d = initPreset(name); for (let n = 0; n < 4; n++) { const s = initSound(SOUNDS[4 * i + n], P.WAVE_LIST[(i * 7 + n * 3) % P.WAVE_LIST.length][0]); s[P.LAYER_AT + 0x39] = 127 - ((i * 11 + n * 17) % 80); s[P.LAYER_AT + 0x53] = (i * 13) & 127; d.set(s, P.soundAt(n)); d[P.PART_AT + 8 * n + 5] = 4 * i + n; } d[0x1b] = [1, 3, 15, 7][i & 3]; P.setInsert(d, i % 41); return d; };
  const st = { system: initSystem(), edit: demo(0, PRESETS[0]), presets: new Map(), sounds: new Map() };
  const factory = Array.from({ length: PLACES }, (_, i) => demo(i, PRESETS[i]));
  const put = (i, d) => { const { preset, sounds } = split(d); preset.set([0, 1, 2, 3].map((n) => 4 * i + n).flatMap((v, n) => (n ? [] : [0, v])), P.PART_AT + 4); for (let n = 0; n < 4; n++) { preset[P.PART_AT + 8 * n + 5] = 4 * i + n; st.sounds.set(4 * i + n, sounds[n]); } st.presets.set(i, preset); };
  for (let i = 0; i < 6; i++) put(i, demo(i + 8, `Demo ${i + 1}`));
  const cut = (d, n) => d.subarray(P.soundAt(n), P.soundAt(n) + P.SOUND_SIZE);
  function held(kind, n) {
    if (kind === KIND.system) return n ? null : st.system;
    if (kind === KIND.sound) return n < 4 ? cut(st.edit, n) : n >= 256 && n < 512 ? st.sounds.get(n - 256) : n >= 1024 && n < 1280 ? cut(factory[(n - 1024) >> 2], n & 3) : null;
    if (kind === KIND.preset) return n === 0 ? st.edit.subarray(0, P.OWN) : n >= 64 && n < 128 ? st.presets.get(n - 64) : n >= 256 && n < 320 ? factory[n - 256].subarray(0, P.OWN) : null;
    if (kind === KIND.arp && n < ARPS.length) { const d = new Uint8Array(0x58), a = initPreset().subarray(P.ARP, P.ARP + P.ARP_SIZE); setLong(d, 0, 0x88); tag(d, 4, 'ARP1'); P.putText(d, 8, ARPS[n]); d.set(a, 0x18); d[0x18 + 0x10] = n & 3; return d; }
    if (kind === KIND.whole) { const i = n - 64; return n === 0 ? st.edit : i >= 0 && i < 64 && st.presets.has(i) && [0, 1, 2, 3].every((k) => st.sounds.has(4 * i + k)) ? join(st.presets.get(i), [0, 1, 2, 3].map((k) => st.sounds.get(4 * i + k))) : null; }
    return null;
  }
  const play = (i) => { const preset = st.presets.get(i) ?? factory[i].subarray(0, P.OWN); st.edit = join(preset, [0, 1, 2, 3].map((n) => st.sounds.get(4 * i + n) ?? cut(factory[i], n))); };
  const no = [frame(0, 0x7f, 1)];
  return {
    state: st,
    handle(raw) {
      const d = Uint8Array.from(raw);
      if (d[0] === 0xf0 && d[1] === 0x7e && d[3] === 6 && d[4] === 1) return [[0xf0, 0x7e, 0, 6, 2, 0x0f, 0x11, 0, 1, 0, 0, 0, 0, 0, 0xf7]];
      if ((d[0] & 0xf0) === 0xc0) { if (d[1] < PLACES) play(d[1]); return []; }
      if ((d[0] & 0xf0) === 0xb0) return [];
      if (!isFizmo(d)) return null;
      const kind = d[6], n = d[7] | (d[8] << 7);
      if (d[5] === 1) { const x = held(kind, n); if (!x) return no; const m = dump(0, kind, n, x); m[5] = 0x41; return [m]; }
      if (d[5] === 2) {
        const x = parse(d);
        if (!x) return no;
        if (kind === KIND.system) st.system = x.data; else if (kind === KIND.whole && n === 0) st.edit = x.data; else if (kind === KIND.whole && n >= 64 && n < 128) put(n - 64, x.data);
        else if (kind === KIND.sound && n < 4) st.edit.set(x.data, P.soundAt(n)); else if (kind === KIND.sound && n >= 256 && n < 512) st.sounds.set(n - 256, x.data);
        else if (kind === KIND.preset && n === 0) st.edit.set(x.data); else if (kind === KIND.preset && n >= 64 && n < 128) st.presets.set(n - 64, x.data); else return no;
        return [frame(0, 0x42)];
      }
      if (d[5] === 5) {
        const x = held(kind, n), at = unpack(d.subarray(12, 17)), z = unpack(d.subarray(17, 22)), size = z[3];
        if (!x || (kind !== KIND.system && n > 3) || size > 128) return no;
        x.set(unpack(d.subarray(22, d.length - 1)).subarray(0, size), ((at[2] << 8) | at[3]) + (d[9] === 1 ? P.PROGRAM : d[9] === 2 ? P.LAYER_AT + d[10] * P.LAYER : 0));
        return [frame(0, 0x45)];
      }
      return [];
    },
  };
}

// ------------------------------------------------------------------ the definition
const devOf = (ctx) => ctx?.deviceId ?? 0, chOf = (ctx) => (ctx?.channel ?? 0) & 15;
const spansOf = (p, d) => p.spans?.(d) ?? [[p.offset, p.size ?? 1]];
const params = P.presetParams(), soundParams = P.soundParams(0, 0), system = P.systemParams();
const TR = fizmoTranslator(params, soundParams, initSound);
const layout = (list) => [...new Set(list.map((p) => p.group))].map((group) => ({ group }));
const chars = charRange(32, 126), HELP = 'Up to 16 letters, digits and signs. The unit shows only its number.';
const place = (i) => `P ${String(i + 1).padStart(2, '0')}`, soundPlaceName = (i) => `${place(i >> 2)}, sound ${(i & 3) + 1}`;
const env = (n, l, e) => { const k = `${n ? `s${n}` : ''}l${l + 1}e${e}`; return [P.envGroup(n, l, e), { envelope: { times: ['t0', 't1', 't2', 't3', 't4'].map((x) => k + x), levels: ['l1', 'l2', 'l3', 'l4'].map((x) => k + x).concat(0), sustain: 3 } }]; };
const envs = (ns) => Object.fromEntries(ns.flatMap((n) => [0, 1].flatMap((l) => [1, 2, 3].map((e) => env(n, l, e)))));
const FOUR = [0, 1, 2, 3], BANKS = [[0, 'Yours'], [1, 'Factory']];
const nameEntry = (label, at, more, build) => ({ label, length: P.NAME_LENGTH, chars, get: (d) => P.getText(d, at, P.NAME_LENGTH), set: text(at), send: (d, ctx) => build(d, ctx, [[at, 16]]), help: HELP, ...more });
const toPreset = (d, ctx, spans) => presetChanges(devOf(ctx), d, spans);
const pickOf = (msgs, kind) => { for (const m of msgs) { const x = parse(m); if (x?.kind === kind) return x.data; } return null; };

async function chooseArp(api) {
  const f = await api.form('Choose an arpeggio', [{ key: 'n', label: 'Arpeggio', type: 'select', value: 0, options: ARPS.map((t, i) => ({ value: i, label: `${String(i + 1).padStart(3, '0')} ${t}` })) }], 'Choose', 'Brings its settings. Hold, Keyboard only and the key ranges stay.');
  if (!f) return;
  const a = await read(api, KIND.arp, Number(f.n));
  if (!a) throw new Error('The Fizmo did not send that arpeggio.');
  const d = Uint8Array.from(api.data), stay = [1, 2, 0x14, 0x15, 0x16, 0x17].map((o) => [P.ARP + o, d[P.ARP + o]]);
  d.set(a.subarray(0x18, 0x18 + P.ARP_SIZE), P.ARP);
  for (const [o, v] of stay) d[o] = v;
  if (d[P.ARP + 0x23] === 0) d[P.ARP + 0x23] = 1;
  api.setData(d);
  for (const m of toPreset(d, api.g.ctx, [[P.ARP, P.ARP_SIZE]])) await api.g.client.send(m);
}
async function copyPart(api, title, names, at, size, after) {
  const options = names.map((label, value) => ({ value, label }));
  const f = await api.form(title, [{ key: 'from', label: 'From', type: 'select', value: 0, options }, { key: 'to', label: 'To', type: 'select', value: 1, options }], 'Copy', 'This replaces all settings of the second.');
  if (!f || f.from === f.to) return;
  const d = Uint8Array.from(api.data), a = at(Number(f.from)), b = at(Number(f.to));
  d.set(api.data.slice(a, a + size), b); after?.(d, b, Number(f.to));
  api.setData(d);
}
const preset = {
  key: 'preset', page: 'Preset', icon: '◆', label: 'Preset', size: P.PRESET_SIZE, init: () => initPreset(),
  request: (ctx) => ask(devOf(ctx), KIND.whole), match: (raw) => { const x = parse(raw); return x?.kind === KIND.whole && x.n === 0; }, decode: (raw) => parse(raw).data,
  params, cols: 4, layout: layout(params),
  sections: [{ key: 'preset', label: 'Preset' }, { key: 'effects', label: 'Effects' }, { key: 'arp', label: 'Arpeggiator' },
    ...FOUR.flatMap((n) => [{ key: `sound${n + 1}`, label: `Sound ${n + 1}` }, { key: `s${n + 1}l1`, label: `${n + 1}: Layer 1` }, { key: `s${n + 1}l2`, label: `${n + 1}: Layer 2` }])],
  groupInfo: envs([1, 2, 3, 4]),
  sendParam: (p, _v, d, ctx) => (p.whole ? [dump(devOf(ctx), KIND.preset, 0, P.safe(d).subarray(0, P.OWN))] : toPreset(d, ctx, spansOf(p, d))),
  name: nameOf, setName: text(P.NAME),
  nameField: [nameEntry('Name', P.NAME, {}, toPreset),
    ...FOUR.map((n) => nameEntry(`Sound ${n + 1} name`, P.soundAt(n) + P.PROGRAM + P.NAME, { section: `sound${n + 1}`, card: 'Name', part: n }, toPreset)),
    ...FOUR.flatMap((n) => [0, 1].map((l) => nameEntry(`Layer ${l + 1} name`, P.soundAt(n) + P.LAYER_AT + l * P.LAYER + 0x20, { section: `s${n + 1}l${l + 1}`, card: 'Name' }, toPreset)))],
  note: 'What plays now. Changes are heard at once and are not stored: use Store.',
  sendAll: { label: 'Send', title: 'Send the preset and its four sounds (heard at once, not stored)', build: (d, ctx) => dump(devOf(ctx), KIND.whole, 0, P.safe(d)) },
  actions: [
    { label: 'Init', title: 'One sound, a sawtooth', run: (api) => api.setData(initPreset()) },
    { label: 'Choose arpeggio…', title: 'Settings of one of the 118 arpeggios of the unit', needs: 'reply', run: chooseArp },
    { label: 'Copy sound…', title: 'Copy one sound of the preset onto another', run: (api) => copyPart(api, 'Copy sound', FOUR.map((i) => `Sound ${i + 1} ${soundName(api.data.subarray(P.soundAt(i)))}`), P.soundAt, P.SOUND_SIZE) },
  ],
  slots: {
    label: 'Presets', banks: BANKS, count: PLACES, slotLabel: (_b, i) => place(i), name: nameOf, namesOnOpen: false, names: (b) => (b === 1 ? PRESETS : null),
    async scanBank(api, b, onName, stop) { for (let i = 0; i < PLACES && !stop?.(); i++) { if (b === 1) { onName(i, PRESETS[i]); continue; } const d = await read(api, KIND.preset, STORED[7] + i); onName(i, d ? nameOf(d) : PRESETS[i]); } },
    fetch: (api, b, i) => busy(api, 'Reading the preset', () => wholePreset(api, i, b === 1)),
    writable: (b) => b === 0,
    store: (_b, i, ctx, d) => [dump(devOf(ctx), KIND.whole, STORED[23] + i, P.safe(d))],
    storeQuestion: (_b, i, ctx) => `Store in ${place(i)}? This replaces ${ctx?.names?.preset?.get?.(`0:${i}`) || 'the preset there'} and its four sounds.`,
    recall: (b, i, ctx) => (b === 0 ? [[0xc0 | chOf(ctx), i]] : []),
    async play(api, b, i) { if (b === 0) { api.g.client.send(Uint8Array.from([0xc0 | chOf(api.g.ctx), i])); return; } api.g.client.send(dump(devOf(api.g.ctx), KIND.whole, 0, await wholePreset(api, i, true))); },
    note: 'A preset is stored with its four sounds. Where you stored nothing the unit plays the factory\'s. Play: on the unit\'s base MIDI channel.',
  },
  multi: {
    page: 'MIDI channels', label: 'Sounds', count: 4, section: (i) => `sound${i + 1}`, partLabel: (i) => `Sound ${i + 1}`, on: (i, d) => !!(d[0x1b] & (1 << i)),
    columns: [{ label: 'On', params: ['Sound'] }, { label: 'Name', role: 'name' }, { label: 'MIDI channel', params: ['MIDI channel'] }, { label: 'Keys', params: ['Keys', 'Lowest key', 'Highest key'] }, { label: 'Layers', params: ['Layers'] }],
    note: 'The base MIDI channel plays the whole preset, the next one all four sounds, the four after it sounds 1 to 4. It is set on the System page.',
  },
  toSyx: (d, ctx) => dump(devOf(ctx), KIND.whole, 0, P.safe(d)), fromSyx: (msgs) => { const w = pickOf(msgs, KIND.whole); if (w) return w; const p = pickOf(msgs, KIND.preset), s = msgs.map(parse).filter((x) => x?.kind === KIND.sound); return p && s.length === 4 ? join(p, s.map((x) => x.data)) : null; },
  toCommon: TR.presetToCommon, fromCommon: TR.presetFromCommon,
};

const st = { target: 0 };
const toSound = (d, ctx, spans) => spans.map(([o, n]) => soundChange(devOf(ctx), st.target, o, d.subarray(o, o + n)));
const sound = {
  key: 'sound', page: 'Sound', icon: '♪', label: 'Sound', size: P.SOUND_SIZE, init: () => initSound(), autoLoad: false,
  request: (ctx) => ask(devOf(ctx), KIND.sound, st.target), match: (raw) => { const x = parse(raw); return x?.kind === KIND.sound && x.n === st.target; }, decode: (raw) => parse(raw).data,
  params: soundParams, cols: 4, layout: layout(soundParams),
  sections: [{ key: 'sound', label: 'Sound' }, { key: 'layer1', label: 'Layer 1' }, { key: 'layer2', label: 'Layer 2' }],
  groupInfo: envs([0]),
  sendParam: (p, _v, d, ctx) => toSound(d, ctx, spansOf(p, d)),
  name: soundName, setName: text(P.PROGRAM + P.NAME),
  nameField: [nameEntry('Name', P.PROGRAM + P.NAME, {}, toSound), ...[0, 1].map((l) => nameEntry(`Layer ${l + 1} name`, P.LAYER_AT + l * P.LAYER + 0x20, { section: `layer${l + 1}`, card: 'Name' }, toSound))],
  note: 'One sound, played as sound 1 to 4 of the preset that plays now. That sound must be on in the preset.',
  target: { label: 'Plays as', options: () => FOUR.map((i) => [i, `Sound ${i + 1}`]), value: () => st.target, set: (v) => { st.target = Number(v) & 3; } },
  sendAll: { label: 'Send', title: 'Send the sound into the preset that plays now (not stored)', build: (d, ctx) => dump(devOf(ctx), KIND.sound, st.target, d) },
  actions: [
    { label: 'Init', title: 'One layer, a sawtooth', run: (api) => api.setData(initSound()) },
    { label: 'Copy layer…', title: 'Copy one layer onto the other', run: (api) => copyPart(api, 'Copy layer', ['Layer 1', 'Layer 2'], (l) => P.LAYER_AT + l * P.LAYER, P.LAYER, (d, b, to) => { d[b + 9] = to; }) },
  ],
  slots: {
    label: 'Sounds', banks: BANKS, count: 256, slotLabel: (_b, i) => soundPlaceName(i), name: soundName, namesOnOpen: false, names: (b) => (b === 1 ? SOUNDS : null),
    async scanBank(api, b, onName, stop) { for (let i = 0; i < 256 && !stop?.(); i++) { if (b === 1) { onName(i, SOUNDS[i]); continue; } const d = await read(api, KIND.sound, STORED[1] + i); onName(i, d ? soundName(d) : SOUNDS[i]); } },
    async fetch(api, b, i) { const d = b === 1 ? await read(api, KIND.sound, FACTORY[1] + i) : await soundPlace(api, i); if (!d) throw new Error('The Fizmo does not send that sound.'); return d; },
    writable: (b) => b === 0, store: (_b, i, ctx, d) => [dump(devOf(ctx), KIND.sound, STORED[1] + i, d)],
    storeQuestion: (_b, i, ctx) => `Store as ${soundPlaceName(i)}? This replaces ${ctx?.names?.sound?.get?.(`0:${i}`) || 'the sound there'} and is heard in preset ${place(i >> 2)}.`,
    async play(api, b, i) { api.g.client.send(dump(devOf(api.g.ctx), KIND.sound, st.target, await sound.slots.fetch(api, b, i))); },
    note: 'Each preset has its own four sounds. Play puts the sound into the preset that plays now.',
  },
  toSyx: (d, ctx) => dump(devOf(ctx), KIND.sound, st.target, d), fromSyx: (msgs) => pickOf(msgs, KIND.sound),
  toCommon: TR.toCommon, fromCommon: TR.fromCommon,
};
const sys = {
  key: 'system', page: 'System', icon: '⚙', label: 'System', size: P.SYSTEM_SIZE, init: initSystem, autoLoad: false,
  request: (ctx) => ask(devOf(ctx), KIND.system), match: (raw) => parse(raw)?.kind === KIND.system, decode: (raw) => parse(raw).data,
  params: system, cols: 4, layout: layout(system),
  sendParam: (p, _v, d, ctx) => spansOf(p, d).map(([o, n]) => change(devOf(ctx), KIND.system, 0, 0, 0, o, d.subarray(o, o + n))),
  name: () => '', note: 'Changes are heard at once. Send stores them.',
  sendAll: { label: 'Send', title: 'Send and store all of it', build: (d, ctx) => dump(devOf(ctx), KIND.system, 256, d) },
  toSyx: (d, ctx) => dump(devOf(ctx), KIND.system, 0, d), fromSyx: (msgs) => pickOf(msgs, KIND.system),
  generator: false,
};

const step = (kind, n, entry, label, seconds) => ({ label, group: entry, entry, bytes: (ctx) => ask(devOf(ctx), kind, n), expect: 1, timeout: 5000, seconds, silentOk: true, accept: (raw) => { const x = parse(raw); return !!x && x.kind === kind && x.n === n; }, end: refused });
const WHAT = { [KIND.system]: 'system settings', [KIND.sound]: 'sound', [KIND.preset]: 'preset without its sounds', [KIND.arp]: 'arpeggio', [KIND.whole]: 'preset' };
const where = (kind, n) => (kind === KIND.sound ? (n < 4 ? `playing now, sound ${n + 1}` : `${n >= 1024 ? 'factory ' : ''}${soundPlaceName(n & 255)}`) : kind === KIND.system ? '' : kind === KIND.arp ? String(n + 1) : n ? `${n >= 256 ? 'factory ' : ''}${place(n & 63)}` : 'playing now');
const DP = { name: (x) => (x.kind === KIND.sound ? soundName(x.data) : x.kind === KIND.system ? '' : nameOf(x.data)) };
export default {
  simulate,
  coverage: 'Edits every setting of the Fizmo\'s presets (four sounds of two layers, the 41 insert effects, reverb, arpeggiator) and its system. Reads all presets and sounds, the factory\'s too, stores the 64 presets and 256 sounds. The unit sends no names of its waves: they are those Ensoniq gives the same waves in the MR-Rack; two have none. Checked by running the unit\'s own software 1.10 in an emulator, not on a unit.',
  unitSetup: [
    { name: 'SysEx', value: 'On', where: 'System settings', required: true, need: 'everything: the unit neither takes nor sends SysEx otherwise.', more: 'It is On when the unit leaves the factory.' },
    { name: 'SysEx device ID', value: 'the number set here', where: 'System settings', need: 'everything, when it is not 0.' },
    { name: 'Program change', value: 'On', where: 'System settings', need: 'choosing presets from here.' },
  ],
  sysex: { manufacturer: [0x0f], deviceIdDefault: 0 },
  minGap: 2,
  gapAfter: pause,
  recognise: (raw) => isFizmo(raw),
  describe(raw) {
    if (!isFizmo(raw)) return null;
    const x = parse(raw), k = WHAT[raw[6]] ?? `kind ${raw[6]}`;
    if (x) return `Ensoniq Fizmo ${k} ${where(x.kind, x.n)} ${DP.name(x) ? `"${DP.name(x)}"` : ''}`.replace(/ +/g, ' ').trim();
    return `Ensoniq Fizmo ${{ 1: `request: ${k} ${where(raw[6], raw[7] | (raw[8] << 7))}`.trim(), 2: `${k}, damaged`, 5: `change: ${k}`, 7: 'erase memory', 0x17: 'operating system update', 0x41: `${k}, damaged`, 0x42: 'answer: taken', 0x45: 'answer: changed', 0x7f: 'answer: refused or nothing there' }[raw[5]] ?? `message ${raw[5]}`}`;
  },
  objects: [preset, sound, sys],
  libraryItems(msgs) {
    const all = msgs.map(parse), stored = new Map(all.filter((x) => x?.kind === KIND.sound).map((x) => [x.n, x.data]));
    const inWhole = new Set(all.filter((x) => x?.kind === KIND.whole).map((x) => x.n));
    return all.flatMap((x, k) => {
      if (!x || x.kind === KIND.arp) return [];
      let { kind, n, data } = x;
      if (kind === KIND.preset) { // with its sounds, when they are in the same dump
        const base = n >= 256 ? 1024 + 4 * (n - 256) : n >= 64 ? 256 + 4 * (n - 64) : 0, four = FOUR.map((i) => stored.get(base + i));
        if (four.some((s) => !s) || inWhole.has(n)) return [];
        data = join(data, four); kind = KIND.whole;
      }
      if (kind === KIND.sound && n >= 256 && n < 512 && inWhole.has(64 + ((n - 256) >> 2))) return []; // came with its preset
      const o = kind === KIND.whole ? preset : kind === KIND.sound ? sound : sys, to = n >= 1024 ? 256 + (n & 255) : kind === KIND.whole && n >= 256 ? 64 + (n & 63) : n;
      return [{ key: `m${k}`, label: kind === KIND.system ? 'System settings' : `${o.label} ${where(kind, n)}`, name: kind === KIND.system ? '' : o.name(data), object: o.key, data, msgs: [dump(msgs[k][4], kind, to, kind === KIND.whole ? P.safe(data) : data)] }];
    });
  },
  fullDump: [
    { label: 'System settings', entry: 'System settings', bytes: (ctx) => ask(devOf(ctx), KIND.system), expect: 1, timeout: 4000, seconds: 0.2, accept: (raw) => parse(raw)?.kind === KIND.system },
    ...Array.from({ length: PLACES }, (_, i) => step(KIND.whole, 64 + i, 'Presets', `Preset ${place(i)}`, 1)),
    ...Array.from({ length: PLACES }, (_, i) => step(KIND.preset, 64 + i, 'Preset settings', `Settings of ${place(i)}`, 0.2)),
    ...Array.from({ length: 256 }, (_, i) => step(KIND.sound, 256 + i, 'Sounds', soundPlaceName(i), 0.22)),
  ],
  requests: [
    { label: 'Preset playing now', bytes: (ctx) => ask(devOf(ctx), KIND.whole) },
    { label: 'System settings', bytes: (ctx) => ask(devOf(ctx), KIND.system) },
  ],
  midiNotes: [
    'A program change (1 to 64) on the base MIDI channel chooses a preset.',
    'The base channel plays the preset, the next one all four sounds, the four after it sounds 1 to 4.',
    'The F, I, Z, O and M knobs are controllers 12, 71, 74, 78 and 79.',
  ],
  _test: { st, P, parse, dump, change, join, split, spansOf, REVERB },
};
