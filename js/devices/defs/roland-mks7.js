// Roland MKS-7 Super Quartet: the tones its melody, chord and bass sections play. From the unit's own operating system (main
// and module boards), run in an emulator; docs/devices/roland-mks7.md. Melody and chord play the sound of the Juno-106
// (roland-juno106-tone.js), the bass a smaller one of its own.
//
// - Each section takes single settings and whole sounds on its own MIDI channel. The unit sends nothing at all over MIDI.
// - Its tones are in ROM (100 for melody and chord, 20 for the bass); there is no memory for changed ones.
import { compatibleIds } from '../../core/mainlib/compatible.js';
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { formDialog } from '../../core/ui/dom.js';
import { firmwarePresets, withFirmware } from './firmware-presets.js';
import { paramIO, tidy as tidyReport, adsr, hashBytes, clamp } from './translate-helpers.js';
import * as T from './roland-juno106-tone.js';

const { upTo, parse, wholeMsg, oneMsg, tidyMks7, SIZE, SW1, SW2, G, numbered } = T, NAME = 'MKS-7';
const TONES = 100, BASSES = 20, REC = 17, BREC = 9;

// ------------------------------------------------------------------ the sections' channels
/** As the unit has them each time it is switched on (0 = channel 1). They are set on its panel and cannot be read. */
const START = { melody: 0, bass: 1, chord: 2 };
const unit = { ...START, section: 'melody' };
const TITLE = { melody: 'Melody', chord: 'Chord', bass: 'Bass' };
const channels = {
  label: 'MIDI channels…', title: 'The channels the sections listen to, when they were changed on the unit',
  run: async (api) => {
    const options = upTo(16).map((v) => ({ value: String(v), label: String(v + 1) }));
    const got = await formDialog('MIDI channels of the sections', ['melody', 'bass', 'chord'].map((key) => ({ key, label: TITLE[key], type: 'select', value: String(unit[key]), options })), 'OK', `As set on the ${NAME}. After switching on they are 1, 2 and 3.`);
    if (!got) return;
    const next = Object.values(got).map(Number);
    if (new Set(next).size < 3) throw new Error('Each section needs a channel of its own.');
    for (const k of ['melody', 'bass', 'chord']) unit[k] = Number(got[k]);
    api.toast?.(`Melody ${unit.melody + 1}, bass ${unit.bass + 1}, chord ${unit.chord + 1}.`, 'info');
  },
};

