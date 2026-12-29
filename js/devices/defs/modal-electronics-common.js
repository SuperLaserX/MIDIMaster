// Modal Electronics: Argon8, Cobalt8, Cobalt5S, CRAFTsynth 2.0 and SKULPT. Every setting is one controller, 0-127, on the unit's channel; the
// units send the same controllers from their knobs and answer no request. Built from the manuals' charts: fromDocs.
// See docs/devices/modal-electronics.md. The numbers are the same on all five where they have the same setting.

import { liveTable, steps, SWITCH, CENTER, chan } from './cc-live.js';
import { modalTranslator } from './modal-electronics-translate.js';

/** The manuals of CRAFTsynth and SKULPT: 63 is zero. */
export const FROM63 = { def: 63, format: (v) => (v > 63 ? `+${v - 63}` : String(v - 63)), parse: (t) => { const m = /^\s*([+-]?\d+)\s*$/.exec(t); return m ? Number(m[1]) + 63 : null; } };
/** A list spread evenly over 0-127, as all the lists are that the manuals give with their values. */
export const evenly = (...names) => steps(...names.map((t, i) => [Math.ceil((i * 128) / names.length), t]));
export const row = (key, section, group, label, cc, more = {}) => ({ key, section, group, label, cc, ...more });
export const onoff = (key, section, group, label, cc, more = {}) => row(key, section, group, label, cc, { ...SWITCH, ...more });
/** A choice that the manual names without its values: typed, not turned. */
export const TYPED = { control: 'number' };
const FADER = { control: 'fader' };
const SCREEN = 'The screen of the unit shows the name';
export const SPREAD = steps([0, 'Unison'], [64, 'Major'], [71, 'Minor'], [78, 'Major 6th'], [85, 'Sus 4th'], [92, '5ths'], [99, '5th + octave'], [106, 'Octaves +1 +2'], [113, 'Octaves +1 -1'], [120, 'Octaves -1 -2']);
const spreadName = (v) => SPREAD.options.reduce((b, [n, t]) => (n <= v ? t : b), '');
/** Spread: 0-63 the width of the unison, above it a chord. */
export const spreadRow = (section, group) => row('osc.spread', section, group, 'Spread', 20, { format: (v) => (v < 64 ? `Unison ${v}` : `${v} ${spreadName(v)}`), parse: (t) => { const m = /(\d+)/.exec(t); return m ? Number(m[1]) : null; }, help: 'Up to 63 the width of the unison, from 64 chords' });
const EG_TYPES = evenly('Expo', 'Snappy', 'Soft', 'Linear', 'Expo Long', 'Snappy Long', 'Soft Long', 'Linear Long');
const LFO_MODES = steps([0, 'Retrigger'], [42, 'Free'], [84, 'Single']);
/** Three envelopes. big: the models with envelope types; mid: how the unit counts its depths. */
export const envelopes = ({ big, mid = CENTER, amp = mid, mod = true }) => [['feg', 'Filter envelope', 22, 32, 'Amount', 81], ['aeg', 'Amp envelope', 26, 51, big ? 'Depth' : 'Amount', 80], ['meg', 'Mod envelope', 43, 49, big ? 'Depth' : 'Amount', 82]].flatMap(([k, group, cc, amount, name, type]) => [
  ...['Attack', 'Decay', 'Sustain', 'Release'].map((label, i) => row(`${k}.${label.toLowerCase()}`, 'env', group, label, cc + i, { def: [0, 50, 100, 20][i], ...FADER })),
  ...(k === 'meg' && !mod ? [] : [row(`${k}.amount`, 'env', group, name, amount, k === 'aeg' ? { ...amp, def: 127 } : k === 'meg' ? { ...mid, def: 127 } : mid)]),
  ...(big ? [row(`${k}.type`, 'env', group, 'Type', type, { ...EG_TYPES })] : []),
]);
/** One LFO; its numbers are not in line. */
export const lfo = (n, { rate, depth, shape, sync, mode }, more = {}) => [
  row(`lfo${n}.rate`, 'lfo', `LFO ${n}`, 'Rate', rate, { def: 64, ...more.rate }), row(`lfo${n}.depth`, 'lfo', `LFO ${n}`, 'Depth', depth, { def: 127, ...more.depth }), row(`lfo${n}.shape`, 'lfo', `LFO ${n}`, 'Shape', shape, more.shape),
  ...(sync ? [onoff(`lfo${n}.sync`, 'lfo', `LFO ${n}`, 'MIDI sync', sync)] : []), ...(mode ? [row(`lfo${n}.mode`, 'lfo', `LFO ${n}`, 'Mode', mode, LFO_MODES)] : []),
];
export const LFO1 = { rate: 36, depth: 37, shape: 39, sync: 52, mode: 56 }, LFO2 = { rate: 47, depth: 48, shape: 50, sync: 54, mode: 57 };
/** Eight mod slots. source / dest: the first controller of each; without a source the slots have fixed ones. */
export const slots = ({ source, dest, mid = CENTER, max = 127, sources, dests, fixed }) => Array.from({ length: 8 }, (_, i) => i).flatMap((i) => [
  ...(source ? [row(`slot${i + 1}.source`, 'mod', 'Mod slots', `${i + 1}: source`, source + i, { max: sources.max ?? 127, ...TYPED, help: sources.help })] : []),
  row(`slot${i + 1}.dest`, 'mod', 'Mod slots', fixed ? `${fixed[i]}: destination` : `${i + 1}: destination`, dest + i, { max, ...TYPED, help: dests }),
  row(`slot${i + 1}.depth`, 'mod', 'Mod slots', fixed ? `${fixed[i]}: depth` : `${i + 1}: depth`, 88 + i, mid),
]);

