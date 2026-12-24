// The Kurzweil PC3's definition: what is its own beside kurzweil-vast-def.js. Everything here was read from
// OS 2.21 and checked against it in an emulator (docs/devices/kurzweil-pc3.md).
//
// Unlike the K2000 to PC2, the PC3 has an edit buffer. Programs and setups are written into it part by part (commands 2 and 11), single
// values by their own numbers (control changes 110-119), and nothing is kept until it is stored: NEW, LOAD, SAVE.

import * as D from './kurzweil-pc3-data.js';
import * as M from './kurzweil-pc3-model.js';
import * as X from './kurzweil-pc3-params.js';
import { pc3Translator } from './kurzweil-pc3-translate.js';
import { pc3FxTranslator } from './kurzweil-pc3-fxtranslate.js';
import { vastDef } from './kurzweil-vast-def.js';

const { HEAD, T, P, S, C, G, REST, LIVE, SIZE, label, put16, u16, hexBytes, layersOf, layerAt, isKb3, zonesOf, zoneAt, boxAt, infoBytes, setInfo, slotId, build, parameter } = M;
const { view, FACTORY, startEffect, putFunction, channelAt, } = X;
const USER = 8;
const range = (a, n) => Array.from({ length: n }, (_, i) => a + i);

const KINDS = {
  program: { type: T.PROGRAM, label: 'Program', many: 'Programs' }, setup: { type: T.SETUP, label: 'Setup', many: 'Setups' }, chain: { type: T.CHAIN, label: 'Effects Chain', many: 'Effects Chains' }, preset: { type: T.PRESET, label: 'Effect', many: 'Effects' },
  qa: { type: T.QA, label: 'Quick Access Bank', many: 'Quick Access Banks' }, shift: { type: T.SHIFT, label: 'Shift Pattern', many: 'Shift Patterns' }, velpattern: { type: T.VELPATTERN, label: 'Velocity Pattern', many: 'Velocity Patterns' },
  velocity: { type: T.VELOCITY, label: 'Velocity Map', many: 'Velocity Maps' }, pressure: { type: T.PRESSURE, label: 'Pressure Map', many: 'Pressure Maps' }, intonation: { type: T.INTONATION, label: 'Intonation Map', many: 'Intonation Maps' },
  master: { type: T.MASTER, label: 'Global and MIDI', many: 'Global and MIDI' },
};
/** Read, kept and sent back, with no page. */
const RAW = { [T.SONG]: ['Song', 'Songs'], [T.KEYMAP]: ['Keymap', 'Keymaps'], [T.KEYACTION]: ['Key Action', 'Key Actions'], [T.KEYACTION2]: ['Key Action Map', 'Key Action Maps'], [T.PANTABLE]: ['Pan Table', 'Pan Tables'], [T.EXCLUSIVE]: ['Exclusive Zone Map', 'Exclusive Zone Maps'], [T.REMAP]: ['Drum Remap', 'Drum Remaps'] };
/** The banks of 128: the unit's own ones from 1025 first. */
const banks = (type) => { const used = new Set([...(FACTORY[type]?.keys() ?? [])].map((id) => id >> 7)); return [...range(0, 33).filter((b) => (b < USER && used.has(b)) || b === USER || ((type === T.PROGRAM || type === T.SETUP) && b > USER && b < 16) || (used.has(b) && b >= 16))].sort((a, b) => (a >= USER && a < 16 ? a - 100 : a) - (b >= USER && b < 16 ? b - 100 : b)); };

