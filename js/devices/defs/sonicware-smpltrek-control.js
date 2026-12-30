// Sonicware SmplTrek: the controllers it takes, with the names and values of its own screens (its system 3.2, run in an emulator). It
// sends none of them and cannot be read. docs/devices/sonicware-smpltrek.md.
import { openTable, fx, sw } from './cc-unknown.js';
import { steps } from './cc-live.js';
import { INSERT, SEND, MASTER } from './sonicware-smpltrek-data.js';

const RAW = { generator: false }, upTo = (n) => Array.from({ length: n }, (_, i) => i);
/** 0 stands twice in the middle: 63 and 64. */
export const centre = (v) => (v < 64 ? v - 63 : v - 64);
const plus = (v) => (v > 0 ? `+${v}` : String(v)), CENTRE = { format: (v) => plus(centre(v)), parse: (t) => { const m = /^\s*([+-]?\d+)\s*$/.exec(t); return m ? (Number(m[1]) < 0 ? Number(m[1]) + 63 : Number(m[1]) + 64) : null; } };
/** key, title, table, steps between two types, first controller (on, type, four parameters). */
export const UNITS = [['ins', 'Insert effect', INSERT, 5, 36], ['snd', 'Send effect', SEND, 12, 42], ['mst', 'Master effect', MASTER, 25, 48]];
const effectRows = ([k, group, list, step, cc]) => [
  sw(`${k}.on`, 'all', group, 'On', cc, { def: 0, ...RAW }), fx(`${k}.type`, 'all', group, 'Type', cc + 1, { ...steps(...list.map(([name], i) => [i * step, name])), control: 'list', relayout: true, def: 0, ...RAW }),
  ...upTo(4).map((n) => fx(`${k}.p${n + 1}`, 'all', group, `Parameter ${n + 1}`, cc + 2 + n, { def: null })),
];
export const PROJECT_ROWS = [
  fx('master', 'all', 'Levels', 'Master level', 33, { def: 100, ...RAW }), fx('project', 'all', 'Levels', 'Project level', 34, { def: 100, ...RAW }), fx('balance', 'all', 'Levels', 'Project / external', 35, { def: 64, ...CENTRE, ...RAW, help: 'The balance of the project and the external input' }),
  ...UNITS.flatMap(effectRows),
];
/** PROJECT CHANNEL as the unit starts: 14. The MIDI channel of the Connect page is the track that the keys play. */
export const PROJECT_CHANNEL = 13;
export const project = openTable(PROJECT_ROWS, { programs: false, channel: () => PROJECT_CHANNEL });

/** The parameter n (0-3) of the effect that is chosen: [label, values], or null. */
export function parameter(d, k, n) { const [, , list, step] = UNITS.find((u) => u[0] === k), t = project.value(d, `${k}.type`); return t === null ? undefined : list[Math.min(list.length - 1, Math.floor(t / step))][1][n] ?? null; }
export function refine(o) {
  return { ...o, params: o.params.map((p) => {
    const m = /^(ins|snd|mst)\.(type|p(\d))$/.exec(p.key); if (!m) return p; const [, k, what, n] = m;
    if (what === 'type') return { ...p, after: (d) => { for (let i = 1; i <= 4; i++) project.forget(d, `${k}.p${i}`); return null; } };
    return { ...p, dynamic: (d) => {
      const base = p.dynamic(d), x = parameter(d, k, n - 1); if (!x) return { hidden: true }; const [label, values] = x, known = project.known(d, p.key);
      if (!values) return { ...base, label }; if (values === 'centre') return { ...base, label, format: (v) => (known || v >= 0 ? CENTRE.format(v) : '?'), parse: CENTRE.parse };
      const now = known ? project.value(d, p.key) : -1, at = values.reduce((b, [v]) => (v <= now ? v : b), values[0][0]);
      return { ...base, label, control: 'list', options: known ? values.map(([v, t]) => [v === at ? now : v, t]) : [[-1, '?'], ...values], format: (v) => (v < 0 ? '?' : values.reduce((b, [w, t]) => (w <= v ? t : b), values[0][1])) };
    } };
  }) };
}

