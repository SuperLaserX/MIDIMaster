// Roland JUNO-Gi: live set (4 layers, 2 MFX, chorus, reverb, arpeggio, chords, split), studio set (16 parts), PCM tone, rhythm set, system.
// Every byte comes from the unit's own OS 1.11 (roland-juno-gi-fw.js); the OS was run in an emulator against this editor's messages.
// docs/devices/roland-juno-gi.md
//
// What the OS showed and this file relies on:
//   - the live set and the studio set that play each have a memory of their own, and so has the tone of each layer and part. Only the
//     area of the kind that plays (tone or rhythm set) answers. The unit has no memory for tones: an edited one is an edit buffer;
//   - the bytes bank MSB, bank LSB, program of a layer or part load the tone when they arrive, also inside a whole block: what was
//     edited in it is lost, and the Modify Parameters go back to their first values. The offsets stay;
//   - bytes 1-3 of the setup block load a live set; bytes 4-6 do not load a studio set: only a program change on the control channel does;
//   - a new effect type does not bring its first values: the editor sends them;
//   - a scale tune type other than USER / CUSTOM sets the twelve notes; a written note leaves the type.

import { readText, writeParam } from '../../core/model/memmap.js';
import { rq1, dt1, readBlock, intToAddr, addrToInt, parseDt1, isDamaged, DAMAGED } from '../../core/midi/roland.js';
import { byteName, charRange, paramChanges } from '../generic/namefield.js';
import { snBlocks, withNow, lookOf, NAME_HELP, withVoiceReserve } from './roland-sn-blocks.js';
import * as FW from './roland-juno-gi-fw.js';
import { gigTranslator } from './roland-juno-gi-translate.js';
import { gigStore } from './roland-juno-gi-store.js';

const N = 'JUNO-Gi';
export const MODEL = [0x00, 0x00, 0x4c];
const CMD = 3 + MODEL.length, HEAD = CMD + 5; // where the command and the data of a message start
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const A = (s) => addrToInt(s.split(' ').map((x) => parseInt(x, 16)));
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const hex4 = (a) => intToAddr(a).map((x) => x.toString(16).toUpperCase().padStart(2, '0')).join(' ');
const num = (n, w = 3) => String(n).padStart(w, '0');
const NOTE = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'];
const noteName = (v) => `${NOTE[v % 12]}${Math.floor(v / 12) - 1}`;

// ------------------------------------------------------------------ addresses
const [SETUP, SYSTEM, SYNC, SOLO, LIVE, STUDIO] = [A('01 00 00 00'), A('02 00 00 00'), A('03 00 00 00'), A('04 00 00 00'), A('10 00 00 00'), A('18 00 00 00')];
const [BLOCK, AREA, TONE_STEP] = [A('00 00 01 00'), A('00 01 00 00'), A('00 20 00 00')];
const LAYER_NAMES = ['UPPER1', 'UPPER2', 'LOWER1', 'LOWER2'];
const partAt = (n) => STUDIO + A('00 00 20 00') + n * BLOCK, layerAt = (n) => LIVE + A('00 00 20 00') + n * BLOCK;
const TONE_BYTES = 6; // where bank MSB, bank LSB, program lie in a layer and in a part
/** What plays a tone: the four layers of the live set, then the sixteen parts of the studio set. sel: the address of its bank and program. */
const PLACES = [
  ...range(4, (n) => ({ label: `Layer ${n + 1} (${LAYER_NAMES[n]})`, object: 'live', n, at: A('11 00 00 00') + n * TONE_STEP, sel: layerAt(n) + TONE_BYTES })),
  ...range(16, (n) => ({ label: `Part ${n + 1}`, object: 'studio', n, at: A('19 00 00 00') + n * TONE_STEP, sel: partAt(n) + TONE_BYTES })),
];
const KINDS = ['tone', 'kit'];
const REL = { tone: 0, kit: A('00 10 00 00') }, LENGTH = { tone: AREA, kit: 3 * AREA, live: AREA, studio: AREA };
const WORD = { live: 'Live set', studio: 'Studio set', tone: 'PCM tone', kit: 'Rhythm set' };
const toneAt = (kind, n) => PLACES[n].at + REL[kind];
const STORED = { live: { at: A('20 00 00 00'), count: 256 }, studio: { at: A('2F 00 00 00'), count: 8 } };
const userAt = (kind, i) => STORED[kind].at + i * AREA;
const storedKind = (a) => Object.keys(STORED).find((k) => a >= STORED[k].at && a < userAt(k, STORED[k].count)) ?? null;
const isUserAddress = (a) => storedKind(a) === 'live'; // what the editor stores into
const NAME_LENGTH = { live: 16, studio: 16, tone: 12, kit: 12 };

// ------------------------------------------------------------------ banks
const listed = (msb, lsbs, label, from = 0) => lsbs.map((lsb) => { const known = FW.NAMES[`${msb}.${lsb}`], b = { msb, lsb, known, count: known.length, from }; from += known.length; return { ...b, label: lsbs.length > 1 ? `${label} ${b.from + 1}-${from}` : label }; });
const byProgram = (msb, lsb, label) => { const x = FW.NAMES[`${msb}.${lsb}`], pcs = Object.keys(x).map(Number); return { msb, lsb, label, pcs, count: pcs.length, known: pcs.map((pc) => x[pc]) }; };
const BANKS = {
  live: [...range(2, (k) => ({ msb: 84, lsb: k, count: 128, from: 128 * k, user: 128 * k, label: `User ${128 * k + 1}-${128 * k + 128}` })), ...listed(84, range(11, (i) => 64 + i), 'Preset'), ...listed(84, [75], 'Special')],
  studio: [{ msb: 85, lsb: 0, count: 8, from: 0, user: 0, label: 'User' }],
  tone: [...listed(87, range(7, (i) => i), 'Preset'), ...listed(87, [7], 'GM2 list'), ...range(10, (v) => byProgram(121, v, v ? `GM2 variation ${v}` : 'GM2'))],
  kit: [...listed(86, [0], 'Preset'), ...listed(86, [1], 'GM2 list'), byProgram(120, 0, 'GM2')],
};
const pcOf = (b, i) => (b.pcs ? b.pcs[i] : i);
const slotNumber = (b, i) => num((b.pcs ? b.pcs[i] : (b.from ?? 0) + i) + 1, b.msb === 84 && b.user === undefined ? 4 : 3);
/** The kind, bank and place of a tone's three bytes: {kind, bank, b, i}, or null for what the unit does not play. */
function soundOf(msb, lsb, pc) {
  for (const kind of KINDS) { const bank = BANKS[kind].findIndex((b) => b.msb === msb && b.lsb === lsb); if (bank >= 0) { const b = BANKS[kind][bank]; return { kind, bank, b, i: b.pcs ? b.pcs.indexOf(pc) : pc < b.count ? pc : -1 }; } }
  return null;
}
const kindOf = (bytes) => (bytes && soundOf(...bytes)?.kind) || null;
const nameIn = (kind, bank, i, ctx) => BANKS[kind][bank].known?.[i] ?? ctx?.names?.[kind]?.get(`${bank}:${i}`) ?? '';
const pickerOf = (kinds, prefix = () => '') => ({
  banks: () => kinds.flatMap((k) => BANKS[k].map((b) => [b.msb * 128 + b.lsb, `${prefix(k)}${b.label}`])),
  programs: (msb, lsb, now, ctx) => {
    for (const k of kinds) { const bank = BANKS[k].findIndex((x) => x.msb === msb && x.lsb === lsb), b = BANKS[k][bank]; if (b) return withNow(range(b.count, (i) => [pcOf(b, i), `${slotNumber(b, i)} ${nameIn(k, bank, i, ctx)}`.trim()]), now, (v) => num(v + 1)); }
    return [[now, num(now + 1)]];
  },
});
const tonePicker = pickerOf(KINDS, (k) => (k === 'kit' ? 'Rhythm ' : 'Tone '));