// ------------------------------------------------------------------ what a new one starts as: the unit's structure, our own values
const keymapNamed = (re) => [...FACTORY[T.KEYMAP]].find(([, n]) => re.test(n))?.[0] ?? 1;
const PLAIN = keymapNamed(/^saw/i), WHEELS = keymapNamed(/^tone wheel/i);
const hexInto = (d, a, hex) => d.set(hexBytes(hex), a);
/** A layer of our own: one keymap, no functions, a plain envelope. */
function newLayer(d, l) {
  hexInto(d, l, D.START.layer);
  [[1, 0], [2, 0], [3, 127], [4, 0], [5, 127], [6, 0], [7, 4], [8, 0], [9, 0], [0x83, 0x7f], [0x84, 0], [0x85, 0], [0x86, 0], [0x87, 0], [0x92, 0], [0x94, 0], [0x95, 0], [0x9f, 0], [0x3e, 0], [0x53, 0], [0xdc, 0], [0xdd, 0], [0xd1, 0]].forEach(([o, v]) => { d[l + o] = v; });
  [[100, 0], [0, 0], [0, 0], [100, 0], [0, 12], [0, 0], [0, 0]].forEach(([v, t], i) => { d[l + 0x54 + 2 * i] = v; d[l + 0x55 + 2 * i] = t; });
  put16(d, l + 0x8e, PLAIN); put16(d, l + 0x8a, 0); d[l + 0x9e] = 0; d[l + 0xa0] = 1;
  putFunction(d, l, 0, 60, 2); putFunction(d, l, 2, 1); putFunction(d, l, 3, 60); putFunction(d, l, 4, 60);
  return d;
}
function newProgram() {
  const d = new Uint8Array(SIZE[T.PROGRAM]), c = HEAD;
  hexInto(d, c, D.START.common); hexInto(d, HEAD + P.ARP, D.START.arp);
  d[c + 0x0a] = 7; d[c + P.COUNT] = 1; d[c + P.FLAGS] = 0; d[c + 0x2a] = 2; d[c + 0x3a] = 2; put16(d, c + 0x59, 0); put16(d, c + 0x65, 0); put16(d, c + 0x71, 0); d.fill(255, c + 0x2e, c + 0x3a);
  setInfo(d, []);
  newLayer(d, layerAt(0));
  return label(d, 'New Program');
}
/** A tonewheel organ of our own: 91 wheels, three drawbars out, no percussion, a little click. */
function newKb3() {
  const d = newProgram(), k = HEAD + P.KB3;
  hexInto(d, layerAt(0), D.START.kb3); d[HEAD + P.FLAGS] = 0x40; d[HEAD + 0x0a] = 4;
  d.set([120, 1, 36, 91, 0, 0, 0, 0, 255, 255, 0, 0, 102, 0, 244, 7, 0, 12, 19, 24, 28, 31, 36, 0, 0, 0, 0, 0, 0, 13, 0, 51, 18, 0, 80, 18, 0, 90, 0, 121, 50, 80, 14, 0, 0, 255, 0, 9, 4, 5, 0, 0], k);
  d.set([40, 40, 40, 40, 30, 90, 22, 58, 0, 0, 0, 0, 64, 40, 129, 1, 0, 0, 2, 122, 127, 127, 127, 0, 0, 0, 0, 0, 0, 0, 0, 9, 0, 0, 0, 1, 72, 97, 109, 109], k + 0x34);
  [[5, 0], [0x2b, 0], [0x2c, 0], [0x2d, 1], [0x2e, 0], [0x44, 0], [0x45, 0], [0x57, 1]].forEach(([o, v]) => { d[k + o] = v; });
  d[layerAt(0) + 0x84] = 40; d[layerAt(0) + 0x92] = 0;
  put16(d, layerAt(0) + 0x8e, WHEELS);
  return label(d, 'New Organ');
}
const newZone = (d, z) => { const a = zoneAt(z); hexInto(d, a, D.START.zone); d[a + 2] = 2; d[a + 3] = z + 1; put16(d, a + 0x0b, 0); d[a + 0x0d] = 1; put16(d, a + 0x4b8, 1); d[a + S.ZONE - 1] = 0; return d; };
function newSetup() { const d = new Uint8Array(SIZE[T.SETUP]); hexInto(d, HEAD, D.START.setup); d[HEAD + S.COUNT] = 1; return label(newZone(d, 0), 'New Setup'); }
function newMaster() {
  const d = new Uint8Array(SIZE[T.MASTER]), a = HEAD;
  for (const [o, v] of [[2, 0], [8, 1], [10, 1], [12, 1], [14, 1], [0x12, 1], [0x17, 0x2e], [0x18, 0xe0], [0x20, 1], [0x2d, 7], [0x2c, 1], [0x2f, 1], [0x31, 1], [0x32, 1], [0x33, 1], [0x35, 3], [0x39, 1], [0x3b, 1], [0x3d, 3]]) d[a + o] = v;
  d.set(hexBytes(D.START.setup).subarray(S.SEG1), a + G.AT[1]);
  for (const c of range(0, 16)) d.set([0, 1, 0, 64, 127, 0, 0, 0], channelAt(c));
  return label(d, 'Global and MIDI');
}

