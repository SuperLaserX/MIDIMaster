// The Ensoniq ASR-X (1997): a sampling groovebox whose sounds, drum kits, track setup and effects are the MR units' and whose messages
// are the Fizmo's. Read from the unit's own software 2.67 and checked by running it in an emulator (tools/ensoniq/asrx/): see
// docs/devices/ensoniq-asrx.md. No unit was connected.
//
// SysEx F0 0F 10 01 <device ID> <command> ... F7. Data go 4 bytes in 5, as on the MR units (ensoniq-mr-common.js).
//   01 kind number(2)                          asks for a dump, answered by 41 kind number(2) size(5) data sum(2), or 7F 41: nothing there
//   02 kind number(2) size(5) data sum(2)      a dump to the unit, answered by 42, or 7F 01 when it does not take it
//   05 kind number(2) part layer(2) offset(5) size(5) bytes   bytes of what is there, answered by 45. part: 0 all, 1 settings, 2 a layer
//   kinds: 0 system, 1 sound, 2 track setup (16383 the one in use), 3 drum kit. number: 128 x bank + program
// A sound and a kit share the places of memory: a request for one is answered with whatever is there.
// 07 erases sounds and kind 7F writes anywhere in memory: neither is ever sent.
import { charRange } from '../generic/namefield.js';
import { pack, unpack, encodeSound, decodeSound, recallFrames, initSound as mrSound, initPerformance as mrPerformance } from './ensoniq-mr-common.js';
import { asrxTranslator } from './ensoniq-asrx-translate.js';
import * as P from './ensoniq-asrx-params.js';

export const KIND = { system: 0, sound: 1, tracks: 2, kit: 3 };
const TAGS = { GBL1: 0, PRG1: 1, PRF1: 2, DRM1: 3 }, NOW = 0x3fff, SEND_BANK = 0;
const HEAD = 0x20, FIRST = 0x8c; // in the dump of a sound: its settings, its first layer

// ------------------------------------------------------------------ messages
const long = (v) => [v >>> 24, (v >>> 16) & 255, (v >>> 8) & 255, v & 255], u32 = (d, o = 0) => ((d[o] << 24) | (d[o + 1] << 16) | (d[o + 2] << 8) | d[o + 3]) >>> 0;
const num = (v) => [v & 127, v >> 7];
const frame = (dev, ...x) => Uint8Array.from([0xf0, 0x0f, 0x10, 1, dev & 127, ...x, 0xf7]);
const padded = (b) => [...b, 0, 0, 0].slice(0, Math.ceil(b.length / 4) * 4);
export const isAsrx = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x0f && raw[2] === 0x10 && raw[3] === 1 && raw.length > 6 && raw[raw.length - 1] === 0xf7;
export const ask = (dev, kind, n = 0) => frame(dev, 1, kind, ...num(n));
export function dump(dev, kind, n, data) {
  const s = pack(padded(data));
  let sum = 0;
  for (const x of s) sum += x;
  return frame(dev, 2, kind, ...num(n), ...pack(long(data.length)), ...s, sum & 127, (sum >> 7) & 127);
}
export const change = (dev, kind, n, part, layer, offset, bytes) => frame(dev, 5, kind, ...num(n), part, ...num(layer), ...pack(long(offset)), ...pack(long(bytes.length)), ...pack(padded(bytes)));
function soundFits(d) {
  let n = 0;
  while (n < P.LAYERS && u32(d, 0x4c + 4 * n) === FIRST + n * P.LAYER) n++;
  const fx = u32(d, 0x10), end = FIRST + n * P.LAYER;
  return n > 0 && u32(d, 0x14) === HEAD && d.length >= end && (fx === 0 || (fx === end && d.length >= end + 0x2a && u32(d, fx) <= P.INSERT_SIZE && d.length >= end + u32(d, fx)));
}
/** A dump: { kind (by what it holds), n, data }, or null when it is none, damaged or not whole. */
export function parse(raw) {
  if (!isAsrx(raw) || (raw[5] !== 0x41 && raw[5] !== 2) || raw.length < 40) return null;
  const body = raw.slice(14, raw.length - 3), size = u32(unpack(raw.slice(9, 14)));
  let sum = 0;
  for (const x of body) sum += x;
  if ((sum & 127) !== raw[raw.length - 3] || ((sum >> 7) & 127) !== raw[raw.length - 2] || body.length !== Math.ceil(size / 4) * 5) return null;
  const data = unpack(body).slice(0, size), kind = TAGS[String.fromCharCode(...data.subarray(4, 8))];
  if (kind === undefined || (kind === 0 && !P.SYSTEM_SIZES.includes(size)) || (kind === 1 && !soundFits(data)) || (kind === 2 && size !== P.PERF_SIZE) || (kind === 3 && size !== P.KIT_SIZE)) return null;
  return { kind, n: raw[7] | (raw[8] << 7), data };
}
const refused = (raw) => isAsrx(raw) && raw[5] === 0x7f;
/** Pause after a message (ms). Measured in the emulator with rows of the same message: a change of the track setup, whatever it is, makes
 * the unit load the insert effect again from a copy, which it writes back 190 to 640 ms later. A change that comes in the very moment it writes
 * back is answered and lost, about one in 1000 at any pause: so each goes twice. 30 ms between the two choke the unit while it shows the page
 * of its insert effect, the full pause does not. A change of a sound or kit takes 75 ms. Past some twenty waiting ones the rest is lost.
 * Whole dumps and the system it takes as fast as MIDI brings them. */
