// Roland V71: the blocks of roland-v71-data.js as objects (kit, set list, trigger bank, setup) and their settings. A kit has 28 sounds (heads and rims) with three layers each on 14 pads, four
// buses with two effects each, overhead, room, reverb, bus reverb and kit resonance. The tabs show one sound, one layer and one bus at a time, chosen by `view` (kept here, not in the kit).
// Names of instruments and of the bus effects' settings: roland-v71-lists.js. The settings of V-Edit, compressors, room and reverb types stay numbers (NUMBERED).
import { readParam, writeParam } from '../../core/model/memmap.js';
import { noteName } from '../../core/music.js';
import { display } from './zencore-layout.js';
import { ascii, at, list, num, OTHERS, sentence, upTo } from './roland-td-vkit.js';
import { INSTRUMENTS, fxRows, fxText, groupOf, instrumentList } from './roland-v71-lists.js';
import { TEXTS, BLOCKS as ROWS, NUMBERED, DIGITAL } from './roland-v71-data.js';

export { ascii, at, num, OTHERS, upTo };
/** Block -> [bytes, rows], the numbered settings written out as rows too. */
export const BLOCKS = Object.fromEntries(Object.entries(ROWS).map(([k, [n, rows]]) => { const [name, o, count] = NUMBERED[k] ?? ['', 0, 0]; return [k, [n, [...rows, ...upTo(count).map((i) => [o + 4 * i, 4, `${name} ${i + 1}`, -20000, 20000, 'NUMBER'])]]]; }));
/** What the tabs show now. layer: 0-2 = A-C, 3 = the cross stick. digital: the digital pad whose own settings are shown, null: by the input. */
export const view = { head: 0, layer: 0, bus: 0, input: 0, digital: null };

// ------------------------------------------------------------------ names of the unit
export const PADS = ['KICK', 'SNARE', 'TOM1', 'TOM2', 'TOM3', 'TOM4', 'HI-HAT', 'CRASH1', 'CRASH2', 'RIDE', 'AUX1', 'AUX2', 'AUX3', 'AUX4'];
export const HEADS = ['KICK', ...PADS.slice(1).flatMap((p) => (p === 'RIDE' ? ['RIDE HEAD', 'RIDE EDGE', 'RIDE BELL'] : [`${p} HEAD`, `${p} RIM`]))];
export const SOUNDS = HEADS.length, BUSES = ['BUS A', 'BUS B', 'BUS C', 'BUS D'], LAYERS = ['LAYER A', 'LAYER B', 'LAYER C', 'CROSS STICK'];
export const PAD_OF = HEADS.map((h) => PADS.findIndex((p) => h === p || h.startsWith(`${p} `)));
const LAYER_KEYS = ['a', 'b', 'c', 'xstick'];
export const NAME = 16, SUB_NAME = 64;

// ------------------------------------------------------------------ layouts
/** Blocks one after the other. rows: [[struct, address, key, part]] */
function layout(kind, rows) {
  let off = 0;
  const blocks = rows.map(([struct, addr, key, part = null]) => { const b = { struct, key, part, addr, off, size: BLOCKS[struct][0] }; off += b.size; return b; });
  const index = new Map(blocks.map((b) => [`${b.key}/${b.part}`, b.off])), last = blocks.at(-1);
  return { kind, size: off, blocks, params: [], span: last.addr + last.size, request: last.addr + last.size, requests: blocks.map((b) => [b.addr, b.size]), at: (key, part = null) => index.get(`${key}/${part}`) };
}
const page = (hi, mid) => at(hi * 128 + mid); // xx yy 00
const layer = (key, start) => upTo(SOUNDS).map((i) => ['KitUnitLayer', start + at(2 * i), key, i]);
export const KIT = layout('kit', [
  ['KitCommon', 0, 'common'], ['KitMidi', page(0, 2), 'midi'], ['KitMasterComp', page(0, 4), 'comp'], ['KitMasterEQ', page(0, 5), 'eq'], ...upTo(8).map((i) => ['KitFx', page(0, 0x10 + 2 * i), 'fx', i]),
  ...upTo(SOUNDS).map((i) => ['KitUnitCommon', page(0, 0x20 + i), 'sound', i]), ['KitUnitLayer', page(0, 0x40), 'xstick'], ...layer('a', page(0, 0x50)), ...layer('b', page(1, 0x10)), ...layer('c', page(1, 0x50)),
  ...upTo(14).map((i) => ['KitPad', page(2, 0x10 + i), 'pad', i]), ...upTo(4).map((i) => ['KitBusSetup', page(2, 0x20 + i), 'bus', i]),
  ['KitRoom', page(2, 0x30), 'room'], ['KitOverhead', page(2, 0x50), 'overhead'], ['KitReverb', page(2, 0x70), 'reverb'], ['KitReverb', page(3, 0), 'busreverb'], ['KitResonance', page(3, 0x10), 'resonance'],
]);
export const SET_LIST = layout('setlist', [['SetListParams', 0, 'list']]);
export const TRIGGER = layout('trigger', [['TrigMisc', 0, 'misc'], ...upTo(14).map((i) => ['TrigAnalog', at(1 + i), 'analog', i]), ...upTo(14).map((i) => ['TrigDigital', at(0x0f + i), 'digital', i])]);
export const SETUP = layout('setup', [['SetupOutput', 0, 'out'], ['SetupControl', at(1), 'control'], ['Click', at(2), 'click'], ['SetupMisc', at(3), 'misc']]);
export const CURRENT = layout('current', [['Current', 0, 'current']]);

