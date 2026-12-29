// Yamaha REV100: controllers 20 to 27 mean something else in each effect type (manual p. 8-9), and the program number gives the type.
// MIDI IN only. fromDocs: the manual does not print the unit's SysEx. See docs/devices/yamaha-rev100.md.
import { openTable, fx } from './cc-unknown.js';
import { effectUnit, effectTranslator } from './cc-effect-unit.js';

const t = (s) => s.split('|');
export const PROGRAMS = t('Vocal Rev 1|Vocal Rev 2|Vocal Rev 3|Room Ambience 1|Room Ambience 2|Room Ambience 3|Wood Booth 1|Wood Booth 2|Acoustic Piano|Club Piano|Booming Kick 1|Booming Kick 2|Loud Snare|Acoustic Steel Guitar 1|Acoustic Steel Guitar 2|String Plate|Acoustic Gut Guitar 1|Acoustic Gut Guitar 2|Brass Room 1|Brass Room 2'
  + '|Large Hall 1|Large Hall 2|Stage 1|Stage 2|Chamber 1|Chamber 2|Church 1|Church 2|Old Tunnel|New Tunnel|Large Room 1|Large Room 2|Slide Reverb|Huge Room 1|Huge Room 2|Bathroom|String Ensemble|Rude Reverb 1|Rude Reverb 2|Concert Grand Piano|Small Ambience 1|Small Ambience 2|Tight Room 1|Tight Room 2|Gate Reverb 1|Gate Reverb 2|Gate Reverb 3|Gate Reverb 4|Stone Room|Big Curve'
  + '|Analog Delay 1|Ping Pong Delay|Eighth Note Triplet|Karaoke|Short Delay Doubler|Stereo Long Delay|Stereo Medium Delay|Stereo Short Delay|Mono Long Delay|Mono Short Delay|Electric Piano|String Pad|Synth|Vocal 1|Vocal 2|Vocal 3|Bright Vocal|Chorus|Drum Kit 1|Drum Kit 2|Soft Flange 1|Soft Flange 2|Ambience Flange 1|Ambience Flange 2|Short Reverb Flange|Organ Cabinet 1|Organ Cabinet 2|Symphonic Reverb 1|Symphonic Reverb 2'
  + '|Flange Room 1|Flange Room 2|Rolling Flange 1|Rolling Flange 2|Big Flange|Chorus Reverb 1|Chorus Reverb 2|Chorus Reverb 3|Chorus Reverb 4|Tremolo Reverb 1|Tremolo Reverb 2|Tremolo Reverb 3|Tremolo Reverb 4|Tremolo Reverb 5|Tremolo Reverb 6|Tremolo Reverb 7|Ambient Slow Pan 1|Ambient Slow Pan 2|Sequence Pan 1|Sequence Pan 2');
const FILTER = ['Filter type', 'Cut-off frequency'], MOD = ['Depth', 'Speed', 'Reverb level', 'Reverb time', 'Reverb high damp'];
/** Effect type -> what the controllers from 20 on set. */
export const TYPES = {
  Reverb: ['Pre delay', 'Reverb time', 'Effect level', 'High damp', ...FILTER], 'Stereo reverb': ['Pre delay', 'Reverb time', 'Effect level', 'High damp'], 'Gate reverb': ['Pre delay', 'Gate level', 'Effect level', 'Reverb time', 'High damp', 'Release time', ...FILTER],
  Delay: ['Delay time', 'Feedback', 'Effect level', 'High damp', ...FILTER], 'Delay / reverb': ['Delay time', 'Feedback', 'Reverb level', 'Reverb time', 'Reverb high damp', 'Delay high damp', ...FILTER],
  Flanger: [...MOD, 'Resonance', ...FILTER], Symphonic: [...MOD, ...FILTER], Chorus: [...MOD, ...FILTER], Tremolo: [...MOD, 'Phase', ...FILTER],
};
const UPTO = [[20, 'Reverb'], [40, 'Stereo reverb'], [50, 'Gate reverb'], [60, 'Delay'], [70, 'Delay / reverb'], [76, 'Flanger'], [79, 'Symphonic'], [84, 'Flanger'], [88, 'Chorus'], [99, 'Tremolo']];
/** The effect type of program n (0-98). The unit stores a changed program under its own number only, so the type stays. */
export const typeOf = (n) => UPTO.find(([top]) => n < top)[1];

