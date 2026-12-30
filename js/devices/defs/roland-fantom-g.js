// Roland Fantom-G6 / G7 / G8, OS 1.50: patches, rhythm sets, sample sets, live sets, studio sets, arpeggios, chords and the system. Made from the tables of its
// OS (roland-fantom-g-fw.js) with the XV family's blocks (roland-xv-map.js, roland-xv-build.js). docs/devices/roland-fantom-g.md
//
// Unlike the Fantom-X it has no patch mode: SINGLE and LIVE play the 8 parts of the live set (SINGLE: part 1 on the keyboard), STUDIO the 16 parts of
// the studio set. A part plays a patch, a rhythm set or a sample set; each has an address of its own in the part, and only the one in use answers.
// User memories take writes at any time and nothing has to be opened first, but they are kept only by Save Project on the unit: no message does it.

import { readText, readParam } from '../../core/model/memmap.js';
import { rq1, dt1, readBlock, intToAddr, addrToInt, parseDt1, isDamaged, DAMAGED } from '../../core/midi/roland.js';
import { categoryFromRoland } from '../../core/mainlib/categories.js';
import { pickFiles } from '../../core/ui/dom.js';
import { byteName, charRange, paramChanges } from '../generic/namefield.js';
import { addUnit, noteName, num3, LABELS, CARDS } from './roland-xv-map.js';
import { TEXTS } from './roland-xv-fw.js';
import { xvBlocks, rangeEnds, TONE_CARDS, ENVELOPES, NAME_HELP } from './roland-xv-build.js';
import { xvTranslator } from './roland-xv-translate.js';
import { samplesWithAudio, simulatedAudio } from './roland-sample-audio.js';
import { tableTexts, waveChoice, sentence, by } from './roland-fantom.js';
import { multisamplePage, sampleLook, sampleList } from './roland-multisample.js';
import { readSvd } from './roland-fantom-g-files.js';
import { songsPage } from './roland-fantom-g-songs.js';
import * as fw from './roland-fantom-g-fw.js';

const N = 'Fantom-G', id = 'roland-fantom-g', MODEL = [0, 0, 0x27];
const A = (s) => addrToInt(s.split(' ').map((x) => parseInt(x, 16)));
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hex4 = (n) => intToAddr(n).map((b) => b.toString(16).padStart(2, '0')).join(' ');
const names = (s) => s.split('|');
const KEYS = range(88, (i) => i + 21), ALL_KEYS = range(128, (i) => i), PADS = range(16, (i) => i);