// ------------------------------------------------------------------ values as the unit shows them
const plus = (v) => (v > 0 ? `+${v}` : String(v)), textOf = (t) => (typeof t === 'number' ? TEXTS[t] : t);
const WORDS = {
  VOL: { format: (v) => (v < -600 ? '-INF' : `${v > 0 ? '+' : ''}${(v / 10).toFixed(1)} dB`) }, PAN: { format: (v) => (v ? `${v < 0 ? 'L' : 'R'}${Math.abs(v)}` : 'CENTER') }, ATTACK: { format: (v) => (v ? `${v}.0 ms` : '0.1 ms') },
  NOTE: { options: [...upTo(128).map((n) => [n, `${n} ${noteName(n)}`]), [128, 'OFF']], control: 'list' }, CH: { options: [...upTo(16).map((i) => [i, String(i + 1)]), [16, 'GLOBAL']], control: 'list' }, '+': { format: plus }, NUMBER: { input: 'number' }, KIT: {}, '': {},
};
function shape(text, lo, hi) {
  const t = textOf(text), x = WORDS[t] ?? display(t, lo, hi);
  return { min: lo, max: hi, ...x, ...(t === 'OFF|ON' ? { control: 'switch' } : x.options ? { control: 'list' } : {}) };
}
/** A first value of the editor's own for a setting: 0 or the middle where the text has one. No value of the unit. */
function first([, , name, lo, hi, text]) {
  const t = textOf(text), m = /^(-[\d.]+)~\+?([\d.]+)/.exec(t);
  if (t === 'VOL') return /Send/.test(name) ? -601 : 0;
  if (t === 'CH') return 16;
  if (t === 'NUMBER') return 0;
  if (name === 'Kit Tempo') return 1200;
  if (m) return Math.round(lo + (0 - m[1]) / (m[2] - m[1]) * (hi - lo));
  if (t.includes('|DEFAULT|')) return lo + t.split('|').indexOf('DEFAULT');
  if (t.startsWith('D100')) return 50;
  if (/Freq$/.test(name) && t.includes('kHz')) return t.split('|').indexOf(/Low/.test(name) ? '100 Hz' : /High/.test(name) ? '8 kHz' : '1 kHz');
  if (/ Q$/.test(name)) return 1;
  if (/^(Inst Decay|Velocity Upper|Sensitivity)$/.test(name)) return name === 'Sensitivity' ? 31 : hi;
  if (name === 'Global Sens') return 1;
  return lo <= 0 && hi >= 0 ? 0 : lo;
}
/** One row as a parameter. base: where its block starts in the object, a number or (data) -> number. where(d): [flat offset, bytes] for the message. */
function field(row, base, more) {
  const [o, n, , lo, hi, text] = row, own = n > 1 ? { nibbles: n } : { size: 1 };
  const p = { ...shape(text, lo, hi), ...own, ...(lo < 0 ? { signed: true } : {}), offset: typeof base === 'number' ? base + o : 0, ...more };
  if (typeof base === 'number') return { ...p, where: () => [base + o, n] };
  const bytes = { ...own, signed: lo < 0, min: lo, max: hi };
  return { ...p, get: (d) => readParam(d, { ...bytes, offset: base(d) + o }), set: (d, v) => { writeParam(d, { ...bytes, offset: base(d) + o }, v); }, where: (d) => [base(d) + o, n] };
}
export const bytesOf = (o, n) => ({ offset: o, ...(n > 1 ? { nibbles: n } : { size: 1 }), signed: true, min: -65536, max: 65535 });
export const put = (d, o, n, v) => { writeParam(d, { ...bytesOf(o, n), signed: v < 0 }, v); };
/** [offset, bytes] of a setting by its name in the document. */
export const slot = (struct, name) => { const r = BLOCKS[struct][1].find((x) => x[2] === name); if (!r) throw new Error(`V71: no field ${struct} ${name}`); return r; };
const startAll = (L) => { const d = new Uint8Array(L.size); for (const b of L.blocks) for (const r of BLOCKS[b.struct][1]) put(d, b.off + r[0], r[1], first(r)); return d; };
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
const pick = (key, label, options, name, help, section, group = label) => ({ key, label, group, section, offset: 0, size: 1, options: list(options), control: 'list', relayout: true, local: true, help, get: () => view[name], set: (_d, v) => { view[name] = v; } });

