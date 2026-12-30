// Yamaha CS1x and CS2x: performances of up to four layers and the system settings in messages of their own (models 4B and 63, tables 2-1 to 2-6 of their
// Data Lists), and the parts, effects and drum setups of Multi mode as XG messages (yamaha-cs1x-xg.js). Made from the Data Lists and the owner's manuals;
// not checked on a unit. docs/devices/yamaha-cs1x.md.
import { motifFormat, readValue, writeValue } from './yamaha-motif-format.js';
import { ccText, noteText, noteValue } from './yamaha-motif-show.js';
import { tabs } from './yamaha-motif-core.js';
import { xgEditor } from './yamaha-xg-editor.js';
import { csTranslator } from './yamaha-cs1x-translate.js';
import { csSimulator } from './yamaha-cs1x-sim.js';
import { eqFreq } from './yamaha-cs1x-xg.js';

const range = (n) => Array.from({ length: n }, (_, i) => i), pairs = (s) => s.split('|').map((t) => { const i = t.indexOf(':'); return [Number(t.slice(0, i)), t.slice(i + 1)]; });
export const number3 = (i) => String(i + 1).padStart(3, '0');
const M = 64, MODE = [0x50, 0, 6], MULTI = 1, PERFORM = 3, LAYERS = 4, TIMEOUT = 2500;
export const CATEGORY = ['--', 'Piano', 'Chromatic percussion', 'Organ', 'Guitar', 'Bass', 'Strings / orchestral', 'Ensemble', 'Brass', 'Reed', 'Pipe', 'Synth lead', 'Synth pad', 'Synth SFX', 'Ethnic', 'Percussive', 'Sound effect', 'Drums', 'Synth comping', 'Vocal', 'Combination', 'Material wave', 'Sequence'];
const ARPEGGIOS = 'Up, 1 octave|Up, 2 octaves|Up, 4 octaves|Down, 1 octave|Down, 2 octaves|Down, 4 octaves|Up and down A, 1 octave|Up and down A, 2 octaves|Up and down A, 4 octaves|Up and down B, 1 octave|Up and down B, 2 octaves|Up and down B, 4 octaves|Random, 1 octave|Random, 2 octaves|Random, 4 octaves|Techno-A|Techno-B|Techno-C|Techno-D|DAHouse|SyncopaA|SyncopaB|Echo&Pan|TekkEcho|SweepLine|PulseLine|BassLineA|BassLineB|BassLineC|BassLineD|Ocean|X-Sweep|Lamb|Thips|HardCore|Doves|Chordal|Orbit|VelGruv|MuteLine'.split('|');
/** What the knob ASSIGN 1 moves in the whole performance, and ASSIGN 2 in one layer (manuals p. 28 and 30, 47 and 50). */
const ASSIGN1 = 'off|Performance level|Arpeggio tempo|Arpeggio type|Arpeggio subdivide|Mod wheel cutoff|Mod wheel pitch modulation|Mod wheel filter modulation|Pitch bend range|Foot controller cutoff|Foot controller filter modulation|Foot controller variation depth|Portamento time|Filter EG decay time|Amp EG decay time|Chorus to reverb|Variation control|Reverb and chorus send|Chorus send|Reverb send|Pan|LFO speed|LFO pitch modulation|Vibrato delay|LFO amplitude modulation|LFO filter modulation|Filter EG attack time|Filter EG sustain level|Filter EG velocity|Pitch'.split('|');
const ASSIGN2 = 'off|Volume|Note shift|Detune|Pan|Chorus send|Reverb send|Pitch|Velocity depth|Velocity offset|Cutoff|Resonance|Amp EG attack time|Amp EG decay time|Amp EG sustain level|Amp EG release time|LFO speed|LFO amplitude modulation|LFO pitch modulation|LFO filter modulation|Filter EG attack time|Filter EG decay time|Filter EG sustain level|Filter EG release time|Pitch EG initial level|Pitch EG attack time|Pitch EG attack level|Pitch EG decay time|Pitch EG release time|Pitch EG release level'.split('|');