const pause = (b) => {
  if ((b[0] & 0xf0) === 0xc0) return 60;
  if (!isAsrx(b)) return 0;
  if (b[5] === 5) return b[6] === KIND.tracks ? 360 : b[6] === KIND.system ? 5 : 90;
  return b[5] === 2 ? 60 : 0;
};
// the system block of software 1.12 is shorter: the editor keeps the size of 2.67, the block's own first number says how much is there
const decodeSystem = (x) => { const d = new Uint8Array(P.SYSTEM_SIZES[0]); d.set(x); return d; };
const encodeSystem = (d) => d.slice(0, P.SYSTEM_SIZES.includes(u32(d)) ? u32(d) : d.length);
const decode = (x) => (x.kind === KIND.sound ? decodeSound(x.data) : x.kind === KIND.system ? decodeSystem(x.data) : x.data);
const encode = (kind, d) => (kind === KIND.sound ? encodeSound(d) : kind === KIND.system ? encodeSystem(d) : d);

// ------------------------------------------------------------------ first values, our own
const setLong = (d, o, v) => d.set(long(v), o), tag = (d, o, t) => { for (let i = 0; i < 4; i++) d[o + i] = t.charCodeAt(i); };
const SAW = P.CLASSES.rack.flatMap(([, w]) => w).find(([, n]) => n === 'SAWTOOTH')[0];
export const nameOf = (d) => P.getText(d, P.NAME);
const setName = (d, t) => { const o = Uint8Array.from(d); P.putText(o, P.NAME, String(t).slice(0, P.NAME_LENGTH).padEnd(P.NAME_LENGTH)); return o; };
export function initSound(name = 'Init', wave = SAW) {
  const d = mrSound(name, wave), o = P.layerAt(0);
  d[o + 0x3f] = d[o + 0x48] = d[o + 0x5d] = 60;
  return d;
}
const DRUMS = 'Thump Kick|Muff Kick|SideStick 1|Real Snare|Rap Clap|Live Snare|Studio Tom|Studio Hat|Rock Tom|Pedal Hat|Studio Tom|StudioOpHt1|Rock Tom|Studio Tom|CrashCymbal|Rock Tom|RideCymbal|China Crash|Ride Bell|Tamb. Down|CrashCymbal|AfroCowbell|CrashCymbal|Vibraslap|RideCymbal|Bongo|Bongo|Conga Mute|Conga Hi|Conga Lo|Timbale Hi|Timbale Lo|Agogo|Agogo|Cabasa|Maracas|Whistle 1|Whistle 2|Guiro Short|Guiro Long|Clave|Woodblock|Woodblock|Cuica|Cuica|Triangle Cl|Triangle Op|Shaker'.split('|');
export function initKit(name = 'Init Kit') {
  const d = new Uint8Array(P.KIT_SIZE), all = P.romNames(null, 8);
  setLong(d, 0, P.KIT_SIZE); tag(d, 4, 'DRM1'); d.set([26, P.FIRST_KEY, P.KEYS, P.KEY_SIZE], 0x18);
  for (let k = 0; k < P.KEYS; k++) d.set([8, Math.max(0, all.indexOf(DRUMS[k] ?? `Scratch ${1 + ((k - DRUMS.length) % 6)}`)), 0, 0, 0, 5], P.KEY_AT + P.KEY_SIZE * k);
  P.putText(d, P.NAME, name.padEnd(P.NAME_LENGTH));
  return d;
}
export function initTracks(name = 'Init') {
  const d = mrPerformance(false, name);
  for (let t = 0; t < P.PARTS; t++) { const o = P.PART_AT + t * P.PART; d.set(t === 9 ? [10, 64] : [9, 0], o + 1); d[o + 7] = 0x3f; d[o + 36] = 255; d[o + 39] = 1; }
  P.setReverb(d, 1);
  d.set(initKit('PerfEditKit'), P.EDIT_KIT);
  return d;
}
export function initSystem(size = P.SYSTEM_SIZES[0]) {
  const d = new Uint8Array(P.SYSTEM_SIZES[0]);
  setLong(d, 0, size); tag(d, 4, 'GBL1');
  for (const [o, v] of Object.entries({ 8: 2, 9: 2, 0x0d: 120, 0x11: 1, 0x13: 12, 0x14: 70, 0x15: 71, 0x16: 111, 0x17: 0x6f, 0x1a: 1, 0x1b: 2, 0x1c: 1, 0x1e: 1, 0x1f: 1, 0x25: 127, 0x2f: 100, 0x33: 1, 0x34: 1 })) d[o] = v;
  if (size > 64) d[0x40] = 6;
  return d;
}