/**
 * All settings of a block. base as in field(). card(name) -> [card, label] or [card, label, help]: where each one goes. more: { document name: extra properties }.
 * Setting names of the document that only number something stay as they are.
 */
const block = (struct, base, section, prefix, card, more = {}) => BLOCKS[struct][1].map((r) => {
  const [group, label = sentence(r[2]), help] = card(r[2]);
  return field(r, base, { key: prefix + slug(r[2]), label, group, section, ...(help ? { help } : {}), ...more[r[2]] });
});

// ------------------------------------------------------------------ the kit
const head = () => view.head, soundAt = () => KIT.at('sound', head()), padAt = () => KIT.at('pad', PAD_OF[head()]), fxAt = (i) => () => KIT.at('fx', 2 * view.bus + i), layerAt = () => (view.layer === 3 ? KIT.at('xstick') : KIT.at(LAYER_KEYS[view.layer], head()));
export const COLUMNS = [['bank', 'Bank', 'Of the instrument on layer A. 0: the built-in instruments'], ['inst', 'Instrument', 'On layer A. In other banks a number, as the V71 stores it'], ['level', 'Volume'], ['overhead', 'Overhead'], ['room', 'Room'], ['reverb', 'Reverb'], ['resonance', 'Resonance']];
const GRID = { level: 'Volume', overhead: 'Overhead Send Level', room: 'Room Send Level', reverb: 'Reverb Send Level', resonance: 'Kit Resonance Send Level' };

/** The instrument of a layer at offset o: its bank and number. Bank 0 is taken for the built-in instruments; no document prints it. */
export const instAt = (d, o) => ({ bank: readParam(d, bytesOf(o + 5, 4)) & 0xffff, inst: readParam(d, bytesOf(o + 1, 4)) & 0xffff });
export const instName = ({ bank, inst }) => (bank === 0 && INSTRUMENTS[inst]) || `Bank ${bank}, instrument ${inst}`;
/** Bank and number of an instrument: sent together, then the unit is asked for what it set with them. */
function instParams(base, more, prefix) {
  const at0 = (d) => (typeof base === 'number' ? base : base(d));
  const named = { dynamic: (d) => { const { bank, inst } = instAt(d, at0(d)); return bank ? {} : { options: instrumentList(inst), control: 'list', input: undefined }; } };
  return [['Inst Bank', 'bank', 'Bank', '0: the built-in instruments (not checked on a unit). Expansions and user samples have other numbers'], ['Instrument', 'inst', 'Instrument', 'The V71 may set other values with it: they are read again']].map(([n, k, label, help]) => ({
    ...field(slot('KitUnitLayer', n), base, { key: prefix + k, label, input: 'number', help, relayout: true, ...(k === 'inst' ? named : {}), ...more }),
    where: (d) => [(typeof base === 'number' ? base : base(d)) + 1, 8], ask: (d) => [typeof base === 'number' ? base : base(d)],
  }));
}

const PART = { Transient: 'transient', EQ: 'equalizer', Comp: 'compressor' }, FILTER = /^Filter (\d)-([AB]) (.*)$/;
/** The cards of overhead, room, reverb and resonance: "Pre Comp Gain" is Gain on the card "Room pre compressor". */
const stage = (what, names = {}) => (n) => {
  const m = /^(Pre|Post) (Transient|EQ|Comp) (.*)$/.exec(n), f = FILTER.exec(n), side = m && /^Side (.*)$/.exec(m[3]);
  if (side) return [`${what} side equalizer`, sentence(side[1])];
  if (m) return [`${what} ${m[1].toLowerCase()} ${PART[m[2]]}`, sentence(m[3])];
  if (f) return [`${what} filter ${f[1]}`, `${f[2]} ${f[3].toLowerCase().replace(/^q$/, 'Q')}`];
  return / Parameter \d+$/.test(n) ? [`${what} parameters`, n.replace(/^.* (Parameter)/, '$1')] : [what, names[n] ?? sentence(n)];
};
const switchTo = (what) => ({ [`${what} Switch`]: 'Switch' });
/** Where a send level of the kit into a bus goes, on the page of what is sent. */
const busSend = (what, section, name = what) => [['Bus Select', 'to', 'Send to bus'], ['Bus Send Level', 'send', 'Bus send level']].map(([n, k, label]) => field(slot('KitCommon', n === 'Bus Select' ? `${name} Send Bus Select` : `${name} ${n}`), KIT.at('common'), { key: `${section}.${k}.${slug(name)}`, label, group: what, section }));

