// Casio XW-P1, OS 1.11: step sequences (4144 bytes), chains (312), arpeggios (200) and phrases. The unit takes them whole
// only, into a user place. docs/devices/casio-xw-p1.md has the bytes.

import { noteName } from '../../core/ui/stepgrid.js';
import { SIZE, CAT } from './casio-xw-p1-codec.js';
import * as D from './casio-xw-p1-data.js';
import { textField, toneChoices, presetsAndUser, USER_FIRST, KEYS } from './casio-xw-p1-params.js';

const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const list = (...names) => names.map((l, i) => [i, l]);
const plus = (v) => `${v > 0 ? '+' : ''}${v}`;
const s8 = (v) => (v > 127 ? v - 256 : v);
const NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const TIE = 128, OFF = 128;

// ---------------------------------------------------------------- step sequences
export const TRACKS = ['Bass', 'Solo 1', 'Solo 2', 'Drum 1', 'Drum 2', 'Drum 3', 'Drum 4', 'Drum 5', 'Chord', 'Control 1', 'Control 2', 'Control 3', 'Control 4'];
const CHORD = 8;
const AT = { track: 0xc00, beat: 0xe70, mix: 0xe78, slider: 0xed2, name: 0x1012, master: 0x101e };
export const SEQUENCE_NAME = textField(AT.name, 12);
const cells = (t, p) => (t < CHORD ? 256 * t + 32 * p : t === CHORD ? 0x800 + 64 * p : 0xa00 + 128 * (t - 9) + 16 * p);
const rec = (t, p) => AT.track + 48 * t + 6 * p;

/** Bits of one byte as a parameter. */
const bits = (key, label, group, offset, shift, width, x = {}) => ({ key, label, group, offset, ...(shift || width < 8 ? { shift, bits: width } : {}), min: 0, max: 2 ** width - 1, ...x });
const STEP_SIZES = [[96, '1/4'], [48, '1/8'], [32, '1/8 triplet'], [24, '1/16'], [16, '1/16 triplet'], [12, '1/32']];
const ccText = (n) => { const t = D.KNOBS[n]?.replace(/^CC\d+:/, ''); return `CC ${n}${t ? ` ${t}` : ''}`; };
const SENDS = [[0, 'Nothing'], [1, 'Pitch bend'], ...range(98, (i) => [i + 2, ccText(i)]), [100, 'Knob 1'], [101, 'Knob 2'], [102, 'Knob 3'], [103, 'Knob 4'], [104, 'Tempo']];
const BEATS = [[0, '4/4'], ...range(7, (i) => [((i + 2) << 3) | 2, `${i + 2}/4`]).filter(([v]) => v !== 34), ...range(15, (i) => [((i + 2) << 3) | 3, `${i + 2}/8`])];

const velocity = (o) => ({ offset: o, size: 1, min: 0, max: TIE });
/** A step: 0 off, 1-127 its velocity, 128 tied to the step before. tie: the byte with the tie bit. */
const stepOf = (o, tie) => ({
  key: `v${o}`, label: 'Step', ...velocity(o),
  get: (d) => (d[tie] & 128 ? TIE : d[o] & OFF ? 0 : Math.max(1, d[o] & 127)),
  set: (d, v) => { if (v === TIE) d[tie] |= 128; else { d[tie] &= 127; if (v) d[o] = v; else d[o] |= OFF; } },
});
const pitchOf = (o) => ({ key: `n${o}`, label: 'Note', offset: o, bits: 7, shift: 0, min: 0, max: 127, format: noteName });
const extraOf = (o) => ({ key: `n${o}`, label: 'Note', offset: o, min: 0, max: 128, format: (v) => (v === OFF ? 'Off' : noteName(v)), get: (d) => (d[o] & OFF ? OFF : d[o]), set: (d, v) => { if (v === OFF) d[o] |= OFF; else d[o] = v; } });
/** A control track's value: around 0 for the bend and the pan, 130 + the value for the tempo. */
const controlOf = (o, type) => ({
  key: `c${o}`, label: 'Value', offset: o, min: 0, max: 255,
  dynamic: (d) => { const t = d[type]; return t === 1 ? { signed: true, min: -128, max: 127, format: plus } : t === 12 ? { signed: true, min: -64, max: 63, format: plus } : t === 104 ? { min: 30, max: 255, get: (x) => 130 + s8(x[o]), set: (x, v) => { x[o] = (v - 130) & 255; } } : { min: 0, max: 127 }; },
});