// ---------------------------------------------------------------- the tracks, each on its own channel
/** Tracks 1 to 10 and the global tracks G1 to G3: channels 1 to 13 as the unit starts. */
export const TRACK_NAMES = [...upTo(10).map((i) => `Track ${i + 1}`), 'Global track 1', 'Global track 2', 'Global track 3'];
export const EQ = steps([0, 'OFF'], [1, 'HPF'], [21, 'LSF'], [41, 'BPF'], [61, 'PEQ'], [81, 'HSF'], [101, 'LPF']);
const GAIN = [21, 61, 81], eqStep = (v) => EQ.options.reduce((b, [x]) => (v >= x ? x : b), 0);
export const pan = (v) => (v < 63 ? `L${63 - v}` : v > 64 ? `R${v - 64}` : 'CTR');
const panOf = (t) => { const m = /^\s*(?:([lr])\s*(\d+)|c\w*|0)\s*$/i.exec(t); return m ? (m[1] ? (m[1].toLowerCase() === 'l' ? 63 - Number(m[2]) : 64 + Number(m[2])) : 64) : null; };
/** The pitch in cents that the unit makes of a controller value. */
export const cents = (v) => (v === 0 ? -1200 : v === 64 ? 0 : v === 127 ? 1200 : Math.floor((v * 2400) / 127) - 1200);
const nearest = (c) => upTo(128).reduce((b, v) => (Math.abs(cents(v) - c) < Math.abs(cents(b) - c) ? v : b), 64);
const PITCH = { format: (v) => `${plus(cents(v))} cents`, parse: (t) => { const m = /^\s*([+-]?\d+)/.exec(t); return m ? nearest(Number(m[1])) : null; } };
export const TRACK_ROWS = TRACK_NAMES.flatMap((group, i) => {
  const at = { ch: () => i }, eq = `EQ ${group.toLowerCase().replace('global track ', 'G')}`;
  return [
    fx(`t${i}.level`, 'mix', group, 'Level', 61, { ...at, def: 100, control: 'fader', ...RAW }), fx(`t${i}.pan`, 'mix', group, 'Pan', 62, { ...at, def: 64, format: pan, parse: panOf, ...RAW }), fx(`t${i}.send`, 'mix', group, 'FX send', 63, { ...at, def: 0, ...RAW }), sw(`t${i}.mute`, 'mix', group, 'Mute', 64, { ...at, def: 0, ...RAW }),
    ...(i < 10 ? [fx(`t${i}.pitch`, 'mix', group, 'Pitch', 68, { ...at, def: 64, ...PITCH, ...RAW, help: 'Only a LOOP or SHOT track takes it' })] : []),
    fx(`t${i}.eq`, 'eq', eq, 'Type', 65, { ...at, ...EQ, control: 'list', relayout: true, def: 0, ...RAW }), fx(`t${i}.freq`, 'eq', eq, 'Frequency', 66, { ...at, def: null, ...RAW }), fx(`t${i}.amount`, 'eq', eq, 'Amount', 67, { ...at, def: null, ...RAW }),
  ];
});
export const tracks = openTable(TRACK_ROWS, { programs: false });

const HOLD = 'What this does depends on what the SmplTrek is doing: it takes it as its own keys.';
const trackList = TRACK_NAMES.map((label, i) => ({ value: String(i), label }));
const playTrack = { label: 'Play a track...', title: 'As the key of the track on the unit: the clip starts, and stops the next time', run: async (api) => { const f = await api.form('Play a track', [{ key: 't', label: 'Track', type: 'select', value: '0', options: trackList }], 'Play', HOLD); if (f) api.send([0xb0 | (Number(f.t) & 15), 60, 127]); } };
/** The page of the tracks: a mixer, and the EQ of every track. The gain of three EQ types has its 0 in the middle. */
export function trackPage(o) {
  const page = tracks.page({ ...o, sections: [{ key: 'mix', label: 'Mixer' }, { key: 'eq', label: 'EQ' }], cols: 3, note: 'Tracks 1 to 10 use MIDI channels 1 to 10, the global tracks channels 11 to 13.', actions: [playTrack] });
  return { ...page, params: page.params.map((p) => {
    const m = /^(t\d+)\.(freq|amount)$/.exec(p.key); if (!m) return p;
    return { ...p, dynamic: (d) => { const base = p.dynamic(d), v = tracks.value(d, `${m[1]}.eq`), type = v === null ? null : eqStep(v); if (type === 0) return { ...base, readOnly: true }; if (m[2] === 'freq' || !GAIN.includes(type)) return base; return { ...base, label: 'Gain', format: (x) => (x < 0 || !tracks.known(d, p.key) ? '?' : CENTRE.format(x)), parse: CENTRE.parse }; } };
  }) };
}

// ---------------------------------------------------------------- the transport, on the project channel
const project14 = (api, cc, v) => api.send([0xb0 | PROJECT_CHANNEL, cc, v]);
export const TRANSPORT = [
  { label: 'Play', title: 'Starts the project', run: (api) => project14(api, 30, 127) }, { label: 'Stop', title: 'Stops the project', run: (api) => project14(api, 30, 0) },
  { label: 'Play a scene...', title: 'Starts one of the 16 scenes', run: async (api) => { const f = await api.form('Play a scene', [{ key: 's', label: 'Scene', type: 'select', value: '0', options: upTo(16).map((i) => ({ value: String(i), label: `Scene ${i + 1}` })) }], 'Play', HOLD); if (f) project14(api, 31, Math.max(0, Math.min(15, Number(f.s) || 0))); } },
];

const MENU = 'SYSTEM MENU, MIDI, CHANNEL';
export const SETUP = [
  { name: 'PROJECT CHANNEL', value: '14', where: MENU, need: 'the levels and effects.', required: true, more: 'The unit starts this way.' },
  { name: 'Channels of the tracks', value: '1 to 10, global tracks 11 to 13', where: 'SYSTEM MENU, MIDI, TRACK', need: 'the Tracks page.', required: true, more: 'The unit starts this way.' },
  { name: 'INPUT FROM', value: 'the connection in use', where: 'SYSTEM MENU, MIDI, CONFIG', need: 'everything over MIDI.', required: true },
];
export const NOTES = ['A track plays the notes on its own channel: choose the channel of a DRUM track to hear the pads of a kit. The 15 pads of a DRUM track have the numbers of its PAD NOTE NUMBER page.', 'Pitch bend, aftertouch and Program Change are not taken.', 'Clock, start and stop are taken when the clock source is MIDI.'];
