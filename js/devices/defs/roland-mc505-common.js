// One editor for the Roland MC-505 and JX-305 (roland-mc505.js, roland-jx305.js): their OSs have the same addresses, ranges and
// sound format (docs/devices/roland-mc505.md). Sounds are laid out as the JV-2080's, with 24 EFX types and a delay for the chorus.
// MIDI reaches what is being played (setup, patches of the parts, rhythm set, system) and, on the BULK pages, the pattern in use.
// Memories are chosen with bank select and program change; storing is the WRITE button's work.
//
// cfg: name, id, waves {[group ID]: names}, waveLabels, presets (number of preset patch banks), rhythmPresets [[label,
//   name on the display, how many, the patch bank with its bank select]], rhythmTags [user, card], patchLabel(bank, number), head (bytes of a pattern's head), keyboard (keyboard mode in the pattern), ccNames,
//   For the MC-307 (from its manual): presetMsb (bank select of the fifth preset bank on), lastPreset (patches of the last preset bank), card: false,
//   patchNames / rhythmNames {[bank]: names}, pattern: false (its format is not in the manual), reserved(block, byte): hides a byte the unit ignores,
//   scaleR: false: no scale tune of part R, setupOnly: effects are in the setup only, fixedChannels: parts have no MIDI channel of their own.
//   identity [8 bytes], unitSetup, coverage, words(row, block, byte): what this unit calls a value's choices, where the two differ
import { named, readParam } from '../../core/model/memmap.js';
import { dt1, dt1Chunks, rq1, parseDt1, readBlock, intToAddr, addrToInt } from '../../core/midi/roland.js';
import { RANGES, TEXTS, EFX, EFX_LISTS } from './roland-mc505-fw.js';
import { LISTS as JV } from './roland-jv2080-ui.js';
import { DELAY_MODES } from './roland-jv-family.js';
import { jvTranslator, setJvName } from './roland-jv2080-translate.js';
import { byteName, charRange, paramChanges } from '../generic/namefield.js';
import * as P from './roland-mc505-pattern.js';
import { patternObject, patternGroove, stateOf } from './roland-mc505-groove.js';

const { MODEL } = P;
const A = (s) => addrToInt(s.split(' ').map((x) => parseInt(x, 16)));
const upTo = (n) => Array.from({ length: n }, (_, i) => i);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------ values as the display shows them
const plus = (v) => (v > 0 ? `+${v}` : String(v));
const from = (centre, unit = '') => ({ format: (v) => `${plus(v - centre)}${unit}` });
const NOTE = (v) => `${['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][v % 12]}${Math.floor(v / 12) - 1}`;
const PAN = (v) => (v === 64 ? '0' : v < 64 ? `L${String(64 - v).padStart(2, '0')}` : `${String(v - 64).padStart(2, '0')}R`);
const DEST = ['', 'pitch', 'cutoff', 'resonance', 'level', 'pan', 'LFO1 to pitch', 'LFO2 to pitch', 'LFO1 to filter', 'LFO2 to filter', 'LFO1 to level', 'LFO2 to level', 'LFO1 to pan', 'LFO2 to pan', 'LFO1 rate', 'LFO2 rate'];
const KF16 = ['-100', '-70', '-50', '-30', '-10', '0', '+10', '+20', '+30', '+40', '+50', '+70', '+100', '+120', '+150', '+200'];
const list = (names) => ({ options: named(names) });
const p = (label, extra = {}) => ({ label, ...extra });
const onoff = (label, extra) => p(label, { ...list(['OFF', 'ON']), ...extra });
const s63 = (label) => p(label, from(63));
const kf15 = (label) => p(label, list(TEXTS.kf15));
const sens = (label) => p(label, { format: (v) => plus((v - 50) * 2) });
const channel = (label, extra = []) => p(label, list([...upTo(16).map((i) => `Ch ${i + 1}`), ...extra]));
const dB = (x) => `${x} dB`;
/** The parts the units answer for: 1 to 7 and R. The other eight of the sound format have no place in them. */
export const PARTS = [0, 1, 2, 3, 4, 5, 6, 9];
export const efxSource = named(['SETUP', ...PARTS.slice(0, 7).map((i) => `Part ${i + 1}`)]);
/** Where the JX-305 and MC-505 have no screen for a value, the JV-2080's words for it. */
const JV_ONLY = 'Kept values without a screen';

export const LONG_TIMES = ['1/16', '1/8T', '1/16.', '1/8', '1/4T', '1/8.', '1/4', '1/2T', '1/4.', '1/2'];
export const delayTime = (long, v) => (!long ? (TEXTS.shortDelay[v] ? `${TEXTS.shortDelay[v]} ms` : String(v)) : v <= 60 ? `${200 + 5 * v} ms` : v <= 110 ? `${500 + 10 * (v - 60)} ms` : LONG_TIMES[v - 111] ?? String(v));

const TYPES = [...EFX, { name: 'ISOLATOR', params: [['Low Gain', 64, 127, 'n'], ['Mid Gain', 64, 127, 'n'], ['High Gain', 64, 127, 'n'], ['Pan', 64, 127, 'pan'], ['Level', 127, 127, 'n']] }]; // the last one is the MC-307's
/** Label, range and texts of parameter slot (0-11) of an EFX type; hidden when it has none. */
export function efxLook(type, slot) {
  const x = TYPES[type]?.params[slot];
  if (!x) return { hidden: true };
  const [label, , max, kind] = x, texts = EFX_LISTS[kind], range = { label, min: 0, max };
  if (texts) {
    const names = texts.map((t) => (Array.isArray(t) ? t.join(' ') : t));
    return names.length > 40 ? { ...range, format: (v) => names[v] ?? String(v) } : { ...range, options: named(names.slice(0, max + 1)) };
  }
  const format = kind === 'pan' ? PAN : kind === '+' ? plus : kind === '1' ? (v) => String(v + 1) : kind === 'x2' ? (v) => plus((v - 50) * 2) : /^-\d+$/.test(kind) ? (v) => plus(v + Number(kind)) : null;
  return format ? { ...range, format } : range;
}
export const efxFirst = (type) => upTo(12).map((i) => TYPES[type]?.params[i]?.[1] ?? 0);
export const efxParams = () => upTo(12).map((slot) => p(`EFX parameter ${slot + 1}`, { dynamic: (d, _ctx, q) => efxLook(d[q.offset - slot - 1], slot) }));
export const efxType = () => p('EFX type', {
  ...list(EFX.map((x) => x.name)), relayout: true, help: 'A new type starts with its own first values.',
  after: (d, v, q) => d.set(efxFirst(v), q.offset + 1),
});
/** The delay's six values; the time is read by the type two bytes before it. */
export const delayRows = (order) => order.map((k) => ({
  level: p('Delay level'), type: p('Delay type', { ...list(TEXTS.delayType), relayout: true }), damp: p('Delay HF damp', list(TEXTS.hfDamp)),
  time: p('Delay time', { dynamic: (d, _c, q) => ({ format: (v) => delayTime(d[q.offset - (order.indexOf('time') - order.indexOf('type'))], v) }) }),
  feedback: p('Delay feedback', { format: plus }), out: p('Delay output', list(TEXTS.delayOut)),
})[k]);
export const reverbRows = [p('Reverb type', list(TEXTS.reverb)), p('Reverb level'), p('Reverb time'), p('Reverb HF damp', list(TEXTS.hfDamp))];
const efxCtl = () => [1, 2].flatMap((n) => [p(`EFX control source ${n}`, list(JV[20].slice(0, 11))), s63(`EFX control depth ${n}`)]);
const JV_FEEDBACK = p('Reverb delay feedback', { hidden: true, format: plus }); // no reverb type of these units uses it
const tempo = p('Tempo', { nibbles: 2, min: 20, max: 240, help: 'For effect times set to a note value' });
const EFFECTS = [efxType(), ...efxParams(), p('EFX output assign', list(JV[57])), p('EFX level'), p('EFX to delay'), p('EFX to reverb'), ...efxCtl(), ...delayRows(['level', 'type', 'damp', 'time', 'feedback', 'out']), ...reverbRows, JV_FEEDBACK, tempo, null];
const NAME12 = upTo(12).map((i) => p(`Name ${i + 1}`, { hidden: true }));