const patternGroup = (p) => `Pattern ${p + 1}`, tracksGroup = (p) => `Pattern ${p + 1}: tracks`;
function trackParams(t, p) {
  const o = rec(t, p), g = patternGroup(p), more = tracksGroup(p), x = { section: `p${p}` }, k = `t${t}p${p}`, L = (l) => `${TRACKS[t]} ${l}`, control = t > CHORD;
  return [
    { ...bits(`${k}len`, L('Steps'), g, o, 0, 4, { ...x, format: (v) => String(v + 1), parse: (s) => Number.parseInt(s, 10) - 1 }) },
    { key: `${k}size`, label: L('Step size'), group: g, offset: o + 1, options: STEP_SIZES, ...x },
    ...(control ? [
      { key: `${k}to`, label: L('Sends'), group: g, offset: o + 5, options: SENDS, control: 'list', ...x }, bits(`${k}ch`, 'Channel', more, o, 4, 4, { ...x, options: range(16, (c) => [c, String(c + 1)]) }), bits(`${k}smooth`, 'Smooth', more, o + 4, 7, 1, { ...x, options: list('Off', 'On') }),
    ] : [
      bits(`${k}gate`, 'Note length', more, o + 2, 0, 7, { ...x, min: 1, max: 100, unit: '%' }), bits(`${k}short`, 'Groove shortens', more, o + 2, 7, 1, { ...x, options: list('Off', 'On') }),
      bits(`${k}shift`, 'Key shift', more, o + 4, 4, 1, { ...x, options: list('On', 'Off') }), bits(`${k}break`, 'Key shift break point', more, o + 4, 0, 4, { ...x, options: NOTE.map((n, i) => [i, n]) }), bits(`${k}real`, 'Real time', more, o + 4, 5, 1, { ...x, options: list('Off', 'On') }),
    ]),
    { key: `${k}groove`, label: 'Groove', group: more, offset: o + 3, min: 10, max: 90, unit: '%', ...x },
  ];
}
const beatParam = (p) => ({ key: `beat${p}`, label: 'Beat', group: patternGroup(p), offset: AT.beat + p, options: BEATS, section: `p${p}` });
const byKey = new Map();
const patternParams = range(8, (p) => [beatParam(p), ...range(13, (t) => trackParams(t, p)).flat()]).flat();
for (const p of patternParams) byKey.set(p.key, p);

/** The step grid of a pattern: a block a track, with its settings in the header. */
function grid(p) {
  const of = (o, make) => range(16, (i) => make(o + i));
  const build = [...TRACKS.keys()].map((t) => {
    const o = cells(t, p), group = `t${t}`, end = (d) => () => (d[rec(t, p)] & 15) + 1;
    if (t > CHORD) return { t, group, lanes: [{ label: 'Value', kind: 'bar', steps: of(o, (x) => controlOf(x, rec(t, p) + 5)) }], end };
    const lanes = [{ label: 'Step', kind: 'note', steps: range(16, (i) => stepOf(o + i, o + 16 + i)), min: 1, max: 127, rest: 0, tie: TIE, on: 100, hint: 'Velocity. Shift+click ties a step to the one before.' }, { label: t === CHORD ? 'Note 1' : 'Note', kind: 'bar', steps: of(o + 16, pitchOf), min: 0, max: 127, zero: 0, input: 'note' }];
    if (t === CHORD) for (const n of [2, 3]) lanes.push({ label: `Note ${n}`, kind: 'bar', steps: of(o + 16 * n, extraOf), min: 0, max: 128, zero: 0, show: (v) => (v === OFF ? 'Off' : noteName(v)), parse: (s) => (/^off$/i.test(s.trim()) ? OFF : null) });
    return { t, group, lanes, end };
  });
  return ({ data }) => ({
    length: 16,
    groups: [{ key: 'beat', label: 'Beat', header: [byKey.get(`beat${p}`)] }, ...build.map(({ t, group }) => ({ key: group, label: TRACKS[t], header: trackKeys(t, p).map((k) => byKey.get(k)), folded: t !== 0 && !used(data, t, p) }))],
    lanes: build.flatMap(({ t, group, lanes, end }) => lanes.map((l) => {
      if (t <= CHORD) return { ...l, group, end: end(data) };
      const v = { ...l.steps[0], ...l.steps[0].dynamic(data) };
      return { ...l, group, end: end(data), min: v.min, max: v.max, zero: v.min < 0 ? 0 : v.min };
    })),
  });
}
const trackKeys = (t, p, group = patternGroup(p)) => trackParams(t, p).filter((x) => x.group === group).map((x) => x.key);
const used = (d, t, p) => { const o = cells(t, p); return t > CHORD ? d[rec(t, p) + 5] > 0 : range(16, (i) => !(d[o + i] & OFF)).some(Boolean); };