/** What the two Cobalts and the Argon8 have alike. fx3: three effect slots, an audio input, a sequence chord (not the Cobalt5S). */
export const bigCommon = ({ sources, dests, filters, fx3 }) => [
  row('flt.cutoff', 'flt', 'Filter', 'Cutoff', 34, { def: 127 }), row('flt.reso', 'flt', 'Filter', 'Resonance', 35), row('flt.morph', 'flt', 'Filter', 'Morph', 33, { help: 'From low pass to the last shape of the filter type' }), row('flt.type', 'flt', 'Filter', 'Type', 42, evenly(...filters)),
  row('voice.mode', 'voice', 'Voice', 'Voice mode', 9, { ...TYPED, help: `Mono, Poly, Unison${fx3 ? ', Stack' : ''}. ${SCREEN}` }), row('voice.glide', 'voice', 'Voice', 'Glide', 5, { ...CENTER, help: 'Above the middle always, below it only from a held note' }), row('voice.octave', 'voice', 'Voice', 'Octave', 40, { def: 64, ...TYPED, help: SCREEN }), row('voice.gain', 'voice', 'Voice', 'Patch gain', 119, { def: 64 }),
  ...envelopes({ big: true }),
  ...slots({ source: 100, dest: 108, sources: { help: `In the manual: ${sources}. ${SCREEN}` }, dests: `${dests} destinations. ${SCREEN}` }),
  onoff('arp.on', 'arp', 'Arpeggiator', 'Arpeggiator', 58), row('arp.division', 'arp', 'Arpeggiator', 'Division', 61, { def: 64, ...TYPED, help: SCREEN }), row('arp.octave', 'arp', 'Arpeggiator', 'Octaves', 59, { ...TYPED, help: SCREEN }), row('arp.direction', 'arp', 'Arpeggiator', 'Direction', 60, { ...TYPED, help: SCREEN }), row('arp.swing', 'arp', 'Arpeggiator', 'Swing', 78, CENTER), row('arp.gate', 'arp', 'Arpeggiator', 'Gate', 53, { def: 64 }),
  row('seq.length', 'arp', 'Sequencer', 'Length', 67, { live: true, ...TYPED, help: SCREEN }), row('seq.quantise', 'arp', 'Sequencer', 'Quantise', 79, { live: true, ...TYPED, help: 'Step length of a step sequence' }), onoff('seq.mute', 'arp', 'Sequencer', 'Mute notes', 68, { live: true }), onoff('seq.hold', 'arp', 'Sequencer', 'Hold step', 70, { live: true }), onoff('seq.loop', 'arp', 'Sequencer', 'Loop', 71, { live: true, help: 'On sets the start of the loop, Off its end' }),
  row('perf.volume', 'voice', 'Performance', 'Main volume', 7, { def: 100, live: true }), row('perf.transpose', 'voice', 'Performance', 'Transpose', 75, { ...CENTER, live: true, help: SCREEN }),
  onoff('fx.sync', 'fx', 'Effects', 'Delay on MIDI clock', 55),
  ...(fx3 ? [row('fx.amount', 'fx', 'Effects', 'Effects amount', 73, { def: 127, help: 'The levels and types of the three effects have no controller' }), row('fx.mode', 'fx', 'Effects', 'Delay mode', 41, evenly('Colour', 'Clean', 'Long')), onoff('perf.chord', 'voice', 'Performance', 'Chord', 96, { live: true }), row('perf.audio', 'voice', 'Performance', 'Audio input level', 83, { live: true })] : []),
];