const PATCH_COMMON = [
  ...NAME12, ...EFFECTS, p('Patch level'), p('Patch pan', { format: PAN }), p('Analog feel'),
  p('Bend range up', { format: plus }), p('Bend range down', { format: (v) => (v ? `-${v}` : '0') }), p('Key assign mode', { ...list(['POLY', 'SOLO']), help: 'Solo SW on the unit' }), onoff('Solo legato'),
  onoff('Portamento switch'), p('Portamento mode', list(TEXTS.portaMode)), p('Portamento type', list(TEXTS.portaType)), p('Portamento start', list(TEXTS.portaStart)), p('Portamento time'),
  p('Patch control source 2', list(JV[20])), p('Patch control source 3', list(JV[20])),
  ...['EFX control', 'Ctrl 1', 'Ctrl 2', 'Ctrl 3'].map((n) => p(`${n} hold/peak`, list(JV[19]))),
  onoff('Velocity range switch', { help: 'ON: each tone plays in its velocity range only' }), p('Octave shift', list(upTo(7).map((v) => plus(v - 3)))), p('Stretch tune depth', list(TEXTS.stretch)), p('Voice priority', list(TEXTS.priority)),
  ...['1&2', '3&4'].flatMap((n) => [p(`Structure type ${n}`, list(upTo(10).map((v) => String(v + 1)))), p(`Booster ${n}`, list(TEXTS.booster.map(dB)))]),
  p('Clock source', list(JV[15])), p('Category', { input: 'number' }),
];
const PATCH_GROUP = (i) => (i < 12 ? 'Name' : i < 0x21 ? 'EFX' : i < 0x2e ? 'Delay, reverb and tempo' : i < 0x31 || i === 0x42 || i === 0x43 ? 'Common' : i < 0x3a ? 'Keys and portamento'
  : i === 0x40 || (i > 0x43 && i < 0x48) ? 'Common' : JV_ONLY);

const env = (k, levels, level) => [...upTo(4).map((i) => p(`${k}-env time ${i + 1}`)), ...upTo(levels).map((i) => level(`${k}-env level ${i + 1}`))];
const lfo = (n) => [p(`LFO${n} waveform`, list(TEXTS.lfoWave)), onoff(`LFO${n} key sync`), p(`LFO${n} rate`), p(`LFO${n} offset`, list(['-100', '-50', '0', '+50', '+100'])), p(`LFO${n} delay time`),
  p(`LFO${n} fade mode`, list(TEXTS.fade.map((x) => `${x} (${x.startsWith('On') ? 'key on' : 'key off'}, fade ${x.endsWith('I') ? 'in' : 'out'})`))), p(`LFO${n} fade time`), onoff(`LFO${n} tempo sync`)];
const CURVE = list(['1', '2', '3', '4', '5', '6', '7']);
const SENDS = [p('Output assign', list(TEXTS.out)), p('EFX send level'), p('Delay send level'), p('Reverb send level')];
const RANDOM_PAN = p('Random pan', { control: 'switch', options: [[0, 'OFF'], [63, 'ON']], get: null });
const TONE = (wave) => [
  onoff('Tone switch'), ...wave, p('Wave gain', list(TEXTS.waveGain.map(dB))), onoff('FXM switch'), p('FXM color', list(['1', '2', '3', '4'])), p('FXM depth', { format: (v) => String(v + 1) }),
  p('Delay mode', list(DELAY_MODES)), p('Tone delay time'), p('Velocity cross fade'), p('Velocity range lower'), p('Velocity range upper'), p('Key range lower', { format: NOTE }), p('Key range upper', { format: NOTE }),
  ...['Redamper', 'Volume', 'Hold-1', 'Pitch bend'].map((n) => onoff(`${n} control`)), p('Pan control', list(JV[40])),
  ...['Mod', 'Bend', 'Aft'].flatMap((c) => [1, 2, 3, 4].flatMap((n) => [p(`${c} control ${n}`, list(TEXTS.dest.map((x, i) => (DEST[i] ? `${x} (${DEST[i]})` : x)))), s63(`${c} depth ${n}`)])),
  ...lfo(1), ...lfo(2),
  p('Coarse tune', from(48)), p('Fine tune', from(50)), p('Random pitch', list(TEXTS.random)), p('Pitch keyfollow', list(KF16)),
  p('P-env depth', from(12)), sens('P-env velocity sens'), kf15('P-env velocity time 1'), kf15('P-env velocity time 4'), kf15('P-env time keyfollow'), ...env('P', 4, s63), s63('LFO1 pitch depth'), s63('LFO2 pitch depth'),
  p('Filter type', list(TEXTS.filter)), p('Cutoff frequency'), p('Cutoff keyfollow', list(KF16)), p('Resonance'), sens('Resonance velocity sens'),
  s63('F-env depth'), p('F-env velocity curve', CURVE), sens('F-env velocity sens'), kf15('F-env velocity time 1'), kf15('F-env velocity time 4'), kf15('F-env time keyfollow'), ...env('F', 4, p), s63('LFO1 filter depth'), s63('LFO2 filter depth'),
  p('Tone level'), p('Bias direction', list(TEXTS.bias)), p('Bias point', { format: NOTE }), kf15('Bias level'),
  p('A-env velocity curve', CURVE), sens('A-env velocity sens'), kf15('A-env velocity time 1'), kf15('A-env velocity time 4'), kf15('A-env time keyfollow'), ...env('A', 3, p), s63('LFO1 level depth'), s63('LFO2 level depth'),
  p('Tone pan', { format: PAN }), kf15('Pan keyfollow'), RANDOM_PAN, p('Alternate pan', { format: PAN }), s63('LFO1 pan depth'), s63('LFO2 pan depth'), ...SENDS,
];
const TONE_GROUPS = [[0, 9, 'Wave and ranges'], [9, 11, JV_ONLY], [11, 16, 'Wave and ranges'], [16, 21, JV_ONLY], [21, 45, 'Controls'], [45, 61, 'LFOs'], [61, 80, 'Pitch'], [80, 101, 'Filter'], [101, 119, 'Amplifier'], [119, 129, 'Pan and output']];
const inGroup = (groups) => (i) => groups.find(([a, b]) => i >= a && i < b)[2];
const NOTE_ROWS = (wave) => [
  onoff('Tone switch'), ...wave, p('Wave gain', list(TEXTS.waveGain.map(dB))), p('Bend range'), p('Mute group', list(['OFF', ...upTo(31).map((i) => String(i + 1))])), p('Envelope mode', list(TEXTS.envMode)),
  onoff('Volume control'), onoff('Hold-1 control'), p('Pan control', list(JV[40])), p('Source key', { ...from(60), help: 'Coarse Tune on the unit' }), p('Fine tune', from(50)), p('Random pitch', list(TEXTS.random)), p('P-env depth', from(12)),
  sens('P-env velocity sens'), kf15('P-env velocity time'), ...env('P', 4, s63), p('Filter type', list(TEXTS.filter)), p('Cutoff frequency'), p('Resonance'), sens('Resonance velocity sens'),
  s63('F-env depth'), sens('F-env velocity sens'), kf15('F-env velocity time'), ...env('F', 4, p), p('Tone level'), sens('A-env velocity sens'), kf15('A-env velocity time'), ...env('A', 3, p),
  p('Tone pan', { format: PAN }), RANDOM_PAN, p('Alternate pan', { format: PAN }), ...SENDS,
];
const NOTE_GROUPS = [[0, 9, 'Wave and key'], [9, 12, JV_ONLY], [12, 26, 'Pitch'], [26, 41, 'Filter'], [41, 51, 'Amplifier'], [51, 58, 'Pan and output']];
const envelope = (k, levels, extra = {}) => (ps) => {
  const key = (l) => ps.find((x) => x.label === l)?.key, times = [1, 2, 3, 4].map((i) => key(`${k}-env time ${i}`)), lv = upTo(levels).map((i) => key(`${k}-env level ${i + 1}`));
  return [...times, ...lv].some((x) => !x) ? false : { times, levels: levels === 4 ? lv : [...lv, 0], start: 0, sustain: 2, ...extra };
};
const KEPT_NOTE = 'The unit keeps these values but has no screen for them. The names are those of the JV-2080, which has the same sound format.';
const SOUND_INFO = { Pitch: { envelope: envelope('P', 4, { bipolar: true }) }, Filter: { envelope: envelope('F', 4) }, Amplifier: { envelope: envelope('A', 3) }, [JV_ONLY]: { note: KEPT_NOTE } };