const own = ({ dev, chan, small, NEW, newChain, padName, askSegment, setLive, readFrom, plainPart, masterSegment }) => {
// ------------------------------------------------------------------ live: what the unit's edit buffers hold, as far as this editor put or read it
const values = (rows) => { const out = new Map(); for (const [off, bytes, st, inst, no, lo, hi] of rows) for (let i = 0; i < bytes; i++) out.set(off + i, { off, bytes, st, inst, no, lo, hi }); return out; };
const V = { common: values(D.K_COMMON), layer: values(D.K_LAYER), arp: values([...D.K_ARP, [0x24, 2, 7, 0, 0, -1, 4223]]), zone: values(D.K_ZONE) }, ARP_AT = P.ARP + 6;
/** Where a byte of a program or a setup belongs: [part, its number, offset in it]. */
function placeOf(key, i) {
  if (key === 'master') { const seg = G.AT.findLastIndex((a) => i >= a), off = i - G.AT[seg]; return seg === 3 && off >= 2 && [3, 4].includes((off - 2) % 8) ? ['mix', (off - 2) >> 3, off] : ['master', seg, off]; }
  if (key === 'setup') return i < S.SEG1 ? ['setup', 0, i] : i < S.COMMON ? ['setup', 1, i - S.SEG1] : ['zone', Math.floor((i - S.COMMON) / S.ZONE), (i - S.COMMON) % S.ZONE];
  if (i < P.KB3) return ['common', 0, i];
  if (i < P.COMMON) return ['kb3', 0, i - P.KB3];
  if (i < P.ARP) return ['layer', Math.floor((i - P.COMMON) / P.LAYER), (i - P.COMMON) % P.LAYER];
  return i < P.INFO ? ['arp', 0, i - ARP_AT] : ['info', 0, 0];
}
const DOMAIN = { common: 1, layer: 2, arp: 1, zone: 5 };
/** The control changes that set one of the unit's numbered values to what d holds, or null when its range does not take it. */
function numbered(part, n, v, d, ctx) {
  const a = { common: HEAD, layer: layerAt(n), arp: HEAD + ARP_AT, zone: zoneAt(n) }[part] + v.off;
  let x = v.bytes === 2 ? u16(d, a) : d[a];
  if (x > v.hi) x -= v.bytes === 2 ? 65536 : 256;
  return x < v.lo || x > v.hi || x < -8192 || x > 8191 ? null : parameter(chan(ctx), DOMAIN[part], part === 'common' || part === 'arp' ? 0 : n, v.st, v.inst, v.no, x);
}
function partMsg(part, n, d, ctx) {
  const seg = (cmd, mode, s, i, bytes, name) => build.segment(dev(ctx), cmd, mode, s, i, 1, bytes, name), c = chan(ctx), cut = (a, len) => d.subarray(a, a + len);
  switch (part) {
    case 'common': return seg(LIVE.PROGRAM, c, 0, 0, cut(HEAD + 5, 133), padName(d));
    case 'layer': return seg(LIVE.PROGRAM, c, 1, n, cut(layerAt(n), P.LAYER));
    case 'kb3': return seg(LIVE.PROGRAM, c, 2, 0, cut(HEAD + P.KB3, P.KB3_SIZE));
    case 'info': { const b = infoBytes(d); return seg(LIVE.PROGRAM, c, 4, 0, [0, 0, b.length >> 8, b.length & 255, ...b]); }
    case 'setup': return n ? seg(LIVE.SETUP, 0, 1, 0, cut(HEAD + S.SEG1, S.COMMON - S.SEG1)) : seg(LIVE.SETUP, 0, 0, 0, cut(HEAD + S.SEG0, S.SEG1 - S.SEG0), padName(d));
    case 'zone': return seg(LIVE.SETUP, 0, 2, n, cut(zoneAt(n), S.ZONE));
    default: return masterSegment(d, n, ctx);
  }
}
/** The whole of a program or setup into the edit buffer. */
function whole(key, d, ctx) {
  if (key === 'setup') return [partMsg('setup', 0, d, ctx), partMsg('setup', 1, d, ctx), ...range(0, zonesOf(d)).map((z) => partMsg('zone', z, d, ctx))];
  const arp = [...new Set(V.arp.values())].flatMap((v) => numbered('arp', 0, v, d, ctx) ?? []);
  return [partMsg('common', 0, d, ctx), ...range(0, layersOf(d)).map((n) => partMsg('layer', n, d, ctx)), ...(isKb3(d) ? [partMsg('kb3', 0, d, ctx)] : []), partMsg('info', 0, d, ctx), ...arp];
}

/** The program that plays on the channel set here, edited or not. */
async function readPlaying(api) {
  const c = chan(api.ctx), m = await askSegment(api, LIVE.MASTER, 0, 3), id = u16(m.data, 2 + 8 * c);
  let d; try { d = await readFrom(api, T.PROGRAM, id); } catch { d = newProgram(); }
  const s0 = await askSegment(api, LIVE.PROGRAM, c, 0);
  if (s0.data.length < 132) throw new Error('What plays is not laid out as this editor knows it.');
  d.set(s0.data.subarray(0, P.KB3 - 5), HEAD + 5); label(d, s0.name, id);
  for (const n of range(0, layersOf(d))) d.set((await askSegment(api, LIVE.PROGRAM, c, 1, n)).data.subarray(0, P.LAYER), layerAt(n));
  if (isKb3(d)) d.set((await askSegment(api, LIVE.PROGRAM, c, 2)).data.subarray(0, P.KB3_SIZE), HEAD + P.KB3);
  const info = (await askSegment(api, LIVE.PROGRAM, c, 4)).data, len = u16(info, 2);
  if (len <= P.INFO_MAX && info.length >= 4 + len && info[4] === 1) { d.fill(0, HEAD + P.INFO, d.length); put16(d, HEAD + P.INFO, len); d.set(info.subarray(4, 4 + len), HEAD + P.INFO + 2); }
  view.layer = 0; setLive('program', id, d);
  return d;
}
async function readSetupPlaying(api) {
  const d = newSetup(), s0 = await askSegment(api, LIVE.SETUP, 0, 0);
  d.set(s0.data.subarray(0, S.SEG1 - S.SEG0), HEAD + S.SEG0); label(d, s0.name, 0);
  d.set((await askSegment(api, LIVE.SETUP, 0, 1)).data.subarray(0, S.COMMON - S.SEG1), HEAD + S.SEG1);
  for (const z of range(0, zonesOf(d))) { d.set((await askSegment(api, LIVE.SETUP, 0, 2, z)).data.subarray(0, S.ZONE), zoneAt(z)); d[zoneAt(z) + S.ZONE - 1] = 0; }
  view.zone = 0; setLive('setup', 0, d);
  return d;
}

// ------------------------------------------------------------------ the demo unit, with sounds of our own
function demos() {
  const soft = newProgram(), l0 = layerAt(0); // a slow pad of two layers, one a little sharp
  soft.set([100, 60, 0, 0, 0, 0, 80, 40, 0, 90, 0, 0, 0, 0], l0 + 0x54); put16(soft, l0 + 0x8e, PLAIN);
  soft.copyWithin(layerAt(1), l0, l0 + P.LAYER); soft[HEAD + P.COUNT] = 2; soft[layerAt(1) + 0x95] = 7; soft[HEAD + 0x0a] = 6;
  const s = newZone(newZone(newSetup(), 0), 1); s[HEAD + S.COUNT] = 2; put16(s, zoneAt(0) + 0x4b8, slotId(USER, 1)); put16(s, zoneAt(1) + 0x4b8, slotId(USER, 2)); s[zoneAt(0) + 0x13] = 59; s[zoneAt(1) + 0x12] = 60;
  const x = newChain(); startEffect(x, boxAt(1), 2); put16(x, HEAD + C.COUNT, 2);
  const shift = NEW.shift(); shift.set([0, 0, 12, 7, 12, 0, 7, 12].map((v) => v & 255), HEAD + 4); shift[HEAD + 6] = REST & 255;
  const vel = NEW.velpattern(); vel.set([20, 0, 0, 0, 10, 0, 0, 0], HEAD + 4);
  return [[T.PROGRAM, 1, 'Demo Saw', newProgram()], [T.PROGRAM, 2, 'Demo Layers', soft], [T.PROGRAM, 3, 'Demo Organ', newKb3()], [T.SETUP, 1, 'Demo Split', s], [T.CHAIN, 1, 'Demo Chain', x], [T.SHIFT, 1, 'Demo Octaves', shift], [T.VELPATTERN, 1, 'Demo Accents', vel], [T.VELOCITY, 1, 'Demo Touch', small(T.VELOCITY, '', [10, 22, 36, 52, 70, 88, 106, 127])]];
}
const numberOf = (part) => new Map([...new Set(V[part].values())].map((v) => [`${v.st}:${v.inst}:${v.no}`, v]));
const NUM = { 1: new Map([...numberOf('arp')].map(([k, v]) => [k, [HEAD + ARP_AT, v]]).concat([...numberOf('common')].map(([k, v]) => [k, [HEAD, v]]))), 2: numberOf('layer'), 5: numberOf('zone') };
/** The demo unit takes values by their numbers, as control changes 110-119. */
function controller(st, raw) {
  const n = st.nrpn;
  if (raw[1] >= 110 && raw[1] <= 119) n[raw[1]] = raw[2];
  if (raw[1] !== 119) return;
  const x = (n[118] << 7 | n[119]) - 8192, key = `${n[112]}:${n[113]}:${n[114]}`, hit = NUM[n[110]]?.get(key);
  const [d, base, v] = n[110] === 1 ? [st.program.d, ...(hit ?? [])] : n[110] === 2 ? [st.program.d, layerAt(n[111]), hit] : [st.setup, zoneAt(n[111]), hit];
  if (v && x >= v.lo && x <= v.hi) { if (v.bytes === 2) put16(d, base + v.off, x & 0xffff); else d[base + v.off] = x & 255; }
}
function part(st, m) {
  const d = m.cmd === LIVE.SETUP ? st.setup : st.program.d;
  if (m.cmd === LIVE.SETUP) return plainPart(d, ...([[HEAD + S.SEG0, S.SEG1 - S.SEG0], [HEAD + S.SEG1, S.COMMON - S.SEG1], [zoneAt(m.inst), S.ZONE]][m.seg] ?? [0, 0]), m.seg === 0);
  if (m.cmd !== LIVE.PROGRAM) return null;
  if (m.seg === 4) return { read: () => { const b = infoBytes(d); return [[0, 0, b.length >> 8, b.length & 255, ...b], null]; }, write: ({ data }) => { const len = u16(data, 2); d.fill(0, HEAD + P.INFO, d.length); put16(d, HEAD + P.INFO, len); d.set(data.subarray(4, 4 + len), HEAD + P.INFO + 2); } };
  return plainPart(d, ...([[HEAD + 5, 133], [layerAt(m.inst), P.LAYER], [HEAD + P.KB3, P.KB3_SIZE]][m.seg] ?? [0, 0]), m.seg === 0);
}
const TR = pc3Translator({ init: newProgram, initSetup: newSetup, newLayer, newZone }), FXT = pc3FxTranslator({ newChain, newPreset: NEW.preset });
return {
  inits: { program: newProgram, setup: newSetup, master: newMaster, intonation: () => small(T.INTONATION, 'New Intonation', []) },
  live: { placeOf, V, numbered, partMsg, whole, byNumber: ['arp'] },
  newKb3, readPlaying, readSetupPlaying, demos, controller, part, MIDI_MODE: 0x35, fx: FXT,
  programPage: {
    namesFrom: ['program', 'chain', 'shift', 'velpattern'], maxTabs: 16,
    sections: [{ key: 'kb3', label: 'KB3' }, { key: 'common', label: 'Common' }, { key: 'layer', label: 'Layer' }, { key: 'keymap', label: 'Keymap' }, { key: 'dsp', label: 'Algorithm' }, { key: 'pitch', label: 'Pitch' }, { key: 'output', label: 'Output' }, { key: 'env', label: 'Envelopes' }, { key: 'mod', label: 'LFO, ASR, FUN' }, { key: 'fx', label: 'Effects' }, { key: 'lfx', label: 'Layer effects' }, { key: 'ctl', label: 'Controllers' }, { key: 'arp', label: 'Arpeggiator' }],
    toCommon: TR.toCommon, fromCommon: TR.fromCommon,
  },
  setupPage: {
    namesFrom: ['program', 'setup', 'chain', 'shift', 'velpattern'], maxTabs: 26,
    sections: [{ key: 'common', label: 'Common' }, ...range(1, S.ZONES).map((n) => ({ key: `z${n}`, label: `Zone ${n}` })), { key: 'ctl', label: 'Wheels, pressure' }, { key: 'sliders', label: 'Sliders' }, { key: 'pedals', label: 'Pedals, ribbon' }, { key: 'switches', label: 'Switches' }, { key: 'arp', label: 'Arpeggiators' }, { key: 'riff', label: 'Riffs' }, { key: 'fx', label: 'Effects' }, { key: 'masterfx', label: 'Master effects' }],
    toCommon: TR.setupToCommon, fromCommon: TR.setupFromCommon,
  },
  masterPage: {
    maxTabs: 22,
    sections: [{ key: 'global', label: 'Global' }, { key: 'midi', label: 'MIDI' }, { key: 'fx', label: 'Effects' }, { key: 'masterfx', label: 'Master effects' }, ...range(1, 16).map((n) => ({ key: `c${n}`, label: `Channel ${n}` }))],
  },
};
};