// the mixer: the part each track plays, as bank and program; tones by the OS's own table of them
const SELECT = D.TONE_SELECT.flatMap(([bank, first, n]) => range(n, (i) => bank * 128 + first + i)); // of preset 0-619, then user 0-309
const toneOf = new Map(SELECT.map((v, i) => [v, i < 620 ? i : USER_FIRST + i - 620]));
export const selectOf = (tone) => { const v = SELECT[tone < 620 ? tone : 620 + tone - USER_FIRST]; return v === undefined ? null : [v >> 7, v & 127]; };
const tonesHere = (ctx) => toneChoices(ctx, true).map(([n, l]) => { const [b, p] = selectOf(n); return [b * 128 + p, l]; });
const MIX = [
  ['Volume', 2, {}], ['Pan', 3, { bias: 64, min: -64, max: 63, format: plus }], ['Reverb send', 4, {}], ['Chorus send', 5, {}], ['DSP line', 6, { options: list('Off', 'On') }], ['Bend range', 7, { max: 24 }], ['Fine tune', 8, { signed: true, min: -99, max: 99, format: plus }], ['Coarse tune', 9, { signed: true, min: -24, max: 24, format: plus }],
];
const mixParams = range(9, (t) => {
  const o = AT.mix + 10 * t, x = { group: 'Mixer', section: 'mix' };
  const get = (d) => 128 * d[o + 1] + d[o];
  return [
    { key: `m${t}tone`, label: 'Tone', offset: o, size: 2, control: 'list', options: tonesHere(null), dynamic: (d, ctx) => { const l = tonesHere(ctx), v = get(d); return { options: l.some((y) => y[0] === v) ? l : [[v, `Bank ${v >> 7} program ${(v & 127) + 1}`], ...l] }; }, get, set: (d, v) => { d[o] = v & 127; d[o + 1] = v >> 7; }, ...x },
    ...MIX.map(([label, at, y]) => ({ key: `m${t}_${at}`, label, offset: o + at, min: 0, max: 127, ...y, ...(y.options ? { min: undefined, max: undefined } : {}), ...x })),
  ];
}).flat();