export function mc505Family(cfg) {
  const N = cfg.name;
  // ------------------------------------------------------------------ waves and patch groups as lists
  const groups = Object.keys(cfg.waves).map(Number);
  const numbered = (names) => names.map((n, i) => [i, `${String(i + 1).padStart(3, '0')} ${n}`]);
  const waveOptions = Object.fromEntries(groups.map((id) => [id, numbered(cfg.waves[id])]));
  const WAVE = [
    p('Wave group type', { ...list(['INT', 'PCM', 'EXP']), hidden: true }),
    p('Wave group ID', { relayout: true, dynamic: (d, _c, q) => ({ label: 'Wave group', options: [...groups.map((id) => [id, cfg.waveLabels[id]]), ...(groups.includes(d[q.offset]) ? [] : [[d[q.offset], `${d[q.offset]} (no such group)`]])] }),
      after: (d, v, q) => { const n = d[q.offset + 1] * 16 + d[q.offset + 2]; if (cfg.waves[v] && n >= cfg.waves[v].length) d.set([0, 0], q.offset + 1); }, together: [0, 3] }),
    p('Wave number', { nibbles: 2, dynamic: (d, _c, q) => ({ label: 'Wave', options: waveOptions[d[q.offset - 1]] ?? upTo(256).map((i) => [i, String(i + 1)]) }) }), null,
  ];
  // Patch groups as the unit's bank select converter gives them: type 0 IDs 3 and up are preset banks, type 3 IDs 1-2 user, 3-6 card
  const letters = (n) => 'ABCDEFGH'.slice(0, n).split('');
  const BANKS = [
    ...letters(cfg.presets).map((l, i) => ({ label: `Preset ${l}`, short: 'P', at: i, type: 0, id: 3 + i, msb: i < 4 ? 81 : cfg.presetMsb ?? 82, lsb: i < 4 ? i : i - 4, ...(cfg.lastPreset && i === cfg.presets - 1 ? { count: cfg.lastPreset } : {}) })),
    ...letters(2).map((l, i) => ({ label: `User ${l}`, short: 'U', at: i, type: 3, id: 1 + i, msb: 85, lsb: i })),
    ...letters(cfg.card === false ? 0 : 4).map((l, i) => ({ label: `Card ${l}`, short: 'C', at: i, type: 3, id: 3 + i, msb: 86, lsb: i, card: true })),
  ];
  const RHYTHM_BANKS = [
    ...cfg.rhythmPresets.map(([label, tag, count, lsbOf], i) => ({ ...BANKS[lsbOf], label, tag, count, id: 3 + i })), // the second one has ID 4 for part R
    { ...BANKS[cfg.presets], label: 'User', tag: cfg.rhythmTags?.[0] ?? 'U:', count: 20 }, ...(cfg.card === false ? [] : [{ ...BANKS[cfg.presets + 2], label: 'Card', tag: cfg.rhythmTags?.[1] ?? 'C:', count: 20 }]),
  ];
  const R_PART = 9;
  const banksOf = (part) => (part === R_PART ? RHYTHM_BANKS : BANKS);
  const bankAt = (part, type, id) => banksOf(part).findIndex((b) => b.type === type && b.id === id);
  const slotText = (part, b, i) => (part === R_PART ? `${b.tag}${String(i + 1).padStart(3, '0')}` : cfg.patchLabel(b, i));
  const known = (part, ctx, bank, i) => cfg[part === R_PART ? 'rhythmNames' : 'patchNames']?.[bank]?.[i] ?? ctx?.names?.[part === R_PART ? 'rhythm' : 'patch']?.get(`${bank}:${i}`) ?? '';
  const partOf = (q) => Number(q.section.slice(1));
  const PATCH_REF = [
    p('Patch group type', { relayout: true, dynamic: (d, _c, q) => ({ options: [[0, 'Preset'], [3, cfg.card === false ? 'User' : 'User or card'], ...([0, 3].includes(d[q.offset]) ? [] : [[d[q.offset], `Type ${d[q.offset]}`]])] }), after: (d, v, q) => settle(d, q, v), together: [0, 4] }),
    p('Patch group ID', { relayout: true, dynamic: (d, _c, q) => { const t = d[q.offset - 1], o = banksOf(partOf(q)).filter((b) => b.type === t).map((b) => [b.id, b.label.split(' ')[1] ?? b.label]); return { label: 'Bank', options: o.some(([v]) => v === d[q.offset]) ? o : [...o, [d[q.offset], `Bank ${d[q.offset]}`]] }; }, together: [1, 4] }),
    p('Patch number', { nibbles: 2, max: 127, together: [2, 4], dynamic: (d, ctx, q) => {
      const part = partOf(q), bank = bankAt(part, d[q.offset - 2], d[q.offset - 1]), b = banksOf(part)[bank];
      return { label: part === R_PART ? 'Rhythm set' : 'Patch', options: upTo(b?.count ?? 128).map((i) => { const n = known(part, ctx, bank, i); return [i, `${b ? slotText(part, b, i) : i + 1}${n ? ` ${n}` : ''}`]; }) };
    } }), null,
  ];
  function settle(d, q, type) {
    const own = banksOf(partOf(q)).filter((b) => b.type === type);
    if (!own.some((b) => b.id === d[q.offset + 1])) d.set([own[0].id, 0, 0], q.offset + 1);
    return null;
  }

  // ------------------------------------------------------------------ block layouts
  const SETUP_COMMON = [
    ...NAME12, p('EFX source', { options: efxSource }), ...EFFECTS,
    onoff('Key range switch'), ...upTo(16).map((i) => p(`Voice reserve ${partName(i)}`, { hidden: !PARTS.includes(i) })), p('Keyboard mode', list(['LAYER', 'SINGLE'])), p('Clock source', list(JV[14])), p('EFX-B source', { input: 'number' }), p('EFX-C source', { input: 'number' }),
  ];
  const PART = [
    onoff('Receive switch'), channel('Receive channel'), ...PATCH_REF, p('Part level'), p('Part pan', { format: PAN }), p('Coarse tune', { ...from(48), help: 'Key Shift on the unit' }), p('Fine tune', from(50)),
    p('Output assign', list([...TEXTS.out, 'RHY'])), p('EFX send level'), p('Delay send level'), p('Reverb send level'), onoff('Rx program change'), onoff('Rx volume'), onoff('Rx hold-1'), p('Key range lower', { format: NOTE }), p('Key range upper', { format: NOTE }),
    ...['Octave shift', 'Local switch', 'Transmit switch', 'Transmit bank select group', 'Transmit volume high', 'Transmit volume low'].map((n) => p(n, { hidden: true })), // the units take these and keep nothing
    p('Output select', list(['A', 'B', 'C'])),
  ];
  const note = (label) => p(label, { format: NOTE });
  const number = (label) => p(label, { input: 'number' });
  const SYSTEM = [
    p('Mode', list(['SETUP', 'PATCH', 'GM'])), number('Selected setup'), number('Patch mode group type'), number('Patch mode group ID'), p('Patch mode number', { nibbles: 2 }), null,
    p('Master tune', { format: (v) => `${(427.4 + v * 0.2).toFixed(1)} Hz` }), onoff('Scale tune switch'), onoff('EFX switch'), onoff('Delay switch'), onoff('Reverb switch'), onoff('Patch remain'),
    p('Clock source', list(['INT', 'MIDI'])), ...['Tap', 'Hold', 'Peak'].map((n) => p(`${n} control`, list(JV[97]))), p('Volume control', list(JV[98])), p('Aftertouch control', list(JV[99])), ...[1, 2].map((n) => p(`System control ${n} source`, { options: upTo(97).map((i) => [i + 1, i < 95 ? `CC ${i + 1}` : i === 95 ? 'PITCH BEND' : 'AFTERTOUCH']) })),
    ...['program change', 'bank select', 'control change', 'modulation', 'volume', 'hold-1', 'pitch bend', 'aftertouch'].map((n) => onoff(`Rx ${n}`)),
    channel('Control channel', ['OFF']), channel('Patch receive channel'), p('Rhythm edit source', list(JV[16])), p('Preview mode', list(JV[100])), ...[1, 2, 3, 4].flatMap((n) => [note(`Preview key ${n}`), number(`Preview velocity ${n}`)]),
    onoff('Transmit program change'), onoff('Transmit bank select'), channel('Patch transmit channel', ['RX-CH', 'OFF']), onoff('Transpose switch'), p('Transpose', from(5)), p('Octave shift', from(3)),
    p('Keyboard velocity', { input: 'number', format: (v) => (v ? String(v) : 'REAL') }), p('Keyboard sens', list(['LIGHT', 'STANDARD', 'HEAVY'])), number('Aftertouch sens'),
    ...['1', '2'].flatMap(pedal), ...['C1', 'C2'].flatMap((n) => [number(`${n} assign`), number(`${n} output mode`)]), number('Hold pedal output mode'), number('Hold pedal polarity'),
    ...upTo(7).flatMap((k) => [onoff(`Bank select group ${k + 1} switch`), number(`Bank select group ${k + 1} MSB`), number(`Bank select group ${k + 1} LSB`)]), ...['3', '4'].flatMap(pedal),
    ...['style', 'motif', 'beat pattern', 'accent rate', 'shuffle rate', 'velocity', 'octave range', 'part'].map((n) => number(`Arpeggio ${n}`)), p('System tempo', { nibbles: 2, min: 20, max: 240 }), null,
  ];
  function pedal(n) { return [number(`Pedal ${n} assign`), number(`Pedal ${n} output mode`), number(`Pedal ${n} polarity`)]; }
  const SCALE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'].map((n) => p(n, from(64)));

  // ------------------------------------------------------------------ objects from blocks
  /** blocks: [{ key, ranges, rows, address, section, group(i) }]; rebase(address): the copy being edited. */
  function build(blocks, rebase = (a) => a) {
    const params = [], parts = [];
    let offset = 0;
    for (const b of blocks) {
      if (b.rows.length !== b.ranges.length) throw new Error(`${N}: ${b.key} has ${b.rows.length} rows for ${b.ranges.length} bytes`);
      parts.push({ address: b.address, offset, size: b.ranges.length });
      b.rows.forEach((row, i) => {
        if (!row) return;
        const [first, min, max] = b.ranges[i], two = row.nibbles === 2, low = b.ranges[i + 1];
        const { together, after, dynamic, get: ownGet, ...rest } = { ...row, ...cfg.words?.(row, b, i), ...(cfg.reserved?.(b, i) ? { hidden: true, dynamic: undefined } : {}) };
        const q = { key: `${b.key}_${i}`, group: b.group(i), section: b.section, min: two ? 0 : min, max: two ? max * 16 + low[2] : max, default: two ? first * 16 + low[0] : first, ...rest, offset: offset + i, address: b.address + i };
        if (ownGet === null) { q.get = (d) => (d[q.offset] ? 63 : 0); q.set = (d, v) => { d[q.offset] = v; }; } // shown as a switch: any amount is ON
        if (dynamic) q.dynamic = (d, ctx) => dynamic(d, ctx, q);
        if (after) q.set = (d, v) => { if (d[q.offset] !== v) { d[q.offset] = v; after(d, v, q); } }; // the values that follow go out in its message, so they are set with it
        const [back, size] = q.label === 'EFX type' ? [0, 13] : together ?? [0, q.nibbles ?? 1];
        // a group of values that belong together (type, bank and number) goes as one message
        const start = q.offset - (together ? back : 0);
        q.send = (_v, ctx, d) => dt1(MODEL, ctx.deviceId, intToAddr(rebase(q.address) - (q.offset - start)), Array.from(d.slice(start, start + size)));
        params.push(q);
      });
      offset += b.ranges.length;
    }
    return { size: offset, params, parts, rebase };
  }
  function defaults(built) {
    const d = new Uint8Array(built.size);
    for (const q of built.params) if (q.nibbles) d.set([q.default >> 4, q.default & 15], q.offset); else d[q.offset] = q.default;
    return d;
  }
  const nameOf = (d) => String.fromCharCode(...d.subarray(0, 12)).trimEnd();
  const nameField = (built) => ({
    ...byteName({ at: 0, length: 12 }), chars: charRange(32, 125), group: 'Name', help: 'Letters, digits, space and ASCII punctuation except ~',
    send: (d, ctx, before) => paramChanges(built, built.params.filter((q) => q.group === 'Name').map((q) => q.key), d, ctx, before),
  });
  async function fetchParts(api, built) {
    const out = new Uint8Array(built.size);
    for (const part of built.parts) out.set(await readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(built.rebase(part.address)), part.size), part.offset);
    return out;
  }
  const writeParts = (built, d, dev, rebase = built.rebase) => built.parts.flatMap((part) => dt1Chunks(MODEL, dev, intToAddr(rebase(part.address)), d.slice(part.offset, part.offset + part.size)));
  const same = (a) => a;
  /** Puts the bytes of a DT1 at address `a` into d (laid out from `built`'s own addresses); -> how many fitted. */
  function put(built, d, a, bytes) {
    let n = 0;
    for (const part of built.parts) bytes.forEach((b, i) => { const k = a + i - part.address; if (k >= 0 && k < part.size) { d[part.offset + k] = b; n++; } });
    return n;
  }
  const receiver = (built) => (raw, data) => {
    const m = parseDt1(raw, MODEL);
    if (!m?.ok) return null;
    const d = Uint8Array.from(data);
    return put(built, d, addrToInt(m.addr) - (built.rebase(0)), m.data) ? d : null;
  };
  /** shift(address) -> how far this copy is from the object's own addresses, or null. */
  const fromSyx = (built, shift) => (msgs) => {
    const d = defaults(built);
    let hit = 0;
    for (const raw of msgs) {
      const m = parseDt1(raw, MODEL), a = m?.ok ? addrToInt(m.addr) : null, s = a === null ? null : shift(a);
      if (s !== null) hit += put(built, d, a - s, m.data);
    }
    return hit ? d : null;
  };

  const SETUP = A('01 00 00 00'), PATCH = A('02 00 00 00'), RHYTHM = A('02 09 00 00'), STEP = A('00 01 00 00');
  const edit = { part: 0 }; // the part whose patch the Patch page edits
  const patchBuilt = build([
    { key: 'c', ranges: RANGES.patch, rows: PATCH_COMMON, address: PATCH, section: 'common', group: PATCH_GROUP },
    ...upTo(4).map((n) => ({ key: `t${n}`, ranges: RANGES.tone, rows: TONE(WAVE), address: PATCH + A('00 00 10 00') + n * A('00 00 02 00'), section: `t${n}`, group: inGroup(TONE_GROUPS) })),
  ], (a) => a + edit.part * STEP);
  const setupBuilt = build([
    { key: 'c', ranges: RANGES.setup, rows: SETUP_COMMON, address: SETUP, section: 'common', group: (i) => (i < 12 ? (cfg.setupOnly ? JV_ONLY : 'Name') : i < 0x22 ? 'EFX' : i < 0x2f ? 'Delay, reverb and tempo' : i === 0x2f || i > 0x3f ? JV_ONLY : 'Voice reserve') },
    ...PARTS.map((n) => ({ key: `p${n}`, ranges: RANGES.part, rows: PART, address: SETUP + A('00 00 10 00') + n * 128, section: `p${n}`, group: (i) => (i < 6 ? 'Patch' : i < 14 ? 'Level and output' : i < 0x13 ? 'MIDI and range' : JV_ONLY) })),
  ]);
  const systemBuilt = build([
    { key: 's', ranges: RANGES.system, rows: SYSTEM, address: 0, section: 'common', group: (i) => (i < 6 ? 'Selected' : i < 12 || i > 0x5f ? 'Tuning and effects' : i > 0x13 && i < 0x1c ? 'MIDI receive' : JV_ONLY) },
    ...(cfg.scaleR === false ? [] : [{ key: 'sp', ranges: RANGES.scale, rows: SCALE, address: A('00 00 20 00'), section: 'scale', group: () => 'Scale tune, patch mode' }]),
    ...PARTS.filter((n) => n !== R_PART || cfg.scaleR !== false).map((n) => ({ key: `sc${n}`, ranges: RANGES.scale, rows: SCALE, address: A('00 00 10 00') + n * 128, section: 'scale', group: () => `Scale tune ${partName(n)}` })),
  ]);
  const KEYS = upTo(64).map((i) => 35 + i);
  const rhythmBuilt = build([
    { key: 'rc', ranges: RANGES.rhythm, rows: NAME12, address: RHYTHM, section: 'common', group: () => 'Name' },
    ...KEYS.map((k) => ({ key: `k${k}`, ranges: RANGES.note, rows: NOTE_ROWS(WAVE), address: RHYTHM + k * 128, section: `k${k}`, group: inGroup(NOTE_GROUPS) })),
  ]);
  // tones 2-4 of a new patch are silent
  const initPatch = () => { const d = defaults(patchBuilt); setJvName(d, 'INIT PATCH'); d[patchBuilt.parts[1].offset] = 1; return d; };
  const initRhythm = () => { const d = defaults(rhythmBuilt); setJvName(d, 'INIT RHYTHM'); return d; };
  const initSetup = () => { const d = defaults(setupBuilt); setJvName(d, 'INIT SETUP'); for (const q of setupBuilt.params) if (q.label === 'Receive channel') d[q.offset] = partOf(q); return d; };

  // ------------------------------------------------------------------ choosing a memory: bank select and program change on the part's channel
  const partAt = (part) => SETUP + A('00 00 10 00') + part * 128;
  const readPart = (api, part) => readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(partAt(part)), 6);
  const loadedPart = (ctx, part) => (ctx?.loaded?.has?.('setup') ? ctx.data.setup.subarray(setupBuilt.parts[PARTS.indexOf(part) + 1].offset) : null);
  const channelOf = (ctx, part) => loadedPart(ctx, part)?.[1] ?? part;
  const select = (ch, b, i) => [[0xb0 | ch, 0, b.msb], [0xb0 | ch, 32, b.lsb], [0xc0 | ch, i]];
  const shows = (s, b, i) => s[2] === b.type && s[3] === b.id && s[4] * 16 + s[5] === i;
  async function choose(api, part, b, i, ms = 2500) {
    const s = await readPart(api, part);
    api.send(select(s[1], b, i));
    for (const t0 = Date.now(); ;) {
      await sleep(api.g.demo ? 0 : 60);
      const now = await readPart(api, part);
      if (shows(now, b, i)) { const d = loadedPart(api.ctx, part); d?.set(now, 0); return true; }
      if (Date.now() - t0 > ms) return false;
    }
  }
  async function chooseOrSay(api, part, b, i) {
    if (await choose(api, part, b, i)) return;
    throw new Error(`The ${N} did not select ${slotText(part, b, i)}. ${b.card ? 'Is a memory card in it?' : 'SYS on the unit: Rx.PG and Rx.Bank Sel must be ON, and Receive switch of the part.'}`);
  }
  /** Names are not in the OS and there is no request for them: each memory is chosen in turn, then everything goes back. */
  async function scan(api, part, built, bank, count, onName, stop) {
    const b = banksOf(part)[bank], before = await readPart(api, part), keep = await fetchParts(api, built), at = built.rebase(built.parts[0].address);
    try {
      for (let i = 0; i < count && !stop?.(); i++) {
        if (!(await choose(api, part, b, i, api.g.demo ? 50 : 1500))) { api.toast(i ? `${b.label} ends at ${slotText(part, b, i - 1)}.` : `Nothing answers in ${b.label}.`, i ? 'info' : 'warn'); break; }
        onName(i, nameOf(await readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(at), 12)));
      }
    } finally {
      const old = bankAt(part, before[2], before[3]);
      if (old >= 0) await choose(api, part, banksOf(part)[old], before[4] * 16 + before[5]);
      api.send(writeParts(built, keep, api.ctx.deviceId));
    }
  }
  const slotsOf = (kind, built, partNow) => ({
    label: kind === 'rhythm' ? 'Rhythm sets' : 'Patches', needs: 'reply',
    banks: (kind === 'rhythm' ? RHYTHM_BANKS : BANKS).map((b, i) => [i, b.label]), count: (bank) => banksOf(partNow())[bank]?.count ?? 128,
    slotLabel: (bank, i) => slotText(partNow(), banksOf(partNow())[bank], i), name: nameOf, writable: () => false,
    recall: (bank, i, ctx) => select(channelOf(ctx, partNow()), banksOf(partNow())[bank], i),
    play: (api, bank, i) => chooseOrSay(api, partNow(), banksOf(partNow())[bank], i),
    fetch: async (api, bank, i) => { await chooseOrSay(api, partNow(), banksOf(partNow())[bank], i); return fetchParts(api, built); },
    ...(cfg.patchNames ? { names: (bank) => cfg[kind === 'rhythm' ? 'rhythmNames' : 'patchNames'][bank] ?? null } : {}),
    scanBank: (api, bank, onName, stop) => scan(api, partNow(), built, bank, banksOf(partNow())[bank].count ?? 128, onName, stop),
    scanNote: () => `The ${N} gives a name only for what is selected: each one is selected in turn, then ${partName(partNow())} gets its own back, with any edits.`,
    note: (bank) => `Play selects it on ${partName(partNow())}. To keep what you edit, press WRITE on the ${N}: MIDI cannot store here.${kind === 'rhythm' && banksOf(R_PART)[bank]?.count === 128 ? ' Numbers past the last set do nothing.' : ''}`,
  });

  // ------------------------------------------------------------------ Head Library
  const TR = jvTranslator({ patch: patchBuilt.params, perf: setupBuilt.params, rhythm: rhythmBuilt.params }, {
    id: cfg.id, name: N, family: 'roland-mc505', efxFirst, waves: cfg.waves,
    synthWaves: { saw: ['Synth Saw 1', 'Synth Saw 2', 'JP-8 Saw', 'MG Saw', 'P5 Saw', 'OB Saw', 'D-50 Saw', 'TB Saw'], square: ['JP-6 Square', 'MG Square', 'P5 Square', 'TB Square 1', 'TB Square 2'], pulse: ['JP-8 Pulse', 'JP-6 Pulse', 'MG Pulse', '260 Pulse'], triangle: ['MG Triangle'], noise: ['MG White Nz'] },
    effects: cfg.setupOnly ? setupEffects : effectsFor,
  });
  /** Waves of a group this unit does not have (the JX-305's C) become its first one, and the report says so. */
  function patchIn(c, base) {
    const x = TR.patchFromCommon(c, base);
    return { ...x, report: missingWaves(x.data, patchBuilt, x.report) };
  }
  function rhythmIn(c, base) { const x = TR.rhythmFromCommon(c, base); return { ...x, report: missingWaves(x.data, rhythmBuilt, x.report) }; }
  function missingWaves(d, built, r) {
    const gone = built.params.filter((q) => q.label === 'Wave group ID' && !cfg.waves[d[q.offset]]);
    if (!gone.length) return r;
    for (const q of gone) d.set([1, 0, 0], q.offset);
    return { ...r, approximated: [...r.approximated, `${gone.length} wave(s) of a group the ${N} does not have → ${cfg.waves[1][0]}`] };
  }

  // ------------------------------------------------------------------ pages
  const setAt = (d, part, label, v) => { const q = setupBuilt.params.find((x) => x.section === `p${part}` && x.label === label); if (q.nibbles) d.set([v >> 4, v & 15], q.offset); else d[q.offset] = v; };
  const rhythmKits = (ctx) => RHYTHM_BANKS.flatMap((b, bank) => upTo(b.count).map((i) => { const n = known(R_PART, ctx, bank, i); return { label: `${slotText(R_PART, b, i)}${n ? ` ${n}` : ''}`, group: b.label, values: { 'Patch group type': b.type, 'Patch group ID': b.id, 'Patch number': i } }; }));
  const systemObj = {
    key: 'system', page: 'System', icon: '⚙', label: 'System', size: systemBuilt.size, autoLoad: true, init: () => defaults(systemBuilt), params: systemBuilt.params,
    sections: [{ key: 'common', label: 'System' }, { key: 'scale', label: 'Scale tune' }], cols: 3, groupInfo: { [JV_ONLY]: { note: KEPT_NOTE, wide: true }, Selected: { note: 'What the unit has selected now.' } },
    note: `Sync mode, device ID and the pads are set on the ${N} itself (SYS): MIDI does not reach them.`,
    fetch: (api) => fetchParts(api, systemBuilt), receive: receiver(systemBuilt), sendAll: { label: `Send to ${N}`, build: (d, ctx) => writeParts(systemBuilt, d, ctx.deviceId) },
    toSyx: (d, ctx) => writeParts(systemBuilt, d, ctx.deviceId, same).flat(), fromSyx: fromSyx(systemBuilt, (a) => (a >> 21 === 0 ? 0 : null)),
  };
  const sends = cfg.setupOnly ? { memory: false } : {}; // what plays now: nothing is stored
  const setupObj = {
    key: 'setup', page: 'Setup', icon: '▦', label: 'Setup', size: setupBuilt.size, autoLoad: true, init: initSetup, params: setupBuilt.params, ...(cfg.setupOnly ? {} : { setName: setJvName }),
    toCommon: (d) => TR.perfToCommon(d), fromCommon: (c, base) => TR.perfFromCommon(c, base), ...(cfg.setupOnly ? {} : { name: nameOf, nameField: nameField(setupBuilt) }),
    sections: [{ key: 'common', label: 'Common' }, ...PARTS.map((i) => ({ key: `p${i}`, label: partName(i) }))], sectionLabel: 'Part', cols: 3, groupInfo: { [JV_ONLY]: { note: KEPT_NOTE } },
    note: `The parts and effects being played. A pattern brings its own when it is selected on the ${N}. To keep them: WRITE on the unit.`,
    fetch: (api) => fetchParts(api, setupBuilt), receive: receiver(setupBuilt), sendAll: { label: `Send to ${N}`, ...sends, build: (d, ctx) => writeParts(setupBuilt, d, ctx.deviceId) },
    toSyx: (d, ctx) => writeParts(setupBuilt, d, ctx.deviceId, same).flat(), fromSyx: fromSyx(setupBuilt, (a) => (a >> 21 === 1 ? 0 : null)),
    multi: {
      page: 'MIDI channels', label: 'Parts', count: PARTS.length, section: (i) => `p${PARTS[i]}`, partLabel: (i) => partName(PARTS[i]),
      columns: [{ label: 'Receive', params: ['Receive switch'], role: 'on' }, ...(cfg.fixedChannels ? [] : [{ label: 'Channel', params: ['Receive channel'], role: 'channel' }]), { label: 'Patch', params: ['Patch group type', 'Patch group ID', 'Patch number'], role: 'patch' },
        { label: 'Level', params: ['Part level'], role: 'level' }, { label: 'Pan', params: ['Part pan'], role: 'pan' }, { label: 'Delay', params: ['Delay send level'], role: 'send' }, { label: 'Reverb', params: ['Reverb send level'], role: 'send' }],
      note: 'The parts are those of the PART buttons.',
      drumPart: (i) => PARTS[i] === R_PART, drumLabel: 'Rhythm set', drumKits: rhythmKits,
      setDrumKit: (i, kit, d, ctx) => { for (const [label, v] of Object.entries(kit.values)) setAt(d, PARTS[i], label, v); const o = setupBuilt.parts[i + 1].offset + 2; return dt1(MODEL, ctx.deviceId, intToAddr(partAt(PARTS[i]) + 2), Array.from(d.slice(o, o + 4))); },
    },
  };
  const PATCH_PARTS = PARTS.filter((i) => i !== R_PART);
  const patchObj = {
    key: 'patch', page: 'Patch', icon: '◆', label: 'Patch', size: patchBuilt.size, autoLoad: true, init: initPatch, params: patchBuilt.params, setName: setJvName,
    toCommon: (d) => TR.patchToCommon(d), fromCommon: patchIn, name: nameOf, nameField: nameField(patchBuilt),
    sections: [{ key: 'common', label: 'Common' }, ...upTo(4).map((n) => ({ key: `t${n}`, label: `Tone ${n + 1}` }))], cols: 3, groupInfo: SOUND_INFO,
    target: { label: 'Edit', title: 'The part whose patch is edited', options: () => PATCH_PARTS.map((i) => [String(i), partName(i)]), value: () => String(edit.part), set: (v) => { edit.part = Number(v); } },
    note: `Changes are heard at once and last until another patch or pattern is selected. To keep the patch: WRITE on the ${N}.`,
    fetch: (api) => fetchParts(api, patchBuilt), receive: receiver(patchBuilt), sendAll: { label: `Send to ${N}`, ...sends, title: 'Send the whole patch to the part, to hear it', build: (d, ctx) => writeParts(patchBuilt, d, ctx.deviceId) },
    toSyx: (d, ctx) => writeParts(patchBuilt, d, ctx.deviceId, same).flat(), fromSyx: fromSyx(patchBuilt, (a) => { const aa = a >> 21, base = a - (a % STEP); return (aa === 2 && base !== RHYTHM) || aa === 3 || aa === 0x11 ? base - PATCH : null; }),
    slots: slotsOf('patch', patchBuilt, () => edit.part),
  };
  const rhythmObj = {
    key: 'rhythm', page: 'Rhythm set', icon: '▤', label: 'Rhythm set', size: rhythmBuilt.size, init: initRhythm, params: rhythmBuilt.params, setName: setJvName,
    toCommon: (d) => TR.rhythmToCommon(d), fromCommon: rhythmIn, name: nameOf, nameField: nameField(rhythmBuilt),
    sections: KEYS.map((k) => ({ key: `k${k}`, label: `${NOTE(k)} ${P.KIT.map.find((x) => x.note === k)?.sound ?? ''}`.trim() })), sectionLabel: 'Key', cols: 3, groupInfo: SOUND_INFO,
    note: `The rhythm set of part R. The words by the keys are the unit's rhythm groups. To keep it: WRITE on the ${N}.`,
    fetch: (api) => fetchParts(api, rhythmBuilt), receive: receiver(rhythmBuilt), sendAll: { label: `Send to ${N}`, ...sends, build: (d, ctx) => writeParts(rhythmBuilt, d, ctx.deviceId) },
    toSyx: (d, ctx) => writeParts(rhythmBuilt, d, ctx.deviceId, same).flat(), fromSyx: fromSyx(rhythmBuilt, (a) => { const aa = a >> 21, base = a - (a % STEP); return base === RHYTHM || (aa === 0x10 && base - A('10 40 00 00') >= 0) ? base - RHYTHM : null; }),
    slots: slotsOf('rhythm', rhythmBuilt, () => R_PART),
  };
  const patternCfg = { ...cfg, bankOf: (msb, lsb) => BANKS.find((b) => b.msb === msb && b.lsb === lsb), BANKS, RHYTHM_BANKS, slotText, known, select, R_PART };
  const patternObj = cfg.pattern === false ? null : patternObject(patternCfg);

  // ------------------------------------------------------------------ files, dumps, monitor text
  const isPattern = P.isPatternMessage;
  function describe(raw) {
    const m = parseDt1(raw, MODEL), hex = (a) => Array.from(a, (b) => b.toString(16).padStart(2, '0')).join(' ');
    if (m) return `${N} ${m.addr[0] === 0x30 ? 'pattern settings' : m.addr[0] === 0x40 ? 'pattern events' : `data at ${hex(m.addr)}`} (${m.data.length} bytes)${m.ok ? '' : ', wrong checksum'}`;
    return isOwn(raw) && raw[5] === 0x11 ? `${N} request ${hex(raw.slice(6, 10))}, ${addrToInt(Array.from(raw.slice(10, 14)))} bytes` : null;
  }
  const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && raw[3] === MODEL[0] && raw[4] === MODEL[1];
  const place = (a) => {
    const aa = a >> 21, bb = (a >> 14) & 127;
    if (aa === 0) return ['system', 'System', 'system'];
    if (aa === 1) return ['setup', 'Setup', 'setup'];
    if (aa === 2) return bb === R_PART ? ['rhythm', 'Rhythm set', 'rhythm'] : [`patch${bb}`, `Patch of ${partName(bb)}`, 'patch'];
    if (aa === 0x30 || aa === 0x40) return ['pattern', 'Pattern', 'pattern'];
    return [`x${aa}.${bb}`, `Data at ${aa.toString(16)} ${bb.toString(16)}`, aa === 3 || aa === 0x11 ? 'patch' : null];
  };
  function libraryItems(msgs) {
    const items = new Map();
    for (const raw of msgs) {
      const m = parseDt1(raw, MODEL);
      if (!m?.ok) continue;
      const a = addrToInt(m.addr), [key, label, object] = place(a);
      if (!items.has(key)) items.set(key, { key, label, object, name: '', msgs: [] });
      const item = items.get(key);
      item.msgs.push(raw);
      if (object && object !== 'system' && a % STEP === 0 && a >> 21 !== 0x40 && m.data.length >= 12) item.name = String.fromCharCode(...m.data.slice(0, object === 'pattern' ? 16 : 12)).trimEnd();
    }
    return [...items.values()];
  }
  // an answer stops where parts 8 and 9 would be: part R has a request of its own
  const ask = (...spans) => (ctx) => { const out = spans.map(([at, size]) => rq1(MODEL, ctx.deviceId, intToAddr(at), size)); return out.length > 1 ? out : out[0]; };
  const ofR = (at) => [at + A('00 00 10 00') + R_PART * 128, 128];
  const SPANS = { system: [[0, A('00 00 21 00')], ...(cfg.scaleR === false ? [] : [ofR(0)])], setup: [[SETUP, A('00 00 20 00')], ofR(SETUP)], patch: (i) => [[PATCH + i * STEP, A('00 00 18 00')]], rhythm: [[RHYTHM, STEP]] };
  const bytesIn = (raws, inside) => raws.reduce((n, raw) => { const m = parseDt1(raw, MODEL); return n + (m?.ok && inside(addrToInt(m.addr)) ? m.data.length : 0); }, 0);
  const step = (entry, label, spans, built) => {
    const inside = (a) => spans.some(([at, size]) => a >= at && a < at + size);
    return { entry, group: entry, label, bytes: ask(...spans), accept: (raw) => { const m = parseDt1(raw, MODEL); return !!m?.ok && inside(addrToInt(m.addr)); }, expect: built.parts.length, timeout: 3000, quiet: 800, retry: 1, seconds: built.size / 2600 };
  };
  const fullDump = [
    step('System', 'System', SPANS.system, systemBuilt), step('Setup', 'Setup', SPANS.setup, setupBuilt),
    ...PATCH_PARTS.map((i) => step('Patches', `Patch of ${partName(i)}`, SPANS.patch(i), patchBuilt)), step('Rhythm set', 'Rhythm set', SPANS.rhythm, rhythmBuilt),
    ...(patternObj ? [{ entry: 'Pattern', group: 'Pattern', label: 'Pattern in use', bytes: (ctx) => P.patternRequest(ctx.deviceId), accept: isPattern, timeout: 3000, quiet: 1200, retry: 1, seconds: 8 }] : []),
  ];

  // ------------------------------------------------------------------ simulator (demo mode, tests)
  function simulate() {
    const mem = new Map(), bank = upTo(16).map(() => [81, 0]);
    const store = (built, d, shift = 0) => built.parts.forEach((x) => { for (let i = 0; i < x.size; i++) mem.set(x.address + shift + i, d[x.offset + i]); });
    const nameAt = (a, s) => upTo(12).forEach((i) => mem.set(a + i, s.charCodeAt(i) || 32));
    store(systemBuilt, defaults(systemBuilt)); store(setupBuilt, initSetup()); store(rhythmBuilt, initRhythm());
    for (const i of PATCH_PARTS) store(patchBuilt, initPatch(), i * STEP);
    mem.set(partAt(R_PART) + 3, 3);
    for (const i of PATCH_PARTS) mem.set(partAt(i) + 3, 3);
    nameAt(SETUP, 'Demo setup'); nameAt(RHYTHM, 'Demo rhythm'); nameAt(PATCH, 'Demo patch');
    const sim = { mem, pattern: patternObj ? P.initPattern(cfg.head) : null, receiving: false, taken: null };
    const load = (part) => { const [t, id, h, l] = [2, 3, 4, 5].map((k) => mem.get(partAt(part) + k)), b = banksOf(part)[bankAt(part, t, id)], at = PATCH + part * STEP; if (part === R_PART) store(rhythmBuilt, initRhythm()); else store(patchBuilt, initPatch(), part * STEP); nameAt(at, b ? slotText(part, b, h * 16 + l) : 'No patch'); };
    sim.handle = (d) => {
      const st = d[0] & 0xf0, ch = d[0] & 15;
      if (st === 0xb0) { if (d[1] === 0) bank[ch][0] = d[2]; if (d[1] === 32) bank[ch][1] = d[2]; return []; }
      if (st === 0xc0) {
        for (const part of PARTS) {
          if (!mem.get(partAt(part)) || mem.get(partAt(part) + 1) !== ch) continue;
          const b = banksOf(part).find((x) => x.msb === bank[ch][0] && x.lsb === bank[ch][1] && !x.card);
          if (!b || (part === R_PART && d[1] >= b.count)) continue;
          [b.type, b.id, d[1] >> 4, d[1] & 15].forEach((v, k) => mem.set(partAt(part) + 2 + k, v)); load(part);
        }
        return [];
      }
      if (d[0] !== 0xf0) return null;
      if (d[1] === 0x7e && d[3] === 6 && d[4] === 1) return [[0xf0, 0x7e, 0x10, 6, 2, 0x41, ...cfg.identity, 0xf7]];
      if (!isOwn(d)) return null;
      const m = parseDt1(d, MODEL);
      if (m) {
        const a = m.ok ? addrToInt(m.addr) : -1;
        if (isPattern(d) && patternObj) { if (sim.receiving) { if (m.addr.join() === '48,0,0,0') sim.taken = P.collector(cfg.head); sim.taken?.take(d); if (sim.taken?.complete()) sim.pattern = P.noted(sim.taken.data(), cfg.head); } return []; }
        if (a >= 0) { m.data.forEach((b, i) => mem.set(a + i, b)); const part = (a - partAt(0)) >> 7; if (a > SETUP && PARTS.includes(part) && a <= partAt(part) + 5 && a + m.data.length > partAt(part) + 2) load(part); }
        return [];
      }
      const at = addrToInt(Array.from(d.slice(6, 10))), size = addrToInt(Array.from(d.slice(10, 14)));
      if (at >> 21 === 0x30) return !patternObj ? [] : P.patternMessages(sim.pattern, cfg.head, d[2]);
      const blocks = [...systemBuilt.parts, ...setupBuilt.parts, ...PATCH_PARTS.flatMap((i) => patchBuilt.parts.map((x) => ({ ...x, address: x.address + i * STEP }))), ...rhythmBuilt.parts].filter((x) => x.address < at + size && x.address + x.size > at).sort((x, y) => x.address - y.address);
      return blocks.flatMap((x) => { const a = Math.max(at, x.address), n = Math.min(at + size, x.address + x.size) - a; return [dt1(MODEL, d[2], intToAddr(a), upTo(n).map((i) => mem.get(a + i) ?? 0))]; }); // one message for a block, 129 bytes too, as the unit
    };
    return sim;
  }

  const def = {
    simulate, coverage: cfg.coverage, unitSetup: cfg.unitSetup, minGap: 25,
    sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0x10 },
    speedTest: { target: { object: 'patch', label: 'The patch being edited' } },
    describe, isOwn, isRequest: (raw) => isOwn(raw) && raw[5] === 0x11, recognise: (raw) => !!parseDt1(raw, MODEL)?.ok, libraryItems,
    // both units have one model ID: the size of a pattern's head, the waves and the banks tell a file's unit
    prefer: (msgs) => {
      let score = cfg.score ?? 1;
      for (const raw of msgs) {
        const m = parseDt1(raw, MODEL);
        if (!m?.ok) continue;
        if (m.addr.join() === '48,0,0,0' && m.data.length > 100) score = Math.min(m.data.length, 128) === Math.min(cfg.head, 128) ? 2 : 0;
        if (m.addr[0] === 2 && m.addr[2] >= 0x10 && m.addr[3] === 0 && m.data.length > 3 && m.data[1] === 0 && m.data[0] && !cfg.waves[m.data[2]]) return 0;
        if (m.addr[0] >= 3 && m.addr[0] < 0x30 && cfg.head !== 119) return 0;
      }
      return score;
    },
    skipOnSend: (raw) => (raw?.[0] === 0xf0 && raw[1] === 0x41 && raw[3] === 0x6a ? 'message of another Roland model (the OS update has them too)' : null),
    midiNotes: [
      'Parts 1 to 7 play on channels 1 to 7 and part R on 10, as the unit is delivered (MIDI channels page).',
      `Knob movements are controllers: ${[7, 10, 85, 91, 94, 74, 71, 73, 72].map((c) => `${c} ${cfg.ccNames[c]}`).join(', ')}.`,
      'Changes made here reach what is being played. The unit has no message that stores: use WRITE on it.',
    ],
    objects: [patchObj, rhythmObj, setupObj, patternObj, systemObj].filter(Boolean),
    requests: [
      { label: 'Setup', bytes: ask(SPANS.setup[0]), needs: 'reply' }, { label: 'Setup, part R', bytes: ask(SPANS.setup[1]), needs: 'reply' }, { label: 'Patch of part 1', bytes: ask(...SPANS.patch(0)), needs: 'reply' },
      { label: 'Rhythm set', bytes: ask(...SPANS.rhythm), needs: 'reply' }, { label: 'System', bytes: ask(SPANS.system[0]), needs: 'reply' }, ...(cfg.scaleR === false ? [] : [{ label: 'System, scale tune of part R', bytes: ask(SPANS.system[1]), needs: 'reply' }]), ...(patternObj ? [{ label: 'Pattern in use', bytes: (ctx) => P.patternRequest(ctx.deviceId), needs: 'reply' }] : []),
    ],
    templates: [{ label: 'GM System On', bytes: () => [0xf0, 0x7e, 0x7f, 0x09, 0x01, 0xf7] }],
    fullDump,
  };
  if (patternObj) def.groove = patternGroove(patternCfg, def);
  return { def, _test: { patchBuilt, setupBuilt, systemBuilt, rhythmBuilt, edit, BANKS, RHYTHM_BANKS, bytesIn, stateOf, writeParts, defaults, initPatch, initRhythm, initSetup, select, choose } };
}
export const partName = (i) => (i === 9 ? 'Part R' : `Part ${i + 1}`);