// ------------------------------------------------------------------ cards: the OS's names sorted on the page
const strip = (re) => (name) => name.replace(re, '').replace(/  +/g, ' ');
const first = (rules) => (name, o) => { for (const [re, card, label] of rules) if (re.test(name)) return [typeof card === 'function' ? card(name, o) : card, label ? label(name) : name]; return undefined; };
const FURTHER = 'Further settings';
const MATRIX = [/^Matrix Control (\d)/, (n) => `Matrix control ${n[15]}`, strip(/^Matrix Control \d /)];
const MFX = first([[/./, 'MFX', (n) => (n === 'MFX Type' ? n : n.replace(/^MFX /, ''))]]);
const CHORUS = first([[/./, 'Chorus', (n) => (n === 'Chorus Type' ? n : n.replace(/^Chorus /, ''))]]), REVERB = first([[/./, 'Reverb', (n) => (n === 'Reverb Type' ? n : n.replace(/^Reverb /, ''))]]);
const PHRASE = [/^Phrase/, 'Preview', (n) => (n === 'Phrase Number' ? 'Phrase' : n.replace(/^Phrase /, ''))];
const TVX = [
  [/^Pitch Env/, 'Pitch', strip(/^Pitch /)], [/^Wave Pitch Keyfollow|Pitch Bend Range|(Coarse|Fine) Tune$|Random Pitch/, 'Pitch', strip(/^(Partial|Wave) /)], [/^TVF/, 'Filter', strip(/^TVF /)], [/^TVA|^Bias|^Partial Level$/, 'Amplifier', strip(/^(TVA|Partial) /)],
  [/ Pan /, 'Pan', strip(/^Partial /)], [/^Partial Pan$/, 'Pan', strip(/^Partial /)], [/Send Level$|Output Assign/, 'Output', strip(/^Partial /)], [/^Partial Receive/, 'Output', strip(/^Partial /)],
];
const LAYER = (word) => first([
  [/^Receive Channel/, word], [/^Receive /, 'Receive', strip(/^Receive /)], [/Scale Tune/, 'Scale tune', strip(/^Part Scale Tune (for )?/)], [/^Keyboard/, 'Keyboard range', strip(/^Keyboard /)], [/^Velocity (Range|Fade)/, 'Velocity range', strip(/^Velocity /)],
  [/ Time Offset$|Offset$|Vibrato/, 'Offsets', strip(/^(Layer|Part) /)], [/Send Level$|Output/, 'Output', strip(/^(Layer|Part) /)], [/./, word, strip(/^(Layer|Part) /)],
]);
const OFFSETS = first([
  [/^LFO(\d)/, (n) => `LFO ${n[3]} offsets`, strip(/^LFO\d /)], [/^Pitch Env/, 'Pitch offsets', strip(/^Pitch /)], [/Random Pitch/, 'Pitch offsets', strip(/^(Layer|Part) /)], [/^TVF/, 'Filter offsets', strip(/^TVF /)], [/^TVA|^Bias/, 'Amplifier offsets', strip(/^TVA /)],
  [/ (Legato|Portamento) /, 'Voice', strip(/^(Layer|Part) /)], [/./, 'Partials', strip(/^(Layer|Part) /)],
]);
const MODIFY = first([[/./, 'Modify']]);
const CARDS = {
  setup: first([[/Sound Mode$/, 'Mode', strip(/^Side 1 /)], [/Live Set (BS|PC)/, 'Mode', strip(/^Side 1 /)], [/Studio Set (BS|PC)/, 'Mode', strip(/^Side 1 /)], [/Live Mode/, 'Live mode', strip(/^(Side 1 )?Live Mode /)], [/^(MFX|Chorus|Reverb|Input Effect)/, 'Effects on'], [/^GM Map/, 'Mode'], [/./, 'Keyboard']]),
  system: first([[/Scale Tune (?!Switch)/, 'Scale tune', strip(/^Live Set Scale Tune (for )?/)], [/^Master|Level$|^To Computer|Remain$|^Scale Tune Switch/, 'Master'], [/Channel$|^Receive/, 'MIDI'], [/Tempo|Clock/, 'Tempo'], [/./, 'Control']]),
  mastering: first([[/./, 'Mastering']]),
  input: first([[/^External/, 'External input', strip(/^External /)], [/./, 'Input effect', (n) => (n === 'Input Effect Type' ? n : n.replace(/^Input Effect /, ''))]]),
  control: first([[/^Transmit/, 'MIDI'], [/^Keyboard/, 'Keyboard', strip(/^Keyboard /)], [/^Beam/, 'D Beam', strip(/^Beam /)], [/./, 'Pedals']]),
  sync: first([[/^Metronome|^Click/, 'Metronome'], [/^MTC|^MMC/, 'MTC and MMC'], [/./, 'Sync']]),
  solo: first([[/^Osc (\d) /, (n) => `Oscillator ${n[4]}`, strip(/^Osc \d /)], [/^LFO/, 'LFO', strip(/^LFO /)], [/^Filter|^Cutoff|^Resonance/, 'Filter'], [/./, 'Solo synth']]),
  live: first([[/^Voice Reserve/, 'Voice reserve', (n) => `Layer ${n.slice(14)}`], [/^Tone Control \d/, 'Control sources'], [/^MFX/, 'Control sources'], [/^Common/, 'Live set', strip(/^Common /)], PHRASE, [/^Live Set Category Key/, FURTHER, strip(/^Live Set /)], [/./, 'Live set', strip(/^Live Set /)]]),
  play: first([[/^Arpeggio|^Arp\/Chd/, 'Arpeggio', strip(/^Arpeggio /)], [/Chord/, 'Chord memory'], [/^Split/, 'Split'], [/^Switch/, 'Buttons S1 and S2'], [/./, 'Live set']]),
  mfx: MFX, smfx: MFX, chorus: CHORUS, schorus: CHORUS, reverb: REVERB, sreverb: REVERB,
  layer: LAYER('Layer'), part: LAYER('Part'), lock: first([[/./, 'Part']]), layoff: OFFSETS, partoff: OFFSETS, modify: MODIFY, smodify: MODIFY, tmodify: MODIFY, kmodify: MODIFY,
  studio: first([[/^Voice Reserve/, 'Voice reserve', (n) => `Part ${n.slice(14)}`], [/^Part Solo Switch/, 'Solo', (n) => `Part ${n.replace(/\D/g, '')}`], [/^Tone Control/, 'Control sources'], [/^MFX/, 'Control sources'], [/./, 'Studio set', strip(/^Studio Set /)]]),
  tone: first([MATRIX, [/^Portamento|^Mono|^Legato/, 'Voice'], [/Offset$/, 'Offsets'], [/./, 'Tone', strip(/^PCM Tone /)]]),
  pmt: first([[/^PMT\d/, (n) => `Partial ${n[3]}`, strip(/^PMT\d (Partial )?/)], [/./, 'Structure']]),
  tone2: first([PHRASE, [/^Tone Category/, 'Tone', () => 'Category'], [/./, FURTHER]]),
  partial: first([
    [/^LFO Step/, 'LFO step'], [/^LFO(\d)/, (n) => `LFO ${n[3]}`, strip(/^LFO\d /)], [/^Partial Control/, 'Matrix control', strip(/^Partial /)], [/^Partial (Env Mode|Delay|Redamper)/, 'Partial', strip(/^Partial /)], ...TVX, [/^Wave/, 'Wave', strip(/^Wave (?=Gain|FXM|Tempo)/)],
  ]),
  kit: first([[/./, 'Rhythm set', strip(/^Rhythm /)]]),
  key: first([[/^WMT\d/, (n) => `Wave ${n[3]}`, strip(/^WMT\d (Wave (?=Gain|FXM|Tempo|Coarse|Fine|Pan|Random|Alternate|Level|Switch))?/)], [/^Assign|^Mute|Env Mode$|^WMT Vel/, 'Key', strip(/^Partial /)], ...TVX]),
  kit2: first([PHRASE, [/./, FURTHER]]),
};
const { build, defaults: firstValues, soundPicker, writeParts, lay, nameFieldOf, cardOrder } = snBlocks({ sysex: MODEL, fw: withVoiceReserve(FW, { live: [33, 4], studio: [24, 16] }), cards: CARDS });

// ------------------------------------------------------------------ objects
// the layer or part whose tone each tone page edits. chosen: picked on the page; until then the first one that plays such a tone is taken
const target = { tone: { n: 0, chosen: false }, kit: { n: 0, chosen: false } };
const playing = PLACES.map(() => null); // the three tone bytes of each layer and part, as last read or sent
const KEYS = range(88, (i) => 21 + i);
const toneBuilt = (kind, blocks) => { const at = toneAt(kind, 0); return build(blocks.map((b) => ({ ...b, address: at + b.at })), (a) => a - at + toneAt(kind, target[kind].n)); };
const setOf = (base, count, names, tag, sections) => [
  { fw: names[0], key: 'c', address: base, section: 'common' }, { fw: names[1], key: 'x0', address: base + 2 * BLOCK, section: 'x0', fx: 'mfx' }, { fw: names[2], key: 'ch', address: base + 4 * BLOCK, section: 'fx', fx: 'chorus' },
  { fw: names[3], key: 'rv', address: base + 6 * BLOCK, section: 'fx', fx: 'reverb' }, { fw: names[1], key: 'x1', address: base + 8 * BLOCK, section: 'x1', fx: 'mfx' }, ...sections,
  ...names.slice(4).flatMap((fw, k) => range(count, (n) => ({ fw, key: `${'lom'[k]}${n}`, address: base + (32 + 16 * k + n) * BLOCK, section: `${tag}${n}` }))),
];
const BUILT = {
  live: build([...setOf(LIVE, 4, ['live', 'mfx', 'chorus', 'reverb', 'layer', 'layoff', 'modify'], 'l', []), { fw: 'play', key: 'y', address: LIVE + 0x60 * BLOCK, section: 'play' }]),
  studio: build(setOf(STUDIO, 16, ['studio', 'smfx', 'schorus', 'sreverb', 'part', 'partoff', 'smodify'], 'p', range(16, (n) => ({ fw: 'lock', key: `k${n}`, address: STUDIO + (16 + n) * BLOCK, section: `p${n}` })))),
  tone: toneBuilt('tone', [
    { fw: 'tone', key: 'c', at: 0, section: 'common' }, { fw: 'pmt', key: 'm', at: 0x10 * BLOCK, section: 'pmt' }, ...range(4, (n) => ({ fw: 'partial', key: `t${n}`, at: (0x20 + 2 * n) * BLOCK, section: `t${n}` })),
    { fw: 'tone2', key: 'd', at: 0x30 * BLOCK, section: 'common' }, { fw: 'tmodify', key: 'y', at: 0x50 * BLOCK, section: 'common', named: FW.MODIFY[1] },
  ]),
  kit: toneBuilt('kit', [
    { fw: 'kit', key: 'c', at: 0, section: 'common' }, ...KEYS.map((k, i) => ({ fw: 'key', key: `k${k}`, at: (16 + 2 * i) * BLOCK, section: `k${k}` })),
    { fw: 'kit2', key: 'd', at: 2 * AREA, section: 'common' }, { fw: 'kmodify', key: 'y', at: 2 * AREA + 0x50 * BLOCK, section: 'common', named: FW.MODIFY[2] },
  ]),
  system: build([
    { fw: 'setup', key: 's', address: SETUP, section: 'setup' }, { fw: 'system', key: 'y', address: SYSTEM, section: 'system' }, { fw: 'mastering', key: 'm', address: SYSTEM + 2 * BLOCK, section: 'mastering' }, { fw: 'input', key: 'i', address: SYSTEM + 3 * BLOCK, section: 'input', fx: 'input' },
    { fw: 'control', key: 'k', address: SYSTEM + 0x40 * BLOCK, section: 'control' }, { fw: 'sync', key: 'c', address: SYNC, section: 'sync' }, { fw: 'solo', key: 'o', address: SOLO, section: 'solo' },
  ]),
};
const { live: LIVEB, studio: STUDIOB, tone: TONEB, kit: KITB, system: SYSB } = BUILT;
const partOf = (built, key) => built.parts.find((p) => p.key === key);
const named = (built, section, plain) => built.params.find((p) => p.section === section && p.plain === plain);
const put = (d, p, v) => writeParam(d, { nibbles: p.nibbles, offset: p.offset, bias: p.bias }, v);
/** After a new sound was chosen: what a page read of the old one is read again when the page is shown. */
const forget = (ctx, keys) => { for (const k of keys) ctx?.loaded?.delete?.(k); };
/** Where a place keeps its tone: its object, the offset of the three bytes, its offsets and Modify blocks. */
const HOLD = PLACES.map((x) => { const b = BUILT[x.object]; return { ...x, built: b, o: partOf(b, `l${x.n}`).offset + TONE_BYTES, modify: partOf(b, `m${x.n}`) }; });
const bytesAt = (n, d) => Array.from(d.slice(HOLD[n].o, HOLD[n].o + 3));

