// Behringer Ultracurve Pro DSP8024: the 64 controllers of its graphic equalizer (manual p. 20 and 33), both ways. fromDocs.
// They start at a number that the unit's MIDI SETUP page gives (0 to 64). See docs/devices/behringer-dsp8024.md.
import { openTable, fx } from './cc-unknown.js';
import { effectUnit, effectTranslator } from './cc-effect-unit.js';

export const BANDS = '20 25 31.5 40 50 63 80 100 125 160 200 250 315 400 500 630 800 1k 1.25k 1.6k 2k 2.5k 3.15k 4k 5k 6.3k 8k 10k 12.5k 16k 20k'.split(' ');
const OPEN = { def: null, control: 'fader' }, OFFSET = 'dsp8024Offset', HELP = 'The manual prints no dB scale for the controllers';
const side = (key, group, from) => BANDS.map((b, i) => fx(`${key}${i}`, 'all', group, b, from + i, OPEN)), master = (key, label, cc) => fx(`${key}.master`, 'all', 'Master level', label, cc, { ...OPEN, generator: false, help: HELP });
export const ROWS = [...side('l', 'Left channel, Hz', 0), ...side('r', 'Right channel, Hz', 32), master('l', 'Left', 31), master('r', 'Right', 63)];
const table = openTable(ROWS);
/** The first controller number, 0-64. */
export const offsetOf = (ctx) => { const n = Number(ctx?.settings?.[OFFSET] ?? 0); return Number.isInteger(n) && n >= 0 && n <= 64 ? n : 0; };
const moved = (msgs, by) => msgs?.map(([s, c, v]) => [s, c + by, v]) ?? null;
function refine(o) {
  const params = o.params.map((p) => ({ ...p, send: (v, ctx, d) => moved(p.send(v, ctx, d), offsetOf(ctx)) }));
  return { ...o, params, sendAll: { ...o.sendAll, build: (d, ctx) => moved(o.sendAll.build(d, ctx), offsetOf(ctx)) },
    receive: (raw, d, ctx) => { if ((raw[0] & 0xf0) !== 0xb0) return o.receive(raw, d, ctx); const c = raw[1] - offsetOf(ctx); return c < 0 || c > 63 ? null : o.receive([raw[0], c, raw[2]], d, ctx); } };
}
const pairs = [...BANDS.map((_, i) => [`l${i}`, `r${i}`]), ['l.master', 'r.master']];
export const copyLeft = (d) => { const o = Uint8Array.from(d); for (const [l, r] of pairs) { const v = table.value(o, l); if (v !== null) table.set(o, r, v); } return o; };
const actions = [
  { label: 'Right = left', title: 'Gives the right channel the settings of the left one, and sends them', run: (api) => { const d = copyLeft(api.data); api.setData(d); for (const [, r] of pairs) { const p = table.live.params.find((x) => x.key === r); if (table.known(d, r)) for (const m of moved(p.send(table.value(d, r), api.ctx), offsetOf(api.ctx))) api.send(m); } } },
  { label: 'First controller...', title: 'The number under CNTL in the MIDI SETUP of the unit', run: async (api) => {
    const f = await api.form('First controller', [{ key: 'n', label: 'First controller', type: 'select', value: String(offsetOf(api.ctx)), options: Array.from({ length: 65 }, (_, i) => ({ value: String(i), label: String(i) })) }], 'Use', 'The same number as under CNTL in the MIDI SETUP of the unit. The 64 controllers start there.');
    if (f) api.g.host.device.update({ [OFFSET]: Number(f.n) });
  } },
];
const tr = effectTranslator({ id: 'behringer-dsp8024-ultracurve-pro', table, out: () => ({ eq: { type: 'Graphic EQ, 2 x 31 bands', level: 1 } }), take: () => [] });

export default effectUnit({
  name: 'DSP8024', table, follows: true, refine, actions,
  coverage: 'The graphic equalizer of the DSP8024, both channels of 31 bands with their master levels, live, and its 100 programs by number. Its parametric filters, feedback destroyer, limiter, gate and delay have no controllers.',
  channel: { value: 'the channel on this page, MIDI ON', where: 'SETUP, twice: the MIDI SETUP page' },
  setup: [{ name: 'CNTL', value: '0, or the number of First controller here', need: 'all faders.', where: 'MIDI SETUP page', required: true }, { name: 'PROG', value: 'ON', need: 'choosing programs.', where: 'MIDI SETUP page' }],
  object: { page: 'Equalizer', label: 'Equalizer', icon: '≡', plainAction: false, cols: 1, note: 'Values are 0 to 127, not dB: the manual gives no scale.', choose: { count: 100, first: 0, word: 'program' }, ...tr },
  midiNotes: ['To save the whole memory: SND MEMORY DUMP on the MIDI SETUP page, recorded in the SysEx Console. RCV MEMORY DUMP takes it back.'],
  _test: { table },
});