// ------------------------------------------------------------------ the bass
const BG = { osc: 'Oscillator', vcf: 'VCF', vca: 'VCA', env: 'ENV' };
const half = (offset, key, label, group, n, help) => numbered({ key, label, group, offset, size: 1, shift: 1, bits: 6, min: 0, max: 63, control: 'fader', help }, n);
export const BASS_PARAMS = [
  numbered({ key: 'wave', label: 'WAVEFORM', group: BG.osc, offset: SW1, size: 1, shift: 4, bits: 1, options: [[1, 'Sawtooth'], [0, 'Pulse']], help: 'The wave of the oscillator.' }, 20),
  numbered({ key: 'pw', label: 'PULSE WIDTH', group: BG.osc, offset: 3, size: 1, options: [[0, 'Wide'], [64, 'Medium'], [96, 'Narrow']], get: (d) => (d[3] >= 96 ? 96 : d[3] >= 64 ? 64 : 0), set: (d, v) => { d[3] = v; }, help: 'Heard with the pulse.' }, 4),
  half(5, 'cutoff', 'FREQ', BG.vcf, 5, 'Cutoff frequency.'), half(6, 'reso', 'RES', BG.vcf, 6, 'Resonance.'), half(7, 'vcfEnv', 'ENV', BG.vcf, 7, 'How far the envelope moves the cutoff.'), half(9, 'vcfKey', 'KYBD', BG.vcf, 9, 'How far the cutoff follows the keyboard.'),
  half(10, 'level', 'LEVEL', BG.vca, 10, 'Loudness of the sound.'),
  half(11, 'attack', 'A', BG.env, 11, 'Attack time.'), half(12, 'decay', 'D', BG.env, 12, 'Decay time.'), numbered({ key: 'sustain', label: 'S', group: BG.env, offset: 13, size: 1, shift: 5, bits: 2, min: 0, max: 3, control: 'fader', help: 'Sustain level, four steps.' }, 13), half(14, 'release', 'R', BG.env, 14, 'Release time.'),
];
export const tidyBass = (d) => {
  const o = new Uint8Array(SIZE); // the other values do nothing in the bass section
  for (const n of [5, 6, 7, 9, 10, 11, 12, 14]) o[n] = (d[n] ?? 0) & 126;
  o[3] = BASS_PARAMS[1].get(d); o[13] = d[13] & 0x60; o[SW1] = d[SW1] & 0x10;
  return o;
};
export function makeBass(v = {}) { const d = new Uint8Array(SIZE), { set } = paramIO(BASS_PARAMS); for (const [k, x] of Object.entries({ wave: 1, cutoff: 30, vcfEnv: 24, vcfKey: 32, level: 50, decay: 30, sustain: 2, release: 6, ...v })) set(d, k, x); return d; }
const FAMILY = 'roland-mks7-bass';
const bassTranslator = {
  toCommon(d) {
    const { get } = paramIO(BASS_PARAMS), u = (k, m = 63) => get(d, k) / m, e = adsr(u('attack'), u('decay'), u('sustain', 3), u('release'));
    return {
      model: COMMON_MODEL, kind: 'patch', name: '', voice: { mode: 'mono' },
      osc: [get(d, 'wave') ? { wave: 'saw', coarse: 0, level: 1 } : { wave: 'square', coarse: 0, level: 1, pulseWidth: { 0: 0.25, 64: 0.125, 96: 0.0625 }[get(d, 'pw')] }],
      filter: { type: 'lpf', slope: 24, cutoff: u('cutoff'), resonance: u('reso'), keyTrack: u('vcfKey'), envDepth: u('vcfEnv'), env: e }, amp: { level: u('level'), env: e },
      extra: { family: FAMILY, model: 'roland-mks7', tone: toBase64(d), match: hashBytes(d) },
    };
  },
  fromCommon(c, base) {
    const r = emptyReport(), mine = c.extra?.family === FAMILY && c.extra.tone ? fromBase64(c.extra.tone) : null;
    if (mine?.length === SIZE) { r.mapped.push('the whole sound'); return { data: tidyBass(mine), report: r }; }
    const d = base?.length === SIZE ? tidyBass(base) : makeBass(), { set } = paramIO(BASS_PARAMS, r), num = Number.isFinite, u = (k, v, what, m = 63) => { if (num(v)) set(d, k, clamp(Math.round(m * v), 0, m), what || undefined); };
    const list = (c.osc || []).filter((o) => o?.wave && o.level !== 0), o = list.find((x) => x.wave !== 'noise');
    if (o) {
      const pulse = /square|pulse|triangle|sine/.test(o.wave), w = num(o.pulseWidth) ? Math.min(o.pulseWidth, 1 - o.pulseWidth) : 0.5;
      set(d, 'wave', pulse ? 0 : 1, pulse ? 'pulse' : 'sawtooth'); if (pulse) set(d, 'pw', w > 0.18 ? 0 : w > 0.09 ? 64 : 96);
      if (!/^(saw|square|pulse)$/.test(o.wave)) r.approximated.push(`waveform ${o.wave} as a ${pulse ? 'pulse' : 'sawtooth'}`);
      if (T.HELP.at(c, o)) r.dropped.push('the octave (transpose the bass part)');
    }
    if (list.length > 1) r.dropped.push(list.length === 2 ? 'a second oscillator' : `${list.length - 1} more oscillators`);
    const f = c.filter, a = c.amp?.env, e = a ?? f?.env;
    if (f) {
      u('cutoff', f.cutoff, 'filter cutoff'); u('reso', f.resonance, 'resonance'); u('vcfKey', f.keyTrack, 'filter key follow'); if (num(f.envDepth)) u('vcfEnv', Math.max(0, f.envDepth), 'filter envelope depth');
      if (f.envDepth < 0) r.dropped.push('the inverted filter envelope'); if (f.lfo1) r.dropped.push('the LFO'); if (f.type && f.type !== 'lpf') r.approximated.push(`filter type ${f.type} as low-pass`);
    }
    if (e) { u('attack', e.attack, 'envelope'); u('decay', e.decay); u('sustain', e.sustain ?? 0, undefined, 3); u('release', e.release ?? 0); if (a && f?.env && ['attack', 'decay', 'sustain', 'release'].some((k) => Math.abs((a[k] || 0) - (f.env[k] || 0)) > 0.05)) r.approximated.push('two envelopes as one: the amplifier\'s'); }
    u('level', c.amp?.level, 'level'); if (c.pitch?.lfo1) r.dropped.push('the LFO'); T.HELP.fromEffects(c, r, null);
    return { data: tidyBass(d), report: tidyReport(r) };
  },
};