const { def, decode, objectMsgs, storeMsgs, wholeMsgs, changes, setLive, live } = vastDef({
  UNIT: 'PC3', MODEL_ID: 0x40, unitId: 'kurzweil-pc3', M, X, KINDS, RAW, USER, own, FULL: { banks, own: [USER, 8], more: [16, 16], changed: USER },
  coverage: 'Edits the PC3\'s programs (every layer, function, the KB3 organ), setups with their 16 zones, effects chains, arpeggiator patterns, Quick Access banks, maps, and the global, MIDI and channel settings (OS 2.21). Checked with its own OS in an emulator, not on hardware.',
  unitSetup: [
    { name: 'BankSelect', value: 'Ctl 0/32 or Ctl 32', where: 'MIDI button, RECEIVE', need: 'selecting programs above 127 from here.', required: true },
    { name: 'MIDI channel', value: 'the channel set here', where: 'the channel whose program you play', need: 'hearing edits at once.', required: true },
    { name: 'SysExId', value: 'the device ID set here', where: 'MIDI button, RECEIVE', need: 'everything this editor reads and sends.', more: 'Device ID 127 reaches the unit whatever its own is.' },
    { name: 'Setup mode', value: 'on', where: 'Setup button', when: 'while you edit setups', need: 'hearing the setup edited here.' },
  ],
});
export default def;
export { newProgram, newKb3, newSetup, decode, objectMsgs, storeMsgs, wholeMsgs, changes, setLive, live };
