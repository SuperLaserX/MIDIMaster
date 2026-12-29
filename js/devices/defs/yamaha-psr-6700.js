// Yamaha PSR-6700 arranger keyboard (1991), from the MIDI data format of its manual only (docs/devices/yamaha-psr-6700.md): its panel by short messages
// that it takes and sends, and its memories as whole dumps. No message asks for a single setting: live-rows.js keeps what the page knows.
import { ON, UNKNOWN, list, liveObject, range } from './live-rows.js';

const NAME = 'PSR-6700', MARK = [...'PK  2240 '].map((c) => c.charCodeAt(0)), dev = (ctx) => (ctx?.deviceId ?? 0) & 15, channel = (ctx) => (ctx?.channel ?? 0) & 15, two = (n) => String(n).padStart(2, '0');
/** A panel message: g counts its data bytes less one. */
export const panel = (ctx, g, cc, ...d) => [0xf0, 0x43, 0x76, 4, (g << 4) | dev(ctx), cc, ...d, 0xf7];
const ofPanel = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x43 && raw[2] === 0x76 && raw[3] === 4 && raw.length === 8 + (raw[4] >> 4);
export const isDump = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x43 && raw[2] < 16 && raw[3] === 0x0a && raw.length > 18 && MARK.every((c, i) => raw[6 + i] === c);
const isName = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x43 && raw[2] < 16 && raw[3] === 0x7d && MARK.every((c, i) => raw[6 + i] === c);
export const partOf = (raw) => { const n = raw[15]; return n === 0x20 ? 'Panel' : ['System setup', 'Voice registrations', 'Panel registrations', 'Pad assignments', 'Custom voices'][n] ?? (n < 0x0d ? `Custom accompaniment, part ${n - 4}` : n < 0x1e ? `Sequencer, part ${n - 12}` : 'Unknown part'); };

// ------------------------------------------------------------------ rows. g, cc: the message; out(v) -> its data bytes; in(bytes) -> v, or null when it is not for this row
const VOICES = range(200).map((i) => [i, `${i < 100 ? 'Preset' : 'Custom'} ${two(i % 100)}`]);
const row = (key, group, label, cc, o = {}) => ({ key, group, label, g: 0, cc, out: (v) => [v], in: ([v]) => v, ...o }), level = (key, label, cc) => row(key, 'Volumes', label, cc, { def: 100 });
/** A switch whose two values have numbers of their own, or a list of such values. */
const numbered = (key, group, label, cc, values, help) => row(key, group, label, cc, { options: values, in: ([v]) => (values.some(([x]) => x === v) ? v : null), help }), pair = (key, group, label, cc, off, help) => row(key, group, label, cc, { ...ON, out: (v) => [off + v], in: ([v]) => (v === off || v === off + 1 ? v - off : null), help });
const voice = (key, label, cc) => row(key, 'Voices', label, cc, { g: 1, options: VOICES, out: (v) => [v < 100 ? 0 : 1, v % 100], in: ([a, b]) => (a < 2 && b < 100 ? a * 100 + b : null) });
function effects(reverbs, others) {
  const types = (l) => ({ options: l.map((t, i) => [i, t]) }), help = 'Type and depth go out together, when both are set. On the panel all parts share one type';
  return [['rhythm', 'Rhythm reverb', 0, 0, reverbs], ['accompR', 'Accompaniment reverb', 0, 1, reverbs], ['orchR', 'Orchestra reverb', 0, 2, reverbs], ['accompE', 'Accompaniment effect', 1, 0, others], ['orchE', 'Orchestra effect', 1, 1, others]]
    .flatMap(([k, group, cc, part, l]) => [{ key: `${k}.type`, group, label: 'Type', fx: [cc, part, 0], help, ...types(l) }, { key: `${k}.depth`, group, label: 'Depth', fx: [cc, part, 1], help, options: range(10).map((v) => [v, String(v)]) }]);
}
const REVERB_TYPES = [...['Hall', 'Room', 'Plate', 'Church', 'Club', 'Stage', 'Bathroom', 'Metal'].map((t) => `Reverb: ${t}`), 'Delay: Short', 'Delay: Medium', 'Delay: OneShot', 'Delay: Long', 'TempoSync: Long', 'TempoSync: Short', 'Echo: Stereo', 'Echo: PingPong', 'Refl&Gate: Panned', 'Refl&Gate: Early', 'Refl&Gate: Gate', 'Delay&Rev: Single', 'Delay&Rev: DelayL/R', 'Variation: Tunnel', 'Variation: Distort', 'Localizer: 1', 'Localizer: 2'].map((t, i) => `${i + 1} ${t}`);
const EFFECT_TYPES = ['Tremolo: 1', 'Tremolo: 2', 'Chorus: 1', 'Chorus: 2', 'Flange: 1', 'Flange: 2', 'Symphony: 1', 'Symphony: 2'].map((t, i) => `${i + 1} ${t}`);
const HARMONY = ['Off', 'Basic: Duet', 'Basic: Trio', 'Basic: 4WayClose', 'Basic: 4WayOpen', 'Pop: Unison', 'Pop: PopRif.', 'Pop: 4th', 'Pop: Strings', 'Pop: Fiddle', 'Jazz: 4WayClose', 'Jazz: 4WayOpen', 'Jazz: VibEns.', 'Jazz: SaxEns.', 'Classic: Strings', 'Classic: Organ', 'Style: Preset'];