const KIT_CARD = (n) => {
  if (n === 'Volume') return ['Kit', 'Volume'];
  if (/^Kit (Image|Name Size|Phrase|Tempo Switch|Tempo|Favorite Switch)$/.test(n)) return ['Kit', { 'Kit Name Size': 'Name size', 'Kit Tempo Switch': 'Use kit tempo', 'Kit Favorite Switch': 'Favorite', 'Kit Phrase': 'Phrase' }[n] ?? sentence(n.slice(4))];
  if (n === 'Kit Color') return ['Kit', 'Color'];
  if (/^(Red|Green|Blue)$/.test(n)) return ['Kit', n, 'For the color CUSTOM'];
  if (n === 'Closed Pedal Volume' || n.startsWith('HH ')) return ['Hi-hat', n.startsWith('HH') ? 'Open / closed balance' : 'Closed pedal volume', n.startsWith('HH') ? 'Below 0 the open hi-hat is softer than the closed one, above 0 louder' : undefined];
  if (/Control$/.test(n)) return ['Strainer lever effects', n.replace(/^Strainer Lever (.*) Control$/, '$1').replace('Kit Reso', 'Kit resonance').replace('BUS Reverb', 'Bus reverb'), 'What the lever switches when its function is FX CONTROL'];
  if (n.startsWith('Strainer')) return ['Snare strainer', n.slice(9)[0] + n.slice(10).toLowerCase()];
  return ['Snare', { 'Analog XStick': 'Analog cross stick', 'Brush Switch': 'Brushes', 'Snare Throw Sound': 'Throw sound', 'Snare Throw Volume': 'Throw volume', 'Snare Buzz Switch': 'Buzz', 'Snare Buzz Volume': 'Buzz volume' }[n]];
};
const ELSEWHERE = /^(Overhead Template|Bus-|(Room|Overhead|Reverb|Kit Resonance) (Send Bus Select|Bus Send Level))/;
const SOUND_CARD = (n) => {
  const eq = /^Pad EQ (.*)$/.exec(n);
  if (eq) return ['Equalizer', sentence(eq[1])];
  if (/^(Mute|Pedal Bend|Position|Snare Buzz|Buzz)/.test(n)) return ['Control', sentence(n), /^Mute Group Send/.test(n) ? 'A hit stops the sounds that receive this group' : n === 'Pedal Bend Range' ? 'Pitch change in semitones with the hi-hat pedal' : undefined];
  if (/Send|Output/.test(n)) return ['Sends', n === 'Bus Send Level' ? 'Bus send level' : sentence(n)];
  return ['Mix', sentence(n), n === 'Layer Mode' ? 'MIX: all layers. VELOCITY: by the force of the hit. HI-HAT: by the pedal' : n === 'Minimum Volume' ? 'Raises the softest hits; the strongest stay as they are' : undefined];
};
const PAD_CARD = (n) => {
  const c = /^Pad Comp (.*)$/.exec(n);
  if (n.startsWith('Template')) return ['Pad compressor', 'Template'];
  if (c) return /^Parameter/.test(c[1]) ? ['Pad compressor parameters', c[1]] : ['Pad compressor', sentence(c[1])];
  return ['Whole pad', { 'Bus Send Head/Rim': 'Bus send by', 'Pad Side Chain Control': 'Side chain to' }[n] ?? sentence(n)];
};
const LAYER_CARD = (n) => {
  if (/^V-EDIT/.test(n)) return ['V-Edit', n.replace('V-EDIT ', '')];
  if (/Transient/.test(n)) return ['Transient', n === 'User Sample Transient Type' ? 'Type for user samples' : sentence(n.replace('Transient ', '')), n === 'User Sample Transient Type' ? 'Built-in instruments have their own' : n === 'Transient Attack Type' ? 'NORMAL: the same for all hits. WIDE1 and WIDE2: soft hits get less of the attack effect' : undefined];
  if (n.startsWith('Layer EQ ')) return ['Layer equalizer', sentence(n.slice(9))];
  if (/^(Velocity|Dynamics|Threshold)/.test(n)) return ['Velocity', { 'Velocity Lower': 'Lowest', 'Velocity Upper': 'Highest', 'Velocity Fade In Sens': 'Fade in', 'Velocity Fade Out Sens': 'Fade out' }[n] ?? n];
  return ['Instrument', { 'Inst Switch': 'Switch', 'Inst Pitch': 'Pitch', 'Inst Decay': 'Decay', 'Inst Pitch Sweep': 'Pitch sweep' }[n] ?? sentence(n), n === 'Inst Pitch' ? 'In cents' : undefined];
};
/** Setting i of a bus effect whose block starts at base(d), as its type names and scales it. Hidden: numbers the type does not use, and the time or the note length by its sync switch. */
const fxValue = (d, o, i) => readParam(d, bytesOf(o + 2 + 4 * i, 4));
const fxSetting = (base, i) => ({ dynamic: (d) => {
  const o = base(d), rows = fxRows(d[o]);
  if (!rows) return {};
  if (!rows[i]) return { hidden: true };
  const [label, text, min, max] = rows[i], m = /^(.*?)\s*\((note|Hz|msec)\)$/.exec(label), k = m ? rows.findIndex((r) => r[0] === `${m[1]} (sync sw)`) : -1;
  const s = display(fxText(text), min, max);
  return { label, min, max, input: undefined, ...s, ...(s.options?.at(-1)[0] > max ? { options: s.options.filter(([v]) => v <= max) } : {}), ...(fxText(text) === 'OFF|ON' ? { control: 'switch' } : {}), hidden: k >= 0 && (fxValue(d, o, k) === 1) !== (m[2] === 'note') };
} });
const again = (base) => ({ relayout: true, ask: (d) => [base(d)] }); // the unit may set other values of the block with it
const comp = (type, base) => Object.fromEntries([['STANDARD', 0], ['FETCOMP-76', 1]].map(([t, i]) => [`Template (Type: ${t})`, { ...again(base), dynamic: (d) => ({ hidden: d[base(d) + type] !== i }) }]));