// the sliders: two sets of eight notes with velocities for each track
const sliderAt = (t, set) => AT.slider + 32 * t + 16 * set;
const MASTER = list('Nothing', 'Step data', 'Step size', 'Note length', 'Groove', 'Octave');
const sliderParams = range(9, (t) => {
  const x = { section: `s${t}` };
  return [
    { ...bits(`s${t}master`, 'Master slider', 'Master slider', AT.master + t, 0, 4, { ...x, options: MASTER }) },
    ...[0, 1].flatMap((set) => {
      const o = sliderAt(t, set), group = `Set ${'AB'[set]}`, k = `s${t}${set}`;
      return [
        { key: `${k}mode`, label: 'Sliders enter', group, offset: o, options: list('Note and velocity', 'Note', 'Velocity'), get: (d) => (d[o + 8] & 128 ? 1 : d[o] & 128 ? 2 : 0), set: (d, v) => { d[o + 8] = (d[o + 8] & 127) | (v === 1 ? 128 : 0); d[o] = (d[o] & 127) | (v === 2 ? 128 : 0); }, ...x },
        ...range(8, (i) => bits(`${k}n${i}`, `Slider ${i + 1} note`, group, o + i, 0, 7, { ...x, options: KEYS, control: 'list' })),
        ...(t === CHORD ? [2, 3].flatMap((n) => range(8, (i) => ({ ...extraOf(AT.slider + 288 + 16 * set + 8 * (n - 2) + i), key: `${k}n${n}${i}`, label: `Slider ${i + 1} note ${n}`, group, options: [...KEYS, [OFF, 'Off']], control: 'list', ...x }))) : []),
        ...range(8, (i) => bits(`${k}v${i}`, `Slider ${i + 1} velocity`, group, o + 8 + i, 0, 7, x)),
      ];
    }),
  ];
}).flat();
export const SEQUENCE = {
  size: SIZE[CAT.sequence],
  params: [...patternParams, ...mixParams, ...sliderParams],
  sections: [...range(8, (p) => ({ key: `p${p}`, label: patternGroup(p) })), { key: 'mix', label: 'Mixer' }, ...TRACKS.slice(0, 9).map((t, i) => ({ key: `s${i}`, label: `${t} sliders` }))],
  groupInfo: {
    ...Object.fromEntries(range(8, (p) => [patternGroup(p), { note: 'Each block is a track. Step: the velocity. Note: the key it plays. The dimmed steps are after the last one.', pattern: grid(p) }])),
    Mixer: { note: 'Loaded into the parts of these tracks with the sequence.' },
    ...Object.fromEntries(['Set A', 'Set B'].map((g) => [g, { steps: false, note: 'What the panel\'s sliders enter into a step.' }])),
  },
  layout: [...range(8, (p) => [{ group: patternGroup(p), wide: true }, { group: tracksGroup(p), wide: true, rows: TRACKS.map((label, t) => ({ label, keys: trackKeys(t, p, tracksGroup(p)) })) }]).flat(), { group: 'Mixer', wide: true, rows: TRACKS.slice(0, 9).map((label, t) => ({ label, keys: [`m${t}tone`, ...MIX.map(([, at]) => `m${t}_${at}`)] })) }, { group: 'Master slider' }, { group: 'Set A' }, { group: 'Set B' }],
};
export function initSequence() {
  const d = new Uint8Array(SEQUENCE.size);
  const note = [36, 60, 60, 36, 38, 42, 46, 49];
  for (let p = 0; p < 8; p++) for (let t = 0; t < 13; t++) {
    const o = cells(t, p);
    if (t < CHORD) { d.fill(OFF | 90, o, o + 16); d.fill(note[t], o + 16, o + 32); } else if (t === CHORD) { d.fill(OFF | 90, o, o + 16); d.fill(60, o + 16, o + 32); d.fill(64, o + 32, o + 48); d.fill(67, o + 48, o + 64); }
    d.set([15, 24, t > CHORD ? 100 : 80, 50, t > CHORD ? 0 : 16 + 11, 0], rec(t, p));
  }
  const tone = [425, 461, 463, 541, 541, 541, 541, 541, 459];
  for (let t = 0; t < 9; t++) { const [b, p] = selectOf(tone[t]); d.set([p, b, 100, 64, 40, 0, 0, 2, 0, 0], AT.mix + 10 * t); }
  for (let t = 0; t < 9; t++) for (const s of [0, 1]) for (let i = 0; i < 8; i++) { d[sliderAt(t, s) + i] = (t < 3 || t === 8 ? 60 : 36) + i; d[sliderAt(t, s) + 8 + i] = 100; }
  for (const s of [0, 1]) for (let i = 0; i < 16; i++) d[AT.slider + 288 + 16 * s + i] = (i < 8 ? 64 : 67) + (i & 7);
  d.fill(1, AT.master, AT.master + 9);
  return SEQUENCE_NAME.set(d, 'Init');
}