const isRegistration = (r) => r.cc === 0x11 || r.cc === 0x23;
const ROWS = {
  panel: [
    row('style', 'Style', 'Style', 0, { options: range(44).map((i) => [i, two(i)]), help: 'The numbers of the messages. The keyboard has 36 preset styles and 8 from disk' }), row('tempo', 'Style', 'Tempo', 0, { g: 1, min: 40, max: 280, def: 120, out: (v) => [v >> 7, v & 127], in: ([a, b]) => a * 128 + b, format: (v) => `${v} BPM` }),
    row('abc', 'Style', 'Accompaniment', 1, list('Off', 'Single Finger', 'Fingered Chord', 'Manual Bass')), pair('ia', 'Style', 'Interactive', 0x24, 0, 'Interactive Accompaniment (IA)'), numbered('part', 'Style', 'Section', 0x24, [[2, 'Verse 1'], [3, 'Verse 2'], [4, 'Chorus 1'], [5, 'Chorus 2']]), pair('solo', 'Style', 'Solo', 0x24, 6),
    { key: 'orch1', group: 'Voices', label: 'Orchestra 1', pc: true, options: VOICES, help: 'By program change, on the MIDI channel' }, voice('orch2', 'Orchestra 2', 2), voice('bass', 'Manual Bass', 3),
    numbered('orch', 'Voices', 'Orchestration', 0x0b, [[1, 'Orchestra 1'], [7, 'Orchestra 1 + 2'], [8, 'Split 2 / 1']]), row('select', 'Voices', 'Part to select', 0x1f, list('Orchestra 1', 'Orchestra 2')), row('hold', 'Voices', 'Orchestra 2 hold', 0x28, ON), pair('velocity', 'Voices', 'Key velocity', 0x0d, 4), row('harmony', 'Voices', 'Harmony', 0x20, list(...HARMONY)), row('kbdPerc', 'Voices', 'Keyboard percussion', 0x21, ON),
    { key: 'volume1', group: 'Volumes', label: 'Orchestra 1', vol: true, def: 100, help: 'Controller 7, on the MIDI channel' }, level('volume2', 'Orchestra 2', 0x1c), level('chord1', 'Chord 1', 0x17), level('chord2', 'Chord 2', 0x1d), level('bassVolume', 'Bass', 0x18), level('rhythmVolume', 'Rhythm', 0x19), level('pedal', 'Expression pedal', 0x1e),
    ...[['panelReg', 'Panel registration', 0x11, range(16).map((i) => [i, `${'AB'[i >> 3]}${(i & 7) + 1}`])], ['voiceReg', 'Voice registration', 0x23, range(10).map((i) => [i, String(i + 1)])]].map(([k, l, cc, options]) => row(k, 'Registrations', l, cc, { options, help: 'Calls it up: the other settings are not known then', resets: (r) => !isRegistration(r) })),
    numbered('pads', 'Pads', 'Pad set', 0x12, [[1, 'Custom 1'], [2, 'Custom 2'], [3, 'Custom 3']]), pair('break', 'Pads', 'Synchro break', 0x12, 6), row('track', 'Sequencer', 'Track', 0x27, { options: range(8).map((i) => [i, String(i + 1)]) }), pair('repeat', 'Sequencer', 'Repeat', 0x26, 0),
  ],
  effects: effects(REVERB_TYPES, EFFECT_TYPES),
};
const bank = {};
const messages = (r, v, ctx) => {
  const c = channel(ctx); if (r.fx) return [];
  return r.pc ? [[0xb0 | c, 0, 0], [0xb0 | c, 32, v < 100 ? 0 : 1], [0xc0 | c, v % 100]] : r.vol ? [[0xb0 | c, 7, v]] : [panel(ctx, r.g, r.cc, ...r.out(v))];
};
const reader = (rows) => (raw, ctx) => {
  const c = channel(ctx), [st, a, b] = raw;
  if (st === (0xb0 | c)) { if (a === 32) bank[c] = b ? 1 : 0; const r = a === 7 && rows.find((x) => x.vol); return r ? [r, b] : null; }
  if (st === (0xc0 | c)) { const r = rows.find((x) => x.pc); return r && a < 100 ? [r, 100 * (bank[c] ?? 0) + a] : null; }
  if (!ofPanel(raw)) return null; const g = raw[4] >> 4, data = Array.from(raw.slice(6, -1));
  if (g === 2) return null; // two settings at once: receive() below
  for (const r of rows) if (r.g === g && r.cc === raw[5]) { const v = r.in(data); if (v !== null) return [r, v]; } return null;
};
const page = (key, o) => liveObject({ key, rows: ROWS[key], messages, read: reader(ROWS[key]), unit: NAME, ...o });
const command = (label, title, ...msgs) => ({ label, title, run: (api) => { for (const m of msgs) api.send(typeof m === 'function' ? m(api.ctx) : m); } });
const main = page('panel', {
  page: 'Panel', icon: '▣', label: 'Panel', cols: 2,
  actions: [command('Start', 'Starts the style', [0xfa]), command('Stop', 'Stops the style', [0xfc]), command('Intro / Fill 1', 'The button INTRO/FILL 1', (c) => panel(c, 0, 3, 1)), command('Intro / Fill 2', 'The button INTRO/FILL 2', (c) => panel(c, 0, 3, 2)), command('Intro / Ending', 'The button INTRO/ENDING', (c) => panel(c, 0, 4, 0)), command('Synchro start', 'The style starts with the first key', (c) => panel(c, 0, 5, 0))],
});
const fx = page('effects', { page: 'Effects', icon: '≋', label: 'Effects', note: 'Type and depth of a part go out together: set both.' });
// An effect message holds a type and a depth: it goes out once the page knows both
{
  const byKey = new Map(fx.params.map((p) => [p.key, p])), rows = ROWS.effects, stem = (r) => r.key.split('.')[0], put = (d, k, v) => byKey.get(k).set(d, v), get = (d, k) => byKey.get(k).get(d), known = (d, k) => d[byKey.get(k).offset] === 1;
  const both = (d, r, ctx) => { const s = stem(r); return known(d, `${s}.type`) && known(d, `${s}.depth`) ? [panel(ctx, 2, r.fx[0], r.fx[1], get(d, `${s}.type`), get(d, `${s}.depth`))] : []; };
  for (const r of rows) byKey.get(r.key).send = (v, ctx, d) => { if (v === UNKNOWN || !d) return []; const n = Uint8Array.from(d); put(n, r.key, v); return both(n, r, ctx); };
  fx.sendAll.build = (d, ctx) => rows.filter((r) => !r.fx[2]).flatMap((r) => both(d, r, ctx));
  fx.receive = (raw, d) => { if (!ofPanel(raw) || raw[4] >> 4 !== 2) return null; const r = rows.find((x) => x.fx[0] === raw[5] && x.fx[1] === raw[6]); if (!r || raw[8] > 9 || raw[7] >= r.options.length) return null; const n = Uint8Array.from(d); put(n, `${stem(r)}.type`, raw[7]); put(n, `${stem(r)}.depth`, raw[8]); return n; };
}