/** The first values of the 32 Modify Parameters, and what the k-th one is. */
const modifyKind = (bytes) => ({ tone: 1, kit: 2 }[kindOf(bytes)] ?? 0);
const modifyFirst = (bytes) => { const out = new Array(32).fill(0); for (const r of FW.MODIFY[modifyKind(bytes)] ?? []) out[r[0]] = r[4]; return out; };
const setModify = (d, part, bytes) => { d.set([modifyKind(bytes), ...modifyFirst(bytes)], part.offset); };
function modifyShape(kind, k) {
  const row = FW.MODIFY[kind]?.find((r) => r[0] === k);
  if (!row || row[1].startsWith('!')) return null;
  const cc = /^(.*) \(CC#(\d+)\)$/.exec(row[1]);
  return { label: cc ? cc[1] : row[1], min: row[2], max: row[3], format: undefined, options: undefined, ...lookOf(FW.TEXTS, row[5], row[2]), ...(cc ? { help: `Also CC ${cc[2]} on the channel` } : {}) };
}

HOLD.forEach((x, n) => {
  const part = partOf(x.built, `l${x.n}`);
  soundPicker(x.built, part, TONE_BYTES, ['Tone Bank', 'Tone'], tonePicker);
  const [bank, pc] = [x.built.params.find((p) => p.offset === x.o && p.bank), x.built.params.find((p) => p.offset === x.o + 2)], set = bank.set;
  bank.set = (d, v) => { set(d, v); const s = soundOf(...bytesAt(n, d)); if (s && s.i < 0) d[x.o + 2] = pcOf(s.b, 0); }; // a bank without this number: its first tone
  for (const p of [bank, pc]) p.after = (d, _v, ctx) => { playing[n] = bytesAt(n, d); setModify(d, x.modify, playing[n]); forget(ctx, KINDS.filter((k) => target[k].n === n)); return null; };
  bank.help = 'A new tone starts from its own settings: what was edited in the old one is lost.';
  for (const p of x.built.params.filter((q) => q.offset > x.modify.offset && q.offset < x.modify.offset + x.modify.size)) {
    p.dynamic = (d) => modifyShape(modifyKind(bytesAt(n, d)), p.offset - x.modify.offset - 1) ?? { hidden: true };
  }
});
{ // the rows of the tone's own Modify Parameters: no "(CC#16)" in the label
  for (const b of [TONEB, KITB]) for (const p of b.params.filter((x) => x.group === 'Modify')) { p.label = p.plain = p.plain.replace(/ \(CC#\d+\)$/, ''); p.help = 'The tone\'s own setting. The layer or part that plays it has one too, and that one is stored.'; }
  for (const b of [TONEB, KITB]) for (const p of b.params.filter((x) => /^!/.test(x.plain))) { b.params.splice(b.params.indexOf(p), 1); b.fixed.push([p.offset, 1, 0]); }
}
const setupPart = partOf(SYSB, 's');
const setPick = soundPicker(SYSB, setupPart, 1, ['Live Set Bank', 'Live Set'], pickerOf(['live'])); // first the live set: its bytes stay together
for (const p of SYSB.params.filter((x) => x.offset === setPick.at || x.offset === setPick.at + 2)) {
  p.help = 'Loads the live set with its tones. Edits that are not stored are lost.';
  p.after = (_d, _v, ctx) => { range(4, (n) => { playing[n] = null; }); forget(ctx, ['live', ...KINDS]); return null; };
}
{ // the studio set of the setup block: it only tells which one was chosen last
  const [m, l, pc] = [4, 5, 6].map((o) => SYSB.params.find((p) => p.offset === setupPart.offset + o));
  for (const p of [m, l]) { SYSB.params.splice(SYSB.params.indexOf(p), 1); SYSB.fixed.push([p.offset, 1, p.default]); }
  Object.assign(pc, { label: 'Studio Set', format: undefined, help: 'The studio set chosen last. Choose one on the Studio set page.', dynamic: (d, ctx) => ({ readOnly: true, options: withNow(range(8, (i) => [i, `${num(i + 1)} ${nameIn('studio', 0, i, ctx)}`.trim()]), d[pc.offset], (v) => num(v + 1)) }) });
}

// what the fw rows cannot say by themselves; the texts are those of the unit's screens where it has one
const list = (names, from = 0) => names.map((s, i) => [from + i, s]);
const TONE_WORD = 'TONE', NOTES = FW.TEXTS.find((t) => t.length === 22 && t[0] === '64thTri');
const plus = (v) => (v > 0 ? `+${v}` : String(v));
const KEY_NAMES = ['G', 'G#', 'A', 'Bb', 'B', 'C', 'C#', 'D', 'Eb', 'E', 'F', 'F#']; // of a transposition by -5 to +6
const rate = (v) => (v === 150 ? TONE_WORD : v < 128 ? String(v) : NOTES[v - 128]);
const fixedCurve = (v) => (v === 8 ? TONE_WORD : v ? String(v) : 'FIXED'), channel = (v) => (v === 16 ? 'OFF' : String(v + 1)), gain = (v) => `${plus(v - 15)} dB`;
const OFF_PLAIN = /^(layoff|partoff)$/;
const DOC = [ // [block, name, text of a value, as a list]
  [/^(layer|part)$/, /Pitch Bend Range$/, (v) => (v === 25 ? TONE_WORD : String(v))], [/^(layer|part)$/, /Portamento Time$/, (v) => (v === 128 ? TONE_WORD : String(v))],
  [/^(layer|part)$/, /^Velocity Curve Type$/, (v) => (v ? String(v) : 'OFF'), true], [/^part$/, /^Receive Channel$/, channel, true], [/./, /Keyboard Range (Lower|Upper)$/, noteName],
  [OFF_PLAIN, /^LFO\d Rate$|Delay Time$/, rate], [OFF_PLAIN, /Velocity Curve$/, fixedCurve, true], [OFF_PLAIN, /^Bias Level$/, (v) => (v === 11 ? TONE_WORD : plus(v))], [OFF_PLAIN, /^Bias Position$/, (v) => (v === 128 ? TONE_WORD : noteName(v))],
  [/^(system|studio)$/, /Channel$/, channel, true], [/^mastering$/, /Gain$/, gain], [/^(control|play)$/, /Keyboard Velocity$/, (v) => (v ? String(v) : 'REAL')], [/^sync$/, /^Click Sound$/, (v) => `TYPE${v + 1}`, true],
  [/^(live|studio)$/, /^MFX Structure$/, (v) => String(v + 1), true], [/^live$/, /^Phrase Type$/, (v) => ['SINGLE', 'RHYTHM', 'MULTI'][v], true],
  [/^play$/, / (Accent|Shuffle) Rate$/, (v) => `${v} %`], [/^play$/, /^Chord Form$/, (v) => FW.CHORDS[v], true], [/^play$/, /^Chord Key$/, (v) => KEY_NAMES[v + 5], true], [/^play$/, /^Split Range$/, (v) => (v ? noteName(v) : 'OFF')],
  [/^setup$/, /^Transpose Value$/, (v) => (v ? `${plus(v)} (${KEY_NAMES[v + 5]})` : '0 (C)'), true],
  [/^(partial|key)$/, /Curve( Type)?$/, fixedCurve, true], [/^partial$/, /^LFO\d Rate$|Delay Time$/, rate], [/^partial$/, /^Bias Position$/, noteName], [/^key$/, /^Partial Coarse Tune$/, noteName], [/^pmt$/, /^Structure Type/, (v) => String(v + 1), true],
  [/^(partial|key)$/, /FXM Color$/, (v) => String(v + 1), true], [/^tone$/, /^Stretch Tune Depth$/, (v) => (v ? String(v) : 'OFF'), true], [/^key$/, /^Mute Group$/, (v) => (v ? String(v) : 'OFF')],
  [/^(partial|key)$/, /^Partial Alternate Pan Depth$/, (v) => (v === 64 ? '0' : v < 64 ? `L${64 - v}` : `${v - 64}R`)],
];
const CC_NAME = new Map(FW.SCREEN.source.filter((s) => /^CC\d\d /.test(s)).map((s) => [s.slice(0, 4), s]));
const phraseList = (names) => names.map((s, i) => [i, i ? `${num(i)} ${s}` : s]);
/** What the screens of the OS add to a row: a list, help. */
const SCREEN = [
  [/^(live|studio)$/, /^Tone Control \d Source$/, () => FW.SCREEN.source], [/^system$/, /^System Control \d Source$/, () => FW.SCREEN.source], [/^s?mfx$/, /^MFX Control \d Source$/, () => FW.SCREEN.mfx],
  [/^control$/, /^Pedal Assign$/, () => FW.SCREEN.pedal], [/^control$/, /^Beam Assign$/, (p) => FW.TEXTS[FW.BLOCKS.control[p.index][7]].map((s, i) => FW.SCREEN.beam[i] ?? s)], [/^play$/, /^Switch \d Assign$/, () => FW.SCREEN.button],
  [/^tone$/, /^Matrix Control \d Source$/, (p) => FW.TEXTS[FW.BLOCKS.tone[p.index][7]].map((s) => CC_NAME.get(s) ?? s)],
  [/^(live|tone2)$/, /Category$/, () => FW.CATEGORIES], [/^live$/, /^Live Set Category Key/, null, 'The OS has a name and a number for it, but no use was found.'],
  [/^tone2$/, /^Phrase Number$/, () => phraseList(FW.PHRASES.single), 'The phrase of the preview.'], [/^kit2$/, /^Phrase Number$/, () => phraseList(FW.PHRASES.rhythm), 'The phrase of the preview.'],
  [/^live$/, /^MFX Structure$/, null, 'How the two MFX are connected.'], [/^play$/, /^Split Range$/, null, 'The lowest key of the upper layers.'],
  [/^setup$/, /^Side 1 Sound Mode$/, null, 'LIVE plays the live set, STUDIO the studio set, GM1, GM2 and GS a song made for them. These three also set the master tune, key shift and level back.'],
  [/^system$/, /^Studio Set Control Channel$/, null, 'A program change on this channel chooses the studio set. The editor uses it too.'],
];
const HIDDEN = [[/^(tone2|kit2)$/, /^Keyword Flag|^Meta \d$/]]; // kept as they are: search words of the unit's sound list
const NOT_CHECKED = 'Named by the unit\'s OS. What it does was not checked.';
for (const built of Object.values(BUILT)) {
  for (const p of [...built.params]) {
    // the setup block has four sides: the unit plays the first one
    const side = p.block === 'setup' && p.offset - setupPart.offset >= 0x0c && p.offset - setupPart.offset < 0x30;
    if (side || (p.min === p.max && p.kind !== 'char' && p.fxSlot === undefined) || HIDDEN.some(([b, n]) => b.test(p.block) && n.test(p.plain))) {
      built.params.splice(built.params.indexOf(p), 1); built.fixed.push([p.offset, p.nibbles || 1, p.default + (p.bias || 0)]);
    }
  }
  for (const p of built.params) {
    if (p.group === FURTHER) p.help = NOT_CHECKED;
    const doc = DOC.find(([b, n]) => b.test(p.block) && n.test(p.plain));
    if (doc) { if (doc[3]) Object.assign(p, { options: range(p.max - p.min + 1, (i) => [p.min + i, doc[2](p.min + i)]), format: undefined }); else Object.assign(p, { format: doc[2], options: undefined }); }
    const add = SCREEN.find(([b, n]) => b.test(p.block) && n.test(p.plain)), names = add?.[2]?.(p);
    if (add?.[3]) p.help = add[3];
    if (names) { p.options = names.map((x, i) => (Array.isArray(x) ? x : [p.min + i, x])); p.format = undefined; if (p.max > p.options.at(-1)[0]) { const all = p.options; p.dynamic = (d) => ({ options: withNow(all, p.read(d)) }); } }
    // CC32 has the text OFF in the list of the controllers, "---" is a place that no unit of this kind has, and there is no third MFX: shown only when a sound holds one
    if (p.options && !p.fx && p.options.some(([v, s]) => s === '---' || s === 'MFX3' || (v && s === 'OFF' && p.options[0][1] === 'OFF'))) {
      const all = p.options, some = all.filter(([v, s]) => s !== '---' && s !== 'MFX3' && !(v && s === 'OFF' && all[0][1] === 'OFF'));
      Object.assign(p, { options: some, dynamic: (d) => ({ options: withNow(some, p.read(d), (v) => all.find(([x]) => x === v)?.[1] ?? String(v)) }) });
    }
  }
}
{ // the preview phrase of a live set: the phrase type picks the list
  const [type, phrase] = ['Phrase Type', 'Phrase Number'].map((x) => named(LIVEB, 'common', x)), lists = [FW.PHRASES.single, FW.PHRASES.rhythm, FW.PHRASES.split].map(phraseList);
  type.relayout = true;
  Object.assign(phrase, { format: undefined, max: Math.max(...lists.map((x) => x.length)) - 1, help: 'The phrase of the preview.', dynamic: (d) => { const l = lists[type.read(d)] ?? lists[0]; return { max: l.length - 1, options: withNow(l, phrase.read(d)) }; } });
}
{ // the arpeggio styles, and how many variations a preset one has; what a USER style holds only the unit knows
  const [bank, style, variation] = ['Bank', 'Style', 'Variation'].map((x) => named(LIVEB, 'play', `Arpeggio ${x}`)), text = (v) => String(v + 1);
  for (const p of [bank, style]) p.relayout = true;
  const own = list(FW.ARP_STYLES.map((s, i) => `${num(i + 1)} ${s}`)), user = range(64, (i) => [i, `User ${i + 1}`]);
  Object.assign(style, { format: undefined, dynamic: (d) => ({ options: withNow(bank.read(d) ? user : own, style.read(d), text) }) });
  Object.assign(variation, { format: text, help: 'A USER style can have fewer.', dynamic: (d) => (bank.read(d) ? {} : { options: withNow(range(FW.ARP_VARIATIONS[style.read(d)] ?? 1, (i) => [i, text(i)]), variation.read(d), text), help: undefined }) });
}

// ------------------------------------------------------------------ waves
// The unit has waves in two groups, 55 and 56, and shows no names for them. They are listed with one of its own sounds that plays them.
const GROUPS = [55, 56].map((id, i) => [16384 + id, i ? 'Internal B' : 'Internal A']); // type 1 (INT) x 16384 + group ID
const WAVES = Object.fromEntries([55, 56].map((id) => { const use = FW.WAVE_USE[id], last = Math.max(...Object.keys(use)); return [id, range(last, (i) => use[i + 1] ?? null)]; }));
const waveOptions = Object.fromEntries(Object.entries(WAVES).map(([id, names]) => [id, [[0, 'OFF'], ...names.map((s, i) => [i + 1, s ? `${num(i + 1)} in ${s}` : num(i + 1)])]]));
const nib4 = (d, o) => (d[o] << 12) | (d[o + 1] << 8) | (d[o + 2] << 4) | d[o + 3];
for (const built of [TONEB, KITB]) for (const type of built.params.filter((p) => /Wave Group Type$/.test(p.plain))) {
  const pre = type.plain.replace(/Wave Group Type$/, ''), at = type.offset, of = (l) => named(built, type.section, `${pre}Wave ${l}`);
  const id = of('Group ID'), waves = [of('Number L (Mono)'), of('Number R')];
  built.params.splice(built.params.indexOf(id), 1);
  Object.assign(type, {
    label: 'Wave Group', min: 0, max: 0xffff, default: GROUPS[0][0], relayout: true, picker: true, help: undefined,
    get: (d) => (d[at] * 16384 + nib4(d, at + 1)) & 0xffff, set: (d, v) => { d[at] = v >> 14; d.set([(v >> 12) & 3, (v >> 8) & 15, (v >> 4) & 15, v & 15], at + 1); },
    options: undefined, format: undefined, dynamic: (d) => ({ options: withNow(GROUPS, type.get(d), (v) => `Group ${v >> 14} / ${v & 16383}`) }),
    send: (_v, ctx, d) => dt1(MODEL, ctx.deviceId, intToAddr(built.rebase(type.address)), Array.from(d.slice(at, at + 5))),
  });
  waves.forEach((p, i) => Object.assign(p, {
    label: i ? 'Wave Right' : 'Wave Left / Mono', max: 16383, options: undefined, format: undefined, help: 'The unit has no names for its waves. The list tells one of its sounds that plays each.',
    dynamic: (d) => { const v = type.get(d), l = v >> 14 === 1 ? waveOptions[v & 16383] : null, now = p.read(d); return l ? { max: l.length - 1, options: withNow(l, now, num) } : { options: [[now, num(now)]] }; },
  }));
}

// ------------------------------------------------------------------ scale tune
// a type other than USER / CUSTOM sets the twelve notes, in the editor as in the OS (which does it when the type or the key arrives)
const scaleNotes = (type, key) => { const base = FW.SCALES[type - 1]; return base.map((_v, i) => base[(i + 12 - key) % 12]); };
/** Where a scale tune lies: type, key, twelve notes. */
const TUNES = [{ built: SYSB, at: partOf(SYSB, 'y').offset + 0x14, free: 'USER' }, ...range(16, (n) => ({ built: STUDIOB, at: partOf(STUDIOB, `l${n}`).offset + 0x2b, free: 'CUSTOM' }))];
const layScale = (d, at) => { if (d[at] && FW.SCALES[d[at] - 1]) d.set(scaleNotes(d[at], d[at + 1]).map((v) => v + 64), at + 2); };
for (const { built, at, free } of TUNES) {
  const ps = range(14, (i) => built.params.find((p) => p.offset === at + i));
  for (const p of ps.slice(0, 2)) Object.assign(p, { after: (d) => layScale(d, at), relayout: true });
  ps[0].help = `A type other than ${free} sets the twelve notes.`;
  for (const p of ps.slice(2)) Object.assign(p, { dynamic: (d) => (d[at] ? { readOnly: true } : {}), help: `Set the type to ${free} to change the notes.` });
}

// the key and velocity ranges of a tone's partials and a key's waves: a limit moved past the other one takes it along, in the OS too.
// Partial 4: the OS looks whether the limits of partial 3 came, not its own. Alone they stay as written: the editor sends both
const PMT_STEP = 9;
const PAIRS = new Map([TONEB, KITB].flatMap((built) => built.parts.map((part) => [part, built.params
  .filter((p) => p.offset >= part.offset && p.offset < part.offset + part.size && /^[PW]MT\d (Keyboard|Velocity) Range Lower$/.test(p.plain)).map((lo) => [lo, built.params.find((p) => p.offset === lo.offset + 1)])])));
for (const [lo, hi] of [...PAIRS.values()].flat()) {
  for (const p of [lo, hi]) p.get = (d) => d[p.offset];
  lo.set = (d, v) => { d[lo.offset] = v; d[hi.offset] = Math.max(d[hi.offset], v); };
  hi.set = (d, v) => { d[hi.offset] = v; d[lo.offset] = Math.min(d[lo.offset], v); };
  if (/^PMT4/.test(lo.plain)) for (const p of [lo, hi]) p.send = (_v, ctx, d) => dt1(MODEL, ctx.deviceId, intToAddr(TONEB.rebase(lo.address)), [d[lo.offset], d[hi.offset]]);
}
// with Tempo Override ON the live set's tempo becomes the system tempo when it arrives and when a live set is chosen
const [LIVE_TEMPO, SYSTEM_TEMPO, OVERRIDE] = [named(LIVEB, 'common', 'Live Set Tempo'), named(SYSB, 'system', 'System Tempo'), named(SYSB, 'system', 'Tempo Override')];
const layTempo = (sys, live) => { if (sys[OVERRIDE.offset]) sys.set(live.slice(LIVE_TEMPO.offset, LIVE_TEMPO.offset + 2), SYSTEM_TEMPO.offset); };
LIVE_TEMPO.after = (d, _v, ctx) => { if (ctx?.loaded?.has('system')) layTempo(ctx.data.system, d); };
OVERRIDE.help = 'ON: a live set brings its tempo when it is chosen.';
const presetOf = (kind) => [BANKS[kind][0].msb, BANKS[kind][0].lsb, 0];
const defaults = (built) => {
  const d = firstValues(built);
  HOLD.forEach((x) => { if (x.built === built) { d.set(presetOf('tone'), x.o); setModify(d, x.modify, presetOf('tone')); } });
  if (built === LIVEB) d[partOf(built, 'l0').offset + 1] = 1; // the first layer on
  if (built === STUDIOB) range(16, (n) => { d[partOf(built, `l${n}`).offset] = n; }); // channels 1 to 16
  if (built === SYSB) d.set([84, 0, 0], setPick.at);
  if (built === TONEB) d[named(TONEB, 'pmt', 'PMT1 Partial Switch').offset] = 1; // the first partial and the first wave of each key sound
  if (built === KITB) for (const p of KITB.params) if (p.plain === 'WMT1 Wave Switch') d[p.offset] = 1;
  return d;
};

// ------------------------------------------------------------------ envelopes and steps
const stages = (levels, extra = {}) => (ps) => {
  const key = (l) => ps.find((p) => p.label === l)?.key, times = [1, 2, 3, 4].map((i) => key(`Env Time ${i}`)), lv = levels.map((i) => key(`Env Level ${i}`));
  if ([...times, ...lv].some((k) => !k)) return false;
  return levels[0] ? { times, levels: [...lv, 0], start: 0, sustain: 2, ...extra } : { times, levels: lv.slice(1), start: lv[0], sustain: 2, ...extra };
};
const TONE_INFO = {
  Pitch: { envelope: stages([0, 1, 2, 3, 4], { bipolar: true }) }, Filter: { envelope: stages([0, 1, 2, 3, 4]) }, Amplifier: { envelope: stages([1, 2, 3]) },
  'LFO step': { wide: true, note: 'The level of each step when an LFO has the STEP waveform, from -36 to +36.', steps: { lanes: { LFO: 'Level' }, zero: { LFO: 64 } } },
};

// ------------------------------------------------------------------ reading and writing
const read = (api, a, size, opts) => readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(a), size, opts);
/** Block by block, each by its own address and size. */
async function fetchParts(api, built) {
  const out = defaults(built);
  for (const part of built.parts) out.set(await read(api, built.rebase(part.address), part.size), part.offset);
  return out;
}
/** Keep what a whole set just read says about the tones that play. */
function learn(kind, d) { HOLD.forEach((x, n) => { if (x.object === kind) playing[n] = bytesAt(n, d); }); return d; }
/** The object an address belongs to and where that object starts. */
function place(a) {
  if (SYSB.parts.some((p) => a >= p.address && a < p.address + p.size)) return { object: 'system', base: SETUP, key: 'sys', label: 'System' };
  for (const [kind, base] of [['live', LIVE], ['studio', STUDIO]]) if (a >= base && a < base + AREA) return { object: kind, base, key: kind, label: WORD[kind] };
  const n = PLACES.findIndex((x) => a >= x.at && a < x.at + TONE_STEP);
  if (n >= 0) {
    const kind = a < PLACES[n].at + AREA ? 'tone' : a >= toneAt('kit', n) && a < toneAt('kit', n) + LENGTH.kit ? 'kit' : null;
    return kind ? { object: kind, base: toneAt(kind, n), key: `t${n}${kind}`, label: `${PLACES[n].label}: ${WORD[kind]}` } : null;
  }
  const k = storedKind(a);
  if (!k) return null;
  const i = Math.floor((a - STORED[k].at) / AREA);
  return { object: k, base: userAt(k, i), key: `u${k}${i}`, user: true, label: `${k === 'live' ? 'User live set' : 'Stored studio set'} ${num(i + 1)}` };
}
const nameOf = (kind) => (d) => readText(d, 0, NAME_LENGTH[kind]);
const fromSyx = (built, kind) => (msgs) => {
  const d = defaults(built);
  let base = null;
  for (const m of msgs) {
    const p = parseDt1(m, MODEL), w = p?.ok && place(addrToInt(p.addr));
    if (w && w.object === kind && (base === null || w.base === base) && lay(built, d, m, w.base)) base = w.base; // the first one of a whole dump
  }
  return base === null ? null : d;
};
const HELD = { at: SETUP, n: 7 }; // the sound mode and the chosen sets: they load something when they arrive. Alone only
const SIDES = { at: SETUP + 0x0c, n: 0x24 }; // sides 2-4 of the setup block: writing them sets the system tempo back to that of the live set. Never sent
const isMine = (m) => m?.[0] === 0xf0 && m[1] === 0x41 && MODEL.every((x, i) => m[3 + i] === x);
const addressOf = (m) => addrToInt(Array.from(m.slice(CMD + 1, CMD + 5)));
/** Why a message of a file must not go to the unit, or null. */
function skipOnSend(m) {
  const raw = Uint8Array.from(m);
  if (!isMine(raw)) return null;
  if (isDamaged(raw, MODEL)) return DAMAGED;
  const a = addressOf(raw);
  if (raw[CMD] === 0x12) {
    if (storedKind(a) === 'studio') return `a stored studio set: the ${N} forgets it when it is switched off. Load it into the editor, send it and store it on the ${N}`;
    if (isUserAddress(a) && !STORE.fits(a, parseDt1(raw, MODEL)?.data.length ?? 0)) return 'a stored live set address this editor does not know';
    const n = parseDt1(raw, MODEL)?.data.length ?? 0;
    if (!place(a) || (a >= SIDES.at && a + n <= SIDES.at + SIDES.n)) return 'an address this editor does not write to';
  }
  return raw[CMD] === 0x11 && !place(a) ? 'a request outside the memory this editor knows' : null;
}
/** A DT1 without the bytes that load a set, unless it holds nothing else, and without sides 2-4. */
function withoutSelects(raw) {
  const p = isMine(raw) && raw[CMD] === 0x12 ? parseDt1(Uint8Array.from(raw), MODEL) : null;
  if (!p?.ok) return [raw];
  const a = addrToInt(p.addr), data = Array.from(p.data), end = a + data.length, first = HELD.at + HELD.n;
  if (a < HELD.at || a >= SETUP + setupPart.size || end <= first) return [raw];
  const out = [[Math.max(a, first), Math.min(end, SIDES.at)], [Math.max(a, SIDES.at + SIDES.n), end]].filter(([x, y]) => y > x);
  if (out.length === 1 && out[0][1] - out[0][0] === data.length) return [raw];
  return out.map(([x, y]) => dt1(MODEL, raw[2], intToAddr(x), data.slice(x - a, y - a)));
}

// ------------------------------------------------------------------ selecting
const [LIVE_MODE, STUDIO_MODE] = [0, 1];
const CONTROL_CHANNEL = partOf(SYSB, 'y').offset + 0x13;
/** GM1, GM2 and GS put the master tune, key shift and level back, also when the unit has the mode already. */
const SYSTEM_START = defaults(SYSB), GM_MODE = 2;
const MASTERS = ['Master Tune', 'Master Key Shift', 'Master Level'].map((l) => named(SYSB, 'system', l)), MODE = named(SYSB, 'setup', 'Side 1 Sound Mode');
const resetMasters = (d) => { if (d[MODE.offset] >= GM_MODE) for (const p of MASTERS) d.set(SYSTEM_START.subarray(p.offset, p.offset + (p.nibbles || 1)), p.offset); };
Object.assign(MODE, { relayout: true, after: (d) => { resetMasters(d); return null; } });
const setMode = (ctx, v) => { if (ctx?.loaded?.has('system')) ctx.data.system[setupPart.offset] = v; return dt1(MODEL, ctx.deviceId, intToAddr(SETUP), [v]); };
/** The channel on which a program change chooses the studio set, 16: none. */
const controlChannel = (ctx) => (ctx?.loaded?.has('system') ? ctx.data.system[CONTROL_CHANNEL] : 15);
function selectMsgs(ctx, kind, b, i, ch = controlChannel(ctx)) {
  const bytes = [b.msb, b.lsb, pcOf(b, i)];
  if (kind === 'live') {
    if (ctx?.loaded?.has('system')) ctx.data.system.set(bytes, setPick.at);
    range(4, (n) => { playing[n] = null; });
    return [setMode(ctx, LIVE_MODE), dt1(MODEL, ctx.deviceId, intToAddr(SETUP + 1), bytes)];
  }
  if (kind === 'studio') {
    if (ctx?.loaded?.has('system')) ctx.data.system.set(bytes, setupPart.offset + 4);
    range(16, (n) => { playing[4 + n] = null; });
    return [setMode(ctx, STUDIO_MODE), ...(ch < 16 ? [[0xb0 | ch, 0, b.msb], [0xb0 | ch, 32, b.lsb], [0xc0 | ch, bytes[2]]] : [])];
  }
  const n = target[kind].n, x = HOLD[n];
  if (ctx?.loaded?.has(x.object)) { const d = ctx.data[x.object]; d.set(bytes, x.o); setModify(d, x.modify, bytes); }
  playing[n] = bytes;
  return [dt1(MODEL, ctx.deviceId, intToAddr(x.sel), bytes)];
}
async function selectSound(api, kind, b, i) {
  let ch;
  if (kind === 'studio') {
    ch = (await read(api, SYSTEM + 0x13, 1))[0];
    if (ch > 15) throw new Error(`The Studio Set Control Channel of the ${N} is OFF. Choose a channel on the System page, or the studio set on the unit.`);
  }
  api.send(selectMsgs(api.ctx, kind, b, i, ch));
  forget(api.ctx, KINDS.includes(kind) ? KINDS.filter((k) => k !== kind && target[k].n === target[kind].n) : [kind, ...KINDS]);
  const length = NAME_LENGTH[kind], name = b.known?.[i] ?? readText(await read(api, userAt(kind, b.user + i), length), 0, length);
  const t0 = Date.now(), at = BUILT[kind].rebase(BUILT[kind].parts[0].address);
  for (;;) { // the sound is there when it answers with its name
    await sleep(api.g?.demo ? 0 : 150);
    const n = await read(api, at, length, { timeout: 600, retries: 0 }).then((d) => readText(d, 0, length)).catch(() => null);
    if (n !== null && n.trimEnd() === name.trimEnd()) return n;
    if (api.g?.demo || Date.now() - t0 > 4000) {
      if (kind === 'studio') throw new Error(`The ${N} did not load studio set ${slotNumber(b, i)}. Receive Program Change and Receive Bank Select must be ON (System page).`);
      if (n) return n;
      throw new Error(`The ${N} did not load ${WORD[kind].toLowerCase()} ${b.label} ${slotNumber(b, i)}.`);
    }
  }
}
/** The place whose tone the page edits plays this kind; until one is chosen on the page, the first one that does is taken. */
async function findPlace(api, kind) {
  const t = target[kind], order = [t.n, ...(t.chosen ? [] : PLACES.map((_x, n) => n).filter((n) => n !== t.n))];
  for (const n of order) { playing[n] = Array.from(await read(api, PLACES[n].sel, 3)); if (kindOf(playing[n]) === kind) { t.n = n; return; } }
  const word = kind === 'kit' ? 'a rhythm set' : 'a tone';
  throw new Error(t.chosen ? `${PLACES[t.n].label} does not play ${word}. Choose another layer or part, or ${word} in the list.` : `No layer or part plays ${word}. Choose one in the list.`);
}
/** Where a message may be cut: not inside a value. */
const blocksOf = { live: LIVEB.parts.map((p) => {
  const inside = new Set(FW.BLOCKS[p.fw].flatMap(([o, n]) => range(Math.max(0, n - 1), (i) => o + 1 + i)));
  return { at: p.address - LIVE, size: p.size, from: p.offset, starts: new Set(range(p.size, (i) => i).filter((i) => !inside.has(i))) };
}) };
const STORE = gigStore({ N, MODEL, isUser: isUserAddress, place, blocks: (kind) => blocksOf[kind], nameLength: (kind) => NAME_LENGTH[kind], nameOf: (kind, d) => nameOf(kind)(d), lastName: async (api) => readText(await read(api, userAt('live', 255), 16), 0, 16) });
const LOST = `The ${N} has no memory for tones: an edited one is lost when another is chosen.`;
const KEEP = { live: `To keep it, store it on the ${N}, or use Store in the list: it asks first and tells the risk.`, studio: `To keep it, store it on the ${N}.` };
async function scanNames(api, kind, bank, onName, stop) {
  const b = BANKS[kind][bank];
  if (b.known) { b.known.forEach((n, i) => onName(i, n)); return; }
  for (let i = 0; i < b.count && !stop?.(); i++) onName(i, readText(await read(api, userAt(kind, b.user + i), NAME_LENGTH[kind]), 0, NAME_LENGTH[kind]).trimEnd());
}
const slotsOf = (kind, label) => ({
  label,
  banks: () => BANKS[kind].map((b, i) => [i, b.label]),
  count: (bank) => BANKS[kind][bank].count,
  slotLabel: (bank, i) => slotNumber(BANKS[kind][bank], i),
  name: nameOf(kind),
  names: (bank) => BANKS[kind][bank].known ?? null,
  recall: (bank, i, ctx) => selectMsgs(ctx, kind, BANKS[kind][bank], i),
  play: async (api, bank, i) => { try { await selectSound(api, kind, BANKS[kind][bank], i); } catch (e) { api.toast(e.message, 'warn'); } },
  fetch: async (api, bank, i) => { await selectSound(api, kind, BANKS[kind][bank], i); return learn(kind, await fetchParts(api, BUILT[kind])); },
  scanBank: (api, bank, onName, stop) => scanNames(api, kind, bank, onName, stop),
  writable: (bank) => kind === 'live' && BANKS.live[bank].user !== undefined,
  ...(kind === 'live' ? {
    store: (bank, i, ctx, d) => STORE.slotMsgs(writeParts(LIVEB, d, ctx.deviceId, userAt(kind, BANKS.live[bank].user + i))),
    storeQuestion: (bank, i) => `Store in user live set ${slotNumber(BANKS.live[bank], i)}? The next question tells the risk.`,
  } : {}),
  autoNames: BANKS[kind].map((b, i) => [b, i]).filter(([b]) => b.user !== undefined).map(([, i]) => i),
  note: `Play selects the ${{ live: 'live set', studio: 'studio set', tone: 'tone for the layer or part chosen above', kit: 'rhythm set for the layer or part chosen above' }[kind]}; Edit also reads it. ${KEEP[kind] ?? LOST}`,
});

// ------------------------------------------------------------------ simulator (demo mode, tests)
function simulate() {
  let userWrites = 0;
  const rowsOf = Object.fromEntries(Object.entries(FW.BLOCKS).map(([k, rows]) => [k, rows.filter((r) => r[1] > 1)]));
  const D = Object.fromEntries(Object.entries(BUILT).map(([k, b]) => [k, defaults(b)]));
  const withName = (d, kind, name) => { for (let i = 0; i < NAME_LENGTH[kind]; i++) d[i] = name.charCodeAt(i) || 32; return d; };
  const fresh = (kind, name) => withName(Uint8Array.from(D[kind]), kind, name);
  const stored = new Map();
  const storedData = (kind, i) => { const k = `${kind}${i}`; if (!stored.has(k)) stored.set(k, fresh(kind, kind === 'live' ? 'INIT LIVE' : 'INIT STUDIO')); return stored.get(k); };
  { // our own set-up: the first live set has a tone and a rhythm set
    const d = withName(storedData('live', 0), 'live', 'Demo Live Set');
    d.set(presetOf('kit'), HOLD[1].o); setModify(d, HOLD[1].modify, presetOf('kit')); d[HOLD[1].o - 5] = 1;
    withName(storedData('studio', 0), 'studio', 'Demo Studio Set').set(presetOf('kit'), HOLD[4 + 9].o); setModify(storedData('studio', 0), HOLD[4 + 9].modify, presetOf('kit'));
  }
  const system = Uint8Array.from(D.system), sets = {}, tones = [];
  const loadTone = (n) => { const s = soundOf(...bytesAt(n, sets[PLACES[n].object])); tones[n] = s && s.i >= 0 ? { kind: s.kind, d: fresh(s.kind, s.b.known[s.i]) } : null; };
  const load = (kind, b, i) => { sets[kind] = b.user === undefined ? fresh(kind, b.known[i]) : Uint8Array.from(storedData(kind, b.user + i)); PLACES.forEach((x, n) => { if (x.object === kind) loadTone(n); }); };
  const loadLive = () => { const [m, l, pc] = system.slice(setPick.at, setPick.at + 3), b = BANKS.live.find((x) => x.msb === m && x.lsb === l); if (b && pc < b.count) { load('live', b, pc); layTempo(system, sets.live); } };
  loadLive(); load('studio', BANKS.studio[0], 0);
  const bankOf = range(16, () => [0, 0]);
  /** Every block that starts below `to` and ends after `from`: [address, part, data, stored]. */
  function blocks(from, to) {
    const out = [];
    const add = (built, base, d, user) => { const zero = built.parts[0].address; for (const p of built.parts) { const a = base + p.address - zero; if (a < to && a + p.size > from) out.push([a, p, d(), user]); } };
    add(SYSB, SETUP, () => system);
    if (from < STORED.live.at) { add(LIVEB, LIVE, () => sets.live); add(STUDIOB, STUDIO, () => sets.studio); tones.forEach((t, n) => { if (t) add(BUILT[t.kind], toneAt(t.kind, n), () => t.d); }); }
    for (const [kind, s] of Object.entries(STORED)) for (let i = Math.max(0, Math.floor((from - s.at) / AREA)); i < s.count && userAt(kind, i) < to; i++) add(BUILT[kind], userAt(kind, i), () => storedData(kind, i), true);
    return out.sort((x, y) => x[0] - y[0]);
  }
  function write(a, data) {
    const hits = [];
    for (const [from0, p, d, user] of blocks(a, a + data.length)) {
      const from = Math.max(0, a - from0), to = Math.min(p.size, a + data.length - from0);
      const cut = rowsOf[p.fw].filter(([o, n]) => (o < from && o + n > from) || (o < to && o + n > to)); // a value is taken whole or not at all
      const lays = (x = from, y = to) => { for (let i = Math.max(from, x); i < Math.min(to, y); i++) if (!cut.some(([o, n]) => i >= o && i < o + n)) d[p.offset + i] = data[from0 + i - a]; };
      lays();
      if (user) userWrites++; else hits.push([p, d, (o, n = 1) => from < o + n && to > o, lays]);
    }
    for (const [p, d, got, lays] of hits) {
      for (const [{ offset: lo, plain }, { offset: hi }] of PAIRS.get(p) ?? []) if (d[lo] > d[hi]) { const at = lo - p.offset - (/^PMT4/.test(plain) ? PMT_STEP : 0); if (got(at)) d[hi] = d[lo]; else if (got(at + 1)) d[lo] = d[hi]; }
      if (p.fw === 'setup' && got(0)) resetMasters(system);
      if (p.fw === 'setup' && got(1, 3)) loadLive();
      if (p.fw === 'live' && got(LIVE_TEMPO.offset - p.offset, 2)) layTempo(system, sets.live);
      const tune = TUNES.find((x) => x.built.parts.includes(p) && x.at >= p.offset && x.at < p.offset + p.size), o = tune && tune.at - p.offset;
      if (tune && got(o, 2)) { layScale(d, tune.at); lays(o + 2, o + 14); }
      const n = HOLD.findIndex((x) => x.built.parts.includes(p) && x.o === p.offset + TONE_BYTES);
      if (n >= 0 && got(TONE_BYTES, 3)) { setModify(d, HOLD[n].modify, bytesAt(n, d)); loadTone(n); }
    }
  }
  function channelMessage([status, x, y]) {
    const ch = status & 15, b = bankOf[ch];
    if ((status & 0xf0) === 0xb0) { if (x === 0) b[0] = y; if (x === 32) b[1] = y; return; }
    if ((status & 0xf0) !== 0xc0 || system[setupPart.offset] !== STUDIO_MODE) return;
    if (ch === system[CONTROL_CHANNEL] && b[0] === 85) { if (b[1] === 0 && x < 8) { system.set([85, 0, x], setupPart.offset + 4); load('studio', BANKS.studio[0], x); } return; }
    HOLD.forEach((h, n) => { if (h.object === 'studio' && sets.studio[h.o - TONE_BYTES] === ch) { sets.studio.set([...b, x], h.o); setModify(sets.studio, h.modify, [...b, x]); loadTone(n); } });
  }
  return {
    userWrites: () => userWrites, kind: (n) => tones[n]?.kind ?? null, mode: () => system[setupPart.offset],
    handle(raw) {
      const d = Array.from(raw);
      if (d[0] !== 0xf0) { if (!(d[0] >= 0x80 && d[0] < 0xf0)) return null; channelMessage(d); return []; }
      if (d[1] === 0x7e && d[3] === 0x06 && d[4] === 0x01) return d[2] === 0x10 || d[2] === 0x7f ? [[0xf0, 0x7e, 0x10, 0x06, 0x02, 0x41, 0x4c, 0x02, 0x00, 0x00, 0x00, 0x03, 0x00, 0x00, 0xf7]] : [];
      if (!isMine(d)) return null;
      if (d[2] !== 0x10 && d[2] !== 0x7f) return [];
      if (d[CMD] === 0x12) { const p = parseDt1(Uint8Array.from(d), MODEL); if (p?.ok) write(addrToInt(p.addr), Array.from(p.data)); return []; }
      if (d[CMD] !== 0x11) return [];
      const a = addressOf(d), to = a + addrToInt(d.slice(HEAD, HEAD + 4)), out = [];
      for (const [from0, p, data] of blocks(a, to)) {
        let from = Math.max(0, a - from0), end = Math.min(p.size, to - from0);
        for (const [o, n] of rowsOf[p.fw]) if (o < from && o + n > from) from = o + n;
        for (const [o, n] of rowsOf[p.fw]) if (o < end && o + n > end) end = o; // a value of several bytes is sent whole or not at all
        if (end > from) out.push(dt1(MODEL, 0x10, intToAddr(from0 + from), Array.from(data.slice(p.offset + from, p.offset + end))));
      }
      return out;
    },
  };
}

function describe(raw) {
  if (!isMine(raw)) return null;
  const a = addressOf(raw);
  if (raw[CMD] === 0x11) return `${N} RQ1 ${hex4(a)} size ${addrToInt(Array.from(raw.slice(HEAD, HEAD + 4)))}`;
  const p = parseDt1(raw, MODEL), what = place(a)?.label;
  return p ? `${N} DT1 ${hex4(a)} (${p.data.length} bytes)${what ? `: ${what}` : ''}${p.ok ? '' : ' checksum error'}` : null;
}
/** A SysEx file split into the memories it holds (Branch Library). */
function libraryItems(msgs) {
  const items = new Map();
  for (const m of msgs) {
    const p = parseDt1(m, MODEL), a = p?.ok ? addrToInt(p.addr) : null;
    const w = (a !== null && place(a)) || { key: 'other', label: 'Other messages', object: null };
    if (!items.has(w.key)) items.set(w.key, { key: w.key, label: w.label, object: w.object, name: '', msgs: [] });
    const it = items.get(w.key);
    it.msgs.push(m);
    if (w.object && w.object !== 'system' && a === w.base && p.data.length >= NAME_LENGTH[w.object]) it.name = readText(p.data, 0, NAME_LENGTH[w.object]);
  }
  return [...items.values()];
}

const TR = gigTranslator(BUILT, { HOLD, KEYS, WAVES, NAMES: FW.NAMES, bytesAt, setModify, modifyFirst, presetOf });
/** The messages of a whole object. A tone goes to a layer or part that plays its kind: any other one first gets the first preset of the kind. */
function sendWhole(kind, d, ctx) {
  const out = writeParts(BUILT[kind], d, ctx.deviceId);
  if (!KINDS.includes(kind)) return out.flatMap(withoutSelects);
  const n = target[kind].n;
  return kindOf(playing[n]) === kind ? out : [dt1(MODEL, ctx.deviceId, intToAddr(PLACES[n].sel), presetOf(kind)), ...out];
}
const syx = (kind) => {
  const built = BUILT[kind];
  return {
    init: () => defaults(built), params: built.params, size: built.size,
    receive: (raw, data) => { const d = Uint8Array.from(data); return lay(built, d, raw) ? d : null; },
    sendAll: { label: `Send to ${N}`, memory: false, build: (d, ctx) => sendWhole(kind, d, ctx) },
    toSyx: (d, ctx) => writeParts(built, d, ctx.deviceId, built.parts[0].address).flat(), fromSyx: fromSyx(built, kind),
    fetch: async (api) => { if (KINDS.includes(kind)) await findPlace(api, kind); return learn(kind, await fetchParts(api, built)); },
  };
};
const sound = (kind) => ({
  ...syx(kind), setName: (d, name) => byteName({ at: 0, length: NAME_LENGTH[kind] }).set(d, name), name: nameOf(kind), nameField: nameFieldOf(BUILT[kind], NAME_LENGTH[kind]), cols: 3, toCommon: TR[kind].toCommon, fromCommon: TR[kind].fromCommon,
  ...(KINDS.includes(kind) ? { target: {
    label: 'Edit', title: `The layer or part whose ${WORD[kind].replace(/^R/, 'r')} you edit`, value: () => String(target[kind].n), set: (v) => { target[kind] = { n: Number(v), chosen: true }; },
    options: () => PLACES.map((x, n) => { const k = kindOf(playing[n]); return [String(n), `${x.label}${k ? ` - ${k === 'kit' ? 'rhythm set' : 'tone'}` : ''}`]; }),
  } } : {}),
});
const modeAction = (label, mode, what) => ({ label, title: `Sets the Sound Mode: the ${N} plays the ${what}`, run: (api) => { api.send(setMode(api.ctx, mode)); } });

// ------------------------------------------------------------------ dumps
const ask = (address, size) => (ctx) => rq1(MODEL, ctx.deviceId, intToAddr(address), size);
/** One request for a whole set: the unit answers with one message for each block. */
const setStep = (kind, base) => { const p = BUILT[kind].parts, last = p.reduce((x, y) => (y.address > x.address ? y : x)); return { bytes: ask(base, last.address - p[0].address + last.size), expect: p.length, seconds: kind === 'live' ? 0.7 : 1.9 }; };
const nowDump = [
  ...SYSB.parts.map((p, i, all) => ({ label: `System (${i + 1}/${all.length})`, bytes: ask(p.address, p.size), expect: 1 })), { label: 'Live set', ...setStep('live', LIVE) }, { label: 'Studio set', ...setStep('studio', STUDIO) },
  ...PLACES.map((x) => ({ label: `${x.label}: tone`, bytes: ask(x.at, TONE_STEP) })),
];
const userDump = [
  ...range(256, (i) => { const from = i & ~127, entry = `Stored live sets ${from + 1}-${from + 128}`; return { label: `User live set ${num(i + 1)}`, ...setStep('live', userAt('live', i)), entry, group: entry }; }),
  ...range(8, (i) => ({ label: `Stored studio set ${i + 1}`, ...setStep('studio', userAt('studio', i)), entry: 'Stored studio sets', group: 'Stored studio sets' })),
];

const TONE_CARDS = ['Tone', 'Rhythm set', 'Key', 'Structure', 'Partial', 'Partial 1', 'Partial 2', 'Partial 3', 'Partial 4', 'Wave', 'Wave 1', 'Wave 2', 'Wave 3', 'Wave 4', 'Pitch', 'Filter', 'Amplifier', 'LFO 1', 'LFO 2', 'LFO step', 'Pan', 'Output', 'Voice', 'Offsets', 'Modify', 'Preview'];
const last = (cards) => [...cards.filter((c) => c.group !== FURTHER), ...cards.filter((c) => c.group === FURTHER)];
const SET_CARDS = ['Live set', 'Studio set', 'Layer', 'Part', 'Modify', 'Offsets', 'Output', 'Keyboard range', 'Velocity range', 'Voice', 'Pitch offsets', 'Filter offsets', 'Amplifier offsets', 'LFO 1 offsets', 'LFO 2 offsets', 'Partials', 'Arpeggio', 'Chord memory', 'Split', 'Buttons S1 and S2'];

const def = {
  coverage: `Edits what the ${N} plays now: the live set with four layers, two MFX, chorus, reverb, arpeggio and chord memory, the studio set with 16 parts, the PCM tone or rhythm set of each layer and part, and the system settings its messages reach. Reads all user live sets for a backup and stores a live set in the user memory, with a warning: a power cut while the unit writes can lose them all. The unit has no memory for tones. Songs of the recorder are not reached. Checked with its own OS 1.11 in an emulator, not on hardware.`,
  unitSetup: [
    // names and values from the OS (its system settings); the places from the Owner's Manual p. 80 and 82
    { name: 'Device ID', value: '17', where: 'MENU: System, [3] MIDI/SYNC, [1] GENERL', need: 'an answer. The Connect page counts from 0: 17 is 16 there.', required: true },
    { name: 'Receive Exclusive', value: 'ON', where: 'MENU: System, [3] MIDI/SYNC, [3] RX', need: 'reading and sending sounds.', required: true, more: 'Press [6] WRITE on that screen to keep it after power off.' },
    { name: 'After switching on', value: 'Wait about half a minute', where: 'Each time you switch it on', need: 'the whole list of user live sets.', more: 'The unit loads them after it starts. Read too early they are "INIT LIVE".' },
  ],
  sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0x10 },
  minGap: 20,
  // the unit loads a sound when its bytes arrive
  gapAfter: (raw) => {
    if (raw?.length === 2 && (raw[0] & 0xf0) === 0xc0) return 500;
    const p = isMine(raw) && raw[CMD] === 0x12 ? parseDt1(Uint8Array.from(raw), MODEL) : null;
    if (!p?.ok) return 0;
    const a = addrToInt(p.addr), end = a + p.data.length;
    if (a < HELD.at + HELD.n && end > HELD.at) return 500;
    return PLACES.some((x) => a < x.sel + 3 && end > x.sel) ? 200 : 0;
  },
  speedTest: { target: { object: 'live', label: 'Live set' } },
  describe, simulate, libraryItems, skipOnSend, beforeWrite: STORE.beforeWrite, afterSend: STORE.afterSend,
  tidySend: (msgs) => msgs.filter((m) => !skipOnSend(m)).flatMap(withoutSelects),
  identity: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 0x06 && raw[4] === 0x02 && raw[5] === 0x41 && raw[6] === 0x4c && raw[7] === 0x02,
  recognise: (raw) => !!parseDt1(raw, MODEL)?.ok,
  isOwn: isMine,
  isRequest: (raw) => isMine(raw) && raw[CMD] === 0x11,
  fullDump: [...nowDump.map((s) => ({ ...s, entry: 'What plays now', group: 'What plays now' })), ...userDump],
  objects: [
    {
      key: 'live', page: 'Live set', icon: '☰', label: 'Live set', autoLoad: true, ...sound('live'),
      sections: [{ key: 'common', label: 'Common' }, ...range(4, (n) => ({ key: `l${n}`, label: `Layer ${n + 1}` })), { key: 'x0', label: 'MFX 1' }, { key: 'x1', label: 'MFX 2' }, { key: 'fx', label: 'Chorus + Reverb' }, { key: 'play', label: 'Arpeggio + Chords' }],
      layout: last(cardOrder(LIVEB, SET_CARDS)),
      multi: {
        page: 'Layers', label: 'Layers', count: 4, section: (i) => `l${i}`, partLabel: (i) => `Layer ${i + 1} (${LAYER_NAMES[i]})`,
        columns: [{ label: 'On', params: ['Switch'], role: 'on' }, { label: 'Tone', params: ['Tone Bank', 'Tone'], role: 'patch' }, { label: 'Level', params: ['Level'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Octave', params: ['Octave Shift'] }, { label: 'Key range', params: ['Range Lower', 'Range Upper'] }],
        note: `The four layers of the live set. ${KEEP.live}`,
      },
      note: `The live set that plays in LIVE mode, heard at once. Sending the whole live set loads its tones again: edits of them are lost. ${KEEP.live}`,
      slots: slotsOf('live', 'Live sets'), actions: [modeAction('LIVE mode', LIVE_MODE, 'live set'), STORE.putBack],
    },
    {
      key: 'studio', page: 'Studio set', icon: '◫', label: 'Studio set', ...sound('studio'),
      sections: [{ key: 'common', label: 'Common' }, { key: 'x0', label: 'MFX 1' }, { key: 'x1', label: 'MFX 2' }, { key: 'fx', label: 'Chorus + Reverb' }, ...range(16, (n) => ({ key: `p${n}`, label: `Part ${n + 1}` }))],
      layout: cardOrder(STUDIOB, SET_CARDS),
      multi: {
        page: 'MIDI channels', label: 'Parts', count: 16, section: (i) => `p${i}`, partLabel: (i) => `Part ${i + 1}`,
        columns: [
          { label: 'On', params: ['Switch'], role: 'on' }, { label: 'Channel', params: ['Receive Channel'], role: 'channel' }, { label: 'Tone', params: ['Tone Bank', 'Tone'], role: 'patch' },
          { label: 'Level', params: ['Level'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Key range', params: ['Range Lower', 'Range Upper'] },
        ],
        note: `The 16 parts of the studio set, heard in STUDIO mode. ${KEEP.studio}`,
      },
      note: `The studio set that plays in STUDIO mode, heard at once. ${KEEP.studio}`,
      slots: slotsOf('studio', 'Studio sets'), actions: [modeAction('STUDIO mode', STUDIO_MODE, 'studio set')],
    },
    {
      key: 'tone', page: 'PCM tone', icon: '◇', label: 'PCM tone', ...sound('tone'),
      sections: [{ key: 'common', label: 'Common' }, { key: 'pmt', label: 'Partial mix' }, ...range(4, (n) => ({ key: `t${n}`, label: `Partial ${n + 1}` }))],
      groupInfo: TONE_INFO, layout: last(cardOrder(TONEB, TONE_CARDS)),
      note: `Edits the tone of a layer or part, heard at once: four partials, each with its waves, pitch, filter, amplifier and two LFOs. ${LOST} This page is not in the manual.`,
      slots: slotsOf('tone', 'PCM tones'),
    },
    {
      key: 'kit', page: 'Rhythm set', icon: '▤', label: 'Rhythm set', ...sound('kit'),
      sections: [{ key: 'common', label: 'Rhythm set' }, ...KEYS.map((k) => ({ key: `k${k}`, label: `${k} ${noteName(k)}` }))], sectionLabel: 'Key', groupInfo: TONE_INFO, layout: last(cardOrder(KITB, TONE_CARDS)),
      nameField: [nameFieldOf(KITB, 12), ...KEYS.map((k) => {
        const part = partOf(KITB, `k${k}`), keys = KITB.params.filter((p) => p.section === `k${k}` && p.group === 'Name').map((p) => p.key);
        return { ...byteName({ at: part.offset, length: 12 }), chars: charRange(32, 126), help: NAME_HELP, label: 'Key name', section: `k${k}`, card: 'Name', keys, send: (d, ctx, before) => paramChanges(KITB, keys, d, ctx, before) };
      })],
      note: `Edits the rhythm set of a layer or part, heard at once, one key at a time, with up to four waves on each key from 21 to 108. ${LOST} This page is not in the manual.`,
      slots: slotsOf('kit', 'Rhythm sets'),
    },
    {
      key: 'system', page: 'System', icon: '⚙', label: 'System', mainlib: false, ...syx('system'), cols: 3, namesFrom: ['live', 'studio'],
      sections: [{ key: 'system', label: 'System' }, { key: 'setup', label: 'Setup' }, { key: 'control', label: 'Controllers' }, { key: 'mastering', label: 'Mastering' }, { key: 'input', label: 'Input' }, { key: 'sync', label: 'Sync + Metronome' }, { key: 'solo', label: 'Solo synth' }], layout: cardOrder(SYSB, ['Mode', 'Live mode', 'Keyboard', 'Master', 'MIDI', 'Tempo']),
      note: `Counts until the ${N} is switched off, unless you save the system settings on the unit.`,
    },
  ],
  requests: nowDump,
  templates: [],
};

export default def;
export const _test = {
  BUILT, BANKS, KINDS, PLACES, HOLD, STORED, HELD, SIDES, SETUP, SYSTEM, LIVE, STUDIO, KEYS, PAIRS, TUNES, WAVES, defaults, place, target, playing, toneAt, partAt, layerAt, userAt, soundOf, kindOf, presetOf, setPick, setupPart, CONTROL_CHANNEL,
  STORE, blocksOf, selectMsgs, skipOnSend, withoutSelects, isUserAddress, scaleNotes, modifyFirst, modifyKind, modifyShape, addressOf, CMD,
  reset: () => { for (const k of KINDS) target[k] = { n: 0, chosen: false }; playing.fill(null); },
};