// ------------------------------------------------------------------ the tones in the unit's own program
/** 17 bytes: the switches turned round (bit 6 of the first the high-pass filter), 14 sliders, noise and sub in the second and the last. */
export function toneOfRecord(b) {
  const o = new Uint8Array(SIZE);
  o.set(b.subarray(2, 6), 0); o.set(b.subarray(6, 16), 5); o[4] = (b[16] & 3) << 5; o[15] = (b[1] >> 3 & 3) << 5;
  o[SW1] = (b[0] ^ 0x1f) & 0x3f; o[SW2] = (b[1] ^ 7) & 0x27 | (b[0] >> 2 & 0x10);
  return tidyMks7(o);
}
/** 9 bytes of the bass: six bits each, the pulse width, the wave and the sustain in the spare ones. */
export function bassOfRecord(b) {
  const o = new Uint8Array(SIZE), six = (v) => (v & 63) << 1;
  o[3] = [0, 64, 96, 96][b[0] >> 6]; o[SW1] = b[1] & 0x80 ? 0x10 : 0; o[13] = b[7] << 1 & 0x60;
  [[5, 0], [6, 1], [7, 2], [9, 3], [10, 4], [11, 5], [12, 6], [14, 8]].forEach(([n, i]) => { o[n] = six(b[i]); });
  return tidyBass(o);
}
/** The two tables in the main board's EPROM (8 KB), known by their form. */
export function findTones(image) {
  if (image.length !== 0x2000) return null;
  const n = REC * TONES, ok = (at, i) => { const b = image.subarray(at + REC * i, at + REC * (i + 1)); return b[0] < 128 && [3, 5, 6].includes(b[0] & 7) && b[1] < 64 && b[16] < 4 && b.subarray(2, 16).every((v) => v < 128); };
  const low = (at, i) => { const b = image.subarray(at + BREC * i, at + BREC * (i + 1)); return b.subarray(2, 7).every((v) => v < 64) && !(b[7] & ~0x30) && b[8] < 64; };
  for (let at = 0; at + n <= image.length; at++) {
    if (!upTo(TONES).every((i) => ok(at, i))) continue;
    for (let b = at + n; b + BREC * BASSES <= image.length; b++) {
      if (!upTo(BASSES).every((i) => low(b, i)) || image.subarray(b, b + BREC * BASSES).filter((v) => v).length < 100) continue;
      const out = new Uint8Array(n + BREC * BASSES); out.set(image.subarray(at, at + n)); out.set(image.subarray(b, b + BREC * BASSES), n); return out;
    }
  }
  return null;
}
const fw = firmwarePresets({ id: 'roland-mks7', unit: NAME, what: 'tones', why: `The ${NAME} sends nothing over MIDI.`, file: `the ${NAME}'s main program EPROM (8 KB)`, size: REC * TONES + BREC * BASSES, find: findTones });
const record = (bass, i) => { const t = fw.tables(); if (!t) return null; const n = REC * TONES; return bass ? bassOfRecord(t.subarray(n + BREC * i, n + BREC * (i + 1))) : toneOfRecord(t.subarray(REC * i, REC * (i + 1))); };

