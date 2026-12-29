// Korg volca keys, volca bass, volca beats and volca kick: every controller they take. They have a MIDI IN only, so nothing is read back.
// Built from lists of their controllers, not from their programs: fromDocs. See docs/devices/korg-volca-cc.md.

import { openTable, fx } from './cc-unknown.js';
import { steps } from './cc-live.js';
import { analogTranslator } from './cc-analog-translate.js';
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';

const k = (key, group, label, cc, def, more) => fx(key, 'all', group, label, cc, { def, ...more });
const expression = k('expression', 'Output', 'Expression', 11, 127, { generator: false, help: 'The volume over MIDI' });
export const KEYS = [
  k('voice', 'Voice', 'Voice', 40, 0, steps([0, 'Poly'], [13, 'Unison'], [38, 'Octave'], [63, 'Fifth'], [88, 'Unison ring'], [113, 'Poly ring'])), k('octave', 'Voice', 'Octave', 41, 44, steps([0, "32'"], [22, "16'"], [44, "8'"], [66, "4'"], [88, "2'"], [110, "1'"])),
  k('detune', 'VCO', 'Detune', 42, 0), k('porta', 'VCO', 'Portamento', 5, 0), k('vco.eg', 'VCO', 'EG intensity', 43, 0),
  k('cutoff', 'VCF', 'Cutoff', 44, 100), k('vcf.eg', 'VCF', 'EG intensity', 45, 30),
  k('attack', 'EG', 'Attack', 49, 0), k('decay', 'EG', 'Decay / release', 50, 60), k('sustain', 'EG', 'Sustain', 51, 90),
  k('lfo.rate', 'LFO', 'Rate', 46, 50), k('lfo.pitch', 'LFO', 'Pitch intensity', 47, 0), k('lfo.cutoff', 'LFO', 'Cutoff intensity', 48, 0),
  k('delay.time', 'Delay', 'Time', 52, 60), k('delay.feedback', 'Delay', 'Feedback', 53, 0), expression,
];
const PITCH = { def: null, generator: false, help: 'The list gives no scale: tune it by ear' };
export const BASS = [
  k('octave', 'VCO', 'Octave', 40, null, { generator: false, help: 'A knob with steps. The list does not say where each one starts' }), ...[1, 2, 3].map((n) => fx(`pitch${n}`, 'all', 'VCO', `Pitch ${n}`, 42 + n, PITCH)), k('slide', 'VCO', 'Slide time', 5, 30),
  k('attack', 'EG', 'Attack', 46, 0), k('decay', 'EG', 'Decay / release', 47, 60), k('cutoff.eg', 'EG', 'Cutoff EG intensity', 48, 50),
  k('lfo.rate', 'LFO', 'Rate', 41, 40), k('lfo.int', 'LFO', 'Intensity', 42, 0), k('gate', 'Output', 'Gate time', 49, 64, { help: 'Of the steps of the sequencer' }), expression,
];
/** key, name, note that stands for this drum in the shared model (General MIDI). */
const DRUMS = [['kick', 'Kick', 36], ['snare', 'Snare', 38], ['lotom', 'Lo tom', 43], ['hitom', 'Hi tom', 50], ['closed', 'Closed hat', 42], ['open', 'Open hat', 46], ['clap', 'Clap', 39], ['claves', 'Claves', 75], ['agogo', 'Agogo', 67], ['crash', 'Crash', 49]];
export const BEATS = [
  ...DRUMS.map(([key, name], i) => k(`${key}.level`, 'Levels', name, 40 + i, 100, { control: 'fader' })),
  ...DRUMS.slice(6).map(([key, name], i) => k(`${key}.speed`, 'PCM speed', name, 50 + i, 64)),
  k('tom.decay', 'Decay', 'Toms', 56, 64), k('closed.decay', 'Decay', 'Closed hat', 57, 40), k('open.decay', 'Decay', 'Open hat', 58, 80), k('grain', 'Decay', 'Hat grain', 59, 64),
  k('stutter.time', 'Stutter', 'Time', 54, 64, { generator: false }), k('stutter.depth', 'Stutter', 'Depth', 55, 0, { generator: false }),
];
export const KICK = [
  k('pulse.colour', 'Pulse', 'Colour', 40, 64), k('pulse.level', 'Pulse', 'Level', 41, 64), k('pitch', 'Resonator', 'Pitch', 46, 40), k('bend', 'Resonator', 'Bend', 47, 40), k('time', 'Resonator', 'Time', 48, 50),
  k('attack', 'Amp EG', 'Attack', 42, 0), k('decay', 'Amp EG', 'Decay', 43, 70), k('drive', 'Output', 'Drive', 44, 0), k('tone', 'Output', 'Tone', 45, 127), k('accent', 'Output', 'Accent', 49, 64),
];

