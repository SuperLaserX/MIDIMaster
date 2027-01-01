// Sonicware Liven XFM: its controllers, both ways (it sends them with TX.CC on). The steps of the lists are those of its own system
// 3.0.46, run in an emulator: docs/devices/sonicware-liven-xfm.md.
import { openTable, fx, sw } from './cc-unknown.js';
import { steps } from './cc-live.js';
import { ENGINES, VOICES, FILTERS, LFOS, EFFECTS, SWEEPS, CURVES, UNITS, MODES, engineKnob, knobText, knobParse, ARPS, arpOf } from './sonicware-liven-xfm-params.js';

const upTo = (n) => Array.from({ length: n }, (_, i) => i), RAW = { generator: false }, plus = (v) => (v > 0 ? `+${v}` : String(v));
/** A list whose names start at these values. */
const at = (starts, l) => ({ ...steps(...starts.map((v, i) => [v, l[i]])), control: 'list' });
const every = (n, l) => at(l.map((_, i) => i * n), l);
const CENTRE = { def: 64, format: (v) => plus(v < 64 ? v - 63 : v - 64), parse: (t) => { const m = /^\s*([+-]?\d+)\s*$/.exec(t); return m ? Number(m[1]) + (Number(m[1]) < 0 ? 63 : 64) : null; } };
const PAN = { def: 64, format: (v) => (v < 63 ? `L${63 - v}` : v > 64 ? `R${v - 64}` : 'Centre'), parse: (t) => { const m = /^\s*(?:([lr])\s*(\d+)|c\w*|0)\s*$/i.exec(t); return m ? (m[1] ? (m[1].toLowerCase() === 'l' ? 63 - Number(m[2]) : 64 + Number(m[2])) : 64) : null; } };