const PROGRAM = 'program', CELLS = Array.from({ length: 8 }, (_, i) => `c${20 + i}`);
// The program is a row of the table for its place and its "?"; it goes out as a Program Change, never as a controller.
export const ROWS = [{ key: PROGRAM, section: 'all', group: 'Program', label: 'Program', cc: PROGRAM, options: PROGRAMS.map((n, i) => [i, `${i + 1}: ${n} (${typeOf(i)})`]), control: 'list', generator: false, relayout: true, help: 'The number in the MIDI Program Change table of the unit' }, ...CELLS.map((k, i) => fx(k, 'all', 'Effect', `Controller ${20 + i}`, 20 + i, { def: null }))];
const table = openTable(ROWS, { programs: false }), forget = (d) => { for (const k of CELLS) table.forget(d, k); return d; };
const real = (msgs) => msgs?.map((m) => (m[1] === PROGRAM ? [0xc0 | (m[0] & 15), m[2]] : m)) ?? null;
const nameOf = (d, i) => { const n = table.value(d, PROGRAM); return n === null ? null : TYPES[typeOf(n)][i]; };
const receive = (o) => (raw, d, ctx) => (raw[0] === (0xc0 | (table.channel(ctx) & 15)) ? (raw[1] < 99 ? forget(table.set(Uint8Array.from(d), PROGRAM, raw[1])) : null) : o(raw, d, ctx));
function refine(o) {
  const params = o.params.map((p) => {
    if (p.key === PROGRAM) return { ...p, send: (v, ctx, d) => real(p.send(v, ctx, d)), after: (d) => { forget(d); return null; } };
    const i = CELLS.indexOf(p.key);
    return { ...p, dynamic: (d) => {
      const base = p.dynamic(d), n = table.value(d, PROGRAM); if (n === null) return base;
      const label = nameOf(d, i); if (!label) return { ...base, hidden: true };
      if (label !== 'Filter type') return { ...base, label };
      const list = [[0, 'LPF'], [127, 'HPF']], open = !table.known(d, p.key);
      return { ...base, label, control: 'list', options: open ? [[-1, '?'], ...list] : list, format: (v) => (v < 0 ? '?' : v < 64 ? 'LPF' : 'HPF') };
    } };
  });
  return { ...o, params, receive: receive(o.receive), sendAll: { ...o.sendAll, build: (d, ctx) => real(o.sendAll.build(d, ctx)) } };
}

const FIELDS = { 'Reverb time': 'decay', Feedback: 'feedback', 'Delay time': 'time', Depth: 'depth', Speed: 'rate', Resonance: 'feedback' };
const WORDS = [['gate', 44], ['plate', 15], ['room', 18], ['hall', 9]], MODS = [['flang', 70], ['symph', 77], ['trem', 88], ['pan', 88], ['', 84]];
const tr = effectTranslator({ id: 'yamaha-rev100', table, plain: table.init,
  out: (v, d) => { const n = table.value(d, PROGRAM); if (n === null) return {}; const type = typeOf(n), at = (l) => { const i = TYPES[type].indexOf(l); return i < 0 ? undefined : v(CELLS[i]); }, fields = (list) => Object.fromEntries(list.map((l) => [FIELDS[l], at(l)]).filter(([, x]) => x !== undefined));
    const e = {}, rev = { type: `${type === 'Delay / reverb' || /reverb/i.test(type) ? type : 'Reverb'}`, level: at('Reverb level') ?? at('Effect level') ?? 1, ...fields(['Reverb time']) };
    if (type !== 'Delay') e.reverb = rev; if (/Delay/.test(type)) e.delay = { type: 'Delay', level: at('Effect level') ?? 1, ...fields(['Feedback', 'Delay time']) }; if (n >= 70) e.modulation = { type, level: 1, ...fields(['Depth', 'Speed', 'Resonance']) }; return e; },
  take: (_set, e, d) => {
    const text = (x) => String(x?.type || '').toLowerCase(), m = e.modulation, n = m ? MODS.find(([w]) => text(m).includes(w))[1] : e.delay ? (e.reverb ? 60 : 58) : e.reverb ? WORDS.find(([w]) => text(e.reverb).includes(w))?.[1] ?? 9 : null; if (n === null) return [];
    table.set(d, PROGRAM, n); const labels = TYPES[typeOf(n)], put = (label, x) => { const i = labels.indexOf(label); if (i >= 0 && Number.isFinite(x)) table.set(d, CELLS[i], Math.max(0, Math.min(1, x)) * 127); };
    if (e.reverb) { put('Reverb time', e.reverb.decay); put(labels.includes('Reverb level') ? 'Reverb level' : 'Effect level', e.reverb.level); }
    if (e.delay && !m) { put('Feedback', e.delay.feedback); if (!e.reverb) put('Effect level', e.delay.level); }
    if (m) { put('Depth', m.depth); put('Speed', m.rate); put('Resonance', m.feedback); if (!e.reverb) put('Reverb level', 0); }
    return [m && 'modulation', e.delay && !m && 'delay', e.reverb && 'reverb'].filter(Boolean);
  } });

export default effectUnit({
  name: 'REV100', table, follows: false, refine,
  coverage: 'Every setting of the REV100 that has a controller, live, for each of its effect types, and its 99 programs by name.',
  channel: { where: 'Hold MIDI at power on, then up / down' },
  setup: [{ name: 'MIDI Program Change table', value: 'each number to itself', need: 'the program names here.', where: 'MIDI key', required: true }],
  object: { plainAction: false, note: 'Choose the program first: it gives the controls their names. A new program sets them to "?".', ...tr },
  simulate: () => { const s = table.simulate(), take = receive(() => null), handle = s.handle; return { state: s.state, handle: (m) => { const x = take(m, s.state.data, { channel: 0 }); if (!x) return handle(m); s.state.data = x; return []; } }; },
  midiNotes: ['Program changes 1 to 99 choose the programs, through the MIDI Program Change table of the unit.'],
  _test: { table },
});