/** The MC-307's effects are in the setup: a patch has none (`tones` is null for a setup's own call, a list for a patch's). */
function setupEffects(tools) {
  const fx = effectsFor(tools);
  return {
    of: (g, on) => (on ? {} : fx.of(g, on)),
    into(set, effects, r, tones, get) {
      if (!tones.length) { fx.into(set, effects, r, tones, get); return; }
      if (Object.values(effects || {}).some((x) => x?.level > 0)) r.dropped.push('Effects (they are in the setup, not in the patch)');
    },
  };
}

/** This family's effects in the shared model: EFX, delay and reverb (roland-jv2080-translate.js). */
const REVERB_OF = (name) => (/ROOM/.test(name) ? 0 : /STAGE|PLATE/.test(name) ? 2 : 4);
function effectsFor({ efxNames, fitEfx }) {
  return {
    of(g, on) {
      const top = (l) => (on ? Math.max(0, ...on.map((s) => g(s, l) / 127)) : 1), out = {};
      if (!on || on.some((s) => g(s, 'Output assign') === 1)) out.modulation = { type: efxNames()[g('common', 'EFX type')], level: g('common', 'EFX level') / 127 };
      const delay = top('Delay send level') * g('common', 'Delay level') / 127, reverb = top('Reverb send level') * g('common', 'Reverb level') / 127;
      if (delay) out.delay = { type: 'mono-long', time: g('common', 'Delay time') / 120, feedback: g('common', 'Delay feedback') / 98, level: delay };
      if (reverb) out.reverb = { type: TEXTS.reverb[g('common', 'Reverb type')], level: reverb, time: g('common', 'Reverb time') / 127 };
      return out;
    },
    into(set, fx, r, tones, get) {
      const mod = fx?.modulation?.level > 0 ? fx.modulation : fx?.chorus?.level > 0 ? { type: 'Chorus', ...fx.chorus } : null;
      if (mod) {
        const names = efxNames(), said = String(mod.type || '').toUpperCase(), exact = names.indexOf(said);
        const near = [[/FLANG/, 'FLANGER'], [/PHAS/, 'PHASER'], [/TREM|ROTARY/, 'TREMOLO'], [/PAN/, 'AUTO-PAN'], [/DIST|FUZZ/, 'DISTORTION'], [/DRIVE|AMP/, 'OVERDRIVE'], [/ENHAN|EXCIT/, 'ENHANCER'], [/EQ|WAH|FILTER/, '4-BAND-EQ'], [/SLIC/, 'SLICER'], [/COMP/, 'COMPRESSOR'], [/LIMIT/, 'LIMITER'], [/DELAY|ECHO/, 'SHORT-DELAY'], [/REV/, 'REVERB']].find(([x]) => x.test(said))?.[1] ?? 'CHORUS';
        set('common', 'EFX type', exact >= 0 ? exact : names.indexOf(near), `EFX ${exact >= 0 ? said : near}`);
        if (exact < 0) r.approximated.push(`Effect ${mod.type} → EFX ${near} (its parameters at their first values)`);
        efxFirst(exact >= 0 ? exact : names.indexOf(near)).forEach((v, i) => set('common', `EFX parameter ${i + 1}`, v));
        set('common', 'EFX level', mod.level * 127);
        fitEfx(set, get);
        for (const s of tones) set(s, 'Output assign', 1);
      }
      const d = fx?.delay, v = fx?.reverb;
      if (d?.level > 0) { set('common', 'Delay type', 1); set('common', 'Delay level', 127, 'Delay'); if (d.time !== undefined) set('common', 'Delay time', d.time * 120); if (d.feedback !== undefined) set('common', 'Delay feedback', d.feedback * 98); }
      if (v?.level > 0) {
        const name = String(v.type || '').toUpperCase(), n = TEXTS.reverb.indexOf(name);
        if (n < 0) r.approximated.push(`Reverb ${v.type || ''} → ${TEXTS.reverb[REVERB_OF(name)]}`);
        set('common', 'Reverb type', n < 0 ? REVERB_OF(name) : n, 'Reverb'); set('common', 'Reverb level', 127); if (v.time !== undefined) set('common', 'Reverb time', v.time * 127);
      }
      for (const s of tones) { set(s, 'Delay send level', (d?.level ?? 0) * 127); set(s, 'Reverb send level', (v?.level ?? 0) * 127); }
    },
  };
}
export const paramValue = (built, d, section, label) => readParam(d, built.params.find((q) => q.section === section && q.label === label));