/** The pattern channel as the unit starts: 5. Tracks 1 to 4 are on 1 to 4. */
export const PATTERN_CHANNEL = 4;
const pc = { ch: () => PATTERN_CHANNEL };
export const PATTERN_ROWS = [
  fx('level', 'pattern', 'Pattern', 'Level', 23, { ...pc, def: 63, ...RAW }), fx('mode', 'pattern', 'Pattern', 'Sequencer mode', 24, { ...pc, ...at([0, 42, 84], MODES), def: 0, ...RAW }), fx('velocity', 'pattern', 'Pattern', 'Key velocity', 5, { ...pc, def: null, ...RAW }),
  fx('fx', 'pattern', 'Effect', 'Type', 20, { ...pc, ...every(9, EFFECTS), def: 0, ...RAW }), fx('speed', 'pattern', 'Effect', 'Speed', 21, { ...pc, def: null }), fx('amount', 'pattern', 'Effect', 'Amount', 22, { ...pc, def: null }),
  fx('linein', 'pattern', 'Effect', 'Line in to effect', 25, { ...pc, def: 0, format: (v) => (v ? String(v) : 'Off'), ...RAW }),
];
const TRACK_ROWS = upTo(4).flatMap((t) => {
  const s = `t${t + 1}`, me = { ch: () => t }, k = (x) => `${s}.${x}`, r = (key, group, label, cc, more) => fx(k(key), s, group, label, cc, { ...me, def: null, ...more });
  return [
    r('level', 'Track', 'Level', 60, { def: 63, control: 'fader', ...RAW }), r('pan', 'Track', 'Pan', 61, { ...PAN, ...RAW }), r('send', 'Track', 'Effect send', 50, { format: (v) => (v ? String(v) : 'Off') }), sw(k('mute'), s, 'Track', 'Mute', 62, { ...me, def: 0, ...RAW }),
    r('octave', 'Track', 'Octave', 28, { ...at([0, 19, 37, 55, 73, 91, 109], ['-3', '-2', '-1', '0', '+1', '+2', '+3']), def: 55, ...RAW }), r('transpose', 'Track', 'Transpose', 57, { ...at(upTo(25).map((i) => 5 * i), upTo(25).map((i) => plus(i - 12))), def: 60, ...RAW }),
    r('voice', 'Track', 'Voice mode', 55, { ...every(31, VOICES), relayout: true, ...RAW }), r('adjust', 'Track', 'Legato speed', 56, { help: 'With the voice mode Mono or Legato. With Arpeggiator: its type' }), r('gate', 'Track', 'Release and gate', 47, { help: 'Up to 41: a shorter gate. 42 to 84: a shorter release. From 85: a longer release' }),
    r('engine', 'Engine', 'Engine', 27, { ...every(31, ENGINES), relayout: true, ...RAW }), ...upTo(8).map((n) => r(`p${n + 1}`, 'Engine', `Parameter ${n + 1}`, 29 + n, RAW)),
    r('filter', 'Filter', 'Type', 37, { ...every(12, FILTERS), ...RAW }), r('cutoff', 'Filter', 'Cutoff', 38), r('reso', 'Filter', 'Resonance', 39), r('fdepth', 'Filter', 'Envelope depth', 40, CENTRE), r('ftime', 'Filter', 'Envelope time', 41),
    r('lfo', 'LFO', 'Shape', 42, every(15, LFOS)), r('delay', 'LFO', 'Delay', 43), r('rate', 'LFO', 'Rate', 44), r('lpitch', 'LFO', 'Pitch', 45), r('lfilter', 'LFO', 'Filter', 46),
    r('sweep', 'Sweep', 'Sweep', 51, { ...at([0, 43, 86], SWEEPS), def: 0, ...RAW }), r('speed', 'Sweep', 'Speed', 52, { help: 'The unit has 32 steps for it' }), r('range', 'Sweep', 'Range', 53, { ...at([31, 62, 93, 124], ['1 semitone', '2 semitones', '3 semitones', '4 semitones']), help: 'MIDI reaches 4 semitones: set more on the unit', ...RAW }),
    r('curve', 'Sweep', 'Curve', 54, at([0, 42, 84], CURVES)),
    r('dice', 'Playback', 'Probability', 48, { help: '25% to 100%', ...RAW }), r('swing', 'Playback', 'Swing', 49, { help: '0% to 75%', ...RAW }), r('random', 'Playback', 'Random playback unit', 58, { ...at([0, 1, 26, 51, 76, 101], UNITS), def: 0, ...RAW }), sw(k('lock'), s, 'Playback', 'Parameter lock', 59, { ...me, def: 127, ...RAW }),
  ];
});
export const live = openTable([...PATTERN_ROWS, ...TRACK_ROWS], { programs: false });
const engineOf = (d, t) => { const v = live.value(d, `${t}.engine`); return v === null ? null : Math.min(3, Math.floor(v / 31)); };
export function livePage(o) {
  const page = live.page({ ...o, sections: [{ key: 'pattern', label: 'Pattern' }, ...upTo(4).map((t) => ({ key: `t${t + 1}`, label: `Track ${t + 1}` }))], cols: 3 });
  return { ...page, params: page.params.map((p) => {
    const m = /^(t\d)\.(engine|adjust|p(\d))$/.exec(p.key); if (!m) return p;
    if (m[2] === 'adjust') return { ...p, dynamic: (d) => { const base = p.dynamic(d), voice = live.value(d, `${m[1]}.voice`); return voice === null || voice < 93 ? base : { ...base, label: 'Arpeggio', format: (v) => (v < 0 || live.value(d, p.key) === null ? '?' : ARPS[arpOf(v)]), parse: (x) => { const i = ARPS.findIndex((n) => n.toLowerCase() === String(x).trim().toLowerCase()); return i < 0 ? null : 10 * i; } }; } };
    if (m[2] === 'engine') return { ...p, after: (d) => { for (let i = 1; i <= 8; i++) live.forget(d, `${m[1]}.p${i}`); return null; } };
    return { ...p, dynamic: (d) => { const base = p.dynamic(d), e = engineOf(d, m[1]), k = e === null ? null : engineKnob(e, m[3] - 1); return e === null ? base : k ? { ...base, label: k.label, format: (v) => (v < 0 || live.value(d, p.key) === null ? '?' : knobText(k, v)), parse: knobParse(k) } : { hidden: true }; } };
  }) };
}