function kitParams() {
  const out = [], C = KIT.at('common'), common = (n, more) => field(slot('KitCommon', n), C, more);
  // the pads side by side
  upTo(SOUNDS).forEach((s) => {
    const more = { group: HEADS[s], section: 'pads' };
    out.push(...instParams(KIT.at('a', s), more, `p${s}.`), ...Object.entries(GRID).map(([k, n]) => field(slot('KitUnitCommon', n), KIT.at('sound', s), { key: `p${s}.${k}`, label: COLUMNS.find((c) => c[0] === k)[1], ...more })));
  });
  // one pad and one layer
  const sound = 'The sound that the Pad and Layers tabs show';
  out.push(pick('pad', 'Pad', HEADS, 'head', sound, 'pad'), ...block('KitUnitCommon', soundAt, 'pad', 'pad.', SOUND_CARD), ...block('KitPad', padAt, 'pad', 'whole.', PAD_CARD, { 'Pad Comp Type': again(padAt), ...comp(slot('KitPad', 'Pad Comp Type')[0], padAt) }));
  out.push(pick('layerpad', 'Pad', HEADS, 'head', sound, 'layers', 'Layer'), pick('layer', 'Layer', LAYERS, 'layer', 'The kit has one cross stick, whatever pad is chosen', 'layers', 'Layer'));
  const L = block('KitUnitLayer', layerAt, 'layers', 'layer.', LAYER_CARD);
  out.push(L[0], ...instParams(layerAt, { group: 'Instrument', section: 'layers' }, 'layer.'), ...L.filter((p, i) => i && !/^layer\.(instrument|inst_bank)$/.test(p.key)));
  // the kit
  const tempo = C + slot('KitCommon', 'Kit Tempo Switch')[0], color = C + slot('KitCommon', 'Kit Color')[0], custom = { dynamic: (d) => ({ hidden: d[color] !== 10 }) };
  const all = block('KitCommon', C, 'kit', '', KIT_CARD, { 'Kit Tempo Switch': { relayout: true }, 'Kit Tempo': { dynamic: (d) => ({ hidden: !d[tempo] }) }, 'Kit Color': { relayout: true }, Red: custom, Green: custom, Blue: custom });
  BLOCKS.KitCommon[1].forEach((r, i) => { if (!ELSEWHERE.test(r[2])) out.push(all[i]); });
  // the buses, one at a time
  out.push(pick('bus', 'Bus', BUSES, 'bus', 'The bus that this tab shows', 'buses'));
  for (const [i, b] of ['A', 'B', 'C', 'D'].entries()) for (const [n, label] of [[`Bus-${b} Output`, 'Output'], [`Bus-${b} Send Level`, 'Send level'], [`Bus-${b} Reverb Send`, 'Bus reverb send']]) if (b !== 'D' || label === 'Bus reverb send') out.push(common(n, { key: slug(n), label, group: 'Bus', section: 'buses', dynamic: () => ({ hidden: view.bus !== i }) }));
  upTo(2).forEach((i) => out.push(...block('KitFx', fxAt(i), 'buses', `fx${i + 1}.`, (n) => [`FX${i + 1}`, n.replace(/^(Bus Fx|FX) /, '')], { 'Bus Fx Type': again(fxAt(i)), ...Object.fromEntries(upTo(32).map((k) => [`FX Parameter ${k + 1}`, fxSetting(fxAt(i), k)])) })));
  out.push(...block('KitBusSetup', () => KIT.at('bus', view.bus), 'buses', 'bus.', (n) => { const m = /^FX(\d) Side Chain (Pre-Gate )?(.*)$/.exec(n); return m ? [`FX${m[1]} side chain`, `${m[2] ? 'Pre-gate ' : ''}${m[2] ? sentence(m[3]).toLowerCase() : m[3]}`] : ['Bus', 'Level']; }));
  // ambience
  const type = (b, n) => ({ [n]: again(() => KIT.at(b)) });
  out.push(common('Overhead Template', { key: 'overhead.template', label: 'Template', group: 'Overhead', section: 'overhead', ask: () => [KIT.at('overhead')] }), ...block('KitOverhead', KIT.at('overhead'), 'overhead', 'overhead.', stage('Overhead', switchTo('Overhead'))), ...busSend('Overhead', 'overhead'));
  out.push(...block('KitRoom', KIT.at('room'), 'room', 'room.', stage('Room', switchTo('Room')), type('room', 'Type')), ...busSend('Room', 'room'));
  out.push(...block('KitReverb', KIT.at('reverb'), 'reverb', 'reverb.', stage('Reverb', { ...switchTo('Reverb'), ReverbType: 'Type' }), type('reverb', 'ReverbType')), ...busSend('Reverb', 'reverb'), ...block('KitReverb', KIT.at('busreverb'), 'reverb', 'busreverb.', stage('Bus reverb', { ...switchTo('Reverb'), ReverbType: 'Type' }), type('busreverb', 'ReverbType')));
  out.push(...block('KitResonance', KIT.at('resonance'), 'resonance', 'resonance.', stage('Resonance'), type('resonance', 'Drums Type')), ...busSend('Resonance', 'resonance', 'Kit Resonance'));
  // master
  const K = () => KIT.at('comp');
  out.push(...block('KitMasterComp', KIT.at('comp'), 'master', 'mcomp.', (n) => (/^Comp Parameter/.test(n) ? ['Kit compressor parameters', n.slice(5)] : ['Kit compressor', n.startsWith('Template') ? 'Template' : n.replace(/^Kit Comp /, '')]), { 'Kit Comp Type': again(K), ...comp(1, K) }));
  out.push(...block('KitMasterEQ', KIT.at('eq'), 'master', 'meq.', (n) => (/^Side /.test(n) ? ['Side equalizer', sentence(n.slice(5))] : ['Kit equalizer', sentence(n.replace(/^Kit EQ /, ''))])));
  // MIDI
  for (const pad of PADS) for (const r of BLOCKS.KitMidi[1]) {
    const m = /^(Note|Gate Time|Channel) (Hi-Hat|Hh|[A-Z][a-z]+\d?) ?(.*)$/.exec(r[2]);
    if (m[2].replace('Hh', 'Hi-Hat').toUpperCase() !== pad) continue;
    const kind = sentence(m[1]).toLowerCase(), of = sentence(m[3].replace('XStick', 'cross stick').replace(/^Rim$/, pad === 'RIDE' ? 'Edge' : 'Rim'));
    out.push(field(r, KIT.at('midi'), { key: `midi.${slug(r[2])}`, label: of ? `${of[0].toUpperCase()}${of.slice(1)} ${kind}` : kind[0].toUpperCase() + kind.slice(1), group: `MIDI ${pad}`, section: 'midi' }));
  }
  const mayHide = out.filter((p) => p.dynamic && !p.local), hidden = (d) => mayHide.filter((p) => p.dynamic(d).hidden).map((p) => p.where(d)); // the tempo, the other templates, the other buses
  const shows = { sound: () => view.head, a: () => (view.layer === 0 ? view.head : -1), b: () => (view.layer === 1 ? view.head : -1), c: () => (view.layer === 2 ? view.head : -1), xstick: () => (view.layer === 3 ? null : -1), pad: () => PAD_OF[view.head], bus: () => view.bus };
  out.push(rest(KIT, 'pads', () => KIT.blocks.filter((b) => (b.key === 'fx' ? b.part >> 1 !== view.bus : shows[b.key] ? shows[b.key]() !== b.part : false)), { a: [1, 9], sound: [2, 6, 35, 51] }, hidden));
  return out;
}