// ------------------------------------------------------------------ pages
const shared = ({ tidy, bass, count }) => {
  const ch = () => (bass ? unit.bass : unit[unit.section]);
  return {
    size: SIZE, name: () => '', cols: 3, autoLoad: false, fetchOnOpen: false, generator: true, actions: [channels],
    note: `Every change is heard at once. The ${NAME} keeps none: choosing a tone brings its own settings back.`,
    sendParam: (p, _v, d) => oneMsg(ch(), p.offset, d[p.offset]),
    sendAll: { label: 'Send', title: 'Play it with this section', build: (d) => wholeMsg(ch(), d) },
    toSyx: (d) => wholeMsg(ch(), d),
    receive: (raw, d) => (raw[3] === ch() ? T.receive(tidy)(raw, d) : null),
    fromSyx: (msgs) => { for (const m of msgs) { const x = parse(m); if (x?.op === 'whole') return tidy(x.data); } return null; },
    slots: {
      label: 'Tones in the unit', count, banks: [[0, bass ? 'Bass tones' : 'Tones']], slotLabel: (_b, i) => String(i), name: () => '', namesOnOpen: false, recallNeeds: 'channel', writable: () => false, names: () => null,
      fetch: async (_api, _b, i) => { const d = record(bass, i); if (!d) throw new Error(`The ${NAME} cannot send its tones. Use Load from firmware for their settings.`); return d; },
      recall: (_b, i) => [0xc0 | ch(), i],
      note: () => 'Numbers as on the display (0 shows as oo). Play chooses a tone on the unit; Edit needs its settings from Load from firmware.',
    },
  };
};
const tone = {
  key: 'tone', page: 'Melody and Chord', icon: '◆', label: 'Tone', init: () => T.makeMks7(), params: T.PARAMS_MKS7, layout: T.LAYOUT_MKS7, groupInfo: T.GROUP_INFO,
  ...shared({ tidy: tidyMks7, bass: false, count: TONES }),
  target: { label: 'Section', title: 'Which section plays the sound of this page', options: () => [['melody', 'Melody'], ['chord', 'Chord']], value: () => unit.section, set: (v) => { unit.section = v === 'chord' ? 'chord' : 'melody'; } },
  ...T.translator('roland-mks7'),
};
const { rows } = T;
const bass = {
  key: 'bass', page: 'Bass', icon: '▂', label: 'Bass tone', init: () => makeBass(), params: BASS_PARAMS, layout: [rows(BG.osc, ['wave', 'pw']), rows(BG.vcf, ['cutoff', 'reso', 'vcfEnv', 'vcfKey']), rows(BG.vca, ['level']), rows(BG.env, ['attack', 'decay', 'sustain', 'release'])],
  groupInfo: { [BG.env]: { envelope: { keys: { attack: 'attack', decay: 'decay', sustain: 'sustain', release: 'release' } } } },
  ...shared({ tidy: tidyBass, bass: true, count: BASSES }), ...bassTranslator,
};