// ------------------------------------------------------------------ value texts
const signed = (n) => (n > 0 ? `+${n}` : String(n)), listed = (l) => ({ options: (min, max) => l.map((t, i) => [i, t]).filter(([v]) => v >= min && v <= max) });
const number = (show, parse) => ({ show, parse: (t) => { const n = parse(String(t)); return Number.isFinite(n) ? Math.round(n) : null; } });
const cc = { options: (min, max) => range(max + 1).map((i) => [i, i > 95 ? `${i} (not named in the manual)` : ccText(i)]) };
const FORMATS = {
  64: number((v) => signed(v - M), (t) => M + parseFloat(t)), note: { show: noteText, parse: noteValue }, on: listed(['off', 'on']), cc, category: listed(CATEGORY), assign1: listed(ASSIGN1), assign2: listed(ASSIGN2), layer: listed(range(LAYERS).map((i) => `Layer ${i + 1}`)),
  pan: number((v) => (v === 0 ? 'Random' : v === M ? 'C' : v < M ? `L${M - v}` : `R${v - M}`), (t) => { const m = /^\s*([LR])\s*(\d+)/i.exec(t); return m ? M + (/l/i.test(m[1]) ? -1 : 1) * Number(m[2]) : /^\s*c/i.test(t) ? M : /^\s*ra/i.test(t) ? 0 : NaN; }),
  detune: number((v) => `${v > 128 ? '+' : ''}${((v - 128) / 10).toFixed(1)} Hz`, (t) => 128 + 10 * parseFloat(t)),
  tempo: number((v) => (v ? String(v + 39) : 'MIDI'), (t) => (/^\s*m/i.test(t) ? 0 : Math.max(1, parseFloat(t) - 39))), subdivide: listed(['3/8', '1/4', '3/16', '1/6', '1/8', '3/32', '1/12', '1/16', '1/24', '1/32']), arp: { options: (min, max) => ARPEGGIOS.slice(min, max + 1).map((t, i) => [min + i, `${min + i + 1} ${t}`]) },
  sync: listed(['free', 'restart with each key', "the voice's own"]), wave: listed(['saw', 'triangle', 'sample & hold', "the voice's own"]), mono: listed(['mono', 'poly']), curve: listed(['normal', 'soft 1', 'soft 2', 'easy', 'wide', 'hard', 'cross 1', 'cross 2']), fixed: number((v) => (v ? String(v) : 'off'), (t) => (/^\s*o/i.test(t) ? 0 : parseFloat(t))),
  channel: listed(range(16).map((i) => String(i + 1))), receive: listed([...range(16).map((i) => String(i + 1)), 'off']), device: listed([...range(16).map((i) => String(i + 1)), 'all', 'off']), scene: listed(['mod wheel', 'foot controller']), scenes: listed(['off', 'scene 1', 'scene 2', 'between them, by the controller']), eqFreq: number(eqFreq, () => NaN),
};
{ // the frequencies are a list to choose from
  FORMATS.eqFreq = { options: (min, max) => range(max - min + 1).map((i) => [min + i, eqFreq(min + i)]) };
}