/** The fields of the blocks that no tab shows now, for undo and redo only (never drawn: its section is none of the page's; no label, so the search leaves it out). skip: { block key: [from, to, ...] } offsets that other parameters carry. hidden(d): [offset, bytes] of settings that are hidden for now. */
function rest(L, name, blocks, skip = {}, hidden = () => []) {
  let to = null;
  const fields = (b) => BLOCKS[b.struct][1].map((r) => [r[0], r[1]]).concat(b.struct === 'TrigDigital' ? upTo(8).map((i) => [12 + 2 * i, 2]) : []).filter(([o]) => { const x = skip[b.key] ?? []; for (let i = 0; i < x.length; i += 2) if (o >= x[i] && o < x[i + 1]) return false; return true; });
  const all = (d) => blocks().flatMap((b) => fields(b).map(([o, n]) => [b.off + o, n])).concat(hidden(d));
  const differs = (a, d, o, n) => { for (let i = 0; i < n; i++) if (a[o + i] !== d[o + i]) return true; return false; };
  return {
    key: `other.${name}`, label: '', group: OTHERS, section: OTHERS, offset: 0, min: 0, max: 0x7fffffff, local: true, others: true,
    get: (d) => { let h = 7; for (const [o, n] of all(d)) for (let i = 0; i < n; i++) h = (h * 31 + d[o + i]) % 0x7fffffff; return h; },
    set: (d) => { if (to?.length === d.length) for (const [o, n] of all(to)) for (let i = 0; i < n; i++) d[o + i] = to[o + i]; },
    changed(d, from) { to = d; return from ? all(d).filter(([o, n]) => differs(d, from, o, n)) : []; },
  };
}
/** Instruments of a new kit, one for each sound: the editor's own choice. */
const FIRST_INST = [1, 37, 38, 90, 91, 94, 95, 98, 99, 100, 101, 147, 148, 184, 185, 202, 203, 161, 162, 163, 206, 207, 212, 213, 228, 227, 232, 235], FIRST_XSTICK = 58;
/** Notes for a new kit: the General MIDI ones, then the free ones around them. */
export const GM_NOTES = [36, 38, 40, 48, 50, 45, 47, 43, 58, 41, 39, 46, 26, 49, 55, 57, 52, 51, 59, 53, 27, 28, 29, 30, 31, 32, 33, 34];
/** Where the note of each sound lies in the block KitMidi (the hi-hat: open). */
export const NOTE_AT = HEADS.map((h) => slot('KitMidi', `Note ${h.toLowerCase().replace(/(^|[ -])[a-z]/g, (c) => c.toUpperCase()).replace('Hi-Hat', 'Hi-Hat Open').replace('Ride Edge', 'Ride Rim')}`)[0]);
KIT.params = kitParams();
KIT.init = () => {
  const d = startAll(KIT);
  d.fill(32, 0, NAME + SUB_NAME);
  upTo(SOUNDS).forEach((s) => { d[KIT.at('a', s)] = 1; put(d, KIT.at('a', s) + 1, 4, FIRST_INST[s]); put(d, KIT.at('midi') + NOTE_AT[s], 4, GM_NOTES[s]); });
  put(d, KIT.at('xstick') + 1, 4, FIRST_XSTICK);
  for (const [n, v] of [['Snare Brush', 38], ['Snare XStick', 37], ['Hi-Hat Close Head', 42], ['Hi-Hat Close Rim', 42], ['Hi-Hat Closed Pedal', 44]]) put(d, KIT.at('midi') + slot('KitMidi', `Note ${n}`)[0], 4, v);
  return d;
};
/** The group of the instrument on the layer shown, null: not a built-in one. */
export const editGroup = (d) => { const { bank, inst } = instAt(d, layerAt()); return bank ? null : groupOf(inst); };
export const typeNow = (d, key) => readParam(d, KIT.byKey.get(key));
/** Was this kit never read from a V71? Then the numbered settings of V-Edit are all 0. */
export const ownKit = (d) => LAYER_KEYS.slice(0, 3).every((k) => upTo(SOUNDS).every((s) => { const o = KIT.at(k, s); return d.subarray(o + 49, o + 209).every((v) => !v); }));