const LABELS = { osc: 'Oscillators', flt: 'Filter', env: 'Envelopes', lfo: 'LFOs', mod: 'Modulation', fx: 'Effects', arp: 'Arpeggiator and sequencer', voice: 'Voice' };
/** Units with banks take controller 0 first. */
export function select(ctx, n, banked) { const ch = chan(ctx); return banked ? [[0xb0 | ch, 0, Math.floor(n / 100)], [0xc0 | ch, n % 100]] : [[0xc0 | ch, n]]; }

/** A definition. kind: the id's own facts for the translator; patches: how many; banked: 100 to a bank; never: controllers that erase. */
export function modal({ id, name, rows, patches, banked = false, never, where, more, coverage, actions = [], notes = [], labels = {}, traits }) {
  const T = liveTable(rows.map(({ live: _, ...r }) => r)), stored = rows.filter((r) => !r.live).map((r) => T.byKey.get(r.key)), sections = Object.keys(LABELS).filter((k) => rows.some((r) => r.section === k)).map((key) => ({ key, label: labels[key] ?? LABELS[key] }));
  const base = T.object({}), one = T.receiver();
  // 84-87 move all three envelopes at once
  const receive = (raw, d, ctx) => {
    if ((raw[0] & 0xf0) !== 0xb0 || raw[1] < 84 || raw[1] > 87) return one(raw, d, ctx);
    if ((raw[0] & 15) !== chan(ctx)) return null;
    const o = Uint8Array.from(d), stage = ['attack', 'decay', 'sustain', 'release'][raw[1] - 84]; for (const k of ['feg', 'aeg', 'meg']) T.set(o, `${k}.${stage}`, raw[2]); return o;
  };
  return {
    coverage: `${coverage} Built from the manual, not checked with the unit's own program or on hardware. MIDI cannot read a patch.`,
    fromDocs: true, deviceId: false, identity: false, neverCC: never,
    unitSetup: [{ name: 'MIDI channel', value: 'the channel selected here', where, need: 'everything this editor sends.', required: true, more }],
    minGap: 2, recognise: () => false, isOwn: () => false, simulate: () => { const s = T.simulate(); return { state: s.state, handle: (m) => { const o = receive(m, s.state.data, { channel: 0 }); if (o) { s.state.data = o; return []; } return s.handle(m); } }; }, requests: [],
    objects: [{
      ...base, key: 'patch', page: 'Patch', icon: '◆', label: 'Patch', sections, receive,
      layout: T.groups.map((group) => (group === 'Mod slots' ? { group, wide: true, rows: Array.from({ length: 8 }, (_, i) => ({ label: String(i + 1), keys: rows.filter((r) => r.key.startsWith(`slot${i + 1}.`)).map((r) => r.key) })) } : { group })),
      note: `MIDI cannot read a patch, so the page starts from Init: a change sends that setting alone, and the page follows the knobs. Save patches on the ${name}, or here in the Head Library.`,
      sendAll: { label: `Send to the ${name}`, title: 'Sends the whole patch (heard at once, not saved on the unit)', memory: false, build: (d, ctx) => T.all(d, ctx, stored) },
      actions: [
        { label: 'Init', title: 'Start from a plain patch (not sent until you change something or press Send)', run: (api) => api.setData(T.init()) },
        { label: 'Select a patch...', title: 'Selects a stored patch. The page does not follow', run: async (api) => {
          const f = await api.form('Select a patch', [{ key: 'n', label: 'Patch', type: 'select', value: '0', options: Array.from({ length: patches }, (_, i) => ({ value: String(i), label: String(banked ? i : i + 1) })) }], 'Select', 'What you have not saved on the unit is lost.');
          if (f) for (const m of select(api.ctx, Math.max(0, Math.min(patches - 1, Number(f.n) || 0)), banked)) api.send(m);
        } }, ...actions,
      ],
      generator: true, ...modalTranslator({ id, T, ...traits }),
    }],
    midiNotes: ['The unit takes one channel, or all with Omni on.', ...notes], _test: { T, rows, stored },
  };
}