const ask = (ctx, format) => [0xf0, 0x43, 0x20 | dev(ctx), format, 0xf7], own = (raw) => ofPanel(raw) || isDump(raw) || isName(raw), objects = [main, fx];
export default {
  fromDocs: true,
  coverage: 'Works the panel of the PSR-6700 over MIDI (style, tempo, voices, volumes, harmony, registrations, reverb and effects) and follows it. Saves its memories as whole dumps. Made from its manual, not checked on a unit. MIDI cannot ask for a single setting.',
  sysex: { manufacturer: [0x43], deviceIdDefault: 0 }, identity: false, minGap: 10, gapAfter: (raw) => (isDump(raw) ? 200 : 0),
  unitSetup: [
    { name: 'MODE SELECT', value: 'Remote Control', where: '[F13] MIDI, page 1', need: 'the panel messages.', required: true, more: 'It is the normal mode. In the PK Standard Voice mode the accompaniment does not play.' },
    { name: 'Exclusive', value: 'ON', where: '[F13] MIDI, page 5 (MIDI SWITCH 2)', need: 'the panel and the dumps.', required: true },
    { name: 'Receive', value: 'the MIDI channel set here', where: '[F13] MIDI, page 2 (CHANNEL)', need: 'the voice and the volume of Orchestra 1.' },
  ],
  isOwn: own, isRequest: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x43 && raw[2] >> 4 === 2 && raw.length === 5, recognise: (raw) => isDump(raw) || isName(raw),
  describe: (raw) => (isDump(raw) ? partOf(raw) : isName(raw) ? `Version ${raw[16]}.${raw[17]}` : ofPanel(raw) ? 'Panel message' : null),
  libraryItems: (msgs) => { const parts = new Map(); for (const m of msgs) if (isDump(m)) { const k = partOf(m).split(',')[0]; parts.set(k, [...(parts.get(k) ?? []), m]); } return [...parts].map(([label, l]) => ({ key: label, label, name: '', object: null, msgs: l })); },
  sendQuestion: (msgs) => { const l = [...new Set(msgs.filter(isDump).map((m) => partOf(m).split(',')[0]))]; return l.length ? `This replaces on the PSR-6700: ${l.join(', ')}.` : null; },
  requests: [{ label: 'Version', bytes: (ctx) => ask(ctx, 0x7d) }, { label: 'Panel', bytes: (ctx) => ask(ctx, 0x7c) }],
  fullDump: [{ label: 'All memories', bytes: (ctx) => ask(ctx, 0x0a), accept: isDump, expect: (l) => l.some((m) => m[15] === 0x1d), quiet: 4000, timeout: 6000, seconds: 40 }],
  midiNotes: ['Bank LSB 0 chooses the preset voices, 1 the custom voices; program changes 0 to 99 the voice.', 'The rhythm sounds have a receive channel of their own (RhmRcv).', 'Eight more parts can play on channels of their own: [F13] MIDI, page 3.'],
  simulate: () => {
    const state = Object.fromEntries(objects.map((o) => [o.key, o.init()])), dump = (n) => [0xf0, 0x43, 0, 0x0a, 0, 26, ...MARK, n, ...range(16), 0, 0xf7];
    return { state, handle(raw, ctx) {
      if (raw[0] === 0xf0 && raw.length === 5 && raw[2] >> 4 === 2) return raw[3] === 0x0a ? range(30).map(dump) : raw[3] === 0x7c ? [dump(0x20)] : raw[3] === 0x7d ? [[0xf0, 0x43, 0, 0x7d, 0, 16, ...MARK, 0x20, 1, 0, 0, 0, 0, 0, 0, 0xf7]] : [];
      if (raw[0] === 0xf0 && raw[1] !== 0x43) return null; for (const o of objects) state[o.key] = o.receive(raw, state[o.key], ctx) ?? state[o.key]; return [];
    } };
  },
  objects,
};