// ------------------------------------------------------------------ blocks: [offset, layout, least, most, start value, label, group, value text, more]
const offset = (at, label, group, min = 0) => [at, 0, min, 127, M, label, group, '64'], amount = (at, def, label, group, f = null, more = {}) => [at, 0, 0, 127, def, label, group, f, more], sw = (at, def, label, group, more = {}) => [at, 0, 0, 1, def, label, group, 'on', more];
const INIT_NAME = 'InitPerf';
function commonBlock({ knobs, arpeggios }) {
  const n = knobs.length, scene = (k) => range(n).map((i) => offset(10 + n * k + i, knobs[i], `Scene ${k + 1}`)), pair = 10 + 3 * n, sens = pair + 8, last = sens + 4;
  return [
    ...range(8).map((i) => [i, 0, 32, 127, INIT_NAME.charCodeAt(i)]), [8, 0, 0, 22, 0, 'Category', 'Performance', 'category'], amount(9, 100, 'Level', 'Performance'),
    ...scene(0), ...scene(1), ...range(n).map((i) => offset(10 + 2 * n + i, knobs[i], 'Knob positions')),
    ...range(4).flatMap((i) => [[pair + 2 * i, 0, 0, 3, i, `Layer ${i + 1}`, 'Assign 2', 'layer', { target: i }], [pair + 2 * i + 1, 0, 0, 29, 0, `Setting ${i + 1}`, 'Assign 2', 'assign2'], [sens + i, 0, 32, 96, M, `Depth ${i + 1}`, 'Assign 2', '64']]),
    [last, 0, 0, 29, 0, 'Setting', 'Assign 1', 'assign1'], [last + 1, 1, 0, 201, 101, 'Tempo', 'Arpeggiator', 'tempo', { help: '40 to 240, or MIDI: the tempo of the MIDI clock.' }], [last + 3, 0, 0, arpeggios - 1, 9, 'Type', 'Arpeggiator', 'arp'], [last + 4, 0, 0, 9, 7, 'Subdivide', 'Arpeggiator', 'subdivide'], [last + 5, 0, 0, 6, 0, 'Arpeggio', 'Arpeggiator', null, { arp: true }],
  ];
}
const DELAY = [3333, 1667, 5000, 5000, 74, 32];
const type = (at, def, label, group, slot) => [at, 1, 0, 0x3fff, def, label, group, null, { type: slot }];
const EFFECTS = [
  type(0, 1 << 7, 'Reverb type', 'Reverb and chorus', 'reverb'), type(2, 65 << 7, 'Chorus type', 'Reverb and chorus', 'chorus'), type(4, 5 << 7, 'Type', 'Variation effect', 'variation'),
  ...DELAY.map((v, i) => [6 + 2 * i, 1, 0, 0x3fff, v, `Parameter ${i < 5 ? i + 1 : 10}`, 'Variation effect', null, { fx: i < 5 ? i : 9 }]), [0x12, 0, 0, 127, M], offset(0x13, 'Foot controller depth', 'Variation effect'),
  amount(0x14, 0, 'Chorus to reverb', 'Reverb and chorus'), amount(0x15, 40, 'Reverb send of the layers with it', 'Variation effect', null, { now: true }), amount(0x16, 0, 'Chorus send of the layers with it', 'Variation effect', null, { now: true }),
];
const CONTROL = [
  offset(0, 'Cutoff', 'Mod wheel'), amount(1, 10, 'Pitch modulation', 'Mod wheel'), amount(2, 0, 'Filter modulation', 'Mod wheel'), [3, 0, 40, 88, 66, 'Pitch bend range', 'Pitch', '64'], offset(4, 'Cutoff', 'Foot controller'), [5, 0, 0, 0, 0], amount(6, 0, 'Filter modulation', 'Foot controller'), sw(7, 0, 'Portamento', 'Pitch'), amount(8, 0, 'Portamento time', 'Pitch'),
];
const layerBlock = ({ eq }) => [
  [0, 1, 0, 0x3fff, 0, 'Bank', 'Voice', null, { bank: true }], amount(2, 0, 'Program', 'Voice', null, { program: true }), [3, 0, 0, 1, 1, 'Mode', 'Voice', 'mono'], [4, 0, 40, 88, M, 'Note shift', 'Tuning', '64'], [5, 3, 0, 255, 128, 'Detune', 'Tuning', 'detune'], amount(7, 100, 'Volume', 'Voice'),
  amount(8, M, 'Velocity depth', 'Velocity and range'), offset(9, 'Velocity offset', 'Velocity and range'), amount(10, M, 'Pan', 'Voice', 'pan'), amount(11, 0, 'Note limit low', 'Velocity and range', 'note'), amount(12, 127, 'Note limit high', 'Velocity and range', 'note'),
  amount(13, 0, 'Chorus send', 'Effects'), amount(14, 40, 'Reverb send', 'Effects'), amount(15, 127, 'Variation effect', 'Effects', null, { send: true }), [16, 0, 0, 2, 2, 'Start', 'LFO', 'sync'],
  offset(17, 'Cutoff', 'Filter'), offset(18, 'Resonance', 'Filter', 1), offset(19, 'Attack time', 'Amplitude EG', 1), offset(20, 'Decay time', 'Amplitude EG', 1), offset(21, 'Release time', 'Amplitude EG', 1), sw(22, 1, 'Plays', 'Voice'),
  offset(23, 'Initial level', 'Pitch EG'), offset(24, 'Attack time', 'Pitch EG', 1), offset(25, 'Release time', 'Pitch EG', 1), offset(26, 'Release level', 'Pitch EG'), [27, 0, 1, 127, 1, 'Velocity limit low', 'Velocity and range'], [28, 0, 1, 127, 127, 'Velocity limit high', 'Velocity and range'],
  offset(29, 'Sustain level', 'Amplitude EG'), offset(30, 'Speed', 'LFO', 1), [31, 0, 0, 3, 3, 'Wave', 'LFO', 'wave'], [32, 0, 33, 95, M, 'Amplitude modulation', 'LFO', '64'], offset(33, 'Pitch modulation', 'LFO', 1), [34, 0, 49, 79, M, 'Filter modulation', 'LFO', '64'],
  offset(35, 'Attack time', 'Filter EG', 1), offset(36, 'Decay time', 'Filter EG', 1), offset(37, 'Sustain level', 'Filter EG'), offset(38, 'Release time', 'Filter EG', 1), offset(39, 'Attack level', 'Pitch EG'), offset(40, 'Decay time', 'Pitch EG', 1),
  ...(eq ? [offset(41, 'Bass gain', 'Equalizer'), offset(42, 'Treble gain', 'Equalizer'), [43, 0, 4, 40, 12, 'Bass frequency', 'Equalizer', 'eqFreq'], [44, 0, 28, 58, 54, 'Treble frequency', 'Equalizer', 'eqFreq']] : []),
];
function systemBlock({ knobs, curves, knobCc, foot, modes, maxCc }) {
  const n = knobs.length, sends = (at, def, label, max = 95) => [at, 0, 0, max, def, label, 'What the controllers send', 'cc'], k = 0x0f + n, [, fv] = foot;
  return [
    [0, 0, 0, 16, 0, 'Performance receive channel', 'MIDI', 'receive'], [4, 0, 0, 17, 16, 'Device number', 'MIDI', 'device', { help: 'This editor has to use the same one (or all). off: no SysEx at all.' }], [6, 0, 0, 3, PERFORM, 'Mode', 'Mode', null, { mode: modes }],
    [7, 0, 28, 100, M, 'Transpose', 'Keyboard', '64'], [8, 0, 0, curves - 1, 0, 'Velocity curve', 'Keyboard', 'curve'], amount(9, 0, 'Fixed velocity', 'Keyboard', 'fixed'), [10, 0, 0, 15, 0, 'Transmit channel', 'MIDI', 'channel'], sw(11, 1, 'Local control', 'MIDI'),
    sends(12, 1, 'Mod wheel', maxCc), sends(13, 16, 'Foot controller', maxCc), sends(14, fv, 'Foot volume', maxCc), ...range(n).map((i) => sends(0x0f + i, knobCc[i], knobs[i])), sends(k, 64, 'Footswitch', maxCc), [k + 1, 0, 0, 1, 0, 'Scene controller', 'Scenes', 'scene'], [k + 2, 0, 0, 3, 0, 'Scenes', 'Scenes', 'scenes'],
  ];
}

/**
 * U: { id, name, model: the model number of its own messages, X: its XG tables, D: its names, knobs: the names of the knobs, eq: true where a layer has an
 * equalizer, arpeggios, curves: how many of them, knobCc, foot, maxCc, modes: [[value, text]...], banks: [{ id: bank select LSB, label, high: added to the first
 * address byte (user banks), names (preset banks) }...], identity, unitSetup, coverage, bytes } -> { def, _test }
 */