// ---------------------------------------------------------------- chains
const LINKS = 99, LOOP = 0xff, STOP = 0xfe;
export const CHAIN_NAME = textField(300, 12);
const chainEnd = (d) => { for (let i = 0; i <= LINKS; i++) if (i === LINKS || d[3 * i] >= STOP) return i; return LINKS; };
const chainMode = (d) => { const n = chainEnd(d); return n < LINKS || d[3 * n] >= STOP ? d[3 * n] : LOOP; };
const chainPlaces = presetsAndUser(D.SEQUENCE_NAMES, 'sequence');
export const CHAIN = {
  size: SIZE[CAT.chain],
  params: [
    { key: 'links', label: 'Links', group: 'Chain', offset: 0, min: 1, max: LINKS, control: 'number', relayout: true, get: (d) => Math.max(1, chainEnd(d)), set: (d, v) => {
      const mode = chainMode(d), n = chainEnd(d);
      for (let i = n; i < v; i++) d.set([0, 1, 0], 3 * i);
      d[3 * v] = mode === STOP ? STOP : LOOP;
    } },
    { key: 'after', label: 'After the last', group: 'Chain', offset: 0, options: [[LOOP, 'From the start'], [STOP, 'Stop']], get: (d) => (chainMode(d) === STOP ? STOP : LOOP), set: (d, v) => { d[3 * chainEnd(d)] = v; } },
    ...range(LINKS, (i) => {
      const x = { group: `Links ${1 + 25 * Math.floor(i / 25)}-${Math.min(LINKS, 25 + 25 * Math.floor(i / 25))}` }, hidden = (d) => i >= Math.max(1, chainEnd(d));
      return [
        { key: `c${i}seq`, label: 'Sequence', offset: 3 * i, options: chainPlaces.options, dynamic: (d, ctx) => ({ ...chainPlaces.dynamic(d, ctx), hidden: hidden(d) }), ...x },
        { key: `c${i}pat`, label: 'Pattern', offset: 3 * i + 1, shift: 4, bits: 4, options: range(8, (n) => [n, String(n + 1)]), dynamic: (d) => ({ hidden: hidden(d) }), ...x },
        { key: `c${i}bars`, label: 'Measures', offset: 3 * i + 1, shift: 0, bits: 4, min: 1, max: 8, dynamic: (d) => ({ hidden: hidden(d) }), ...x },
        { key: `c${i}key`, label: 'Key', offset: 3 * i + 2, options: NOTE.map((n, k) => [k, n]), dynamic: (d) => ({ hidden: hidden(d) }), ...x },
      ];
    }).flat(),
  ],
  layout: [{ group: 'Chain' }, ...range(4, (g) => ({ group: `Links ${1 + 25 * g}-${Math.min(LINKS, 25 + 25 * g)}`, wide: true, rows: range(g < 3 ? 25 : 24, (i) => ({ label: String(25 * g + i + 1), keys: ['seq', 'pat', 'bars', 'key'].map((k) => `c${25 * g + i}${k}`) })) }))],
};
export function initChain() { const d = new Uint8Array(CHAIN.size); d.set([0, 1, 0, LOOP], 0); d[299] = 1; return CHAIN_NAME.set(d, 'Init'); }