// ------------------------------------------------------------------ the unit's side of the messages, for demo mode
function simulate() {
  const st = { ch: { ...START }, sound: { melody: T.makeMks7(), chord: T.makeMks7({ chorus: 0, attack: 30 }), bass: makeBass() }, tone: { melody: 0, chord: 0, bass: 0 } };
  return {
    state: st,
    handle(b) {
      const who = Object.keys(st.ch).find((k) => st.ch[k] === ((b[0] & 0xf0) === 0xc0 ? b[0] & 15 : b[3]));
      if (!who) return null;
      const low = who === 'bass';
      if ((b[0] & 0xf0) === 0xc0) { const n = b[1] % (low ? BASSES : TONES); st.tone[who] = n; st.sound[who] = record(low, n) ?? (low ? makeBass({ cutoff: 20 + n }) : T.makeMks7({ cutoff: 30 + n % 90 })); } else if (parse(b)) st.sound[who] = T.receive(low ? tidyBass : tidyMks7)(b, st.sound[who]);
      return null;
    },
  };
}

// ------------------------------------------------------------------ monitor text, library
const sectionOf = (ch) => ['melody', 'chord', 'bass'].find((k) => unit[k] === ch);
function describe(raw) {
  const x = parse(raw);
  if (!x) return null;
  const who = sectionOf(raw[3]), params = who === 'bass' ? BASS_PARAMS : T.PARAMS_MKS7;
  const words = x.op === 'whole' ? 'whole sound' : x.changes.map(([n, v]) => { const p = params.find((q) => q.offset === n); return n < 16 ? `${p ? `${p.group} ${p.label}` : `setting ${n}`} ${v}` : `switches ${n - 15}: ${v}`; }).join(', ');
  return `${NAME} ${who ? TITLE[who] : 'sound'}: ${words} (channel ${raw[3] + 1})`;
}
const libraryItems = (msgs) => msgs.flatMap((raw, k) => { const x = parse(raw); if (x?.op !== 'whole') return []; const low = raw[3] === unit.bass; return [{ key: String(k), label: TITLE[sectionOf(raw[3])] ?? 'Tone', name: '', object: low ? 'bass' : 'tone', data: (low ? tidyBass : tidyMks7)(x.data), msgs: [raw] }]; });

const def = {
  simulate,
  coverage: `Edits every setting of the melody, chord and bass tones the ${NAME} takes over MIDI, live, and sends whole sounds. The ${NAME} sends nothing and keeps no changed tone: keep yours in the library. The rhythm section has no settings over MIDI. From its own operating system; checked against that running in an emulator, not on a real ${NAME}.`,
  sysex: { manufacturer: [0x41] },
  deviceId: false, identity: false, // the messages carry the section's MIDI channel; the unit never answers
  deviceIds: compatibleIds('roland-mks7'),
  gapAfter: (b) => (b[0] === 0xf0 ? (b.length > 12 ? 60 : 12) : (b[0] & 0xf0) === 0xc0 ? 30 : 0),
  unitSetup: [
    { name: 'MIDI channels', value: 'Melody 1, Bass 2, Chord 3', where: 'As they are after switching on. Changed on the unit? Use MIDI channels… on a tone page', required: true, need: 'everything this editor does.' },
    { name: 'Exclusive reception', value: 'ON for each section', where: 'As it is after switching on', required: true, need: 'editing from here.' },
  ],
  recognise: (raw) => !!parse(raw), isOwn: T.isOwn, isRequest: () => false,
  completeDumpTitle: `The ${NAME} sends nothing over MIDI`,
  completeDump: () => Promise.reject(new Error(`The ${NAME} sends nothing over MIDI. Use Load from firmware on a tone page for its own tones.`)),
  sendItems: true, describe, libraryItems,
  objects: [tone, bass],
  midiNotes: [
    'Program change 1-100 chooses tones 0-99 of melody and chord, 1-20 tones 0-19 of the bass, on the channel of the section.',
    'Rhythm: notes 35-51 on channel 10.',
    'Controllers 1 modulation, 64 hold (melody and chord); pitch bend. Controller 121 on the chord channel: 127 gives the chord section all six voices, 0 four again.',
  ],
  _test: { unit, fw, record, START },
};
withFirmware(def, fw, ['tone', 'bass']);
export default def;