// ------------------------------------------------------------------ the unit
const devOf = (ctx) => ctx?.deviceId ?? 0, chOf = (ctx) => (ctx?.channel ?? 0) & 15, three = (v) => String(v).padStart(3, '0');
const place = (b, i) => `${P.bankLabel(b)}:${three(i)}`, at = (b, i) => b * 128 + i;
/** What a place holds, or null when it is empty. */
async function read(api, kind, n, timeout = 6000) {
  const r = await api.g.client.request(ask(devOf(api.g.ctx), kind, n), { match: (_m, raw) => parse(raw)?.n === n || refused(raw), timeout });
  return parse(r.raw ?? r);
}
/** A dump to the unit; throws when it does not take it. */
async function write(api, kind, n, data) {
  const r = await api.g.client.request(dump(devOf(api.g.ctx), kind, n, data), { match: (_m, raw) => (isAsrx(raw) && raw[5] === 0x42) || refused(raw), timeout: 8000 });
  if ((r.raw ?? r)[5] === 0x7f) throw new Error('The ASR-X did not take it. Its sound memory may be full: a sound needs room for each of its layers.');
}

// ------------------------------------------------------------------ demo mode and tests: the unit's side of the messages
function simulate() {
  const st = { system: initSystem(), tracks: initTracks('Demo'), sounds: new Map(), channels: new Map() }, own = P.CLASSES.rack.slice(0, P.BUILT_IN);
  const demo = (n, name) => { const [, w] = own[n % own.length], d = initSound(name, w[(n * 7) % w.length][0]); if (n % 3) P.setLayers(d, 1 + (n % 4)); for (let i = 1; i < d[P.COUNT]; i++) d[P.layerAt(i) + 0x18] = 9 * i; if (n % 4 === 1) P.setSoundInsert(d, n % 40); d[P.layerAt(0) + 0x37] = n % 7; d[P.layerAt(0) + 0x3a] = (n * 5) % 50; return d; };
  for (let n = 0; n < 16; n++) st.sounds.set(n, encodeSound(demo(n, `Demo ${three(n)}`)));
  st.sounds.set(16, initKit('Demo Kit')); st.sounds.set(at(P.SCRATCH, 0), encodeSound(initSound('ScratchPad')));
  const held = (kind, n) => {
    if (kind === KIND.system) return n ? null : encodeSystem(st.system);
    if (kind === KIND.tracks) return n === NOW ? st.tracks : null;
    if (kind !== KIND.sound && kind !== KIND.kit) return null;
    const name = P.romNames(null, n >> 7)?.[n & 127];
    if (name && !st.sounds.has(n)) st.sounds.set(n, P.isKitName(name) ? initKit(name.slice(1)) : encodeSound(demo(n & 127, name)));
    return st.sounds.get(n) ?? null;
  };
  const mine = (n) => P.RAM.includes(n >> 7) || n === at(P.SCRATCH, 0);
  return {
    state: st,
    handle(raw) {
      const d = Uint8Array.from(raw);
      if (d[0] === 0xf0 && d[1] === 0x7e && d[3] === 6 && d[4] === 1) return [[0xf0, 0x7e, 0, 6, 2, 0x0f, 0x10, 0, 1, 0, 0, 0, 0, 0, 0xf7]];
      if ((d[0] & 0xf0) === 0xb0 || (d[0] & 0xf0) === 0xc0) {
        const c = d[0] & 15, t = P.PART_AT + P.PART * c;
        if (d[1] === 0x20 && (d[0] & 0xf0) === 0xb0) st.channels.set(c, d[2]);
        if ((d[0] & 0xf0) === 0xc0) { st.tracks[t + 1] = st.channels.get(c) ?? st.tracks[t + 1]; st.tracks[t + 2] = d[1]; }
        return [];
      }
      if (!isAsrx(d)) return null;
      const kind = d[6], n = d[7] | (d[8] << 7);
      if (d[5] === 1) { const x = held(kind, n); if (!x) return [frame(0, 0x7f, 0x41)]; const m = dump(0, kind, n, x); m[5] = 0x41; return [m]; }
      if (d[5] === 2) {
        const x = parse(d);
        if (!x) return [frame(0, 0x7f, 1)];
        if (x.kind === KIND.system) st.system = decodeSystem(x.data); else if (x.kind === KIND.tracks && n === NOW) st.tracks = x.data; else if ((x.kind === KIND.sound || x.kind === KIND.kit) && mine(n)) st.sounds.set(n, x.data); else return [frame(0, 0x7f, 1)];
        return [frame(0, 0x42)];
      }
      if (d[5] === 5) {
        const x = kind === KIND.system ? st.system : held(kind, n), o = u32(unpack(d.subarray(12, 17))), size = u32(unpack(d.subarray(17, 22)));
        if (!x || (kind !== KIND.system && kind !== KIND.tracks && !mine(n))) return [frame(0, 0x7f, 1)];
        x.set(unpack(d.subarray(22, d.length - 1)).subarray(0, size), o + (kind === KIND.sound ? (d[9] === 2 ? FIRST + d[10] * P.LAYER : d[9] === 1 ? HEAD : 0) : 0));
        return [frame(0, 0x45)];
      }
      return [];
    },
  };
}

