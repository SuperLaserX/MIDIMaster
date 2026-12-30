// Chordcat: every setting of a project and of a chordset as the pages show it, and the notes of its patterns for the Pattern page.
// Values and names: alphatheta-chordcat-data.js; places: docs/devices/alphatheta-chordcat.md.
import { noteName as named } from '../../core/ui/stepgrid.js';
import * as D from './alphatheta-chordcat-data.js';
import * as F from './alphatheta-chordcat-format.js';

const { TRACKS, PLACES, PAGES, STEPS, NOTES, CHORDS, KIT } = F, range = (n, f) => Array.from({ length: n }, (_, i) => f(i)), clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const KEYS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = (n) => named(n, { octave: -1 });
export function parseNote(t) {
  const x = String(t).trim(); if (!x || x === '-' || x === '.') return -1;
  if (/^\d+$/.test(x)) return clamp(Number(x), 0, 127);
  const m = /^([a-g])([#b]?)(-?\d+)$/i.exec(x); if (!m) return null;
  const n = KEYS.indexOf(m[1].toUpperCase()) + (m[2] === '#' ? 1 : m[2] ? -1 : 0) + 12 * (Number(m[3]) + 1); return n < 0 || n > 127 ? null : n;
}
const NAMES = Array.from({ length: 128 }, (_, n) => noteName(n));
const list = (a) => a.map((n, i) => [i, n]);
const seconds = (ms) => (ms < 1000 ? `${ms} ms` : `${ms / 1000} s`);
/** A typed number to the nearest value of a table. */
const nearest = (table, scale = 1) => (t) => { const m = /^([\d.]+)\s*(ms|s|hz)?$/i.exec(String(t).trim()); if (!m) return null; const x = Number(m[1]) * (/^s$/i.test(m[2] ?? '') ? 1000 : 1) * scale; let best = 0; table.forEach((v, i) => { if (Math.abs(v - x) < Math.abs(table[best] - x)) best = i; }); return best; };

// ------------------------------------------------------------------ what the page shows
const at = (i) => F.SHOWN + i;
export const shownTrack = (d) => Math.min(TRACKS - 1, d[at(0)] ?? 0), shownPattern = (d) => Math.min(PLACES - 1, d[at(1)] ?? 0), shownPage = (d) => Math.min(PAGES - 1, d[at(2)] ?? 0);
const track = (d) => F.trackAt(shownTrack(d)), pattern = (d) => F.patternAt(shownTrack(d), shownPattern(d));
const step = (d, s) => pattern(d) + F.stepAt(shownPage(d) * STEPS + s);
export const pagesOf = (d, t, p) => clamp(d[F.patternAt(t, p) + 0xc04], 1, PAGES);
export const isKit = (d, t) => d[F.trackAt(t) + 1] === KIT;
export const soundName = (d, t) => D.SOUNDS[Math.min(KIT, d[F.trackAt(t) + 1])][d[F.trackAt(t)]] ?? `Sound ${d[F.trackAt(t)] + 1}`;
/** A sound for a track; a drum kit always plays Poly without portamento, as on the unit. */
export function setSound(d, t, category, sound) { const x = F.trackAt(t); d[x + 1] = category; d[x] = Math.min(sound, D.SOUNDS[category].length - 1); if (category === KIT) { d[x + 6] = 0; d[x + 7] = 1; } }

const plain = (key, label, group, offset, more = {}) => ({ key, label, group, offset, size: 1, min: 0, max: 127, ...more });
/** A setting of the shown track or pattern. */
const moving = (key, label, group, base, o, more = {}) => ({ ...plain(key, label, group, HOLD(base)), get: (d) => d[base(d) + o], set: (d, v) => { d[base(d) + o] = v; }, ...more });
const HOLD = (base) => (base === track ? F.trackAt(0) : F.patternAt(0, 0));
const onOff = list(['Off', 'On']);

// ------------------------------------------------------------------ a track
const OUT = ['Disable', ...range(16, (c) => `MIDI Ch.${c + 1}`), ...range(16, (c) => `USB Ch.${c + 1}`)];
export const midiOut = (d, t) => { const x = F.trackAt(t) + 0x2c, port = F.getU32(d, x, 27, 2); return port === 1 || port === 2 ? (port - 1) * 16 + 1 + F.getU32(d, x, 23, 4) : 0; };
const bits = (t, key, label, o, shift, n, more = {}) => { const x = F.trackAt(t) + o; return { ...plain(key, label, `Track ${t + 1}`, x), get: (d) => F.getU32(d, x, shift, n), set: (d, v) => F.setU32(d, x, shift, n, v), ...more }; };
const trackParams = (t) => {
  const x = F.trackAt(t), g = `Track ${t + 1}`, k = (n) => `t${t}${n}`, own = (d) => (isKit(d, t) ? { hidden: true } : {});
  return [
    plain(k('cat'), 'Category', g, x + 1, { options: list(D.CATEGORIES), relayout: true, set: (d, v) => { if (d[x + 1] !== v) setSound(d, t, v, 0); } }),
    plain(k('sound'), 'Sound', g, x, { options: D.SOUNDS[0].map((n, i) => [i, n]), dynamic: (d) => ({ options: D.SOUNDS[Math.min(KIT, d[x + 1])].map((n, i) => [i, n]) }), get: (d) => Math.min(d[x], D.SOUNDS[Math.min(KIT, d[x + 1])].length - 1), control: 'list' }),
    bits(t, k('level'), 'Volume', 0x28, 21, 7, { max: 100 }),
    bits(t, k('pan'), 'Pan', 0x2c, 0, 7, { format: (v) => (v === 64 ? 'C' : v < 64 ? `L${64 - v}` : `R${v - 64}`), parse: (s) => { const m = /^(?:(l|r)\s*(\d+)|c|(\d+))$/i.exec(String(s).trim()); return !m ? null : m[3] !== undefined ? clamp(Number(m[3]), 0, 127) : m[1] ? clamp(64 + (/l/i.test(m[1]) ? -1 : 1) * Number(m[2]), 0, 127) : 64; } }),
    bits(t, k('mute'), 'Mute', 0x2c, 7, 1, { options: onOff, control: 'switch' }), bits(t, k('solo'), 'Solo', 0x2c, 8, 1, { options: onOff, control: 'switch' }),
    plain(k('cutoff'), 'LPF Cutoff', g, x + 2), plain(k('res'), 'LPF Res', g, x + 3), plain(k('attack'), 'Attack', g, x + 4), plain(k('release'), 'Release', g, x + 5),
    plain(k('poly'), 'Play', g, x + 7, { options: list(['Mono', 'Poly']), dynamic: own }), plain(k('porta'), 'Portamento Time', g, x + 6, { dynamic: own }),
    bits(t, k('reverb'), 'Reverb Send', 0x2c, 9, 7), bits(t, k('chorus'), 'Chorus Send', 0x2c, 16, 7),
    plain(k('low'), 'Lowest key', g, x + 0x29, { max: 0x73, format: noteName, parse: (s) => { const n = parseNote(s); return n == null || n < 0 ? null : Math.min(0x73, n); }, help: 'The note of the first touch key' }),
    plain(k('sel'), 'Pattern', g, x + 0x28, { options: range(PLACES, (p) => [p, `Pattern ${p + 1}`]), help: 'The pattern the track plays when the project is loaded' }),
    { ...plain(k('out'), 'MIDI OUT', g, x + 0x2c), options: list(OUT), get: (d) => midiOut(d, t), set: (d, v) => { F.setU32(d, x + 0x2c, 27, 2, v === 0 ? 0 : v > 16 ? 2 : 1); if (v) F.setU32(d, x + 0x2c, 23, 4, (v - 1) & 15); } },
  ];
};

// ------------------------------------------------------------------ steps of the shown page
const read = (d, s) => F.readStep(d, step(d, s));
const setNote = (s, n) => (d, v) => { const x = step(d, s), r = F.readStep(d, x), notes = r.on ? r.notes : []; if (v < 0) { if (n < notes.length) { notes.splice(n, 1); F.writeNotes(d, x, notes); } return; } if (n < notes.length) { if (notes[n].note === v) return; notes[n] = { ...notes[n], note: v }; } else notes.push({ note: v, gate: notes[0]?.gate ?? 3, velocity: notes[0]?.velocity ?? 100 }); F.writeNotes(d, x, notes); };
const ofNote = (s, n, what) => ({ dynamic: (d) => { const r = read(d, s); return r.on && n < r.notes.length ? {} : { hidden: true }; }, get: (d) => { const r = read(d, s); return r.on && r.notes[n] ? r.notes[n][what] : 0; }, set: (d, v) => { const x = step(d, s), r = F.readStep(d, x); if (r.on && r.notes[n]) { r.notes[n][what] = v; F.writeNotes(d, x, r.notes, r.on); } } });
export const gateText = (v) => String((v + 1) / 4);
const AUTO = ['LPF Cutoff', 'LPF Res', 'Attack', 'Release'];
const stepParams = (s) => {
  const base = { group: 'Steps', offset: F.patternAt(0, 0) + F.stepAt(s), size: 1 }, of = `of step ${s + 1}`;
  return [
    { ...base, key: `s${s}on`, label: `Step ${s + 1}`, options: onOff, get: (d) => (read(d, s).on ? 1 : 0), set: (d, v) => { const x = step(d, s); if (v !== (d[x + 22] & 1)) d[x + 22] = (d[x + 22] & 0xfe) | v; } },
    ...range(NOTES, (n) => ({ ...base, key: `s${s}n${n}`, label: `Note ${n + 1} ${of}`, min: -1, max: 127, format: (v) => (v < 0 ? '-' : noteName(v)), parse: parseNote, get: (d) => { const r = read(d, s); return r.on ? r.notes[n]?.note ?? -1 : -1; }, set: setNote(s, n) })),
    ...range(NOTES, (n) => ({ ...base, key: `s${s}g${n}`, label: `Length ${n + 1} ${of}`, min: 0, max: 255, format: gateText, parse: (t) => { const x = Number(t); return Number.isFinite(x) ? clamp(Math.round(x * 4) - 1, 0, 255) : null; }, ...ofNote(s, n, 'gate') })),
    ...range(NOTES, (n) => ({ ...base, key: `s${s}v${n}`, label: `Velocity ${n + 1} ${of}`, min: 0, max: 127, ...ofNote(s, n, 'velocity') })),
    ...AUTO.map((name, i) => ({ ...base, key: `s${s}a${i}`, label: `${name} ${of}`, min: -1, max: 127, format: (v) => (v < 0 ? '-' : String(v)), parse: (t) => { const x = String(t).trim(); return !x || x === '-' ? -1 : /^\d+$/.test(x) ? clamp(Number(x), 0, 127) : null; }, get: (d) => read(d, s).auto[i] ?? -1, set: (d, v) => F.writeAuto(d, step(d, s), i, v < 0 ? null : v) })),
  ];
};
const STEP_GRID = {
  wide: true, note: 'The shown page of the shown pattern. A step plays up to six notes; the unit keeps them from the lowest up. A length of 1 is one step.',
  pattern: ({ data, params }) => {
    const by = new Map(params.map((q) => [q.key, q])), lane = (key, more) => ({ steps: range(STEPS, (s) => by.get(`s${s}${key}`)), kind: 'bar', ...more }), page = shownPage(data), show = (what) => (i) => !by.get(`s${i}${what}`) || !!by.get(`s${i}${what}`).dynamic(data).hidden;
    return {
      length: STEPS, stepLabel: (i) => String(page * STEPS + i + 1), end: page < pagesOf(data, shownTrack(data), shownPattern(data)) ? STEPS : 0,
      groups: [{ key: 'notes', label: 'Notes' }, { key: 'length', label: 'Length', folded: true }, { key: 'velocity', label: 'Velocity', folded: true }, { key: 'auto', label: 'Automation', folded: true }],
      lanes: [lane('on', { group: 'notes', label: 'Step', min: 0, max: 1, zero: 0, height: 26, hint: 'On: the step plays its notes' }),
        ...range(NOTES, (n) => lane(`n${n}`, { group: 'notes', label: `Note ${n + 1}`, min: -1, max: 127, zero: -1, height: 36, input: 'note', octave: -1, parse: parseNote, shortNames: ['', ...NAMES], show: (v) => (v < 0 ? '' : noteName(v)), hint: 'A note name (C4 is 60) or number; empty: none' })),
        ...range(NOTES, (n) => lane(`g${n}`, { group: 'length', label: `Length ${n + 1}`, min: 0, max: 255, zero: 0, height: 36, blank: show(`g${n}`), show: gateText, parse: by.get(`s0g${n}`).parse, hint: 'In steps: 0.25 to 64' })),
        ...range(NOTES, (n) => lane(`v${n}`, { group: 'velocity', label: `Velocity ${n + 1}`, min: 0, max: 127, zero: 0, height: 36, blank: show(`v${n}`) })),
        ...AUTO.map((name, i) => lane(`a${i}`, { group: 'auto', label: name, min: -1, max: 127, zero: -1, height: 40, show: (v) => (v < 0 ? '' : String(v)), parse: by.get(`s0a${i}`).parse, hint: 'The value from this step on; empty: no change' }))],
    };
  },
};

// ------------------------------------------------------------------ chords: thirteen keys of up to six notes
const chordParams = (start) => range(CHORDS, (c) => range(NOTES, (n) => ({
  key: `c${c}n${n}`, label: `Note ${n + 1} of key ${c + 1}`, group: 'Chords', offset: start + c * 8 + 6 - n, size: 1, min: 0, max: 127, format: (v) => (v ? noteName(v) : '-'), parse: (t) => { const x = parseNote(t); return x == null ? null : Math.max(0, x); },
  get: (d) => F.readChord(d, start + c * 8)[n] ?? 0,
  set: (d, v) => { const l = F.readChord(d, start + c * 8); if ((l[n] ?? 0) === v) return; if (n < l.length) { if (v) l[n] = v; else l.splice(n, 1); } else if (v) l.push(v); F.writeChord(d, start + c * 8, l); },
}))).flat();
const CHORD_GRID = {
  wide: true, note: 'The thirteen touch keys, each a chord of up to six notes.',
  pattern: ({ params }) => { const by = new Map(params.map((q) => [q.key, q])); return { length: CHORDS, column: 'key', stepLabel: (i) => String(i + 1), lanes: range(NOTES, (n) => ({ label: `Note ${n + 1}`, kind: 'bar', min: 0, max: 127, zero: 0, height: 36, input: 'note', octave: -1, parse: by.get(`c0n${n}`).parse, shortNames: ['', ...NAMES.slice(1)], show: (v) => (v ? noteName(v) : ''), hint: 'A note name (C4 is 60) or number; empty: none', steps: range(CHORDS, (c) => by.get(`c${c}n${n}`)) })) }; },
};

// ------------------------------------------------------------------ a project
const EFFECT = 'Reverb and chorus', RUN = 'Pattern', ARP = 'Arpeggio', DELAY = 'Delay', DUCK = 'Ducker', percent = { max: 100, unit: '%' };
const project = [
  { key: 'bpm', label: 'BPM', group: 'Project', offset: 2, size: 2, littleEndian: true, min: 300, max: 3000, control: 'knob', format: (v) => (v / 10).toFixed(1), parse: (t) => { const x = Number(t); return Number.isFinite(x) ? clamp(Math.round(x * 10), 300, 3000) : null; } },
  plain('key', 'Key', 'Project', 0x0b, { options: list(KEYS) }), plain('scale', 'Scale', 'Project', 0x0c, { options: list(D.SCALES) }), plain('quantize', 'Quantize', 'Project', 6, { options: list(['1/16', '1/8', '1/4']), help: 'For notes recorded on the Chordcat' }),
  plain('reverb', 'Reverb Time', EFFECT, 0x0a, { format: (v) => seconds(D.REVERB_MS[v]), parse: nearest(D.REVERB_MS) }),
  plain('chorusfreq', 'Chorus LFO Freq', EFFECT, 7, { format: (v) => `${D.CHORUS_HZ[v]} Hz`, parse: nearest(D.CHORUS_HZ) }), plain('chorusdepth', 'Chorus Depth', EFFECT, 8),
  plain('chorusback', 'Chorus Feedback', EFFECT, 9, { format: (v) => (v > 64 ? `+${v - 64}` : String(v - 64)), parse: (t) => { const x = Number(t); return Number.isFinite(x) ? clamp(Math.round(x) + 64, 0, 127) : null; } }),
  ...range(TRACKS, trackParams).flat(),
  { ...plain('showtrack', 'Track', 'Shown', at(0)), max: TRACKS - 1, options: range(TRACKS, (t) => [t, `Track ${t + 1}`]), dynamic: (d) => ({ options: range(TRACKS, (t) => [t, `Track ${t + 1}: ${soundName(d, t)}`]) }), relayout: true },
  { ...plain('showpattern', 'Pattern', 'Shown', at(1)), max: PLACES - 1, options: range(PLACES, (p) => [p, `Pattern ${p + 1}`]), dynamic: (d) => ({ options: range(PLACES, (p) => [p, `Pattern ${p + 1}${F.isEmpty(d, shownTrack(d), p) ? ' (empty)' : ''}`]) }), relayout: true },
  { ...plain('showpage', 'Page', 'Shown', at(2)), max: PAGES - 1, options: range(PAGES, (p) => [p, `Page ${p + 1}`]), relayout: true },
  moving('pages', 'Pages', RUN, pattern, 0xc04, { min: 1, max: PAGES, options: range(PAGES, (p) => [p + 1, String(p + 1)]), relayout: true, get: (d) => pagesOf(d, shownTrack(d), shownPattern(d)), help: 'Pages of 16 steps that play' }),
  moving('swing', 'Swing', RUN, pattern, 0xc15, percent), moving('direction', 'Running Direction', RUN, pattern, 0xc16, { options: list(D.DIRECTIONS) }), moving('reverse', 'Reverse', RUN, pattern, 0xc17, { options: onOff, control: 'switch' }), moving('switchback', 'SwitchBack', RUN, pattern, 0xc18, { options: onOff, control: 'switch', help: 'After the last step the pattern plays back to the first' }),
  moving('arpon', 'Arp', ARP, pattern, 0xc08, { options: onOff, control: 'switch' }), moving('arpstyle', 'Pattern', ARP, pattern, 0xc0c, { options: list(D.STYLES) }), moving('arpoct', 'Octaves', ARP, pattern, 0xc09, { min: 1, max: 3, options: D.OCTAVES.map((n, i) => [i + 1, n]) }), moving('arprate', 'Rate', ARP, pattern, 0xc0b, { options: list(D.RATES) }), moving('arpgate', 'Gate', ARP, pattern, 0xc0a, { min: 1, ...percent }),
  moving('delayon', 'Delay', DELAY, pattern, 0xc0d, { options: onOff, control: 'switch' }), moving('delaytime', 'Time', DELAY, pattern, 0xc0e, { options: list(D.RATES) }), moving('delayback', 'Feedback', DELAY, pattern, 0xc0f, percent),
  moving('duckon', 'Ducker', DUCK, pattern, 0xc10, { options: onOff, control: 'switch' }), moving('ducktime', 'Time', DUCK, pattern, 0xc11, { options: list(D.RATES) }), moving('duckdepth', 'Depth', DUCK, pattern, 0xc12, percent), moving('duckattack', 'Attack', DUCK, pattern, 0xc13, { format: (v) => seconds(D.ATTACK_MS[v]), parse: nearest(D.ATTACK_MS) }), moving('duckcurve', 'Curve', DUCK, pattern, 0xc14, { options: list(['1', '2', '3', '4']) }),
  ...range(STEPS, stepParams).flat(),
  { ...plain('chainlen', 'Chain Length', 'Chain', F.trackAt(0) + 0x28), max: 16, relayout: true, get: (d) => Math.min(16, F.getU32(d, track(d) + 0x28, 16, 5)), format: (v) => (v ? String(v) : 'Off'), set: (d, v) => { const x = track(d); for (let i = 0; i < 16; i++) if (i < v ? d[x + 8 + i] === 255 : false) d[x + 8 + i] = 0; else if (i >= v) d[x + 8 + i] = 255; F.setU32(d, x + 0x28, 16, 5, v); }, help: 'Patterns that the track plays one after the other. Off: it repeats its own pattern.' },
  ...range(16, (i) => moving(`chain${i}`, `Position ${i + 1}`, 'Chain', track, 8 + i, { options: range(PLACES, (p) => [p, `Pattern ${p + 1}`]), get: (d) => Math.min(15, d[track(d) + 8 + i]), dynamic: (d) => (i < F.getU32(d, track(d) + 0x28, 16, 5) ? {} : { hidden: true }) })),
  ...range(13, (k) => moving(`drum${k}`, `Key ${k + 1}`, 'Drum levels', track, 0x18 + k, { max: 100, control: 'fader', dynamic: (d) => (isKit(d, shownTrack(d)) ? {} : { hidden: true }) })),
  ...chordParams(0x10),
];
const TABS = { main: ['Project', EFFECT, 'Chords'], tracks: range(TRACKS, (t) => `Track ${t + 1}`), pattern: ['Shown', RUN, 'Steps', ARP, DELAY, DUCK, 'Chain', 'Drum levels'] };
export const PROJECT_SECTIONS = [{ key: 'main', label: 'Project' }, { key: 'tracks', label: 'Tracks' }, { key: 'pattern', label: 'Patterns' }];
export const PROJECT_LAYOUT = Object.values(TABS).flat().map((group) => ({ group }));
export const PROJECT_PARAMS = project.map((p) => ({ ...p, section: Object.keys(TABS).find((k) => TABS[k].includes(p.group)) }));
export const PROJECT_GROUPS = { Steps: STEP_GRID, Chords: CHORD_GRID, Shown: { note: 'The other cards of this tab show this track, pattern and page.' }, Chain: { steps: false }, 'Drum levels': { note: 'Volume of the thirteen keys of a drum kit.', steps: false } };
export const CHORDSET_PARAMS = chordParams(8);
export const CHORDSET_GROUPS = { Chords: CHORD_GRID };

// ------------------------------------------------------------------ pattern n of the eight tracks for the Pattern page
export const PPQ = 96, TICKS = 24; // a step is a 1/16
export function toGroove(d, p, name = '') {
  const events = [];
  for (let t = 0; t < TRACKS; t++) for (let s = 0; s < pagesOf(d, t, p) * STEPS; s++) { const r = F.readStep(d, F.patternAt(t, p) + F.stepAt(s)); if (r.on) for (const n of r.notes) events.push({ part: `t${t}`, tick: s * TICKS, note: n.note, vel: Math.max(1, n.velocity), gate: (n.gate + 1) * TICKS / 4 }); }
  return {
    name, ppq: PPQ, timeSig: [4, 4], tempo: (d[2] | (d[3] << 8)) / 10, swing: 0.5, length: TICKS * STEPS * Math.max(...range(TRACKS, (t) => pagesOf(d, t, p))),
    parts: range(TRACKS, (t) => ({ key: `t${t}`, label: `${t + 1} ${soundName(d, t)}`, kind: isKit(d, t) ? 'drum' : 'melodic', channel: t, mute: !!F.getU32(d, F.trackAt(t) + 0x2c, 7, 1), ...(isKit(d, t) ? { kit: 'keys' } : {}) })), events,
  };
}
/** The notes, mutes and tempo of a page back into the project; settings and automation stay. A track with notes past its pages gets more pages; notes past the length are left out. */
export function fromGroove(d, p, g) {
  const o = Uint8Array.from(d), was = toGroove(d, p), pages = clamp(Math.ceil(g.length / (TICKS * STEPS)), 1, PAGES), before = was.length / (TICKS * STEPS); let crowded = 0;
  if (g.tempo !== was.tempo) { const v = clamp(Math.round(g.tempo * 10), 300, 3000); o[2] = v & 255; o[3] = v >> 8; }
  for (const x of g.parts) { const t = Number(x.key.slice(1)); if (!!x.mute !== !!was.parts[t].mute) F.setU32(o, F.trackAt(t) + 0x2c, 7, 1, x.mute ? 1 : 0); }
  for (let t = 0; t < TRACKS; t++) {
    const by = new Map(), base = F.patternAt(t, p);
    for (const e of g.events) if (e.part === `t${t}` && e.note !== undefined && e.ctl === undefined) { const s = Math.max(0, Math.round(e.tick / TICKS)), l = by.get(s) ?? []; if (s >= pages * STEPS) continue; if (!by.has(s)) by.set(s, l); if (!l.some((x) => x.note === e.note)) l.push({ note: e.note, velocity: clamp(Math.round(e.vel ?? 100), 0, 127), gate: clamp(Math.round((e.gate ?? TICKS) * 4 / TICKS) - 1, 0, 255) }); }
    const mine = pagesOf(d, t, p), need = Math.floor(Math.max(0, ...by.keys()) / STEPS) + 1, now = Math.max(mine > pages || (mine === before && pages !== before) ? pages : mine, by.size ? need : 1);
    if (now !== o[base + 0xc04]) o[base + 0xc04] = now;
    for (let s = 0; s < now * STEPS; s++) {
      const x = base + F.stepAt(s), l = by.get(s) ?? [], r = F.readStep(o, x); if (l.length > NOTES) crowded++;
      if (l.length) { const old = r.on ? r.notes : []; for (const n of l) { const q = old.find((y) => y.note === n.note); if (q && q.velocity === 0 && n.velocity === 1) n.velocity = 0; } F.writeNotes(o, x, l); } else if (r.on) F.writeNotes(o, x, []);
    }
  }
  return { data: o, crowded };
}