export function csEditor(U) {
  const { id, name: NAME, X, D } = U, low = U.knobs.length > 6 ? ['600000', '600040', '600060'] : ['600000', '600030', '600050'], [COMMON, FX, CTRL] = low, LAYER = '600100', ordered = (r) => [...r].sort((a, b) => a[0] - b[0]);
  const rows = { [COMMON]: [1, commonBlock(U)], [FX]: [1, EFFECTS], [CTRL]: [1, CONTROL], [LAYER]: [LAYERS, layerBlock(U)], 500000: [1, systemBlock(U)] };
  const length = { [COMMON]: 28 + 3 * U.knobs.length, [FX]: 23, [CTRL]: 9, [LAYER]: U.eq ? 45 : 41, 500000: 18 + U.knobs.length }, USER_FX = 21; // a stored performance has no sends of the layers with the variation effect
  const blocks = Object.fromEntries(Object.entries(rows).map(([k, [n, r]]) => [k, [n, length[k], ordered(r)]]));
  const labels = Object.fromEntries(Object.entries(blocks).map(([k, [, , r]]) => [k, Object.fromEntries(r.filter((x) => x[5]).map((x) => [x[0].toString(16), [x[5], x[6], { ...(x[7] ? { f: x[7] } : {}), ...x[8] }]]))]));
  const F = motifFormat({ model: [U.model], nameLen: 8, map: { blocks, formats: FORMATS, UNUSED: {} }, labels, objects: { performance: { blocks: [COMMON, FX, CTRL, [LAYERS, [LAYER]]] }, system: { blocks: ['500000'] } } });
  const BLOCKS = F.KIND.performance.blocks, blockAt = (base, i = 0) => F.blockAt('performance', base, i), init = () => F.init('performance');

  // ---------------------------------------------------------------- its modes: Performance and Multi
  const NOW = new WeakMap(), elsewhere = (ctx, mode) => { const now = ctx?.data && NOW.get(ctx.data); return now !== undefined && now !== mode; };
  const toMode = (mode, ctx) => { if (ctx?.data) NOW.set(ctx.data, mode); return [F.change(ctx, MODE, [mode])]; };
  /** A change goes with its mode and the whole object when this editor put the unit in the other mode since: that dropped its edits. */
  const inMode = (mode, send, whole) => (p, v, d, ctx) => (elsewhere(ctx, mode) ? whole(d, ctx) : send(p, v, d, ctx));
  const WAIT = new WeakMap(), inTurn = (f) => (api, ...a) => { const p = (WAIT.get(api.g) ?? Promise.resolve()).then(() => f(api, ...a)); WAIT.set(api.g, p.catch(() => {})); return p; }; // reads that need different modes go one after the other

  // ---------------------------------------------------------------- memories
  const users = U.banks.filter((b) => b.high !== undefined), bankOf = (b) => U.banks.find((x) => x.id === b);
  /** The address of a block in a user memory. */
  const place = (b, high, slot) => (b.base === LAYER ? [0x71 + high + b.i, slot, 0] : [0x70 + high, slot, b.addr[2]]), size = (b, user) => (user && b.base === FX ? USER_FX : b.len);
  const addresses = (bank, slot) => BLOCKS.map((b) => (bank ? place(b, bank.high, slot) : b.addr));
  const messages = (d, ctx, bank = null, slot = 0) => BLOCKS.map((b, i) => F.bulk(ctx, addresses(bank, slot)[i], d.subarray(b.at, b.at + size(b, !!bank))));
  const WHERE = new Map([null, ...users].flatMap((bank) => BLOCKS.map((b) => { const [h, m, l] = bank ? place(b, bank.high, 0) : b.addr; return [`${h}/${bank ? '' : m}/${l}`, { bank, b }]; })));
  /** Where a dump of a performance belongs: { bank (null: the current performance), slot, b } or null. */
  function locate(x) {
    const at = x && (WHERE.get(`${x.addr[0]}/${x.addr[0] === 0x60 ? x.addr[1] : ''}/${x.addr[2]}`));
    return at && (x.data.length === size(at.b, !!at.bank) || x.data.length === at.b.len) ? { ...at, slot: at.bank ? x.addr[1] : 0 } : null;
  }
  /** The performances in messages: [{ bank, slot, data, msgs, whole }]. */
  function performancesIn(msgs) {
    const out = new Map();
    for (const raw of msgs) {
      const x = F.parseBulk(raw), at = locate(x);
      if (!at) continue;
      const k = `${at.bank?.id ?? ''}/${at.slot}`, o = out.get(k) ?? out.set(k, { bank: at.bank, slot: at.slot, data: init(), msgs: [], got: new Set() }).get(k);
      o.data.set(x.data.subarray(0, at.b.len), at.b.at); o.msgs.push(raw); o.got.add(at.b.at);
    }
    return [...out.values()].map((o) => ({ ...o, whole: o.got.size === BLOCKS.length }));
  }

  // ---------------------------------------------------------------- reading
  async function ask(api, list, take) {
    const got = [];
    for (const [addr, len] of list) {
      const r = await api.g.client.request(Uint8Array.from(F.ask(api.ctx, addr)), { match: (_m, raw) => { const x = F.parseBulk(raw); return !!x && x.addr.join() === addr.join() && len.includes(x.data.length); }, timeout: TIMEOUT }).catch((e) => { throw new Error(`No answer from the ${NAME}: check its device number and the MIDI connection. (${e.message})`); });
      got.push(r.raw ?? r);
    }
    return take(got);
  }
  const readPerformance = (api, bank = null, slot = 0) => ask(api, BLOCKS.map((b, i) => [addresses(bank, slot)[i], [size(b, !!bank), b.len]]), (got) => performancesIn(got)[0].data);
  const readCurrent = async (api) => { await api.send(toMode(PERFORM, api.ctx)); return readPerformance(api); };
  const readSystem = (api) => ask(api, [[[0x50, 0, 0], [length['500000']]]], (got) => { const d = Uint8Array.from(F.parseBulk(got[0]).data); if (api.ctx.data) NOW.set(api.ctx.data, d[6] === MULTI ? MULTI : d[6]); return d; });
  const select = (bank, i, ctx) => [[0xb0 | ctx.channel, 0, 63], [0xb0 | ctx.channel, 32, bank], [0xc0 | ctx.channel, i]];

  // ---------------------------------------------------------------- parameters of a performance
  const VOICES = [
    ...Object.entries(D.PRE).map(([lsb, s]) => [63, Number(lsb), `Performance voices ${lsb.padStart(2, '0')}`, new Map(pairs(s).map(([p, t]) => [p, t.replace(':', ' ')]))]),
    ...X.BANK_OPTIONS.map(([v, t]) => { const msb = v >> 7, lsb = v & 127; return [msb, lsb, `XG: ${t}`, new Map(X.voiceOptions(msb, lsb).map(([p, x]) => [p, x.slice(4)]))]; }),
  ];
  const BANKS = VOICES.map(([m, l, t]) => [m << 7 | l, t]), byBank = new Map(VOICES.map(([m, l, , n]) => [m << 7 | l, n])), voiceName = (bank, p) => byBank.get(bank)?.get(p) ?? '';
  const programs = (bank, now) => { const l = [...(byBank.get(bank) ?? range(128).map((i) => [i, '']))].sort((a, b) => a[0] - b[0]).map(([i, n]) => [i, `${number3(i)} ${n}`.trim()]); return l.some(([i]) => i === now) ? l : [...l, [now, number3(now)]]; };
  const typeAt = (slot, v) => X.EFFECT_TYPES[slot].find((t) => (t[0] << 7 | t[1]) === v) ?? null, typeOptions = (slot) => X.EFFECT_TYPES[slot].map((t) => [t[0] << 7 | t[1], t[2]]), startOf = (t, i) => (i < 10 ? t[6][2 * i] << 7 | t[6][2 * i + 1] : t[6][10 + i]);
  const fx = blockAt(FX), VARI = fx.at + 4;
  /** The settings a variation effect starts with. */
  function startEffect(d) {
    const t = typeAt('variation', readValue(d, VARI, 1));
    if (t) for (const [off, lay, , , , , , , x] of fx.rows) if (x?.fx !== undefined) writeValue(d, fx.at + off, lay, X.fxParam('variation', t, x.fx) ? startOf(t, x.fx) : 0);
    return d;
  }
  const TAB = { Performance: 'common', Arpeggiator: 'common', Pitch: 'common', 'Mod wheel': 'control', 'Foot controller': 'control', 'Assign 1': 'control', 'Assign 2': 'control', 'Scene 1': 'control', 'Scene 2': 'control', 'Knob positions': 'control' };
  const raw = F.params('performance', (b) => (b.base === LAYER ? { key: `l${b.i + 1}_`, section: `layer${b.i + 1}` } : b.base === FX ? { section: 'effects' } : {}));
  const params = raw.flatMap((p) => {
    const x = p.extra, q = { ...p, section: p.section ?? TAB[p.group] ?? 'common' }, at = (o) => p.block.at + o;
    if (x.type) return { ...q, options: typeOptions(x.type), control: 'list', relayout: true, dynamic: (d) => { const v = readValue(d, p.offset, 1); return typeAt(x.type, v) ? {} : { options: [...typeOptions(x.type), [v, `Type ${v >> 7}/${v & 127}`]] }; } };
    if (x.fx !== undefined) return { ...q, dynamic: (d) => { const t = typeAt('variation', readValue(d, VARI, 1)), r = t && X.fxParam('variation', t, x.fx); return r ? { hidden: false, label: r.label, min: r.min ?? 0, max: r.max ?? 127, options: r.options, format: r.format } : { hidden: true }; } };
    if (x.bank) return { ...q, options: BANKS, control: 'list', relayout: true, set: (d, v) => { writeValue(d, p.offset, 1, v); const l = programs(v, -1); if (byBank.get(v) && !byBank.get(v).has(d[at(2)])) d[at(2)] = l[0][0]; }, dynamic: (d) => { const v = readValue(d, p.offset, 1); return { options: byBank.has(v) ? BANKS : [...BANKS, [v, `Bank ${v >> 7}/${v & 127}`]] }; }, help: 'The performance voices are made for the performances; the others are the XG voices of Multi mode.' };
    if (x.program) return { ...q, options: programs(0, 0), control: 'list', dynamic: (d) => ({ options: programs(readValue(d, at(0), 1), d[p.offset]) }) };
    if (x.arp) return [ // one byte: how it runs, and the split
      { ...q, key: `${p.key}_run`, options: [[0, 'off'], [1, 'on'], [2, 'hold']], min: 0, max: 2, get: (d) => d[p.offset] & 3, set: (d, v) => { d[p.offset] = (d[p.offset] & ~3) | v; } },
      { ...q, key: `${p.key}_split`, label: 'Split at C3', options: [[0, 'on'], [1, 'off']], min: 0, max: 1, get: (d) => d[p.offset] >> 2 & 1, set: (d, v) => { d[p.offset] = (d[p.offset] & ~4) | v << 2; }, help: 'On: the arpeggio takes the keys below C3 only. The Data List gives this bit in the order on, off.' },
    ];
    if (p.group === 'Arpeggiator' && p.label === 'Type' && U.arpNamed) return { ...q, options: p.options.map(([v, t]) => [v, v < U.arpNamed ? t : `${v + 1} (not named in the Data List)`]) };
    if (x.send) return { ...q, options: [[0, 'off'], [1, 'on']], control: 'switch', min: 0, max: 1, get: (d) => (d[p.offset] ? 1 : 0), set: (d, v) => { d[p.offset] = v ? 127 : 0; } };
    if (x.now) return { ...q, help: `For the performance that plays: a user memory does not keep it (the ${NAME}'s Data List).` };
    if (x.target !== undefined) return { ...q, label: `Layer ${x.target + 1}` };
    return p.group === 'Performance' || p.options ? q : { ...q, ...(p.format && p.parse ? { control: 'text' } : {}) };
  });
  const LINKED = new Set(['Bank', 'Program']);
  function sendParam(p, _v, d, ctx) {
    const b = p.block, one = (o, n) => F.change(ctx, [b.addr[0], b.addr[1], b.addr[2] + o], Array.from(d.subarray(b.at + o, b.at + o + n)));
    if (b.base === LAYER && LINKED.has(p.label)) return [one(0, 1), one(1, 1), one(2, 1)];
    if (p.extra.type === 'variation') return [one(4, 2), ...fx.rows.filter((r) => r[8]?.fx !== undefined).map((r) => one(r[0], 2))];
    return one(p.off, p.size);
  }
  for (const p of params) if (p.extra.type === 'variation') p.after = (d) => { startEffect(d); };

  // ---------------------------------------------------------------- pages
  const T = csTranslator({ id, F, init, layerAt: (i) => blockAt(LAYER, i).at, commonAt: blockAt(COMMON).at, fxAt: fx.at, ctrlAt: blockAt(CTRL).at, VOICES, voiceName, typeOptions, startEffect });
  const sendWhole = (d, ctx) => [...toMode(PERFORM, ctx), ...messages(d, ctx)], sendName = F.nameChanges('performance');
  const byLabel = (ps, l) => ps.find((p) => p.label === l)?.key, envelope = (levels, more = {}) => ({ envelope: (ps) => ({ rates: ['Attack', 'Decay', 'Release'].map((l) => byLabel(ps, `${l} time`)), levels: levels.map((l) => (typeof l === 'number' ? l : byLabel(ps, l))), sustain: 1, ...more }) });
  const PERFORMANCE = {
    key: 'performance', page: 'Performance', icon: '\u25c6', label: 'Performance', size: F.KIND.performance.size, cols: 3, sectionLabel: 'Page',
    sections: tabs(['common', 'Common'], ...range(LAYERS).map((i) => [`layer${i + 1}`, `Layer ${i + 1}`]), ['effects', 'Effects'], ['control', 'Knobs and controllers']),
    init, params, sendParam: inMode(PERFORM, sendParam, sendWhole), category: T.category, note: `Live over MIDI: the performance that plays now. Read and Send put the ${NAME} in Performance mode.`,
    fetch: inTurn((api) => readCurrent(api)), toSyx: (d, ctx) => messages(d, ctx), fromSyx: (msgs) => performancesIn(msgs)[0]?.data ?? null,
    receive: (rawMsg, d) => { const m = F.parseChange(rawMsg); return m ? F.receive('performance', rawMsg, d) : null; },
    name: F.nameOf('performance'), setName: F.setName('performance'),
    nameField: { length: 8, label: 'Performance name', get: F.nameOf('performance'), set: F.setName('performance'), help: '8 characters: letters, digits, signs and spaces. The unit shows the category before the name.', send: (d, ctx, before) => (elsewhere(ctx, PERFORM) ? sendWhole(d, ctx) : sendName(d, ctx, before)) },
    sendAll: { label: `Send to ${NAME}`, title: 'Send the whole performance to what plays now (about 0.1 s); no memory is changed', memory: false, build: sendWhole },
    toCommon: T.toCommon, fromCommon: T.fromCommon,
    groupInfo: {
      'Amplitude EG': envelope([1, 'Sustain level', 0]), 'Filter EG': envelope([1, 'Sustain level', 0]), 'Pitch EG': { envelope: false }, 'Voice': { envelope: false },
      'Scene 1': { note: 'What the knobs do when SCENE 1 is on: offsets, 0 in the middle.' }, 'Assign 2': { note: `The knob ${U.knobs.at(-1)} moves up to four settings, each in one layer.` },
    },
    slots: {
      label: 'Performance', banks: U.banks.map((b) => [b.id, b.label]), count: () => 128, slotLabel: (_b, i) => number3(i), name: F.nameOf('performance'), writable: (b) => bankOf(b)?.high !== undefined, namesOnOpen: false,
      names: (b) => bankOf(b)?.names?.map((t) => t.replace(':', ' ')) ?? null,
      fetch: inTurn(async (api, b, i) => {
        const bank = bankOf(b);
        if (bank.high !== undefined) return readPerformance(api, bank, i);
        await api.send([...toMode(PERFORM, api.ctx), ...select(b, i, api.ctx)]);
        await new Promise((r) => { setTimeout(r, 300); });
        return readPerformance(api);
      }),
      store: (b, i, ctx, d) => messages(d, ctx, bankOf(b), i), recall: (b, i, ctx) => [...(elsewhere(ctx, PERFORM) ? toMode(PERFORM, ctx) : []), ...select(b, i, ctx)],
      note: () => `Play selects the performance on the ${NAME} (on its performance receive channel). A preset is read while it plays: edits not stored are lost.`,
    },
  };
  const systemParams = F.params('system').map((p) => (p.extra.mode ? { ...p, options: p.extra.mode, section: 'common', help: 'Performance: the Performance page. Multi: the pages Parts, Effects and Drum setup. A change of the mode drops edits that are not stored.' } : { ...p, section: 'common', ...(p.extra.help ? { help: p.extra.help } : {}), ...(!p.options && p.format && p.parse ? { control: 'text' } : {}) }));
  const wholeSystem = (d, ctx) => { if (ctx?.data) NOW.set(ctx.data, d[6]); return F.toMessages('system', ctx, d, null); };
  const SYSTEM = {
    key: 'system', page: 'System', icon: '\u2699', label: 'System', size: F.KIND.system.size, cols: 3, sectionLabel: 'Page', sections: tabs(['common', 'Settings']), autoLoad: true, mainlib: false, init: () => F.init('system'), params: systemParams, note: 'Live over MIDI.',
    sendParam: (p, v, d, ctx) => { if (p.extra.mode && ctx?.data) NOW.set(ctx.data, v); return F.sendParam(p, v, d, ctx); }, fetch: readSystem, toSyx: (d, ctx) => F.toMessages('system', ctx, d, null), fromSyx: (msgs) => { const x = msgs.map((m) => F.parseBulk(m)).find((m) => m?.addr.join() === '80,0,0' && m.data.length === length['500000']); return x ? x.data : null; },
    receive: (rawMsg, d) => F.receive('system', rawMsg, d), sendAll: { label: `Send to ${NAME}`, title: 'Send all system settings', memory: true, build: wholeSystem },
  };

  // ---------------------------------------------------------------- Multi mode: XG messages
  const XG = xgEditor({ X, name: NAME, labels: { system: 'XG system', effects: 'Multi effects', parts: 'Parts 1-16', drums: 'Drum setups 1-2' } });
  const inMulti = (key) => inTurn(async (api) => { if (elsewhere(api.ctx, MULTI) || !NOW.has(api.ctx.data ?? {})) { await api.send(toMode(MULTI, api.ctx)); await new Promise((r) => { setTimeout(r, api.g?.demo ? 0 : 500); }); } return XG.readObject(api, key); });
  const files = (key) => { const f = XG.files(key); return { ...f, sendAll: { ...f.sendAll, title: `Send them to the ${NAME} in Multi mode; it does not store them`, memory: false, build: (d, ctx) => [...(elsewhere(ctx, MULTI) || !NOW.has(ctx?.data ?? {}) ? toMode(MULTI, ctx) : []), ...f.sendAll.build(d, ctx)] } }; };
  const sendXg = (key) => { const f = files(key), whole = inMode(MULTI, X.sendParam, (d, ctx) => f.sendAll.build(d, ctx)); return (p, v, d, ctx) => (key === 'parts' && p.part >= LAYERS ? X.sendParam(p, v, d, ctx) : whole(p, v, d, ctx)); }; // parts 5-16 play in Performance mode too
  const LIVE = `Live over MIDI, in Multi mode. The ${NAME} does not store it: save it here. Entering Multi mode sets the unit to its XG start values.`;
  const xgPage = (key, page, icon, label, more) => ({ key, page, icon, label, size: X.INIT[key]().length, cols: 3, mainlib: false, init: X.INIT[key], params: X.PARAMS[key], fetch: inMulti(key), fetchOnOpen: false, sendParam: sendXg(key), note: LIVE, ...files(key), ...more });
  const MULTI_PAGES = [
    xgPage('parts', 'Parts', '\u25a6', 'Parts', {
      sections: range(X.PARTS).map((p) => ({ key: `p${p}`, label: X.partLabel(p) })), sectionLabel: 'Part',
      note: `${LIVE} Parts 5-16 also play beside a performance.`,
      multi: {
        page: 'MIDI channels', label: 'Parts', count: X.PARTS, section: (p) => `p${p}`, partLabel: X.partLabel,
        columns: [{ label: 'Channel', params: ['Channel'], role: 'channel' }, { label: 'Bank', params: ['Bank'] }, { label: 'Voice', params: ['Voice'], role: 'patch' }, { label: 'Volume', params: ['Volume'], role: 'level' }, { label: 'Pan', params: ['Pan'], role: 'pan' }, { label: 'Reverb', params: ['Reverb Send'], role: 'send' }, { label: 'Chorus', params: ['Chorus Send'], role: 'send' }, { label: 'Variation', params: ['Variation Send'], role: 'send' }, { label: 'Note shift', params: ['Note Shift'], role: 'keyShift' }],
      },
    }),
    xgPage('effects', 'Multi effects', '\u224b', 'Multi effects', { sections: [{ key: 'reverb', label: 'Reverb' }, { key: 'chorus', label: 'Chorus' }, { key: 'variation', label: 'Variation' }], sectionLabel: 'Effect' }),
    xgPage('drums', 'Drum setup', '\u25a4', 'Drum setups', { cols: 4, kit: XG.KIT, note: `${LIVE} For the parts with the mode Drum setup 1 or 2.` }),
  ];

  // ---------------------------------------------------------------- dumps, files, the definition
  const mine = (m) => { const x = F.parseBulk(m); return !!x && (!!locate(x) || x.addr[0] === 0x50); };
  const changed = (m) => { const x = F.parseChange(m); return !!x && (x.addr[0] === 0x50 || x.addr[0] === 0x60 || users.some((b) => x.addr[0] >= 0x70 + b.high && x.addr[0] <= 0x74 + b.high)); };
  const seconds = (messages(init(), {}, users[0]).reduce((a, m) => a + m.length + 8, 0)) / 3125;
  const fullDump = [
    { label: 'System', group: 'System', entry: 'System', seconds: 0.1, expect: 1, retry: 1, timeout: TIMEOUT, bytes: (ctx) => F.ask(ctx, [0x50, 0, 0]), accept: (m) => F.parseBulk(m)?.addr[0] === 0x50 },
    ...users.flatMap((bank) => range(128).map((i) => ({ label: `${bank.label} ${number3(i)}`, group: 'User performances', optional: true, entry: `Performances, ${bank.label}`, seconds, expect: BLOCKS.length, retry: 1, timeout: TIMEOUT, bytes: (ctx) => addresses(bank, i).map((a) => F.ask(ctx, a)), accept: (m) => { const at = locate(F.parseBulk(m)); return !!at && at.bank === bank && at.slot === i; } }))),
  ];
  function libraryItems(msgs) {
    const out = performancesIn(msgs).map((o) => ({ key: `performance-${o.bank ? `${o.bank.id}-${o.slot}` : 'edit'}`, label: o.bank ? `${o.bank.label} ${number3(o.slot)}` : 'Current performance', name: F.nameOf('performance')(o.data), object: 'performance', msgs: o.msgs, ...(o.bank ? { bank: o.bank.id, slot: o.slot } : {}) }));
    const system = msgs.filter((m) => F.parseBulk(m)?.addr[0] === 0x50), xg = msgs.filter((m) => X.isXg(m)), rest = msgs.filter((m) => !mine(m) && !X.isXg(m));
    if (system.length) out.push({ key: 'system', label: 'System', name: '', object: 'system', msgs: system });
    if (xg.length) out.push(...XG.libraryItems(xg).map((x) => ({ ...x, key: `xg-${x.key}`, object: ['parts', 'effects', 'drums'].includes(x.object) ? x.object : null })));
    if (rest.length) out.push({ key: 'other', label: 'Other messages', name: '', object: null, msgs: rest });
    return out;
  }
  const isOwn = (m) => mine(m) || changed(m);
  const def = {
    coverage: U.coverage, fromDocs: true, sysex: { manufacturer: [0x43], deviceIdDefault: 0 }, identity: { family: [0, 0x41], model: U.identity }, minGap: 5,
    gapAfter: (m) => (m[0] === 0xf0 && (m[2] & 0xf0) === 0x10 && m[3] === U.model && MODE.every((v, i) => m[4 + i] === v) ? 500 : m[0] === 0xf0 && !(m[2] & 0xf0) && m[3] === U.model && m[6] >= 0x70 ? 30 : 0), // time for a mode, and to store
    unitSetup: [
      { name: 'HOST SELECT', value: 'MIDI', where: 'the switch on the rear panel', need: 'everything this editor does over the MIDI connectors.', required: true },
      { name: 'Device No.', value: 'all, or this editor\'s device number', where: 'UTILITY, MIDI, DEVICE NO', need: 'everything this editor does.', required: true, more: 'off: no SysEx in or out.' },
      { name: 'Perf Rch', value: 'the channel of this editor', where: 'UTILITY, MIDI, RCV CH, layer A', when: 'for Play', need: 'Play in the performance list, and reading the presets.' },
    ],
    recognise: isOwn, isOwn: (m) => isOwn(m) || X.isXg(m), isRequest: (m) => m?.[0] === 0xf0 && m[1] === 0x43 && [0x20, 0x30].includes(m[2] & 0xf0) && [U.model, X.XG].includes(m[3]), neverSend: (m) => (X.isTestStart(m) ? `the message that starts the ${NAME}'s test program` : null),
    simulate: () => csSimulator({ U, F, X, MODE, BLOCKS, LAYER, FX, init, messages, users, addresses, locate, size, startEffect, blockAt, voices: VOICES, startXg: X.INIT }),
    requests: [{ label: 'System', bytes: (ctx) => F.ask(ctx, [0x50, 0, 0]) }, { label: 'Current performance', bytes: (ctx) => addresses(null, 0).map((a) => F.ask(ctx, a)) }],
    connectTasks: [{ label: `Following the ${NAME}`, run: XG.follow }], fullDump, libraryItems, objects: [PERFORMANCE, ...MULTI_PAGES, SYSTEM],
  };
  return { def, _test: { F, BLOCKS, messages, performancesIn, params, init, startEffect, blockAt, LAYER, COMMON, FX } };
}