// ------------------------------------------------------------------ the definition
const key = (p) => (p.whole ? 'whole' : p.key);
const params = P.soundParams().map((p) => ({ ...p, sendKey: key(p) })), kitList = P.kitParams(), tracks = P.perfParams().map((p) => ({ ...p, sendKey: key(p) })), system = P.systemParams();
const TR = asrxTranslator(params, kitList, tracks);
const groups = (list) => [...new Set(list.map((p) => p.group))].map((group) => ({ group }));
const spans = (p, d) => p.spans?.(d) ?? (p.spot ? [[p.spot(d), 2]] : [[p.offset, p.size ?? 1]]), real = (p, d) => spans(p, d).filter(([o]) => o !== null);
const chars = charRange(32, 95), NAME_HELP = 'Up to 11 letters, digits and signs, as the display shows';
const pickOf = (msgs, kind) => { for (const m of msgs) { const x = parse(m); if (x?.kind === kind) return decode(x); } return null; };

// Sounds and kits have no edit buffer. "Hear edits" writes every change into the RAM000 program chosen and puts that back afterwards.
const st = { slot: { sound: 127, kit: 126 }, hear: null };
const heldName = (ctx, n) => ctx?.names?.sound?.get?.(`${n >> 7}:${n & 127}`) || ctx?.names?.kit?.get?.(`${n >> 7}:${n & 127}`) || '';
const soundName = (x) => nameOf(x.kind === KIND.sound ? x.data.subarray(HEAD) : x.data);
const live = (obj, p, d, ctx) => {
  if (st.hear?.key !== obj) return null;
  const n = st.hear.slot, dev = devOf(ctx);
  if (obj === 'kit') return real(p, d).map(([o, k]) => change(dev, KIND.kit, n, 0, 0, o, d.subarray(o, o + k)));
  if (p.whole) return [dump(dev, KIND.sound, n, encodeSound(d))];
  return real(p, d).map(([o, k]) => (p.layer === undefined ? change(dev, KIND.sound, n, 1, 0, o, d.subarray(o, o + k)) : change(dev, KIND.sound, n, 2, p.layer, o - P.layerAt(p.layer), d.subarray(o, o + k))));
};
const play = (kind, d, n, ctx) => [dump(devOf(ctx), kind, n, encode(kind, d)), ...recallFrames(chOf(ctx), n >> 7, n & 127)];
async function hearOff(api) {
  const { slot, was } = st.hear;
  if (was) await write(api, was.kind, slot, was.data);
  st.hear = null; api.g.leaveGuards?.delete('asrx-hear');
  api.toast(was ? `${place(slot >> 7, slot & 127)} is as it was.` : `What you heard stays in ${place(slot >> 7, slot & 127)}.`, 'good', 3000);
  api.refresh?.();
}
const hearOn = (obj, kind) => async (api) => {
  if (st.hear) await hearOff(api);
  const slot = st.slot[obj], where = place(SEND_BANK, slot), was = await read(api, KIND.sound, slot); // nothing is written to a unit that cannot be read
  if (!(await api.confirm('Hear edits', `The ASR-X has no edit buffer for ${obj}s. Every change here goes into ${where}${was ? ` "${soundName(was)}"` : ' (empty now)'} and plays from the next note on the track of MIDI channel ${chOf(api.g.ctx) + 1}. ${was ? 'What it holds now comes back when you stop. Stop before you close the browser.' : 'What you hear last stays there.'}`, 'Hear edits'))) return;
  await write(api, kind, slot, encode(kind, api.data));
  st.hear = { key: obj, slot, was };
  for (const m of recallFrames(chOf(api.g.ctx), SEND_BANK, slot)) api.g.client.send(Uint8Array.from(m));
  api.g.leaveGuards?.set('asrx-hear', { asks: () => !!st.hear, ask: async () => { await hearOff(api); return true; } });
  api.refresh?.();
};
const replaces = (ctx, n) => heldName(ctx, n) || 'what is there';

