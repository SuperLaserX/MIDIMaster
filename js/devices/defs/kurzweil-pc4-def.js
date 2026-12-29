// The definition of the Kurzweil PC4, K2700 and K2088: what is theirs beside kurzweil-vast-def.js. The three run one OS with one object
// format and one set of messages; only their factory objects differ. Read from OS 4.53 and checked against it in an emulator
// (docs/devices/kurzweil-pc4.md).
//
// As on the PC3 programs and multis are edited in an edit buffer, part by part (commands 2 and 11). FM voices and CC sequences can be read
// from it but not written: they are heard once the program or multi is stored (NEW, LOAD, SAVE).

import * as DATA from './kurzweil-pc4-data.js';
import * as K from './kurzweil-pc4-model.js';
import { pc4Params } from './kurzweil-pc4-params.js';
import { FX, FX_TEXTS } from './kurzweil-pc4-fx.js';
import { vastDef } from './kurzweil-vast-def.js';
import { vastTranslators } from './kurzweil-vast-translate.js';
import { vastFxTranslators } from './kurzweil-vast-fxtranslate.js';

/** An FM operator's envelope: four rates and levels; it starts at the level where it ends. */
const opEnvelope = (ps) => {
  const of = (t) => [1, 2, 3, 4].map((k) => ps.find((p) => p.label === `${t} ${k}`)?.key), rates = of('Rate'), levels = of('Level');
  return [...rates, ...levels].every(Boolean) ? { rates, levels, start: levels[3] } : false;
};

const { Q, Z, TYPE, PROGRAM_PARTS, SETUP_PARTS } = K, { HEAD, T, P, C, REST, LIVE, label, put16, u16, hexBytes, layersOf, layerAt, isKb3, zonesOf, zoneAt, boxAt, setInfo, slotId } = K.M;
export { KINDS, RAW };
const range = (a, n) => Array.from({ length: n }, (_, i) => a + i);

const KINDS = {
  program: { type: T.PROGRAM, label: 'Program', many: 'Programs' }, setup: { type: T.SETUP, label: 'Multi', many: 'Multis' }, chain: { type: T.CHAIN, label: 'Effects Chain', many: 'Effects Chains' }, preset: { type: T.PRESET, label: 'Effect', many: 'Effects' },
  arp: { type: TYPE.ARP, label: 'Arpeggiator', many: 'Arpeggiators' }, ccseq: { type: TYPE.CCSEQ, label: 'CC Sequence', many: 'CC Sequences' }, qa: { type: T.QA, label: 'Quick Access Bank', many: 'Quick Access Banks' },
  shift: { type: T.SHIFT, label: 'Shift Pattern', many: 'Shift Patterns' }, velpattern: { type: T.VELPATTERN, label: 'Velocity Pattern', many: 'Velocity Patterns' }, durpattern: { type: TYPE.DUR, label: 'Duration Pattern', many: 'Duration Patterns' },
  velocity: { type: T.VELOCITY, label: 'Velocity Map', many: 'Velocity Maps' }, pressure: { type: T.PRESSURE, label: 'Pressure Map', many: 'Pressure Maps' }, intonation: { type: T.INTONATION, label: 'Intonation Map', many: 'Intonation Maps' }, tuning: { type: TYPE.TUNING, label: 'Tuning Map', many: 'Tuning Maps' },
  master: { type: T.MASTER, label: 'Global and MIDI', many: 'Global and MIDI' },
};
/** Read, kept and sent back, with no page. */
const RAW = { [T.SONG]: ['Song', 'Songs'], [T.KEYMAP]: ['Keymap', 'Keymaps'], [T.KEYACTION]: ['Key Action', 'Key Actions'], [T.KEYACTION2]: ['Key Action Map', 'Key Action Maps'], [T.PANTABLE]: ['Pan Table', 'Pan Tables'], [T.EXCLUSIVE]: ['Exclusive Zone Map', 'Exclusive Zone Maps'], [T.REMAP]: ['Drum Remap', 'Drum Remaps'] };