// ------------------------------------------------------------------ names
const plainName = (o, n) => [(d) => String.fromCharCode(...d.subarray(o, o + n)).replace(/[^\x20-\x7e]/g, ' ').trimEnd(), (d, s) => { for (let i = 0; i < n; i++) { const c = s.charCodeAt(i); d[o + i] = ascii(c) ? c : 32; } return d; }];
const splitName = (n) => [(d) => String.fromCharCode(...upTo(n).map((i) => (d[2 * i] & 15) * 16 + (d[2 * i + 1] & 15))).replace(/[^\x20-\x7e]/g, ' ').trimEnd(), (d, s) => { for (let i = 0; i < n; i++) { const c = s.charCodeAt(i), v = ascii(c) ? c : 32; d[2 * i] = v >> 4; d[2 * i + 1] = v & 15; } return d; }];
export const [kitName, setKitName] = plainName(0, NAME), [subName, setSubName] = plainName(NAME, SUB_NAME), [splitText, setSplitText] = splitName(NAME);

// ------------------------------------------------------------------ set lists
const kitList = (ctx) => [[-1, 'END'], ...upTo(200).map((k) => { const n = String(ctx?.names?.kit?.get?.(`0:${k}`) ?? '').trim(); return [k, `${num(k + 1)}${n ? ` ${n}` : ''}`]; })];
SET_LIST.params = BLOCKS.SetListParams[1].map((r, i) => field(r, 0, { key: `step${i + 1}`, label: `Step ${i + 1}`, group: 'Steps', options: kitList(), control: 'list', dynamic: (_d, ctx) => ({ options: kitList(ctx) }) }));
SET_LIST.init = () => { const d = setSplitText(new Uint8Array(SET_LIST.size), ''); for (const [o] of BLOCKS.SetListParams[1]) put(d, o, 4, -1); return d; };

// ------------------------------------------------------------------ trigger banks
const TRIG_CARD = (n) => [/^(Trig Type|Sensitivity|Rim Gain|Threshold|Curve|Head\/Rim Adjust)$/.test(n) ? 'Basic' : 'Advanced', { 'Trig Type': 'Pad type', 'Head/Rim Adjust': 'Head / rim adjust', 'Ext Noise Cancel': 'External noise cancel', 'Position Head': 'Position on the head', 'Position Rim': 'Position on the rim' }[n] ?? sentence(n),
  { Threshold: 'Softer hits than this do not sound', Curve: 'How the volume follows the force', 'Mask Time': 'A second hit within it is left out' }[n]];