/** A kit <-> the shared model: the levels, by drum; everything exactly between two volca beats. */
function kitTranslator(id, table) {
  const v = (d, key) => table.value(d, key);
  return {
    category: () => 'drums', patchKinds: ['rhythm'],
    toCommon: (d) => ({ model: COMMON_MODEL, kind: 'rhythm', name: '', notes: DRUMS.map(([key, name, note]) => { const l = v(d, `${key}.level`); return { note, label: name, name, ...(l === null ? {} : { level: l / 127 }) }; }), extra: { family: id, model: id, program: toBase64(d), match: hashBytes(d) } }),
    fromCommon(c, base) {
      const r = emptyReport(), x = c?.extra; if (x?.model === id && x.program) { const d = Uint8Array.from(base); d.set(fromBase64(x.program).subarray(0, d.length)); r.mapped.push('every setting (the same instrument)'); return { data: d, report: r }; }
      const d = table.plain(), notes = c?.notes ?? [];
      if (c?.name) r.dropped.push('Name (the unit has no names)');
      for (const n of notes) { const drum = DRUMS.find((y) => y[2] === n.note); if (!drum) r.dropped.push(`${n.label ?? `Note ${n.note}`} (no such drum)`); else if (Number.isFinite(n.level)) { table.set(d, `${drum[0]}.level`, Math.max(0, Math.min(1, n.level)) * 127); r.mapped.push(`Level of ${drum[1]}`); } }
      if (notes.length) r.approximated.push('The drums: the volca beats plays its own sounds');
      return { data: d, report: tidy(r) };
    },
  };
}

/** Shown on the Connect page of the units whose list comes from the midi.guide project (CC BY-SA). */
export const MIDI_GUIDE = { text: 'The controller list comes from the midi.guide project. Thanks to its authors.', link: 'The list', href: 'https://github.com/pencilresearch/midi' };

/** map: of analogTranslator; without it the page is a kit. wave: the wave of its oscillator in the shared model. */
export function smallVolca({ id, name, rows, source, setup = [], midiNotes = [], map, wave, credits }) {
  const table = openTable(rows, { programs: false });
  let tr = map ? analogTranslator({ id, label: name, table, map }) : kitTranslator(id, table);
  if (wave) { const { toCommon } = tr; tr = { ...tr, toCommon: (d) => { const c = toCommon(d); for (const o of c.osc) o.wave = wave; return c; } }; }
  return {
    coverage: `Every controller of the ${name}, live. ${source} The unit has a MIDI IN only and cannot be read: a setting is unknown ("?") until it is set here. Its sequences have no messages. Not checked with the unit's own program or on hardware.`,
    fromDocs: true, deviceId: false, identity: false, minGap: 20, ...(credits ? { credits } : {}),
    unitSetup: [{ name: 'MIDI channel', value: 'the channel on this page', need: 'everything.', required: true }, ...setup],
    linkNeeds: { reply: `a MIDI OUT, which the ${name} does not have` },
    link: ({ output = '' } = {}) => ({ key: 'din', label: `MIDI IN ("${output}")`, short: 'MIDI IN', can: ['cc', 'notes'], note: `The ${name} has a MIDI IN only: the editor sends, nothing comes back.` }),
    recognise: () => false, isOwn: () => false, requests: [], simulate: () => table.simulate(),
    objects: [table.page({ key: map ? 'sound' : 'kit', page: map ? 'Sound' : 'Kit', icon: map ? '◆' : '▦', label: map ? 'Sound' : 'Kit', unit: name, follows: false, note: `Turning a knob on the unit is not seen here. What is not on this page has no controller.`, ...tr })],
    midiNotes, _test: { table },
  };
}