// ------------------------------------------------------------------ the blocks, with the labels the XV family's code knows
const T = tableTexts(fw.TEXTS);
/** Rows of a block with other labels: name(label without the block's own words, row, whole label). */
const rows = (key, cut, name = (l) => l, from = 0, to) => T.rows(fw.ROWS[key]).slice(from, to).map((r, i) => {
  const l = sentence(r[0].replace(/^.*(Memo \d+)$/, '$1').replace(cut ?? /^\b$/, '')).replace(/^Scale tune for /i, '').replace(/ velo$/, ' velocity').replace(/^Magi /, 'Magic ').replace(/^Effect(\d)/, 'Effect $1').replace(/MFX(\d) switch/, 'MFX $1 switch');
  return [/^(Name|Memo) \d/.test(r[0].replace(/^.*(Memo \d+)$/, '$1')) ? r[0].replace(/^.*(Memo \d+)$/, '$1') : name(l, i, r[0]), ...r.slice(1)];
});
const KEY_RANGE = (l) => l.replace(/^Keyboard range/, 'Key range').replace(/^Patch bank select MSB$/, 'Bank MSB').replace(/^Patch bank select LSB$/, 'Bank LSB').replace(/^Patch program number$/, 'Program');
const PART = (l) => (/^(Level|Pan)$/.test(l) ? `Part ${l.toLowerCase()}` : l === 'Mono/Poly' ? 'Mono/poly' : KEY_RANGE(l));
const FX_ROWS = (key, l) => rows(key, null, (x, i) => l[i] ?? x);
const CHORUS = ['Chorus type', 'Chorus level', 'Chorus output assign', 'Reserved', 'Chorus output select'];
const inputs = (key) => rows(key, /^External /, (l) => l, 0, 8), inputFx = (key) => rows(key, null, (l, i) => (i ? l : 'Input effect type'), 8);
const CATEGORIES = Object.values(TEXTS).map((l) => (typeof l === 'string' ? l.split('|') : l)).find((l) => l[0] === 'NO ASSIGN').slice(0, 39); // the whole words of its short names
const NAMED = [[/^Name /, 'Name'], [/^Memo /, 'Memo']];
const ROWS = {
  setup: rows('setup'), sysCommon: rows('sysCommon'), mastering: rows('mastering'), sysCtl: rows('sysCtl'), midi: rows('midi'), tmt: T.rows(fw.ROWS.tmt), tone: T.rows(fw.ROWS.tone), key: T.rows(fw.ROWS.key).map((r, i) => (i < 157 ? r : [sentence(r[0]), ...r.slice(1)])),
  pMfx: T.rows(fw.ROWS.pMfx), pReverb: T.rows(fw.ROWS.pReverb), gMfx: FX_ROWS('sMfx', LABELS.pMfx), gChorus: FX_ROWS('pChorus', CHORUS), kReverb: FX_ROWS('kReverb', LABELS.pReverb),
  gIn: inputs('extInput'), gStudioIn: inputs('sExtInput'), gInFx: inputFx('extInput'), gStudioInFx: inputFx('sExtInput'),
  gLive: rows('live', /^Live Set /), gStudio: rows('studio', /^Studio Set /, (l) => l.replace(/^Insert MFX/i, 'MFX')), gLiveLevel: rows('levelLive'), gStudioLevel: rows('levelStudio'),
  gPart: rows('part', /^Part /, PART), gStudioPart: rows('sPart', /^Part /, PART), gArx: rows('arx', /^Part /, PART), gExt: rows('ext', /^(External|Part) /, KEY_RANGE), gCtl: rows('setCtl'), gStudioCtl: rows('sSetCtl'),
  // the first 12 bytes were the name on the Fantom-X; here the name is in the second block
  gPatch: T.rows(fw.ROWS.patch).map((r, i) => [i < 13 || r[5] === 'x' && i !== 13 ? 'Reserved' : LABELS.patch[i] ?? sentence(r[0]), ...r.slice(1)]),
  gPatch2: rows('patch2', /^Patch /).map((r) => (r[0] === 'Category' ? [...r.slice(0, 5), CATEGORIES] : r)),
  gTone2: rows('tone2', /^Tone /, (l) => l.replace(/^LFO step(\d+) data$/i, 'LFO step $1 level').replace(/^LFO step(\d+) type$/i, 'LFO step $1 curve').replace(/^LFO end step$/i, 'End step')),
  gRhythm: T.rows(fw.ROWS.rhythm).map((r, i) => [i === 12 ? 'Rhythm level' : 'Reserved', ...r.slice(1)]), gRhythm2: rows('rhythm2', /^Rhythm /), gKey2: rows('key2', /^Tone /),
  gSampleSet: rows('sset', /^Sample Set /), gPad: rows('pad', /^Tone /, (l) => l.replace(/^Wave number L.*$/i, 'Wave number L (mono)')),
  gMulti: rows('multi', /^Multisample /), gMultiKey: rows('multiKey', /^WPF /, (l) => ({ 'Number L': 'Sample L (mono)', 'Number R': 'Sample R' }[l] ?? l)),
  gArp: rows('arp'), gChord: rows('chord'), gArpSet: rows('arpSet', null, (l) => l.replace(/^(Pad \d+) .*/, '$1')), gChordSet: rows('chordSet', null, (l) => l.replace(/^(Pad \d+) .*/, '$1')),
};
const padRows = (key) => by([...NAMED, [/./, 'Pads']], ROWS[key]);
const ctlRows = (key) => by([[/^(Pad \d+) /, (s) => s], [/^Beam/, 'D Beam'], [/^(Knob|Slider|Switch)/, 'Knobs, sliders and switches'], [/^Arpeggio/, 'Arpeggio'], [/^(Rolled )?chord/i, 'Chord'], [/./, 'Pads and sets']], ROWS[key]);
const partRows = (key) => by([[/^(Receive|Mute)/, 'MIDI'], [/^(Bank|Program)/, 'Patch'], [/level$|Part pan|assign|select/, 'Level and output'], [/^(Vibrato)/, 'Vibrato'], [/^(Key|Velocity) range/, 'Key range'], [/^(Keyboard switch|Control)/, 'Keyboard and controllers'], [/^[A-G]#?$/, 'Scale tune'], [/./, 'Tone']], ROWS[key]);
const common = (key, second) => by([...NAMED, ...(second ?? []), [/./, 'Common']], ROWS[key]);

addUnit(id, {
  rows: ROWS,
  types: { mfx: T.fx(fw.FX_TYPES.mfx), chorus: T.fx(fw.FX_TYPES.chorus), reverb: T.fx(fw.FX_TYPES.reverb), input: [{ name: '---', p: [] }, ...T.fx(fw.FX_TYPES.input)] },
  shape: { chorus: { first: 5, params: 20 }, input: { name: 'Input effect', first: 1, params: 20, place: 3 } },
  fxBlocks: { gMfx: 'mfx', gChorus: 'chorus', kReverb: 'reverb', gInFx: 'input', gStudioInFx: 'input', pMfx: 'mfx', pReverb: 'reverb' },
  cards: {
    setup: by([[/^(Sound mode|(Live|Studio) set)/i, 'Sounds'], [/^(Arpeggio|Chord)/, 'Arpeggio and chord sets'], [/./, 'Keyboard']], ROWS.setup),
    sysCommon: by([[/^[A-G]#?$/, 'Scale tune'], [/^System control/, 'System controllers'], [/channel|^Receive/, 'MIDI'], [/(MFX \d|Mastering|Input FX) switch|reverb/i, 'Effects'], [/./, 'General']], ROWS.sysCommon),
    mastering: by([[/^(Low|Mid|High) band/, (s) => `${s} band`], [/./, 'Mastering']], ROWS.mastering),
    sysCtl: by([[/^Transmit/, 'MIDI'], [/^(D )?Beam/, 'D Beam'], [/^(Knob|Slider|Switch|S1|Magi)/, 'Knobs, sliders and switches'], [/^Pad/, 'Pads'], [/./, 'Keyboard and pedals']], ROWS.sysCtl),
    ...Object.fromEntries(['gIn', 'gStudioIn'].map((k) => [k, () => 'External input'])), ...Object.fromEntries(['gInFx', 'gStudioInFx'].map((k) => [k, () => 'Input effect'])),
    gLive: common('gLive'), gStudio: common('gStudio'), gPart: partRows('gPart'), gStudioPart: partRows('gStudioPart'), gArx: partRows('gArx'), gCtl: ctlRows('gCtl'), gStudioCtl: ctlRows('gStudioCtl'),
    gPatch: (i) => (i < 78 ? CARDS.patch(i) : 'Common'), gPatch2: common('gPatch2', [[/switch$|Category/i, 'Common'], [/^(Legato|Hold bend|Bend mode)/i, 'Key assign and portamento']]),
    tone: (i) => (i >= 125 ? 'Reserved' : undefined), key: (i) => (i >= 157 ? 'Key' : undefined), gTone2: by([[/^Output/, 'Output'], [/^(LFO step|End step)/, 'LFO step'], [/./, 'Reserved']], ROWS.gTone2),
    gRhythm: () => 'Common', gRhythm2: common('gRhythm2'), gKey2: () => 'Output', gSampleSet: common('gSampleSet'),
    gPad: by([[/^(Wave|Tempo|Direction|Trigger)/, 'Wave'], [/tune$/, 'Pitch'], [/send|output/i, 'Output'], [/./, 'Pad']], ROWS.gPad),
    gMulti: common('gMulti'), gMultiKey: () => 'Sample',
    gArp: common('gArp'), gChord: by([...NAMED, [/./, 'Notes']], ROWS.gChord), gArpSet: padRows('gArpSet'), gChordSet: padRows('gChordSet'),
  },
});

// ------------------------------------------------------------------ addresses
const SETUP = A('01 00 00 00'), SYSTEM = A('02 00 00 00'), LIVE = A('10 00 00 00'), STUDIO = A('18 00 00 00');
const SOUND_AT = { patch: 0, sset: A('00 08 00 00'), rhythm: A('00 10 00 00') }; // the three kinds of sound of a part
const SETS = {
  live: { at: LIVE, sounds: A('11 00 00 00'), parts: 8, mode: 1, setup: 1, word: 'Live set' },
  studio: { at: STUDIO, sounds: A('19 00 00 00'), parts: 16, mode: 2, setup: 4, word: 'Studio set' },
};
const PART_AT = A('00 00 20 00'), CHOICE = 2; // a part's bank MSB, LSB, program
const partSound = (set, p) => SETS[set].sounds + p * A('00 20 00 00');
const STYLE_AT = { arp: { live: A('16 00 00 00'), studio: A('1E 00 00 00') }, chord: { live: A('16 01 00 00'), studio: A('1E 01 00 00') }, arpSet: A('1F 00 00 00'), chordSet: A('1F 01 00 00') };
/** User memories: first address, distance, how many. */
const USER = {
  live: [A('20 00 00 00'), A('00 01 00 00'), 512], studio: [A('28 00 00 00'), A('00 01 00 00'), 128], patch: [A('30 00 00 00'), A('00 01 00 00'), 512], rhythm: [A('40 00 00 00'), A('00 10 00 00'), 64],
  arp: [A('50 00 00 00'), A('00 01 00 00'), 128], chord: [A('51 00 00 00'), A('00 01 00 00'), 128], arpSet: [A('52 00 00 00'), A('00 01 00 00'), 128], chordSet: [A('53 00 00 00'), A('00 01 00 00'), 128],
  sset: [A('68 00 00 00'), A('00 01 00 00'), 128], multi: [A('60 00 00 00'), A('00 02 00 00'), 128],
};
const userAddress = (kind, i) => USER[kind][0] + i * USER[kind][1];
const COMMAND = 0x0f;

// ------------------------------------------------------------------ sound banks
const user = (msb, kind) => range(Math.ceil(USER[kind][2] / 128), (i) => ({ label: `USER${USER[kind][2] > 128 ? ` ${i * 128 + 1}-${i * 128 + 128}` : ''}`, msb, lsb: i, from: i * 128, count: Math.min(128, USER[kind][2]), user: true }));
const fixed = (label, msb, lsb, known) => ({ label, msb, lsb, from: 0, count: known.length, known });
const presets = (msb, lists) => lists.map((s, k) => { const l = names(s); return { ...fixed('', msb, 64 + k, l), from: k * 128, label: lists.length > 1 ? `PRESET ${k * 128 + 1}-${k * 128 + l.length}` : 'PRESET' }; });
const gm = [];
for (const e of names(fw.SOUNDS.patchGM)) { const [, lsb, pc, name] = /^(\d+):(\d+):(.*)$/.exec(e); (gm[lsb] ??= [])[pc - 1] = name; }
// The user samples as patches: the unit makes a patch that plays the sample and gives it the sample's name. There are 2000 places for samples.
const SAMPLE_PATCHES = range(16, (i) => ({ label: `SAMPLE ${i * 128 + 1}-${Math.min(2000, i * 128 + 128)}`, msb: 87, lsb: 32 + i, from: i * 128, count: Math.min(128, 2000 - i * 128), sample: i }));
const GM_KITS = [1, 9, 17, 25, 26, 33, 41, 49, 57];
const BANKS = {
  live: [...user(84, 'live'), ...presets(84, fw.SOUNDS.live)], studio: [...user(85, 'studio'), ...presets(85, [fw.SOUNDS.studio].flat())],
  patch: [...user(87, 'patch'), ...presets(87, fw.SOUNDS.patch), ...SAMPLE_PATCHES, ...range(gm.length, (l) => l).filter((l) => gm[l]).map((l) => fixed(l ? `GM2 variation ${l}` : 'GM2', 121, l, range(128, (i) => gm[l][i] ?? '')))],
  rhythm: [...user(86, 'rhythm'), ...presets(86, [fw.SOUNDS.rhythm].flat()), fixed('GM2', 120, 0, range(57, (i) => names(fw.SOUNDS.rhythmGM)[GM_KITS.indexOf(i + 1)] ?? ''))],
  sset: user(88, 'sset'),
};
const SOUNDS = ['patch', 'rhythm', 'sset'];
const KIND_WORD = { patch: '', rhythm: 'Rhythm ', sset: 'Sample set ' };
const bankIndex = (kind, msb, lsb) => BANKS[kind].findIndex((b) => b.msb === msb && b.lsb === lsb);
const kindOfBank = (msb, lsb) => SOUNDS.find((k) => bankIndex(k, msb, lsb) >= 0) ?? null;
const soundName = (kind, b, i, ctx) => b.known?.[i] ?? (b.sample === undefined ? ctx?.names?.[kind]?.get(`${BANKS[kind].indexOf(b)}:${i}`) : ctx?.names?.sample?.get(`${b.sample}:${i}`)) ?? '';
function bankOptions(kinds, now) {
  const out = kinds.flatMap((k) => BANKS[k].map((b) => [b.msb * 128 + b.lsb, `${kinds.length > 1 ? KIND_WORD[k] : ''}${b.label}`]));
  return out.some(([v]) => v === now) ? out : [...out, [now, `Bank ${now >> 7}/${now & 127}`]];
}
function programOptions(kinds, msb, lsb, now, ctx) {
  const kind = kinds.find((k) => bankIndex(k, msb, lsb) >= 0), b = kind && BANKS[kind][bankIndex(kind, msb, lsb)];
  const list = range(b?.count ?? 128, (i) => i).filter((i) => !b?.known || b.known[i] || i === now).map((i) => [i, `${num3((b?.from ?? 0) + i + 1)} ${b ? soundName(kind, b, i, ctx) : ''}`.trim()]);
  return list.some(([v]) => v === now) ? list : [...list, [now, num3(now + 1)]];
}

// ------------------------------------------------------------------ waves: its own, or the samples and multisamples in its memory (their names once their pages have read them)
const WAVES = names(fw.WAVES_A.join ? fw.WAVES_A.join('|') : fw.WAVES_A);
const WAVE_TYPES = [fw.TEXTS[fw.ROWS.tone.find(([l]) => l === 'Wave Group Type')[5]]].flat().flatMap((s) => names(s));
const SAMPLE_TYPE = WAVE_TYPES.indexOf('SAMPLE'), MULTI_TYPE = WAVE_TYPES.indexOf('MULTISAMPLE'), SAMPLES_ID = 2; // the group ID that the unit writes itself; a key of a multisample finds a sample only under it, a tone and a pad under every ID but 0
const multiLook = (ctx) => ({ options: range(129, (v) => [v, v ? `${num3(v)} ${ctx?.names?.multi?.get(`0:${v - 1}`) ?? ''}`.trim() : 'OFF']) });
const own = waveChoice([WAVES], WAVE_TYPES, ['INT'], { [SAMPLE_TYPE]: [[SAMPLES_ID, 'USER']], [MULTI_TYPE]: [[SAMPLES_ID, 'USER']], first: { [SAMPLE_TYPE]: SAMPLES_ID, [MULTI_TYPE]: SAMPLES_ID } });
const wave = { ...own, wave: (label, back) => { const w = own.wave(label, back); return { ...w, dynamic: (d, ctx, p) => ({ [SAMPLE_TYPE]: () => sampleLook(ctx, p.read(d)), [MULTI_TYPE]: () => (p.read(d) > 128 ? { input: 'number' } : multiLook(ctx)) }[d[p.offset - back - 1]] ?? (() => w.dynamic(d, ctx, p)))() }; } };

const { build, soundPicker, defaults: first, cardOrder } = xvBlocks({ sysex: MODEL, model: id, caps: { wave }, bankOptions, programOptions });

// ------------------------------------------------------------------ objects
const target = { patch: 'live0', rhythm: 'live7', sset: 'live7', style: 'live' }; // a part of a set; style: whose arpeggio and chord
const partOf = (t) => { const [, set, p] = /^(live|studio)(\d+)$/.exec(t); return { set, p: Number(p) }; };
const soundAt = (kind) => { const { set, p } = partOf(target[kind]); return partSound(set, p) + SOUND_AT[kind]; };
const HOME = Object.fromEntries(SOUNDS.map((k) => [k, partSound('live', 0) + SOUND_AT[k]])); // where these objects are built
const moved = (kind) => (a) => a - HOME[kind] + soundAt(kind);
const effects = (base, reverb = 'pReverb') => [
  { fw: 'pMfx', key: 'x', address: base + A('00 00 02 00'), section: 'mfx', group: 'MFX' }, { fw: 'gChorus', key: 'c', address: base + A('00 00 04 00'), section: 'mfx', group: 'Chorus' }, { fw: reverb, key: 'r', address: base + A('00 00 06 00'), section: 'mfx', group: 'Reverb' },
];
/** The blocks at their addresses, the block with the name first: the name is at the start of the data. */
const [PB, RB, SB] = SOUNDS.map((k) => HOME[k]);
const patchBuilt = build([
  { fw: 'gPatch2', key: 'n', address: PB + A('00 00 30 00'), section: 'common' }, { fw: 'gPatch', key: 'p', address: PB, section: 'common', plain: true, label: (l) => (l === 'Key assign mode' ? 'Mono/poly' : l) },
  ...effects(PB), { fw: 'tmt', key: 'm', address: PB + A('00 00 10 00'), section: 'tmt' },
  ...range(4, (n) => ({ fw: 'tone', key: `t${n}`, address: PB + A('00 00 20 00') + n * A('00 00 02 00'), section: `t${n}`, plain: true, label: (l) => ({ 'Dry send level': 'Output level', 'Chorus send (MFX)': 'Chorus send', 'Reverb send (MFX)': 'Reverb send' }[l] ?? l) })),
  ...range(4, (n) => ({ fw: 'gTone2', key: `u${n}`, address: PB + A('00 00 40 00') + n * A('00 00 02 00'), section: `t${n}` })),
], moved('patch'));
const rhythmBuilt = build([
  { fw: 'gRhythm2', key: 'n', address: RB + A('00 02 00 00'), section: 'common' }, { fw: 'gRhythm', key: 'p', address: RB, section: 'common' }, ...effects(RB, 'kReverb'),
  ...KEYS.map((k, i) => ({ fw: 'key', key: `k${k}`, address: RB + A('00 00 10 00') + i * A('00 00 02 00'), section: `k${k}`, plain: true, label: (l) => ({ 'Dry send level': 'Output level', 'Chorus send (MFX)': 'Chorus send', 'Reverb send (MFX)': 'Reverb send' }[l] ?? l) })),
  ...KEYS.map((k, i) => ({ fw: 'gKey2', key: `u${k}`, address: RB + A('00 02 10 00') + i * A('00 00 02 00'), section: `k${k}` })),
], moved('rhythm'));
const setBuilt = build([
  { fw: 'gSampleSet', key: 'n', address: SB, section: 'common' }, ...effects(SB),
  ...PADS.map((i) => ({ fw: 'gPad', key: `k${i}`, address: SB + A('00 00 10 00') + i * A('00 00 02 00'), section: `k${i}` })),
], moved('sset'));
for (const p of setBuilt.params) if (/^Wave number/.test(p.label)) sampleList(p);
// a multisample: which sample each of the 128 keys plays
const multiBuilt = build([
  { fw: 'gMulti', key: 'n', address: USER.multi[0], section: 'common' },
  ...ALL_KEYS.map((k) => ({ fw: 'gMultiKey', key: `k${k}`, address: USER.multi[0] + A('00 00 10 00') + k * 128, section: `k${k}` })),
]);

const each16 = (fwName, key, at, section, group, label) => range(16, (n) => ({ fw: fwName, key: `${key}${n}`, address: at + n * 128, ...section(n), ...(group ? { group: group(n) } : {}), ...(label ? { label } : {}), plain: true }));
function buildSet(set) {
  const { at, parts } = SETS[set], live = set === 'live';
  const built = build([
    { fw: live ? 'gLive' : 'gStudio', key: 'f', address: at, section: 'common' }, ...[0, 1].map((n) => ({ fw: live ? 'gLiveLevel' : 'gStudioLevel', key: `l${n}`, address: at + A('00 00 01 00') + n * 64, section: 'common', group: `Expansion ${n + 1} output` })),
    ...(live ? [] : [0, 1].map((n) => ({ fw: 'gMfx', key: `x${n}`, address: at + A('00 00 02 00') + n * 256, section: 'mfx', group: `MFX ${n + 1}`, plain: !n, label: (l) => l.replace(/^MFX /, `MFX ${n + 1} `) }))),
    { fw: 'gChorus', key: 'c', address: at + A('00 00 06 00'), section: 'mfx', group: 'Chorus' }, { fw: 'pReverb', key: 'r', address: at + A('00 00 0A 00'), section: 'mfx', group: 'Reverb' },
    ...(live ? [] : [{ fw: 'mastering', key: 'q', address: at + A('00 00 0E 00'), section: 'mastering' }, { fw: 'gStudioIn', key: 'i', address: at + A('00 00 0F 00'), section: 'input' }, { fw: 'gStudioInFx', key: 'j', address: at + A('00 00 0F 08'), section: 'input' }]),
    ...range(parts, (n) => ({ fw: live ? 'gPart' : 'gStudioPart', key: `p${n}`, address: at + PART_AT + n * 128, section: `p${n}`, plain: true })),
    ...each16('gArx', 'a', at + A('00 00 30 00'), (n) => ({ section: `a${n}` })), ...each16('gArx', 'b', at + A('00 00 40 00'), (n) => ({ section: `b${n}` })),
    ...each16('gExt', 'z', at + A('00 00 50 00'), () => ({ section: 'zones' }), (n) => `External part ${n + 1}`),
    { fw: live ? 'gCtl' : 'gStudioCtl', key: 'k', address: at + A('00 00 60 00'), section: 'ctl' },
    ...each16('midi', 'h', at + A('00 00 10 00'), () => ({ section: 'midi' }), (c) => `Channel ${c + 1}`),
  ]);
  const list = built.parts.filter((p) => /^p\d+$/.test(p.section));
  for (const part of list) soundPicker(built, part, CHOICE, SOUNDS, ['Patch bank', 'Patch number']);
  for (const p of built.params) if (p.block === (live ? 'gPart' : 'gStudioPart') && /^Patch (bank|number)$/.test(p.label)) p.plain = p.label;
  // the boards name their own sounds: numbers only
  for (const p of built.params) if (p.block === 'gArx' && /^(Bank|Program)/.test(p.label)) Object.assign(p, p.label === 'Program' ? { group: 'Patch', format: undefined, options: range(128, (i) => [i, num3(i + 1)]) } : { input: 'number', group: 'Patch', format: undefined });
  for (const p of built.params) if (p.block === 'gExt' && p.label === 'Program number') Object.assign(p, { format: undefined, options: range(129, (i) => [i, i < 128 ? num3(i + 1) : 'OFF']) });
  return { built, list };
}
const [liveSet, studioSet] = ['live', 'studio'].map(buildSet);
const PARTS = { live: liveSet.list, studio: studioSet.list };

const sysBuilt = build([
  { fw: 'setup', key: 's', address: SETUP, section: 'setup' }, { fw: 'sysCommon', key: 'g', address: SYSTEM, section: 'system' },
  { fw: 'gMfx', key: 'x', address: SYSTEM + A('00 00 02 00'), section: 'mfx', group: 'MFX' }, { fw: 'mastering', key: 'm', address: SYSTEM + A('00 00 0E 00'), section: 'mastering' },
  { fw: 'gIn', key: 'e', address: SYSTEM + A('00 00 0F 00'), section: 'input' }, { fw: 'gInFx', key: 'i', address: SYSTEM + A('00 00 0F 08'), section: 'input' },
  { fw: 'sysCtl', key: 'k', address: SYSTEM + A('00 00 60 00'), section: 'ctl' },
]);
soundPicker(sysBuilt, sysBuilt.parts[0], SETS.live.setup, ['live'], ['Live set bank', 'Live set']);
soundPicker(sysBuilt, sysBuilt.parts[0], SETS.studio.setup, ['studio'], ['Studio set bank', 'Studio set']);

const styleBase = (kind) => (typeof STYLE_AT[kind] === 'number' ? STYLE_AT[kind] : STYLE_AT[kind][target.style]);
const styleBuilt = (kind, fwName) => { const at = typeof STYLE_AT[kind] === 'number' ? STYLE_AT[kind] : STYLE_AT[kind].live; return build([{ fw: fwName, key: 'v', address: at, section: 'common' }], (a) => a - at + styleBase(kind)); };
const arpBuilt = styleBuilt('arp', 'gArp'), chordBuilt = styleBuilt('chord', 'gChord'), arpSetBuilt = styleBuilt('arpSet', 'gArpSet'), chordSetBuilt = styleBuilt('chordSet', 'gChordSet');
const userStyles = []; // names of the USER styles, once their file is open
{
  const [style, variation, bank] = ['Style', 'Variation', 'Style bank'].map((l) => arpBuilt.params.find((p) => p.label === l));
  const highest = (d) => (d[bank.offset] ? 0 : fw.ARP_VARIATIONS[d[style.offset]] ?? 0);
  Object.assign(bank, { options: [[0, 'PRESET'], [1, 'USER']], relayout: true });
  arpBuilt.params.splice(arpBuilt.params.indexOf(style), 0, ...arpBuilt.params.splice(arpBuilt.params.indexOf(bank), 1)); // the bank before the style
  Object.assign(style, { format: undefined, options: undefined, relayout: true, dynamic: (d) => ({ options: range(128, (i) => [i, `${num3(i + 1)} ${(d[bank.offset] ? userStyles[i] : fw.ARP_STYLES[i]) ?? ''}`.trim()]) }) });
  Object.assign(variation, { format: undefined, options: undefined, dynamic: (d) => { const n = Math.max(highest(d), d[variation.offset]); return { options: range(n + 1, (i) => [i, String(i + 1)]) }; } });
  for (const p of [style, bank]) {
    p.after = (d) => { d[variation.offset] = Math.min(d[variation.offset], highest(d)); return null; };
    const alone = p.send;
    p.send = (v, ctx, d) => [alone(v, ctx, d), variation.send(null, ctx, d.with(variation.offset, Math.min(d[variation.offset], highest(d))))]; // (sent before after() has run)
  }
}
/** The names in ARP_STYLE.BIN, the USER styles of a project: 128 styles of 64 bytes, each with its name first. */
function readStyleNames(b) {
  if (b?.length !== 128 * 64 || range(128, (i) => b.subarray(i * 64, i * 64 + 16)).some((s) => s.some((c) => c && (c < 32 || c > 126)))) return null;
  return range(128, (i) => readText(b, i * 64, 16).trim());
}
async function openStyles(api) {
  const [file] = (await pickFiles('.bin')) ?? [];
  if (!file) return;
  const l = readStyleNames(new Uint8Array(await file.arrayBuffer()));
  if (!l) { api.toast(`"${file.name}" holds no arpeggio styles. Open ARP_STYLE.BIN from the project's folder SEQ/ARP.`, 'warn', 9000); return; }
  userStyles.splice(0, 128, ...l); api.refresh(); api.toast('The user styles have their names.', 'good');
}
for (const p of chordBuilt.params) { const m = /^Chord note(\d+)$/i.exec(p.label); if (m) Object.assign(p, { label: noteName(m[1] - 1), group: `Octave ${Math.floor((m[1] - 1) / 12) - 1}` }); }
/** Numbers of user memories as lists with their names. */
const numbered = (built, find, kind) => {
  const found = built.params.filter((p) => find.test(p.label));
  if (!found.length) throw new Error(`${N}: nothing like ${find}`);
  for (const p of found) Object.assign(p, { format: undefined, options: undefined, input: undefined, program: true, dynamic: (_d, ctx) => ({ options: range(p.max + 1, (i) => [i, `${num3(i + 1)} ${(kind && ctx?.names?.[kind]?.get(`0:${i}`)) ?? ''}`.trim()]) }) });
};
numbered(arpSetBuilt, /^Pad \d+$/, 'arp'); numbered(chordSetBuilt, /^Pad \d+$/, 'chord');
numbered(sysBuilt, /^Arpeggio set number$/i, 'arpSet'); numbered(sysBuilt, /^Chord set number$/i, 'chordSet');
for (const { built } of [liveSet, studioSet]) { numbered(built, /^Arpeggio number$/i, 'arp'); numbered(built, /^Chord number$/i, 'chord'); numbered(built, /^(RPS|Rhythm pattern) set number$/i); }
for (const built of [patchBuilt, rhythmBuilt]) rangeEnds(built, MODEL);

const BUILT = { system: sysBuilt, patch: patchBuilt, rhythm: rhythmBuilt, sset: setBuilt, live: liveSet.built, studio: studioSet.built, arp: arpBuilt, chord: chordBuilt, arpSet: arpSetBuilt, chordSet: chordSetBuilt, multi: multiBuilt };
const LABEL = { system: 'System', patch: 'Patch', rhythm: 'Rhythm set', sset: 'Sample set', live: 'Live set', studio: 'Studio set', arp: 'Arpeggio', chord: 'Chord', arpSet: 'Arpeggio set', chordSet: 'Chord set', multi: 'Multisample' };
const nameLength = (kind) => (kind === 'multi' ? 12 : 16);
const nameRow = (kind) => BUILT[kind].params.find((p) => p.label === 'Name 1'), NAME_AT = Object.fromEntries(Object.keys(USER).map((k) => [k, nameRow(k).offset]));
for (const b of Object.values(BUILT)) for (const p of b.params) if (/^Memo \d/.test(p.label)) Object.assign(p, { hidden: true, group: 'Memo' });
const nameOf = (kind) => (d) => readText(d, NAME_AT[kind], nameLength(kind));
const text = (d, at, length, s) => { for (let i = 0; i < length; i++) d[at + i] = Math.max(32, Math.min(126, String(s ?? '').charCodeAt(i) || 32)); return d; };
const setName = (kind) => (d, s) => { text(d, NAME_AT[kind], nameLength(kind), s); };
const textBox = (kind, label, group, length, more = {}) => {
  const built = BUILT[kind], ps = built.params.filter((p) => p.group === group && (!more.section || p.section === more.section) && new RegExp(`^${group === 'Memo' ? 'Memo' : 'Name'} \\d`).test(p.label)), keys = ps.map((p) => p.key);
  return { ...byteName({ at: ps[0].offset, length }), chars: charRange(32, 126), help: NAME_HELP, keys, ...(label ? { label } : {}), ...more, send: (d, ctx, before) => paramChanges(built, keys, d, ctx, before) };
};
const nameField = (kind) => [textBox(kind, null, 'Name', nameLength(kind), kind === 'rhythm' ? { section: undefined } : {}), ...(BUILT[kind].params.some((p) => p.group === 'Memo') ? [textBox(kind, 'Memo', 'Memo', 32, { section: 'common', card: 'Memo' })] : [])];

const DEFAULTS = {};
function defaults(kind) {
  if (!DEFAULTS[kind]) {
    const d = first(BUILT[kind]);
    for (const set of ['live', 'studio']) if (kind === set) PARTS[set].forEach((p, n) => { d[p.offset] = n; }); // the parts on their channels
    if (kind === 'patch') d[patchBuilt.params.find((p) => p.section === 'tmt' && /^Tone 1 switch$/i.test(p.label)).offset] = 1; // a new patch can be heard
    DEFAULTS[kind] = d;
  }
  return Uint8Array.from(DEFAULTS[kind]);
}

// ------------------------------------------------------------------ reading and writing
const read = (api, a, size, opts) => readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(a), size, opts);
/** Where an object starts: the lowest address of its blocks. */
const start = (built) => built.start ??= Math.min(...built.parts.map((p) => p.address));
const whereIs = (built, base) => (part) => (base === undefined ? built.rebase(part.address) : base + part.address - start(built));
const chooser = (kind) => { if (SETS[kind]) return SETUP + SETS[kind].setup; const { set, p } = partOf(target[kind]); return SETS[set].at + PART_AT + p * 128 + CHOICE; };
const partLabel = (t) => { const { set, p } = partOf(t); return `${SETS[set].word} part ${p + 1}`; };
async function fetchParts(api, kind, base) {
  const built = BUILT[kind];
  if (base === undefined && SOUND_AT[kind] !== undefined) {
    const [msb, lsb] = await read(api, chooser(kind), 3), is = kindOfBank(msb, lsb);
    if (is && is !== kind) throw new Error(`${partLabel(target[kind])} plays a ${LABEL[is].toLowerCase()} now. Choose another part under Edit, or load a ${LABEL[kind].toLowerCase()} from the list.`);
  }
  const out = defaults(kind), at = whereIs(built, base);
  for (const part of built.parts) out.set(await read(api, at(part), part.size), part.offset);
  return out;
}
/** A block in messages of up to 128 bytes, never cut inside a value. */
function writeParts(kind, d, dev, base) {
  const built = BUILT[kind], inside = built.inside ??= new Set(built.params.flatMap((p) => range((p.nibbles || 1) - 1, (i) => p.offset + i + 1)));
  return built.parts.flatMap((part) => {
    const [to, end, out] = [whereIs(built, base)(part), part.offset + part.size, []];
    for (let at = part.offset; at < end;) {
      let next = Math.min(end, at + 128);
      while (next < end && inside.has(next)) next--;
      out.push(dt1(MODEL, dev, intToAddr(to + at - part.offset), Array.from(d.slice(at, next))));
      at = next;
    }
    return out;
  });
}
/** Lay a DT1 over an object's data; base: where the object lies in a file. */
function lay(kind, d, raw, base) {
  const p = parseDt1(raw, MODEL), built = BUILT[kind];
  if (!p?.ok) return false;
  const a = addrToInt(p.addr);
  let hit = false;
  for (const part of built.parts) {
    const k = a - whereIs(built, base)(part);
    for (let i = Math.max(0, -k); i < p.data.length && k + i < part.size; i++) { d[part.offset + k + i] = p.data[i]; hit = true; }
  }
  return hit;
}
/** The object an address belongs to and where that object starts. */
function place(a) {
  if (a >= SETUP && a < SYSTEM + A('00 01 00 00')) return { object: 'system', base: SETUP, key: 'sys', label: 'System' };
  for (const [set, s] of Object.entries(SETS)) {
    if (a >= s.at && a < s.at + A('00 01 00 00')) return { object: set, base: s.at, key: set, label: `${s.word} being played` };
    const p = Math.floor((a - s.sounds) / A('00 20 00 00'));
    if (p >= 0 && p < s.parts) {
      const o = a - partSound(set, p), kind = o < SOUND_AT.sset ? 'patch' : o < SOUND_AT.rhythm ? 'sset' : 'rhythm';
      return { object: kind, base: partSound(set, p) + SOUND_AT[kind], key: `${kind}${set}${p}`, label: `${LABEL[kind]} of ${s.word.toLowerCase()} part ${p + 1}` };
    }
  }
  for (const [kind, at] of Object.entries(STYLE_AT)) for (const [who, b] of typeof at === 'number' ? [['', at]] : Object.entries(at)) if (a >= b && a < b + BUILT[kind].size) return { object: kind, base: b, key: `t${kind}${who}`, label: `${LABEL[kind]} being used${who ? ` (${SETS[who].word.toLowerCase()})` : ''}` };
  for (const [kind, [at, step, n]] of Object.entries(USER)) { const i = Math.floor((a - at) / step); if (i >= 0 && i < n) return { object: kind, base: at + i * step, key: `u${kind}${i}`, label: `User ${LABEL[kind].toLowerCase()} ${num3(i + 1)}` }; }
  return null;
}

// A store reaches the unit's memory at once. It stays there until power off, and longer only after Save Project on the unit.
const KEEP = 'It is gone at power off, unless you save the project on the unit (Save Project).';
const used = (built) => built.used ??= [...new Set(built.params.filter((p) => !p.hidden || /^(Name|Memo)$/.test(p.group)).flatMap((p) => range(p.nibbles || 1, (i) => p.offset + i)))];
async function stored(api, kind, i, data) {
  const got = await fetchParts(api, kind, userAddress(kind, i)).catch(() => null);
  if (got && used(BUILT[kind]).every((k) => got[k] === data[k])) return true;
  api.toast?.(`The ${N} did not store it. Check the connection and the device ID, then store again.`, 'warn', 12000);
  return false;
}
const parsed = (m) => parseDt1(Uint8Array.from(m), MODEL);
const isCommand = (m) => parsed(m)?.addr[0] === COMMAND;
const isUser = (m) => { const p = parsed(m); return !!p?.ok && p.addr[0] >= 0x20 && p.addr[0] < 0x70; };
const tidySend = (msgs) => msgs.filter((m) => !isCommand(m) && !isDamaged(m, MODEL));
/** After many stores at once or a file: the first and the last write to a user memory, read back. */
async function afterSend(api, msgs) {
  const w = msgs.filter(isUser).map(parsed);
  for (const p of new Set([w[0], w.at(-1)].filter(Boolean))) {
    const a = addrToInt(p.addr), { object, base } = place(a) ?? {};
    if (!object) continue;
    const got = await read(api, a, p.data.length).catch(() => null);
    if (!got) return { lost: [], unread: ['the user memories'] };
    const built = BUILT[object], same = new Set(used(built));
    for (const part of built.parts) {
      const at = a - whereIs(built, base)(part);
      for (let i = Math.max(0, -at); i < p.data.length && at + i < part.size; i++) if (same.has(part.offset + at + i) && got[i] !== p.data[i]) return { lost: ['the user memories'], unread: [] };
    }
  }
  if (w.length) api.toast?.(`Save the project on the ${N} to keep the user memories after power off.`, 'info', 9000);
  return { lost: [], unread: [] };
}
const fromSyx = (kind) => (msgs) => {
  const d = defaults(kind);
  let base = null;
  for (const m of msgs) {
    const p = parseDt1(m, MODEL), w = p?.ok && place(addrToInt(p.addr));
    if (w && w.object === kind && (base === null || w.base === base) && lay(kind, d, m, w.base)) base = w.base; // the first one of a dump
  }
  return base === null ? null : d;
};

// ------------------------------------------------------------------ selecting a sound
const sysData = (ctx) => (ctx?.loaded?.has('system') ? ctx.data.system : null);
/** SINGLE and LIVE play the same parts, SINGLE the first one only. Nothing goes out when the unit is known to be in the right mode. */
function modeMsgs(ctx, set, p) {
  const s = sysData(ctx), want = set === 'studio' ? 2 : p === 0 ? 0 : 1, fine = set === 'studio' ? [2] : p === 0 ? [0, 1] : [1];
  if (s && fine.includes(s[0])) return [];
  if (s) s[0] = want;
  return [dt1(MODEL, ctx.deviceId, intToAddr(SETUP), [want])];
}
function selectMsgs(ctx, kind, b, i) {
  const bytes = [b.msb, b.lsb, i], set = SETS[kind] ? kind : partOf(target[kind]).set, p = SETS[kind] ? undefined : partOf(target[kind]).p;
  if (SETS[kind]) sysData(ctx)?.set(bytes, SETS[kind].setup); else if (ctx?.loaded?.has(set)) ctx.data[set].set(bytes, PARTS[set][p].offset + CHOICE);
  return [...modeMsgs(ctx, set, p), dt1(MODEL, ctx.deviceId, intToAddr(chooser(kind)), bytes)];
}
const tempAt = (kind) => (SETS[kind] ? SETS[kind].at : SOUND_AT[kind] !== undefined ? soundAt(kind) : styleBase(kind));
const nameAddress = (kind, base) => base + (BUILT[kind].parts[0].address - start(BUILT[kind])) + NAME_AT[kind];
const readName = (api, kind, base, opts) => read(api, nameAddress(kind, base), nameLength(kind), opts).then((d) => readText(d, 0, nameLength(kind)));
const MARK = 'reading name'; // written over the name first: a sound that is not there leaves it
async function selectSound(api, kind, b, i) {
  const at = tempAt(kind), choice = selectMsgs(api.ctx, kind, b, i), wait = api.g?.demo ? 0 : 150, t0 = Date.now();
  if (choice.length > 1) { api.send(choice.slice(0, -1)); await sleep(wait * 2); }
  api.send([dt1(MODEL, api.ctx.deviceId, intToAddr(nameAddress(kind, at)), Array.from(text(new Uint8Array(16), 0, 16, MARK))), choice.at(-1)]);
  for (;;) {
    await sleep(wait);
    const n = await readName(api, kind, at, { timeout: 600, retries: 1 }).catch(() => MARK); // a part that still plays another kind of sound does not answer
    if (n.trim() !== MARK) return n;
    if (Date.now() - t0 > (api.g?.demo ? 0 : 4000)) throw new Error(`The ${N} did not load ${b.label} ${num3(b.from + i + 1)}.`);
  }
}
const slotLabelOf = (kind) => (bank, i) => `${BANKS[kind][bank].label.replace(/^(USER|PRESET|SAMPLE) .*/, '$1')} ${num3(BANKS[kind][bank].from + i + 1)}`;
const question = (label) => (bank, i) => `Store the editor contents into ${label(bank, i)}? This replaces what is there. ${KEEP}`;
const slotsOf = (kind, label) => ({
  label, storeQuestion: question(slotLabelOf(kind)), banks: () => BANKS[kind].map((b, i) => [i, b.label]), count: (bank) => BANKS[kind][bank].count, slotLabel: slotLabelOf(kind), name: nameOf(kind),
  names: (bank) => { const b = BANKS[kind][bank]; return b.known ? range(b.count, (i) => b.known[i] ?? '') : null; },
  recall: (bank, i, ctx) => selectMsgs(ctx, kind, BANKS[kind][bank], i),
  play: async (api, bank, i) => { try { await selectSound(api, kind, BANKS[kind][bank], i); } catch (e) { api.toast(e.message, 'warn'); } },
  fetch: async (api, bank, i) => { await selectSound(api, kind, BANKS[kind][bank], i); return fetchParts(api, kind, tempAt(kind)); },
  fetchName: async (api, bank, i) => { const b = BANKS[kind][bank]; return b.user ? readName(api, kind, userAddress(kind, b.from + i)) : soundName(kind, b, i, api.ctx); },
  store: (bank, i, ctx, data) => writeParts(kind, data, ctx.deviceId, userAddress(kind, BANKS[kind][bank].from + i)),
  stored: (api, bank, i, data) => stored(api, kind, BANKS[kind][bank].from + i, data),
  scannable: (bank) => BANKS[kind][bank].sample === undefined, // their names are the samples': the Samples page reads them
  writable: (bank) => !!BANKS[kind][bank].user, namesOnOpen: (bank) => !!BANKS[kind][bank].user, autoNames: BANKS[kind].flatMap((b, i) => (b.user ? [i] : [])),
  note: (bank) => `Play selects it${SETS[kind] ? '' : ` on ${partLabel(target[kind]).toLowerCase()}`}; Edit also reads it.${BANKS[kind][bank].sample === undefined ? '' : ' The unit makes a patch that plays the sample. The Samples page reads the names.'}${BANKS[kind][bank].user ? ` Store writes the editor's version into this memory. ${KEEP}` : ''}`,
});
const userLabel = (_bank, i) => `USER ${num3(i + 1)}`;
const memorySlots = (kind, label, recall) => ({
  label, storeQuestion: question(userLabel), banks: () => [[0, 'USER']], count: () => USER[kind][2], slotLabel: userLabel, name: nameOf(kind),
  ...(recall === null ? {} : recall ? { recall: (_bank, i, ctx) => recall(i, ctx) } : { play: async (api, _bank, i) => api.send(writeParts(kind, await fetchParts(api, kind, userAddress(kind, i)), api.ctx.deviceId)) }),
  fetch: (api, _bank, i) => fetchParts(api, kind, userAddress(kind, i)), fetchName: (api, _bank, i) => readName(api, kind, userAddress(kind, i)),
  store: (_bank, i, ctx, data) => writeParts(kind, data, ctx.deviceId, userAddress(kind, i)), stored: (api, _bank, i, data) => stored(api, kind, i, data),
  writable: () => true, autoNames: recall === null ? [] : [0], namesOnOpen: () => true,
  note: () => `${recall === null ? '' : recall ? 'Play selects it.' : 'Play copies it to where the unit keeps the one in use.'}${recall === null ? '' : ' '}Store writes the editor's version into this memory. ${KEEP}`,
});
const selectSet = (at) => (i, ctx) => { const s = sysData(ctx); if (s) s[at] = i; return [dt1(MODEL, ctx.deviceId, intToAddr(SETUP + at), [i])]; };
const targetOf = (kind) => ({
  label: 'Edit', title: `The part whose ${LABEL[kind].toLowerCase()} this page edits`,
  options: () => ['live', 'studio'].flatMap((set) => range(SETS[set].parts, (p) => [`${set}${p}`, `${SETS[set].word} part ${p + 1}${set === 'live' && !p ? ' (Single mode)' : ''}`])),
  value: () => target[kind], set: (v) => { target[kind] = v; },
});
const styleTarget = { label: 'Edit', title: 'Live and studio sets each play their own', options: () => [['live', 'Live set, Single mode'], ['studio', 'Studio set']], value: () => target.style, set: (v) => { target.style = v; } };

const SAMPLE = samplesWithAudio({ N, MODEL, read, list: 8, cards: false, sided: true });

// ------------------------------------------------------------------ simulator (demo mode, tests)
function simulate() {
  const mem = new Map();
  const each = (kind, base, f) => { const built = BUILT[kind], at = whereIs(built, base); for (const p of built.parts) for (let i = 0; i < p.size; i++) f(at(p) + i, p.offset + i); };
  const put = (kind, base, d, name) => { each(kind, base, (a, o) => mem.set(a, d[o])); if (name) for (let i = 0; i < nameLength(kind); i++) mem.set(nameAddress(kind, base) + i, name.charCodeAt(i) || 32); };
  // a user memory is made when something first reads or writes it: all of them at once would take seconds
  const made = new Set(), WORD = { live: 'Live', studio: 'Studio', rhythm: 'Drums', sset: 'Samples', arpSet: 'Arp Set', chordSet: 'Chord Set', multi: 'Multi' };
  const memories = (a, n) => { for (const [kind, [first, step, count]] of Object.entries(USER)) for (let i = Math.max(0, Math.floor((a - first) / step)); i < count && first + i * step < a + n; i++) { const at = first + i * step; if (!made.has(at)) { made.add(at); put(kind, at, defaults(kind), `${WORD[kind] ?? LABEL[kind]} ${num3(i + 1)}`); } } };
  const copy = (kind, from, to) => { memories(from, 1); const shift = from - to; each(kind, to, (a) => mem.set(a, mem.get(a + shift))); };
  each('system', undefined, (a, o) => mem.set(a, defaults('system')[o]));
  const at3 = (a) => [mem.get(a), mem.get(a + 1), mem.get(a + 2)];
  const load = (kind, [msb, lsb, pc], to) => { const b = BANKS[kind][bankIndex(kind, msb, lsb)]; if (!b || pc >= b.count) return; if (b.user) copy(kind, userAddress(kind, b.from + pc), to); else if (b.sample !== undefined) { const s = sim.samples.list.get(b.from + pc + 1); if (s) put(kind, to, defaults(kind), readText(s, 0, 16)); } else if (b.known?.[pc]) put(kind, to, defaults(kind), b.known[pc]); };
  const choice = (set, p) => at3(SETS[set].at + PART_AT + p * 128 + CHOICE);
  const loadPart = (set, p) => { const c = choice(set, p), kind = kindOfBank(c[0], c[1]); if (kind) load(kind, c, partSound(set, p) + SOUND_AT[kind]); };
  for (const [set, s] of Object.entries(SETS)) { put(set, s.at, defaults(set), `Demo ${s.word}`); range(s.parts, (p) => { for (const k of SOUNDS) put(k, partSound(set, p) + SOUND_AT[k], defaults(k), `Demo ${WORD[k] ?? LABEL[k]}`); }); }
  for (const [kind, at] of Object.entries(STYLE_AT)) for (const b of typeof at === 'number' ? [at] : Object.values(at)) put(kind, b, defaults(kind), `Demo ${WORD[kind] ?? LABEL[kind]}`);
  const sim = { mem, samples: simulatedAudio({ MODEL, init: SAMPLE.init, list: 8, sided: true }) };
  const touches = (a, n, from, size = 3) => a < from + size && a + n > from;
  /** As on the unit, only the kind of sound a part plays answers. */
  const answered = (a) => { const w = place(a); if (!w || SOUND_AT[w.object] === undefined || a >= A('20 00 00 00')) return true; const set = a >= STUDIO ? 'studio' : 'live', c = choice(set, Math.floor((a - SETS[set].sounds) / A('00 20 00 00'))); return (kindOfBank(c[0], c[1]) ?? w.object) === w.object; };
  return Object.assign(sim, {
    handle(d) {
      if (d[0] !== 0xf0) return (d[0] & 0xf0) === 0xb0 || (d[0] & 0xf0) === 0xc0 ? [] : null;
      if (d[1] === 0x7e && d[3] === 0x06 && d[4] === 0x01) return [[0xf0, 0x7e, 0x10, 0x06, 0x02, 0x41, 0x27, 0x02, 0, 0, 0, 3, 0, 0, 0xf7]];
      if (d[1] !== 0x41 || !MODEL.every((b, i) => d[3 + i] === b)) return null;
      const reply = (addr, data) => dt1(MODEL, d[2], addr, data);
      if (d[6] === 0x12) {
        const p = parseDt1(d, MODEL);
        if (!p?.ok) return [];
        if (p.addr[0] === COMMAND) return p.addr[1] ? sim.samples.dt1(p, reply) ?? [] : [];
        const [a, n] = [addrToInt(p.addr), p.data.length];
        if (!answered(a)) return [];
        memories(a, n);
        p.data.forEach((b, i) => { if (mem.has(a + i)) mem.set(a + i, b); });
        for (const [set, s] of Object.entries(SETS)) {
          if (touches(a, n, SETUP + s.setup)) { load(set, at3(SETUP + s.setup), s.at); range(s.parts, (q) => loadPart(set, q)); }
          range(s.parts, (q) => { if (touches(a, n, s.at + PART_AT + q * 128 + CHOICE)) loadPart(set, q); });
        }
        ['arpSet', 'chordSet'].forEach((k, i) => { if (touches(a, n, SETUP + 7 + i, 1)) copy(k, userAddress(k, mem.get(SETUP + 7 + i)), STYLE_AT[k]); });
        return [];
      }
      if (d[6] === 0x11) {
        if (d[7] === COMMAND) return sim.samples.rq1(Array.from(d.slice(7, 11)), Array.from(d.slice(11, 15)), reply) ?? [];
        const a = addrToInt(Array.from(d.slice(7, 11))), size = addrToInt(Array.from(d.slice(11, 15))), out = [], known = new Map();
        memories(a, size);
        const answers = (x) => { const k = x >> 7; if (!known.has(k)) known.set(k, answered(x)); return known.get(k); }; // no block of a sound is smaller than 128
        for (let i = 0; i < size;) { const run = []; while (run.length < 128 && i < size && mem.has(a + i) && answers(a + i)) run.push(mem.get(a + i++)); if (run.length) out.push(dt1(MODEL, d[2], intToAddr(a + i - run.length), run)); else i++; }
        return out;
      }
      return [];
    },
  });
}

const isOurs = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && MODEL.every((b, i) => raw[3 + i] === b);
function describe(raw) {
  const p = parseDt1(raw, MODEL);
  if (p) { const a = addrToInt(p.addr), w = place(a); return `${N} DT1 ${hex4(a)} (${p.data.length} bytes)${p.addr[0] === COMMAND ? ': command' : w ? `: ${w.label}` : ''}${p.ok ? '' : ' checksum error'}`; }
  return isOurs(raw) && raw[6] === 0x11 ? `${N} RQ1 ${hex4(addrToInt(Array.from(raw.slice(7, 11))))} size ${addrToInt(Array.from(raw.slice(11, 15)))}` : null;
}
/** A SysEx file split into the memories it holds (Branch Library). */
function libraryItems(msgs) {
  const items = new Map();
  for (const m of msgs) {
    const p = parseDt1(m, MODEL), a = p?.ok ? addrToInt(p.addr) : null, w = (a !== null && place(a)) || { key: 'other', label: 'Other messages', object: null };
    if (!items.has(w.key)) items.set(w.key, { key: w.key, label: w.label, object: w.object, name: '', msgs: [] });
    const it = items.get(w.key);
    it.msgs.push(m);
    if (NAME_AT[w.object] === undefined) continue;
    const k = nameAddress(w.object, w.base) - a;
    if (k >= 0 && k + nameLength(w.object) <= p.data.length) it.name = readText(p.data, k, nameLength(w.object));
  }
  return [...items.values()];
}

// ------------------------------------------------------------------ the shared library
const SYNTH = { saw: 'Synth Saw', square: 'JP-8 Square', pulse: 'JP8 Pls 1 HD', triangle: 'Syn Triangle', sine: 'Sine', noise: 'White Noise' };
/** The same parameter under a second name: the G has one chorus and one reverb send where the shared code sets two. */
const again = (params, was, now) => params.filter((p) => (p.plain ?? p.label) === was).map((p) => ({ ...p, plain: now }));
const twice = (built) => ({ parts: built.parts, params: [...built.params, ...again(built.params, 'Chorus send (MFX)', 'Chorus send (not MFX)'), ...again(built.params, 'Reverb send (MFX)', 'Reverb send (not MFX)')] });
const unit = (set) => ({
  id, name: N, parts: PARTS[set], partCount: SETS[set].parts, family: id, noMfx: set === 'live', rhythmBanks: [86, 120],
  waves: { id: 1, names: WAVES, synth: SYNTH, at: (i) => [0, 1, i + 1], nameOf: (type, g, n) => (type === 0 && g === 1 ? WAVES[n - 1] ?? null : null) },
  mfx: { flanger: 24, phaser: 11, tremolo: 17, rotary: 21, eq: 1, delay: 43, overdrive: 35, distortion: 36 }, chorus: { rate: 5, rateMax: 200, depth: 7 }, delay: { time: [2, 5, 8], off: [1, 4, 7], feedback: 10 },
});
// the shared code wants an MFX type in every set: a stand-in for the live set, which has none
const noMfx = { key: 'none', section: 'mfx', label: 'MFX type', offset: 0, min: 0, max: 0, default: 0 };
const TR = Object.fromEntries(['studio', 'live'].map((set) => [set, xvTranslator({ patch: twice(patchBuilt), rhythm: twice(rhythmBuilt), performance: set === 'live' ? { parts: liveSet.built.parts, params: [noMfx, ...liveSet.built.params] } : studioSet.built }, unit(set))]));
const SWITCHES = Object.fromEntries(['patch', 'rhythm', 'live', 'studio'].map((k) => [k, BUILT[k].params.filter((p) => p.section === 'common' && /^(MFX|MFX \d|Chorus|Reverb) switch$/.test(p.label)).map((p) => p.offset)]));
/** A translated sound with its effects switched on: the G has switches of its own for them. */
const switchedOn = (kind, c, r) => { if (c.extra?.family !== id) for (const at of SWITCHES[kind]) r.data[at] = 1; return r; };
const CATEGORY = patchBuilt.params.find((p) => p.label === 'Category').offset;

const syx = (kind, memory = false) => ({
  init: () => defaults(kind), params: BUILT[kind].params, size: BUILT[kind].size, receive: (raw, data) => { const d = Uint8Array.from(data); return lay(kind, d, raw) ? d : null; },
  sendAll: { label: `Send to ${N}`, memory, build: (d, ctx) => writeParts(kind, d, ctx.deviceId) }, toSyx: (d, ctx) => writeParts(kind, d, ctx.deviceId, start(BUILT[kind])).flat(), fromSyx: fromSyx(kind), fetch: (api) => fetchParts(api, kind),
});
const named = (kind) => ({ name: nameOf(kind), setName: setName(kind), nameField: nameField(kind) });
const ask = (address, size) => (ctx) => rq1(MODEL, ctx.deviceId, intToAddr(address), size);
const PLURAL = { patch: 'User patches', rhythm: 'User rhythm sets', sset: 'User sample sets', live: 'User live sets', studio: 'User studio sets', arp: 'User arpeggios', chord: 'User chords', arpSet: 'User arpeggio sets', chordSet: 'User chord sets', multi: 'User multisamples' };
const dumpOf = (kind) => range(USER[kind][2], (i) => ({ label: `User ${LABEL[kind].toLowerCase()} ${num3(i + 1)}`, entry: PLURAL[kind], group: PLURAL[kind], bytes: ask(userAddress(kind, i), USER[kind][1]) }));
const LFO_CARD = { 'LFO step': { wide: true, note: 'The level of each step when an LFO has the STEP waveform, from -36 to +36, and how it goes on to the next: TYPE1 jumps, TYPE2 glides.', steps: { lanes: { 'LFO level': 'Level', 'LFO curve': 'Type' }, zero: { 'LFO level': 64 }, end: 'End step' } } };
const STORE = 'Another selection replaces it: Store puts it into a user memory.';
const ALL = Object.keys(PLURAL);
const setPage = (set) => {
  const { word, parts } = SETS[set], built = BUILT[set], live = set === 'live';
  return {
    key: set, page: word, icon: live ? '▦' : '▥', label: word, autoLoad: live, ...syx(set), ...named(set), toCommon: (d) => TR[set].perfToCommon(d), fromCommon: (c, base) => switchedOn(set, c, TR[set].perfFromCommon(c, base)),
    sections: [
      { key: 'common', label: 'Common' }, { key: 'mfx', label: 'Effects' }, ...(live ? [] : [{ key: 'mastering', label: 'Mastering' }, { key: 'input', label: 'External input' }]), { key: 'ctl', label: 'Controllers' }, { key: 'zones', label: 'External parts' }, { key: 'midi', label: 'MIDI by channel' },
      ...range(parts, (n) => ({ key: `p${n}`, label: `Part ${n + 1}` })), ...['a', 'b'].flatMap((k, e) => range(16, (n) => ({ key: `${k}${n}`, label: `EXP${e + 1} part ${n + 1}` }))),
    ],
    sectionLabel: 'Part', cols: 3, layout: cardOrder(built, []),
    multi: {
      page: `${word} parts`, label: 'Parts', count: parts, section: (i) => `p${i}`, partLabel: (i) => `Part ${i + 1}`,
      columns: [
        { label: 'Receive', params: ['Receive switch'], role: 'on' }, { label: 'Channel', params: ['Receive channel'], role: 'channel' }, { label: 'Patch', params: ['Patch bank', 'Patch number'], role: 'patch' },
        { label: 'Level', params: ['Part level'] }, { label: 'Pan', params: ['Part pan'] },
      ],
      note: `The ${N} plays these parts in ${live ? 'LIVE' : 'STUDIO'} mode (System page: Sound mode). A bank gives a part a patch, a rhythm set or a sample set. Store the ${word.toLowerCase()} to keep the setup.`,
    },
    note: `Edits the ${word.toLowerCase()} being played. EXP1 and EXP2 parts play the ARX boards, if the unit has them; the boards' own sounds and settings stay on the unit. To edit the sound of a part, choose the part under Edit on its page.`,
    slots: slotsOf(set, `${word}s`),
  };
};

const { page: MULTI, onKeys: keysSet } = multisamplePage({
  built: multiBuilt, id: SAMPLES_ID, most: 2000, sameNumber: true, ...named('multi'),
  ...(({ init, params, size, toSyx, fromSyx }) => ({ init, params, size, toSyx, fromSyx }))(syx('multi')),
  note: 'The Samples page reads the names of the samples.', slots: memorySlots('multi', 'Multisamples', null),
});
const onKeys = (data, n, stereo, from, to) => keysSet(data, n, stereo ? n : 0, from, to);

const def = {
  unitSetup: [
    { name: 'Receive Exclusive', value: 'ON', where: 'System Setup: MIDI', need: 'everything this editor reads and sends.', required: true },
    { name: 'Device ID', value: '17', where: 'System Setup: MIDI', need: 'an answer. The Connect page counts from 0: 17 is 16 there.', required: true },
    { name: 'Transmit Edit Data', value: 'ON', where: 'System Setup: MIDI', need: 'following what you change on the unit.' },
  ],
  coverage: 'Edits patches, rhythm sets, sample sets, multisamples, live sets, studio sets, arpeggios, chords and the system settings, and saves samples as WAV. Reads the sounds of a project file (fangsnd.svd) and makes MIDI files of its songs and phrases. The sounds of the ARX boards stay on the unit. Checked with its own OS in an emulator, not on hardware.',
  sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0x10 },
  minGap: 25,
  gapAfter: (raw) => {
    const p = isOurs(raw) ? parseDt1(raw, MODEL) : null;
    if (!p?.ok) return 0;
    const [a, n] = [addrToInt(p.addr), p.data.length];
    if (a >= SETUP && a < SETUP + 9) return 150;
    return Object.values(SETS).some((s) => range(s.parts, (q) => s.at + PART_AT + q * 128 + CHOICE).some((c) => a < c + 3 && a + n > c)) ? 150 : 0;
  },
  speedTest: { target: { object: 'patch', label: 'Patch' } },
  describe, simulate, libraryItems, tidySend, afterSend,
  skipOnSend: (m) => (isCommand(m) ? 'command' : isDamaged(m, MODEL) ? DAMAGED : null),
  identity: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 0x06 && raw[4] === 0x02 && raw[5] === 0x41 && raw[6] === 0x27 && raw[7] === 0x02,
  recognise: (raw) => !!parseDt1(raw, MODEL)?.ok, isOwn: isOurs, isRequest: (raw) => isOurs(raw) && raw[6] === 0x11,
  readFile: (_name, bytes) => readSvd(bytes, { BUILT, defaults, start, nameOf, LABEL }),
  fullDump: ['System', ...ALL.flatMap(dumpOf), 'Live set being played', 'Studio set being played', ...['live', 'studio'].flatMap((set) => range(SETS[set].parts, (p) => ({ request: `Sound of ${SETS[set].word.toLowerCase()} part ${p + 1}`, entry: 'Sounds of the parts' })))],
  pages: [songsPage],
  objects: [
    {
      key: 'patch', page: 'Patch', icon: '◆', label: 'Patch', autoLoad: true, ...syx('patch'), ...named('patch'),
      category: (d) => categoryFromRoland(d[CATEGORY]), setCategory: (d, c) => TR.studio.setCategory(d, c), toCommon: (d) => TR.studio.patchToCommon(d), fromCommon: (c, base) => switchedOn('patch', c, TR.studio.patchFromCommon(c, base)),
      sections: [{ key: 'common', label: 'Common' }, { key: 'tmt', label: 'Tone mix' }, ...range(4, (n) => ({ key: `t${n}`, label: `Tone ${n + 1}` })), { key: 'mfx', label: 'Effects' }],
      cols: 3, groupInfo: { ...ENVELOPES, ...LFO_CARD }, layout: cardOrder(patchBuilt, [...TONE_CARDS.slice(0, 11), 'LFO step', ...TONE_CARDS.slice(11)]).filter((c) => c.group !== 'Memo').concat({ group: 'Memo' }),
      generator: {
        exclude: ['Output', 'MIDI and controllers'],
        parts: [{ key: 'wave', label: 'Waves', groups: ['Wave'] }, { key: 'mix', label: 'Tone mix', groups: ['Structure', 'Tone 1', 'Tone 2', 'Tone 3', 'Tone 4'] }, { key: 'pitch', label: 'Pitch', groups: ['Pitch'] }, { key: 'filter', label: 'Filter', groups: ['Filter'] },
          { key: 'amp', label: 'Amplifier', groups: ['Amplifier', 'Pan'] }, { key: 'lfo', label: 'LFOs', groups: ['LFO 1', 'LFO 2', 'LFO step'] }, { key: 'fx', label: 'Effects', groups: ['MFX', 'Chorus', 'Reverb'] }],
      },
      target: targetOf('patch'), note: `Edits the patch a part plays, heard at once. ${STORE}`, slots: slotsOf('patch', 'Patches'),
    },
    setPage('live'), setPage('studio'),
    {
      key: 'rhythm', page: 'Rhythm set', icon: '▤', label: 'Rhythm set', ...syx('rhythm'), ...named('rhythm'), toCommon: (d) => TR.studio.rhythmToCommon(d), fromCommon: (c, base) => switchedOn('rhythm', c, TR.studio.rhythmFromCommon(c, base)),
      sections: [{ key: 'common', label: 'Common' }, { key: 'mfx', label: 'Effects' }, ...KEYS.map((k) => ({ key: `k${k}`, label: `Key ${k} ${noteName(k)}` }))],
      sectionLabel: 'Key', cols: 3, groupInfo: ENVELOPES, layout: cardOrder(rhythmBuilt, TONE_CARDS),
      nameField: [...nameField('rhythm'), ...KEYS.map((k) => textBox('rhythm', 'Key name', 'Name', 12, { section: `k${k}`, card: 'Name' }))],
      target: targetOf('rhythm'), note: `Edits the rhythm set a part plays, one key at a time, with up to four waves on each key. ${STORE}`, slots: slotsOf('rhythm', 'Rhythm sets'),
    },
    {
      key: 'sset', page: 'Sample set', icon: '⊞', label: 'Sample set', mainlib: false, ...syx('sset'), ...named('sset'),
      sections: [{ key: 'common', label: 'Common' }, { key: 'mfx', label: 'Effects' }, ...PADS.map((i) => ({ key: `k${i}`, label: `Pad ${i + 1}` }))], sectionLabel: 'Pad', cols: 3, layout: cardOrder(setBuilt, []),
      target: targetOf('sset'), note: `Edits the sample set a part plays: a sample for each of the 16 pads. The Samples page reads the names of the samples. ${STORE}`, slots: slotsOf('sset', 'Sample sets'),
    },
    {
      key: 'arp', page: 'Arpeggio', icon: '⋰', label: 'Arpeggio', mainlib: false, ...syx('arp'), ...named('arp'), sections: [{ key: 'common', label: 'Arpeggio' }], cols: 3, target: styleTarget,
      actions: [{ label: 'User style names', title: "Opens ARP_STYLE.BIN from the project's folder SEQ/ARP (USB drive of the unit)", run: openStyles }],
      note: 'The arpeggio in use. USER styles are part of the project; the unit does not send their names, but the project\'s file has them.', slots: memorySlots('arp', 'Arpeggios'),
    },
    { key: 'arpSet', page: 'Arpeggio set', icon: '⋰', label: 'Arpeggio set', mainlib: false, ...syx('arpSet'), ...named('arpSet'), sections: [{ key: 'common', label: 'Pads' }], cols: 4, note: 'The arpeggio each pad selects in the pad mode ARP-SET.', slots: memorySlots('arpSet', 'Arpeggio sets', selectSet(7)) },
    { key: 'chord', page: 'Chord', icon: '♫', label: 'Chord', mainlib: false, ...syx('chord'), ...named('chord'), sections: [{ key: 'common', label: 'Notes' }], cols: 3, target: styleTarget, note: 'The notes one key plays in the chord memory.', slots: memorySlots('chord', 'Chords') },
    { key: 'chordSet', page: 'Chord set', icon: '♬', label: 'Chord set', mainlib: false, ...syx('chordSet'), ...named('chordSet'), sections: [{ key: 'common', label: 'Pads' }], cols: 4, note: 'The chord each pad selects in the pad mode for chords.', slots: memorySlots('chordSet', 'Chord sets', selectSet(8)) },
    SAMPLE,
    MULTI,
    {
      key: 'system', page: 'System', icon: '⚙', label: 'System', mainlib: false, autoLoad: true, ...syx('system'), cols: 3,
      sections: [{ key: 'setup', label: 'Setup' }, { key: 'system', label: 'System' }, { key: 'mfx', label: 'MFX' }, { key: 'mastering', label: 'Mastering' }, { key: 'input', label: 'External input' }, { key: 'ctl', label: 'Controllers' }],
      note: 'Sound mode and Sounds are what the unit plays now: changing them switches it. The other settings last until power off, unless you write them on the unit (System Write). MIDI and USB settings are on the unit only.',
    },
  ],
  requests: [
    { label: 'System', bytes: (ctx) => [...ask(SETUP, A('00 01 00 00'))(ctx), ...ask(SYSTEM, A('00 01 00 00'))(ctx)] }, { label: 'Live set being played', bytes: ask(LIVE, A('00 01 00 00')) }, { label: 'Studio set being played', bytes: ask(STUDIO, A('00 01 00 00')) },
    ...['live', 'studio'].flatMap((set) => range(SETS[set].parts, (p) => ({ label: `Sound of ${SETS[set].word.toLowerCase()} part ${p + 1}`, bytes: ask(partSound(set, p), A('00 20 00 00')) }))),
    ...ALL.map((k) => ({ label: PLURAL[k], bytes: ask(USER[k][0], USER[k][2] * USER[k][1]) })),
  ],
  templates: [
    ...['Single', 'Live', 'Studio'].map((s, i) => ({ label: `${s} mode`, bytes: (ctx) => dt1(MODEL, ctx.deviceId, intToAddr(SETUP), [i]) })),
    { label: 'GM System On', bytes: () => [0xf0, 0x7e, 0x7f, 0x09, 0x01, 0xf7] }, { label: 'GM2 System On', bytes: () => [0xf0, 0x7e, 0x7f, 0x09, 0x03, 0xf7] },
  ],
};

export default def;
export const _test = { id, MODEL, BUILT, BANKS, WAVES, USER, PARTS, SETS, SOUND_AT, STYLE_AT, defaults, place, target, readStyleNames, onKeys, SAMPLE_PATCHES, partSound, userAddress, start, whereIs, writeParts, selectMsgs, nameAddress, used, readParam, SETUP, SYSTEM };