/** Writes [[place, hex], ...] from a on. */
const lay = (d, a, runs) => { for (const [o, hex] of runs) d.set(hexBytes(hex), a + o); return d; };
/** The most common number of each controller a new program starts with: [destination, value, controller]. */
const ENTRIES = [[1, 0, 1], [11, -1, 11], [64, -1, 64], [66, -1, 66], [67, -1, 67], [10, 64, 10]];

/** One of the three. unitId: its ID here; UNIT: its name; N: the names of its factory objects; PRODUCT: its number in its messages; RECORDS: the
 *  version its OS writes into a zone's controllers and switches. A follower (kurzweil-forte-def.js) brings the rest as well: M, X: its model and
 *  parameters; D: its data; USER, OWN: the first bank of its own objects and how many it has; COUNTS: controllers and switches of a zone;
 *  gone: parts its edit buffers do not have; hide: pages it has none of; sliders: what the page of its sliders is called; kinds, raw: its objects; family: of its sounds in the library; setupFamily: of its multis;
 *  masterOf(d): its start values of the global settings; def: what goes to vastDef in place of the PC4's. */
export function pc4Def({ UNIT, unitId, N, PRODUCT, RECORDS, M = K.modelFor(PRODUCT), X = pc4Params(N), D = DATA, USER = 16, OWN = 16, COUNTS = [K.CTLS, K.SWS], gone = [], hide = [], sliders = 'Sliders', kinds = KINDS, raw = RAW, family = 'kurzweil-pc4', setupFamily = `${family}-setup`, masterOf = (d) => d, def = {} }) {
const { build } = M, S = M.S, has = (part) => !gone.includes(part), shown = (sections) => sections.filter(({ key }) => !hide.includes(key));
const { view, FACTORY, startEffect, putFunction, channelAt } = X;
/** The banks of 128: the unit's own ones first. */
const banks = (type) => { const used = new Set([...(FACTORY[type]?.keys() ?? [])].map((id) => id >> 7)), own = range(USER, OWN); return [...own, ...[...used].filter((b) => !own.includes(b)).sort((a, b) => a - b)]; };

// ------------------------------------------------------------------ what a new one starts as: the unit's structure, our own values
const keymapNamed = (re) => [...FACTORY[T.KEYMAP]].find(([, n]) => re.test(n))?.[0] ?? 1, PLAIN = keymapNamed(/^sawtooth/i), WHEELS = keymapNamed(/^tone wheel/i);
/** A layer of our own: one keymap, no functions, a plain envelope. */
function newLayer(d, l) {
  lay(d.fill(0, l, l + P.LAYER), l, D.START.layer);
  [[1, 0], [2, 0], [3, 127], [4, 0], [5, 127], [6, 0], [7, 4], [8, 0], [9, 0], [0x11, 0], [0x83, 0x7f], [0x84, 0], [0x85, 0], [0x86, 0], [0x87, 0], [0x92, 0], [0x94, 0], [0x95, 0], [0x9f, 0], [0x3e, 0], [0x53, 0], [0xdc, 0], [0xdd, 0], [0xd1, 0]].forEach(([o, v]) => { d[l + o] = v; });
  [[100, 0], [0, 0], [0, 0], [100, 0], [0, 12], [0, 0], [0, 0]].forEach(([v, t], i) => { d[l + 0x54 + 2 * i] = v; d[l + 0x55 + 2 * i] = t; });
  put16(d, l + 0x8e, PLAIN); put16(d, l + 0x8a, 0); d[l + 0x9e] = 0; d[l + 0xa0] = 1;
  putFunction(d, l, 0, 60, 2); putFunction(d, l, 2, 1); putFunction(d, l, 3, 60); putFunction(d, l, 4, 60);
  return d;
}
function newProgram() {
  const d = new Uint8Array(M.SIZE[T.PROGRAM]), c = HEAD, v = HEAD + Q.VPS;
  lay(d, c, D.START.common); lay(d, HEAD + Q.ARP, D.START.parts);
  d[c + 0x0a] = 7; d[c + 0x0b] = 0; d[c + P.COUNT] = 1; d[c + P.FLAGS] = 0; d[c + 0x2a] = 2; d[c + 0x3a] = 2; put16(d, c + 0x59, 0); put16(d, c + 0x65, 0); put16(d, c + 0x71, 0); d.fill(0, HEAD + 0xe1, HEAD + P.COMMON);
  put16(d, v, 4 + 4 * ENTRIES.length); d.set([0, 3, 0, ENTRIES.length], v + 2); ENTRIES.forEach(([to, value, cc], i) => d.set([1, to, value & 255, cc], v + 6 + 4 * i));
  setInfo(d, []);
  newLayer(d, layerAt(0));
  return label(d, 'New Program');
}
/** A tonewheel organ of our own: 91 wheels, three drawbars out, no percussion, a little click. */
function newKb3() {
  const d = newProgram(), k = HEAD + P.KB3, l = layerAt(0);
  lay(d.fill(0, l, l + P.LAYER), l, D.START.kb3); d[HEAD + P.FLAGS] = 0x40; d[HEAD + 0x0a] = 4;
  d.set([120, 1, 36, 91, 0, 0, 0, 0, 255, 255, 0, 0, 102, 0, 244, 7, 0, 12, 19, 24, 28, 31, 36, 0, 0, 0, 0, 0, 0, 13, 0, 51, 18, 0, 80, 18, 0, 90, 0, 121, 50, 80, 14, 0, 0, 255, 0, 9, 4, 5, 0, 0], k);
  d.set([40, 40, 40, 40, 30, 90, 22, 58, 0, 0, 0, 0, 64, 40, 129, 1, 0, 0, 2, 122, 127, 127, 127, 0, 0, 0, 0, 0, 0, 0, 0, 9, 0, 0, 0, 1, 72, 97, 109, 109], k + 0x34);
  [[5, 0], [0x2b, 0], [0x2c, 0], [0x2d, 1], [0x2e, 0], [0x44, 0], [0x45, 0], [0x57, 1]].forEach(([o, v]) => { d[k + o] = v; });
  d[l + 0x84] = 40; d[l + 0x92] = 0;
  put16(d, l + 0x8e, WHEELS);
  return label(d, 'New Organ');
}
/** An FM voice of our own: every operator open, only the first one heard. */
function newFm(d, n) {
  const a = K.fmAt(n), set = (o, v) => K.put32(d, a + o, v);
  lay(d.fill(0, a, a + K.FM), a, D.START.fm);
  set(4, 1); set(0x0c, 0); range(0, 4).forEach((i) => { set(0x3c + 4 * i, 50); set(0x4c + 4 * i, 99); });
  for (const op of range(0, 6)) { const b = 0xc0 + 0x80 * op; set(b + 4, 0); set(b + 8, 1); set(b + 0x0c, 0); set(b + 0x10, op ? 0 : 99); [99, 99, 99, 0].forEach((v, i) => set(b + 0x1c + 4 * i, v)); [99, 99, 99, 60].forEach((v, i) => set(b + 0x2c + 4 * i, v)); }
  d[layerAt(n) + 0x11] |= K.FM_LAYER;
  return d;
}
const newFmProgram = () => label(newFm(newProgram(), 0), 'New FM');
const newZone = (d, z) => { const a = zoneAt(z); lay(d.fill(0, a, a + S.ZONE), a, D.START.zone); d[a + 2] = 2; d[a + 3] = z + 1; [[Z.CTL, K.CTL, Z.SW], [Z.SW, K.SW, Z.PADS]].forEach(([at, size, end], i) => { K.put32(d, a + at, RECORDS); K.put32(d, a + at + 4, COUNTS[i]); d.fill(0, a + at + 8 + COUNTS[i] * size, a + end); }); for (const k of range(0, COUNTS[0])) { const c = a + Z.CTL + 8 + k * K.CTL; if (d[c + 2] !== 255 && d[c + 0x14] !== 255) d[c + 0x15] = 1; } put16(d, a + 0x0b, 0); d[a + 0x0d] = 1; put16(d, a + Z.TAIL, 1); return d; };
function newSetup() { const d = new Uint8Array(M.SIZE[T.SETUP]); lay(d, HEAD, D.START.setup); d[HEAD + S.COUNT] = 1; return label(newZone(d, 0), 'New Multi'); }
/** The global settings as a unit has them that nobody has changed. */
function newMaster() {
  const G = K.MODEL_OF.G, d = new Uint8Array(HEAD + G.SIZE), n16 = (o, v) => put16(d, HEAD + o, v), n8 = (o, ...v) => d.set(v.map((x) => x & 255), HEAD + o), n32 = (o, v) => K.put32(d, HEAD + o, v);
  n8(1, 18); for (const o of [9, 0x0b, 0x0d, 0x0f, 0x13, 0x1f, 0x23, 0x30, 0x32, 0x3a, 0x3c]) n16(o, 1);
  n16(0x19, 12000); n16(0x2d, 1); n8(0x2f, 7); n8(0x34, 1, 1, 1, 3); n8(0x3f, 3); n8(0x43, 1, 1); n16(0x4f, 480); n8(0x51, 1); d.fill(255, HEAD + 0x56, HEAD + 0x68); n8(0x69, 1);
  lay(d, HEAD + 0x6b - 0x30, D.START.setup.map(([o, hex]) => [o, hexBytes(hex)]).filter(([o, b]) => o + b.length > 0x30).map(([o, b]) => { const cut = Math.max(0, 0x30 - o); return [o + cut, [...b.subarray(cut)].map((x) => x.toString(16).padStart(2, '0')).join('')]; }));
  n8(0x1f6, 6); n16(0x1f7, 1); range(0, 16).forEach((b) => n16(0x1fb + 2 * b, b * 128 || 1)); n32(0x54b, 1); n32(0x54f, 1); n32(0x55b, 1); n16(0x56b, 1); n8(0x56e, 1, 1, 1); n8(0x573, 1);
  n8(G.AT[3] + 1, 1); for (const c of range(0, 16)) d.set([0, 1, 0, 64, 127, 0, 0, 0], channelAt(c));
  n8(G.AT[4] + 1, 1); range(0, 128).forEach((i) => n16(0x603 + 2 * i, 4096 + i)); range(0, 10).forEach((i) => n16(0x703 + 2 * i, 951 + i)); range(0, 16).forEach((c) => { n8(0x717 + 3 * c, c === 9 ? 1 : 0); n16(0x718 + 3 * c, c === 9 ? 1 : c + 1); });
  n32(0x747, 2); n32(0x757, 2); n8(0x75b, -1); n32(0x75f, 127); n32(0x763, 127); range(0, 16).forEach((c) => n8(0x76f + c, 7)); n8(0x786, 127); n32(0x787, 133); n32(0x78b, 1); n16(0x78f, 1290); n8(0x792, 1);
  [91, 92, 93, 83, 94, 95].forEach((v, i) => n32(0x797 + 4 * i, v));
  return label(masterOf(d), 'Global and MIDI');
}

const own = ({ dev, chan, small, NEW, newChain, padName, askSegment, setLive, readFrom, plainPart, masterSegment, common, page, initAction }) => {
/** Where the unit takes no lesser part of a zone, the whole of it goes. */
const zonePart = (o) => { const p = K.zonePartOf(o); return ['gen', 'ctl', 'sw'].includes(p) && !has(p) ? 'zone' : p; };
/** Where a byte of a program or a multi belongs: [part, its number, offset in it]. */
function placeOf(key, i) {
  if (key === 'master') { const { G } = M, seg = G.AT.findLastIndex((a) => i >= a), off = i - G.AT[seg]; return seg === 3 && off >= 2 && [3, 4].includes((off - 2) % 8) ? ['mix', (off - 2) >> 3, off] : ['master', seg, off]; }
  if (key === 'setup') return i < 0x30 ? ['setup', 0, i] : i < S.COMMON ? ['fx', 0, i] : [zonePart((i - S.COMMON) % S.ZONE), Math.floor((i - S.COMMON) / S.ZONE), (i - S.COMMON) % S.ZONE];
  if (i < P.KB3) return ['common', 0, i];
  if (i < P.COMMON) return ['kb3', 0, i - P.KB3];
  if (i < Q.ARP) return ['layer', Math.floor((i - P.COMMON) / P.LAYER), (i - P.COMMON) % P.LAYER];
  if (i >= Q.FM && i < Q.VPS) return ['fm', Math.floor((i - Q.FM) / K.FM), i];
  return [i < Q.PADS ? 'arp' : i < Q.EXTRA ? 'pads' : i < Q.NOTES ? 'extra' : i < Q.CC ? 'notes' : i < Q.FM ? 'cc' : i < Q.INFO ? 'vps' : 'info', 0, i];
}
/** One part as a message, or null where the unit has none that takes it. */
function partMsg(part, n, d, ctx, key = part in SETUP_PARTS && d.length === M.SIZE[T.SETUP] ? 'setup' : 'program') {
  if (part === 'master') return masterSegment(d, n, ctx);
  const [seg, takes, f] = (key === 'setup' ? SETUP_PARTS : PROGRAM_PARTS)[part] ?? [];
  return takes && has(part) ? build.segment(dev(ctx), key === 'setup' ? LIVE.SETUP : LIVE.PROGRAM, key === 'setup' ? 0 : chan(ctx), seg, n, 1, (f.send ?? f.get)(d, n), seg === 0 ? padName(d) : null) : null;
}
/** The whole of a program or multi into the edit buffer. */
function whole(key, d, ctx) {
  const m = (part, n = 0) => partMsg(part, n, d, ctx, key);
  if (key === 'setup') return [m('setup'), m('fx'), ...range(0, zonesOf(d)).flatMap((z) => [m('zone', z), m('more', z), m('name', z)])].filter(Boolean);
  return [m('common'), ...range(0, layersOf(d)).map((n) => m('layer', n)), ...(isKb3(d) ? [m('kb3')] : []), m('info'), m('vps'), m('arp'), m('extra'), m('notes')].filter(Boolean);
}

const ODD = 'What plays is not laid out as this editor knows it.'; // a CC sequence that was never sent has no layout: a new one's stays
/** The program that plays on the channel set here, edited or not. */
async function readPlaying(api) {
  const c = chan(api.ctx), id = u16((await askSegment(api, LIVE.MASTER, 0, 3)).data, 2 + 8 * c);
  let d; try { d = await readFrom(api, T.PROGRAM, id); } catch { d = newProgram(); }
  const get = async (part, n = 0) => { const [seg, , f] = PROGRAM_PARTS[part], m = await askSegment(api, LIVE.PROGRAM, c, seg, n); if (!f.set(d, n, m.data) && part !== 'cc') throw new Error(ODD); return m; };
  label(d, (await get('common')).name, id);
  for (const n of range(0, layersOf(d))) await get('layer', n);
  if (range(0, layersOf(d)).some((n) => K.isFm(d, layerAt(n)))) await get('fm');
  for (const part of [...(isKb3(d) ? ['kb3'] : []), 'info', 'vps', 'arp', 'extra', 'cc', 'notes'].filter(has)) await get(part);
  view.layer = 0; setLive('program', id, d);
  return d;
}
async function readSetupPlaying(api) {
  const d = newSetup(), get = async (part, n = 0) => { const [seg, , f] = SETUP_PARTS[part], m = await askSegment(api, LIVE.SETUP, 0, seg, n); if (!f.set(d, n, m.data) && part !== 'cc') throw new Error(ODD); return m; };
  label(d, (await get('setup')).name, 0); await get('fx');
  for (const z of range(0, zonesOf(d))) { newZone(d, z); for (const part of ['zone', 'cc', 'more', 'name'].filter(has)) await get(part, z); }
  view.zone = 0; setLive('setup', 0, d);
  return d;
}

// ------------------------------------------------------------------ the demo unit, with sounds of our own
function demos() {
  const soft = newProgram(), l0 = layerAt(0); // a slow pad of two layers, one a little sharp
  soft.set([100, 60, 0, 0, 0, 0, 80, 40, 0, 90, 0, 0, 0, 0], l0 + 0x54);
  soft.copyWithin(layerAt(1), l0, l0 + P.LAYER); soft[HEAD + P.COUNT] = 2; soft[layerAt(1) + 0x95] = 7; soft[HEAD + 0x0a] = 6;
  const s = newZone(newZone(newSetup(), 0), 1); s[HEAD + S.COUNT] = 2; put16(s, zoneAt(0) + Z.TAIL, slotId(USER, 1)); put16(s, zoneAt(1) + Z.TAIL, slotId(USER, 2)); s[zoneAt(0) + 0x13] = 59; s[zoneAt(1) + 0x12] = 60;
  const x = newChain(); startEffect(x, boxAt(1), 2); put16(x, HEAD + C.COUNT, 2);
  const shift = NEW.shift(); shift.set([0, 0, 12, 7, 12, 0, 7, 12].map((v) => v & 255), HEAD + 4); shift[HEAD + 6] = REST & 255;
  const vel = NEW.velpattern(); vel.set([20, 0, 0, 0, 10, 0, 0, 0], HEAD + 4);
  return [[T.PROGRAM, 1, 'Demo Saw', newProgram()], [T.PROGRAM, 2, 'Demo Layers', soft], [T.PROGRAM, 3, 'Demo Organ', newKb3()], [T.PROGRAM, 4, 'Demo FM', newFmProgram()], [T.SETUP, 1, 'Demo Split', s], [T.CHAIN, 1, 'Demo Chain', x], [T.SHIFT, 1, 'Demo Octaves', shift], [T.VELPATTERN, 1, 'Demo Accents', vel], [TYPE.ARP, 1, 'Demo Arp', NEW.arp()], [T.VELOCITY, 1, 'Demo Touch', small(T.VELOCITY, '', [10, 22, 36, 52, 70, 88, 106, 127])]];
}
/** One part of what the demo unit plays, as the unit's segments carry it. */
function part(st, m) {
  const setup = m.cmd === LIVE.SETUP, d = setup ? st.setup : st.program.d, hit = m.cmd === LIVE.SETUP || m.cmd === LIVE.PROGRAM ? Object.values(setup ? SETUP_PARTS : PROGRAM_PARTS).find(([seg]) => seg === m.seg) : null;
  if (!hit) return null;
  const [seg, takes, f] = hit;
  if (!has(Object.keys(setup ? SETUP_PARTS : PROGRAM_PARTS).find((k) => (setup ? SETUP_PARTS : PROGRAM_PARTS)[k] === hit))) return null;
  return { read: () => [f.get(d, m.inst), seg === 0 ? padName(d) : null], write: (x) => { if (takes) (f.take ?? f.set)(d, x.inst, x.data); if (seg === 0) label(d, x.name.trim(), M.idOf(d)); } };
}

// ------------------------------------------------------------------ FM voices belong to their layers, by number
const layerHooks = {
  added: (d, n, s) => { d.copyWithin(K.fmAt(n), K.fmAt(s), K.fmAt(s) + K.FM); },
  gone: (d, s, n) => { d.copyWithin(K.fmAt(s), K.fmAt(s + 1), K.fmAt(n)); d.fill(0, K.fmAt(n - 1), K.fmAt(n)); },
};
const TR = vastTranslators({ D, M, X, family, setupFamily, zoneProgram: Z.TAIL, isFm: K.isFm, setupWord: 'multi' })({ init: newProgram, initSetup: newSetup, newLayer, newZone }), FXT = vastFxTranslators({ FX, FX_TEXTS, M, X, family: `${family}-fx` })({ newChain, newPreset: NEW.preset });
const KEPT = 'Heard once the program is stored: the unit takes this part in no other way.', KEPT_MULTI = 'Heard once the multi is stored: the unit takes this part in no other way.';
const steps = { steps: { end: 'arp.steps' } }, ccSteps = { steps: { end: 'cc.steps' } }, arpInfo = { 'Shift steps': { ...steps, note: 'A step moves the notes held by this many semitones. Rest: no note.' }, 'Velocity steps': { ...steps, note: 'A step makes the notes louder or softer. Rest: no note.' }, 'Duration steps': { ...steps, note: 'How much of its length a step sounds.' }, 'Step lengths': { ...steps, note: 'The note value of each step.' } };
const ccInfo = (note) => ({ 'CC sequencer': { note }, ...Object.fromEntries(range(1, 4).map((n) => [`Sequence ${n} steps`, { ...ccSteps, note: 'The controller value each step sends.' }])) });
const newCcs = () => { const d = new Uint8Array(M.SIZE[TYPE.CCSEQ]), from = newProgram(); d.set(from.subarray(HEAD + Q.CC, HEAD + Q.CC + K.CC.SIZE), HEAD); return label(d, 'New CC Sequence'); };
const newArp = () => { const d = new Uint8Array(M.SIZE[TYPE.ARP]), from = newProgram(); d.set(from.subarray(HEAD + Q.ARP, HEAD + Q.ARP + K.A.SIZE), HEAD); put16(d, HEAD + 0x28, 0); d[HEAD + 6] = 1; return label(d, 'New Arpeggiator'); };
return {
  inits: { program: newProgram, setup: newSetup, master: newMaster, intonation: () => small(T.INTONATION, 'New Intonation', []), arp: newArp, ccseq: newCcs, durpattern: () => small(TYPE.DUR, 'New Duration', [1, 0, 0, 8, ...Array(8).fill(100)]), tuning: () => small(TYPE.TUNING, 'New Tuning', [0, 0, 0, 1]) },
  live: { placeOf, partMsg, whole },
  newKb3, readPlaying, readSetupPlaying, demos, part, MIDI_MODE: 0x37, fx: FXT, layerHooks,
  programPage: {
    namesFrom: ['program', 'chain', 'shift', 'velpattern', 'durpattern', 'tuning', 'intonation'], maxTabs: 24,
    sections: shown([{ key: 'kb3', label: 'KB3' }, { key: 'common', label: 'Common' }, { key: 'layer', label: 'Layer' }, { key: 'keymap', label: 'Keymap' }, { key: 'fm', label: 'FM' }, ...range(1, 6).map((n) => ({ key: `op${n}`, label: `Operator ${n}` })), { key: 'dsp', label: 'Algorithm' }, { key: 'pitch', label: 'Pitch' }, { key: 'output', label: 'Output' }, { key: 'env', label: 'Envelopes' }, { key: 'mod', label: 'LFO, ASR, FUN' }, { key: 'fx', label: 'Effects' }, { key: 'lfx', label: 'Layer effects' }, { key: 'ctl', label: 'Controllers' }, { key: 'arp', label: 'Arpeggiator' }, { key: 'ccseq', label: 'CC sequencer' }, { key: 'pads', label: 'Pads' }]),
    toCommon: TR.toCommon, fromCommon: TR.fromCommon,
    groupInfo: { ...arpInfo, ...ccInfo(KEPT), Envelope: { envelope: opEnvelope }, Voice: { envelope: false, note: KEPT }, Frequency: { note: KEPT }, 'Entry values': { note: 'Where each controller stands when the program is selected.' }, 'Moved by controller': { note: 'The number of the controller that moves it.' } },
    more: [initAction('program', newFmProgram, 'Init FM')],
  },
  setupPage: {
    namesFrom: ['program', 'setup', 'chain', 'shift', 'velpattern', 'durpattern'], maxTabs: 28,
    sections: shown([{ key: 'common', label: 'Common' }, ...range(1, S.ZONES).map((n) => ({ key: `z${n}`, label: `Zone ${n}` })), { key: 'ctl', label: 'Wheels, pressure' }, { key: 'sliders', label: sliders }, { key: 'knobs', label: 'Knobs' }, { key: 'pedals', label: hide.includes('ribbon') ? 'Pedals' : 'Pedals, ribbon' }, { key: 'switches', label: 'Switches' }, { key: 'arp', label: 'Arpeggiators' }, { key: 'ccseq', label: 'CC sequencers' }, { key: 'riff', label: 'Riffs' }, { key: 'fx', label: 'Effects' }, { key: 'masterfx', label: 'Master effects' }]),
    toCommon: TR.setupToCommon, fromCommon: TR.setupFromCommon, groupInfo: { ...arpInfo, ...ccInfo(KEPT_MULTI) },
  },
  masterPage: {
    maxTabs: 24,
    sections: shown([{ key: 'global', label: 'Global' }, { key: 'midi', label: 'MIDI' }, { key: 'transport', label: 'Transport' }, { key: 'overrides', label: 'Pedals, controllers' }, { key: 'fx', label: 'Effects' }, { key: 'masterfx', label: 'Master effects' }, ...range(1, 16).map((n) => ({ key: `c${n}`, label: `Channel ${n}` }))]),
  },
  more: [
    page('durpattern', '▤', X.durationParams(), { groupInfo: { Pattern: { note: 'How much of its length the arpeggiator\'s note sounds at this step.', steps: { end: 'length' } } } }),
    page('arp', '⇅', X.arpParams(), { namesFrom: ['arp', 'shift', 'velpattern', 'durpattern'], groupInfo: arpInfo, note: 'An arpeggiator to put into programs and multis on the unit.' }),
    ...(kinds.ccseq ? [page('ccseq', '∿', X.ccParams(), { groupInfo: ccInfo(undefined), note: 'A CC sequence to put into programs and multis on the unit.' })] : []),
    ...(kinds.tuning ? [page('tuning', '♮', X.tuningParams(), { note: 'How far each key is from equal temperament, in cents.', cols: 6 })] : []),
  ],
};
};

return { ...vastDef({
  UNIT, unitId, M, X, KINDS: kinds, RAW: raw, USER, SETUP: 'multi', own, FULL: { banks, own: [USER, OWN], changed: USER, others: [USER + 1, OWN - 1] },
  extra: { reply: [7, 0x46, 0], identity: [PRODUCT, 0, 0x34, 0x2e, 0x35, 0x33], zoneOn: [2, 3], qaForm: 3 },
  coverage: `Edits the ${UNIT}'s programs (every layer, function, FM voice, the KB3 organ), multis with their 16 zones, effects chains, arpeggiators, CC sequences, patterns, Quick Access banks, maps, and the global, MIDI and channel settings. Checked with its own OS in an emulator, not on hardware.`,
  unitSetup: [
    { name: 'Bank Select', value: 'Ctl 0/32 or Ctl 32', where: 'Global, MIDI, RECEIVE', need: 'selecting programs above 127 from here.', required: true },
    { name: 'MIDI channel', value: 'the channel set here', where: 'the channel whose program you play', need: 'hearing edits at once.', required: true },
    { name: 'SysEx ID', value: 'the device ID set here', where: 'Global, MIDI, RECEIVE', need: 'everything this editor reads and sends.', more: 'Device ID 127 reaches the unit whatever its own is.' },
    { name: 'Multi mode', value: 'on', where: 'the MULTI button', when: 'while you edit multis', need: 'hearing the multi edited here.' },
  ],
  ...def,
}), X, M, newProgram, newKb3, newFmProgram, newSetup, newMaster };
}