const DIGITAL_PADS = Object.keys(DIGITAL), usualPad = { 6: 'VH-14D', 9: 'CY-18DR' };
export const digitalNow = () => view.digital ?? usualPad[view.input] ?? DIGITAL_PADS[0];
function triggerParams() {
  const out = [], input = (key, section, group) => ({ ...pick(key, 'Input', PADS, 'input', 'The trigger input that the Analog and Digital tabs show', section, group), set: (_d, v) => { view.input = v; view.digital = null; } });
  const analog = () => TRIGGER.at('analog', view.input), digital = () => TRIGGER.at('digital', view.input);
  out.push(input('input', 'inputs', 'Input'), ...block('TrigAnalog', analog, 'inputs', 'a.', TRIG_CARD, { 'Trig Type': { ask: () => [analog()] } }));
  out.push(input('dinput', 'digital', 'Digital input'), ...block('TrigDigital', digital, 'digital', 'd.', (n) => { const [c, ...r] = TRIG_CARD(n); return [`Digital ${c.toLowerCase()}`, ...r]; }));
  out.push({ key: 'd.pad', label: 'Digital pad', group: 'Digital pad', section: 'digital', offset: 0, size: 1, options: list(DIGITAL_PADS), control: 'list', relayout: true, local: true, help: 'The settings below mean something else on each pad. The V71 does not say over MIDI which one is connected', get: () => DIGITAL_PADS.indexOf(digitalNow()), set: (_d, v) => { view.digital = DIGITAL_PADS[v]; } });
  for (const [pad, rows] of Object.entries(DIGITAL)) for (const r of rows) out.push(field(r, digital, { key: `d.${slug(pad)}.${slug(r[2])}`, label: sentence(r[2]).replace('XStick detect sens', 'Cross stick sensitivity').replace(/ sens$/, ' sensitivity').replace('LR', 'left / right'), group: 'Digital pad', section: 'digital', dynamic: () => ({ hidden: digitalNow() !== pad }) }));
  out.push(rest(TRIGGER, 'inputs', () => TRIGGER.blocks.filter((b) => b.part !== null && b.part !== view.input)));
  return [...out, ...block('TrigMisc', TRIGGER.at('misc'), 'bank', 'b.', (n) => {
    const x = /^(.*) XTalk Cancel$/.exec(n), h = /^HI-HAT (.*)$/.exec(n);
    return x ? ['Crosstalk cancel', x[1], `How much a hit elsewhere is kept out of ${x[1]}`] : h ? ['Hi-hat', h[1].replace('Foot Splash Sens', 'foot splash sensitivity').replace('Pressure Sens', 'pressure sensitivity').replace('Noise Cancel', 'noise cancel').replace('Offset', 'offset').replace('CC MAX', 'Largest pedal CC')] : ['Bank', { 'Analog XStick Threshold': 'Cross stick threshold', 'Global Sens': 'Global sensitivity' }[n]];
  })];
}
TRIGGER.params = triggerParams();
TRIGGER.init = () => setSplitText(startAll(TRIGGER), '');

// ------------------------------------------------------------------ setup
const usb = (n) => n.replace('Usb ', 'USB ');
SETUP.params = [
  ...block('SetupControl', SETUP.at('control'), 'out', '', () => ['Trigger bank in use', 'Trigger bank']),
  ...block('SetupOutput', SETUP.at('out'), 'out', '', (n) => { const m = /^(.*) (Master|Direct) Assign$/.exec(n); return m ? [`${m[2]} outputs`, usb(m[1])] : ['Outputs', { 'Direct Out Att': 'Direct attenuation', 'Group Faders Sw': 'Group faders' }[n] ?? sentence(n)]; }).map((p) => (/ outputs$/.test(p.group) ? { ...p, section: 'assign' } : p)),
  ...block('Click', SETUP.at('click'), 'out', 'click.', (n) => ['Click', n]),
  ...block('SetupMisc', SETUP.at('misc'), 'out', '', (n) => (n.startsWith('Global') ? ['Kit display', sentence(n.slice(7)), 'For kits whose own setting is GLOBAL'] : n.startsWith('Usb') ? ['USB audio', sentence(n.slice(10))] : ['Input gains', sentence(n.replace(/( Audio)? Gain$/, ''))])),
];
SETUP.init = () => startAll(SETUP);
CURRENT.init = () => new Uint8Array(4);
for (const L of [KIT, SET_LIST, TRIGGER, SETUP]) L.byKey = new Map(L.params.map((p) => [p.key, p]));
/** The cards of an object in the order of their settings. */
export const cardsOf = (L) => [...new Set(L.params.map((p) => p.group))];