// ---------------------------------------------------------------- arpeggios
export const ARPEGGIO_NAME = textField(0, 12);
const ARP_TYPES = [...range(8, (i) => [i, `Lower ${i + 1}`]), ...range(8, (i) => [i + 8, `Upper ${i + 1}`]), ...range(4, (i) => [i + 16, `Chord of ${i + 2}`])];
const ARP_SHORT = ARP_TYPES.map(([, l]) => l.replace('Lower ', 'L').replace('Upper ', 'U').replace('Chord of ', 'P'));
const ARP = 14; // name 0-11, then 01 FF
const arpOff = -65;
export const ARPEGGIO = {
  size: SIZE[CAT.arpeggio],
  params: [
    { key: 'steps', label: 'Last step', group: 'Arpeggio', offset: ARP + 48, min: 1, max: 16 }, { key: 'size', label: 'Step size', group: 'Arpeggio', offset: ARP + 49, options: STEP_SIZES },
    bits('gate', 'Note length', 'Arpeggio', ARP + 50, 0, 7, { min: 1, max: 100, unit: '%' }), bits('short', 'Groove shortens', 'Arpeggio', ARP + 50, 7, 1, { options: list('Off', 'On') }), { key: 'groove', label: 'Groove', group: 'Arpeggio', offset: ARP + 51, min: 10, max: 90, unit: '%' },
    bits('vel', 'Velocity', 'Arpeggio', ARP + 52, 0, 7, { control: 'knob', format: (v) => (v ? String(v) : 'Key on') }), bits('pedal', 'Hold pedal', 'Arpeggio', ARP + 52, 7, 1, { options: list('Off', 'On') }),
    ...range(16, (i) => ({ key: `v${i}`, label: `Step ${i + 1} Velocity`, group: 'Steps', offset: ARP + i, min: arpOff, max: 63, format: (v) => (v === arpOff ? 'Off' : plus(v)), parse: (t) => (/^off$/i.test(t.trim()) ? arpOff : Number.isFinite(Number(t)) ? Number(t) : null), get: (d) => { const v = d[ARP + i]; return v & 128 ? arpOff : v > 63 ? v - 128 : v; }, set: (d, v) => { d[ARP + i] = v === arpOff ? d[ARP + i] | 128 : v & 127; } })),
    ...range(16, (i) => ({ key: `t${i}`, label: `Step ${i + 1} Type`, group: 'Steps', offset: ARP + 16 + i, options: ARP_TYPES })),
    ...range(16, (i) => ({ key: `n${i}`, label: `Step ${i + 1} Note`, group: 'Steps', offset: ARP + 32 + i, signed: true, min: -128, max: 127, format: plus })),
  ],
  groupInfo: { Steps: { note: 'Type: which held key a step plays, counted from the lowest or the highest, or several at once. Note: semitones added. Velocity: added to the key\'s; Off is a rest.', steps: { end: 'steps', lanes: { Velocity: 'Velocity', Type: 'Type', Note: 'Note' }, zero: { Velocity: 0, Note: 0 }, short: { Type: ARP_SHORT } } } },
  layout: [{ group: 'Steps', wide: true }, { group: 'Arpeggio' }],
};
export function initArpeggio() { const d = new Uint8Array(ARPEGGIO.size).fill(255); d.fill(0, 12, ARP + 55); d[12] = 1; d[13] = 255; d.set([16, 24, 50, 50, 0, 0, 0], ARP + 48); for (let i = 0; i < 16; i++) d[ARP + 16 + i] = i & 3; return ARPEGGIO_NAME.set(d, 'Init'); }

// ---------------------------------------------------------------- phrases
export const PHRASE_NAME = textField(18, 12);
export const isPhrase = (d) => d.length >= 40 && String.fromCharCode(...d.subarray(0, 4)) === 'PCAS';
export const PHRASE = {
  params: [
    { key: 'key', label: 'Original key', group: 'Phrase', offset: 11, options: KEYS, control: 'list' }, { key: 'shift', label: 'Key shift', group: 'Phrase', offset: 12, signed: true, min: -128, max: 127, format: plus },
    { key: 'loop', label: 'Loop', group: 'Phrase', offset: 13, options: list('Off', 'On') }, { key: 'hold', label: 'Hold', group: 'Phrase', offset: 14, options: list('Off', 'On') },
  ],
};
/** An empty phrase, as the unit holds one. */
export function initPhrase() { const d = new Uint8Array(40); d.set([80, 67, 65, 83, 40, 0, 0, 0, 1, 0, 0, 60, 0, 0, 1], 0); d.set([128, 255, 1, 0, 0, 0, 252], 30); return PHRASE_NAME.set(d, 'Init'); }