const soundsIn = (b) => { const n = P.romNames(null, b); return !n || n.some((x) => x && !P.isKitName(x)); }, kitsIn = (b) => { const n = P.romNames(null, b); return !n || n.some(P.isKitName); };
const BANKS = [...P.RAM, 8, 9, 10, ...Array.from({ length: 12 }, (_, i) => i + 23)];
const slots = (obj, kind, label) => ({
  label, count: 128, name: nameOf, slotLabel: place, namesOnOpen: false,
  banks: BANKS.filter(kind === KIND.kit ? kitsIn : soundsIn).map((b) => [b, `${P.bankLabel(b)}${P.RAM.includes(b) ? ' (yours)' : b >= 23 ? ' (expansion board)' : ''}`]),
  names: (b) => { const rom = P.romNames(null, b); return rom ? Array.from({ length: 128 }, (_, i) => { const n = rom[i] ?? ''; return n && P.isKitName(n) === (kind === KIND.kit) ? n.replace(/^\*/, '').trim() : ''; }) : null; },
  async scanBank(api, b, onName, stop) {
    const other = kind === KIND.kit ? 'sound' : 'kit';
    for (let i = 0; i < 128 && !stop?.(); i++) {
      const r = await read(api, kind, at(b, i)), text = r ? soundName(r) : '';
      onName(i, r?.kind === kind ? text : '');
      api.g.setSlotName?.(other, b, i, r && r.kind !== kind ? text : '');
    }
  },
  async fetch(api, b, i) {
    const r = await read(api, kind, at(b, i));
    if (!r) throw new Error(`${place(b, i)} is empty.`);
    if (r.kind !== kind) throw new Error(`${place(b, i)} holds a ${r.kind === KIND.kit ? 'drum kit: open it on the Drum kit page' : 'sound: open it on the Sound page'}.`);
    return decode(r);
  },
  writable: (b) => P.RAM.includes(b),
  store: (b, i, ctx, d) => [dump(devOf(ctx), kind, at(b, i), encode(kind, d))],
  storeQuestion: (b, i, ctx) => `Store in ${place(b, i)}? This replaces ${replaces(ctx, at(b, i))}.`,
  recall: (b, i, ctx) => recallFrames(chOf(ctx), b, i),
  note: 'RAM000 and RAM001 are yours, the others are ROM. RAM is empty after power on and holds about 110 sounds of one layer, fewer of more: keep your work in a library or on disk. Play: on the track of this MIDI channel.',
});
const target = (obj) => ({ label: 'Send to', options: (ctx) => Array.from({ length: 128 }, (_, i) => [i, `${place(SEND_BANK, i)} ${heldName(ctx, i)}`.trim()]), value: () => st.slot[obj], set: (v) => { st.slot[obj] = Number(v) & 127; } });
/** What the sound and the kit page have in common: both are sent to a program of RAM000 and played from there. */
const played = (obj, kind) => ({
  autoLoad: false, warning: () => (st.hear?.key === obj ? null : 'Changes are not heard yet: press Hear edits, or Send when done.'),
  sendParam: (p, _v, d, ctx) => live(obj, p, d, ctx),
  name: nameOf, setName,
  note: 'The ASR-X has no edit buffer for sounds and kits: Hear edits plays every change through the program chosen under "Send to" and puts that back afterwards.',
  target: target(obj),
  sendAll: {
    label: 'Send', title: 'Put it into the program chosen and play it. This replaces that program of RAM000.',
    question: (_d, ctx) => (st.hear?.key === obj && st.hear.slot === st.slot[obj] ? null : `Put it into ${place(SEND_BANK, st.slot[obj])}? This replaces ${replaces(ctx, st.slot[obj])}.`),
    build: (d, ctx) => play(kind, d, st.slot[obj], ctx),
  },
  toSyx: (d, ctx) => dump(devOf(ctx), kind, st.slot[obj], encode(kind, d)), fromSyx: (msgs) => pickOf(msgs, kind),
});
const hearActions = (obj, kind) => [
  { label: 'Hear edits', title: 'Play every change, through the program chosen', needs: 'reply', available: () => st.hear?.key !== obj, run: hearOn(obj, kind) },
  { label: 'Stop hearing edits', title: 'Put that program back as it was', needs: 'reply', available: () => st.hear?.key === obj, run: hearOff },
];
const nameTo = (obj, kind) => (d, ctx) => (st.hear?.key === obj ? [change(devOf(ctx), kind, st.hear.slot, kind === KIND.sound ? 1 : 0, 0, P.NAME, d.subarray(P.NAME, P.NAME + 12))] : null);

const EVERY = Array.from({ length: P.LAYERS }, (_, n) => n);
const env = (n, e) => ({ envelope: { times: ['t0', 't1', 't2', 't3', 't4'].map((k) => `l${n}e${e}${k}`), levels: ['l1', 'l2', 'l3', 'l4'].map((k) => `l${n}e${e}${k}`).concat(0), sustain: 3 } });
const sound = {
  key: 'sound', page: 'Sound', icon: '◆', label: 'Sound', size: P.SOUND_SIZE, init: () => initSound(), ...played('sound', KIND.sound),
  params, cols: 4, layout: groups(params),
  sections: [{ key: 'sound', label: 'Sound' }, { key: 'effect', label: 'Insert effect' }, ...EVERY.map((n) => ({ key: `layer${n + 1}`, label: `Layer ${n + 1}` }))],
  groupInfo: Object.fromEntries(EVERY.flatMap((n) => [1, 2, 3].map((e) => [P.envGroup(n, e), env(n + 1, e)]))),
  nameField: [{ length: P.NAME_LENGTH, get: nameOf, set: setName, chars, help: NAME_HELP, send: nameTo('sound', KIND.sound) },
    ...EVERY.map((n) => ({ label: `Layer ${n + 1} name`, section: 'sound', card: 'Layer names', length: 16, chars, get: (d) => P.getText(d, P.layerAt(n) + 0x20, 16), set: (d, t) => { const o = Uint8Array.from(d); P.putText(o, P.layerAt(n) + 0x20, t); return o; }, help: 'Up to 16 letters, digits and signs. Sent only with a layer the sound has.' }))],
  actions: [
    { label: 'Init', title: 'One layer, a sawtooth', run: (api) => api.setData(initSound()) },
    ...hearActions('sound', KIND.sound),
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
  slots: slots('sound', KIND.sound, 'Sounds'),
  generator: { playInto: { slot: () => st.slot.sound, bank: SEND_BANK, label: () => place(SEND_BANK, st.slot.sound), read: async (api) => { const r = await read(api, KIND.sound, st.slot.sound); return r?.kind === KIND.sound ? decode(r) : initSound(); }, write: (d, slot, ctx) => play(KIND.sound, d, slot ?? st.slot.sound, ctx) } },
  toCommon: TR.toCommon, fromCommon: TR.fromCommon,
};
const kit = {
  key: 'kit', page: 'Drum kit', icon: '▦', label: 'Drum kit', size: P.KIT_SIZE, init: () => initKit(), ...played('kit', KIND.kit),
  params: kitList, cols: 4, layout: groups(kitList), namesFrom: ['sound'],
  kit: {
    label: 'Drum kit',
    maps: (d) => [{ key: 'kit', label: nameOf(d) || 'Drum kit', kit: { label: nameOf(d), notes: Array.from({ length: P.KEYS }, (_, i) => ({ note: P.FIRST_KEY + i, label: P.keyName(P.FIRST_KEY + i) })) } }],
    columns: [{ key: 'bank', label: 'Bank' }, { key: 'program', label: 'Sound' }, { key: 'vol', label: 'Volume' }, { key: 'pan', label: 'Pan' }, { key: 'bus', label: 'FX Bus' }, { key: 'tune', label: 'Tuning' }],
    param: (_m, col, note) => kitList.find((p) => p.key === `k${col}${note}`),
    channel: (_m, g) => chOf(g.ctx),
  },
  nameField: { length: P.NAME_LENGTH, get: nameOf, set: setName, chars, help: NAME_HELP, send: nameTo('kit', KIND.kit) },
  actions: [{ label: 'Init', title: 'A ROM drum sound on each pad', run: (api) => api.setData(initKit()) }, ...hearActions('kit', KIND.kit)],
  slots: slots('kit', KIND.kit, 'Drum kits'),
  generator: false, toCommon: TR.kitToCommon, fromCommon: TR.kitFromCommon,
};
const setup = {
  key: 'tracks', page: 'Tracks', icon: '☰', label: 'Track setup', size: P.PERF_SIZE, init: () => initTracks(),
  request: (ctx) => ask(devOf(ctx), KIND.tracks, NOW), match: (raw) => parse(raw)?.kind === KIND.tracks, decode: (raw) => parse(raw).data,
  params: tracks, cols: 4, layout: groups(tracks), namesFrom: ['sound', 'kit'],
  sections: [...Array.from({ length: P.PARTS }, (_, t) => ({ key: `part${t + 1}`, label: `Track ${t + 1}` })), { key: 'effects', label: 'Effects' }],
  sendParam: (p, _v, d, ctx) => (p.whole ? dump(devOf(ctx), KIND.tracks, NOW, d) : real(p, d).flatMap(([o, n]) => { const m = change(devOf(ctx), KIND.tracks, NOW, 0, 0, o, d.subarray(o, o + n)); return [m, m]; })),
  name: nameOf, setName, nameField: { length: P.NAME_LENGTH, get: nameOf, set: setName, chars, help: 'Up to 11 letters, digits and signs. The unit does not show it.', send: (d, ctx) => change(devOf(ctx), KIND.tracks, NOW, 0, 0, P.NAME, d.subarray(P.NAME, P.NAME + 12)) },
  note: 'The 16 tracks and the effects of the sequence that plays now. Changes are heard at once; the unit keeps them with the sequence.',
  sendAll: { label: 'Send', title: 'Send all of it (heard at once)', build: (d, ctx) => dump(devOf(ctx), KIND.tracks, NOW, d) },
  actions: [{ label: 'Init', title: 'A piano on every track, a drum kit on track 10', run: (api) => api.setData(initTracks()) }],
  multi: {
    page: 'MIDI channels', label: 'Tracks', count: P.PARTS, section: (i) => `part${i + 1}`, partLabel: (i) => `Track ${i + 1}`, on: (i, d) => d[P.PART_AT + i * P.PART + 0x27] !== 0,
    columns: [{ label: 'On', params: ['Enable'] }, { label: 'Bank', params: ['Bank'] }, { label: 'Sound', params: ['Sound'], role: 'patch' }, { label: 'MIDI channel', params: ['MIDI Channel'], role: 'channel' }, { label: 'Volume', params: ['Track Volume'] }, { label: 'Pan', params: ['Track Pan'] }, { label: 'FX Bus', params: ['FX Bus'] }, { label: 'Keys', params: ['Key Range Lo', 'Key Range Hi'] }],
    note: 'The tracks and the channels they answer on.',
  },
  toSyx: (d, ctx) => dump(devOf(ctx), KIND.tracks, NOW, d), fromSyx: (msgs) => pickOf(msgs, KIND.tracks),
  generator: false, toCommon: TR.perfToCommon, fromCommon: TR.perfFromCommon,
};
const sys = {
  key: 'system', page: 'System', icon: '⚙', label: 'System', size: P.SYSTEM_SIZES[0], init: () => initSystem(), autoLoad: false,
  request: (ctx) => ask(devOf(ctx), KIND.system), match: (raw) => parse(raw)?.kind === KIND.system, decode: (raw) => decode(parse(raw)),
  params: system, cols: 4, layout: groups(system),
  sendParam: (p, _v, d, ctx) => spans(p, d).map(([o, n]) => change(devOf(ctx), KIND.system, 0, 0, 0, o, d.subarray(o, o + n))),
  name: () => '', note: 'Changes are heard at once.',
  toSyx: (d, ctx) => dump(devOf(ctx), KIND.system, 0, encodeSystem(d)), fromSyx: (msgs) => pickOf(msgs, KIND.system),
  generator: false,
};

const OBJECTS = [sys, sound, setup, kit], WHAT = ['system settings', 'sound', 'track setup', 'drum kit'];
const whereIs = (kind, n) => (kind === KIND.sound || kind === KIND.kit ? place(n >> 7, n & 127) : '');
const single = (kind, n, entry, seconds) => ({ label: entry, entry, bytes: (ctx) => ask(devOf(ctx), kind, n), expect: 1, timeout: 6000, seconds, accept: (raw) => parse(raw)?.kind === kind });
const step = (b, i) => ({ label: place(b, i), group: `Sounds and kits ${P.bankLabel(b)}`, entry: `Sounds and kits ${P.bankLabel(b)}`, bytes: (ctx) => ask(devOf(ctx), KIND.sound, at(b, i)), expect: 1, timeout: 6000, seconds: 0.4, silentOk: true, accept: (raw) => parse(raw)?.n === at(b, i), end: refused });
export default {
  simulate,
  coverage: 'Edits every setting of the ASR-X\'s sounds (16 layers, insert effect), drum kits, the 16 tracks with the 40 insert effects and the global reverb, and its system. Reads all sounds and kits, stores the 256 of RAM000 and RAM001. Not covered: samples (load them on the unit) and sequences, which it does not send. The unit has no names for its waves: they are those of its own drum sounds, or Ensoniq\'s for the same kind of wave in the MR units. Checked by running the unit\'s own software 2.67 in an emulator, not on a unit.',
  unitSetup: [
    { name: 'SysEx Device ID', value: 'the number set here', where: 'System/MIDI, MIDI settings', need: 'everything, when it is not 0.' },
    { name: 'Bank&ProgChgRecv', value: 'On', where: 'System/MIDI, MIDI settings', need: 'choosing sounds from here.' },
  ],
  sysex: { manufacturer: [0x0f], deviceIdDefault: 0 },
  minGap: 2,
  gapAfter: pause,
  recognise: (raw) => isAsrx(raw),
  describe(raw) {
    if (!isAsrx(raw)) return null;
    const x = parse(raw), k = WHAT[raw[6]] ?? `kind ${raw[6]}`, n = raw[7] | (raw[8] << 7), who = 'Ensoniq ASR-X';
    if (x) return `${who} ${WHAT[x.kind]} ${whereIs(x.kind, x.n)} ${x.kind ? `"${soundName(x)}"` : ''}`.replace(/ +/g, ' ').trim();
    return `${who} ${{ 1: `request: ${k} ${whereIs(raw[6], n)}`.trim(), 2: `${k}, damaged`, 5: `change: ${k}`, 7: 'erase sounds', 0x41: `${k}, damaged`, 0x42: 'answer: taken', 0x45: 'answer: changed', 0x7f: raw[6] === 0x41 ? 'answer: nothing there' : 'answer: not taken' }[raw[5]] ?? `message ${raw[5]}`}`;
  },
  objects: [sound, kit, setup, sys],
  libraryItems: (msgs) => msgs.flatMap((m, k) => {
    const x = parse(m);
    if (!x) return [];
    const o = OBJECTS[x.kind], data = decode(x), ram = P.RAM.includes(x.n >> 7), n = x.kind === KIND.system ? 0 : x.kind === KIND.tracks ? NOW : ram ? x.n : st.slot[o.key];
    return [{ key: `m${k}`, label: x.kind === KIND.system ? 'System settings' : `${o.label} ${whereIs(x.kind, x.n)}`.trim(), name: x.kind ? nameOf(data) : '', object: o.key, data, msgs: [dump(m[4], x.kind, n, x.data)] }];
  }),
  fullDump: [
    single(KIND.system, 0, 'System settings', 0.2), single(KIND.tracks, NOW, 'Track setup', 0.7),
    ...P.RAM.flatMap((b) => Array.from({ length: 128 }, (_, i) => step(b, i))),
  ],
  requests: [
    { label: 'Track setup', bytes: (ctx) => ask(devOf(ctx), KIND.tracks, NOW) },
    { label: 'System settings', bytes: (ctx) => ask(devOf(ctx), KIND.system) },
  ],
  midiNotes: [
    'Bank Select (controller 0 = 0, controller 32 = bank) and a program change choose a sound for the track of that MIDI channel: banks 0 and 1 are RAM, 8 drums, 9 other sounds, 10 drum kits.',
    'The pads play notes 36 (C2) and up.',
  ],
  _test: { st, P, parse, dump, change, spans, encodeSystem, encodeSound, decodeSound },
};
