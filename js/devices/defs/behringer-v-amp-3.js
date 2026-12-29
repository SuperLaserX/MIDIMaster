// Behringer V-Amp 3: every setting is one controller (manual p. 14-17), and controller 80 with the value 80 asks for all of them. The
// layout of its SysEx dump is not in the manual, and a dump writes over every preset: no SysEx is sent. fromDocs.
// See docs/devices/behringer-v-amp-3.md.

import { liveTable, messages, names, steps, chan, CENTER } from './cc-live.js';
import { GTR_CABS, GTR_FX, REVERBS } from './behringer-vamp-format.js';
import { fxGenerator } from './fx-generator.js';
import { vamp3Translator } from './behringer-v-amp-3-translate.js';

const NAME = 16, PRESETS = 125;
/** The two tables of the manual, in the order of the AMPS knob, and the speaker that comes with each. */
export const AMPS = ['Tube Pre', 'Classic Clean', 'Clean V-Amp', 'Black Twin', 'American', 'Deluxe Blues', 'Brit Blues', 'Custom Blues', 'NuMetal Gain', 'Savage Beast', 'Brit Hi Gain', 'Ultrazonic', 'Rock 59SL', 'Hibrit 100', 'Amber 120', 'Brit Classic',
  'Small Combo', 'Tweed Combo', 'Calif Clean', 'Custom Clean', 'Fuzz Box', 'V-Amp Drive', 'V-Crunch', 'Brit Classic 50 W', 'NuMetal HD', 'Custom Hi Gain', 'Modern Hi Gain', 'Ultimate Plus', 'Brit Class A', 'Custom Class A', 'Class A Norm', 'Brit Class A 15 W', 'Preamp Bypass'];
export const AMP_CABS = [0, 8, 15, 8, 2, 5, 12, 12, 15, 15, 12, 15, 15, 15, 12, 15, 1, 1, 15, 5, 14, 15, 15, 10, 15, 15, 15, 15, 11, 12, 11, 6, 0];
/** Effect blocks: name, then its settings (null: not used). A star: 64 is the middle. */
export const PRE = [['Off'], ['Compressor', 'Sense', 'Attack'], ['Auto wah', 'Depth', 'Speed', 'Base frequency*', 'Character']];
export const DELAYS = ['Delay', 'Echo', 'Ping pong'];
export const POST = [['Rotary', 'Speed', 'Depth'], ['Phaser', 'Speed', 'Depth', 'Feedback*'], ['Tremolo', 'Speed'], ['Chorus, mono', 'Speed', 'Depth'], ['Chorus, stereo', 'Speed', 'Depth'], ['Flanger, mono', 'Speed', 'Depth', 'Feedback*'], ['Flanger, stereo', 'Speed', 'Depth', 'Feedback*']];

const R = (group, key, label, cc, more = {}) => ({ key, group, label, cc, help: `CC ${cc}`, ...more });
const pick = (group, key, label, cc, texts, more) => R(group, key, label, cc, { options: names(...texts), ...more });
const onoff = (group, key, label, cc, more) => R(group, key, label, cc, { ...steps([0, 'Off'], [127, 'On']), control: 'switch', ...more });
const ms = { format: (v) => `${(v * 0.128).toFixed(1)} ms`, parse: (t) => { const m = /(\d+(?:[.,]\d+)?)/.exec(t); return m ? Math.round(Number(m[1].replace(',', '.')) / 0.128) : null; } };
const blocks = (group, prefix, type, first, count, table) => Array.from({ length: count }, (_, i) => R(group, `${prefix}${i + 1}`, `Setting ${i + 1}`, first + i, { def: 64, block: [type, table, i + 1] }));

export const PRESET_ROWS = [
  pick('Amp', 'amp', 'Amp', 61, AMPS, { def: 1, help: 'CC 61. The speaker stays as it is' }), pick('Amp', 'cab', 'Speaker', 23, GTR_CABS, { def: 8 }), R('Amp', 'gain', 'Gain', 12, { def: 40 }), R('Amp', 'volume', 'Volume', 16, { def: 100 }), onoff('Amp', 'drive', 'Drive', 26, { help: 'CC 26: from clean to distorted' }), R('Amp', 'gate', 'Noise gate', 25, { max: 15, help: 'CC 25: 0 is off' }),
  R('Tone', 'bass', 'Bass', 15, { def: 64 }), R('Tone', 'mid', 'Mid', 14, { def: 64 }), R('Tone', 'treble', 'Treble', 13, { def: 64 }), R('Tone', 'presence', 'Presence', 17),
  pick('Effect', 'fx', 'EFFECTS knob', 60, GTR_FX, { help: 'CC 60: the effect that the knob and TAP on the unit control. It changes no setting here' }), onoff('Effect', 'fxOn', 'Effects', 21, { help: 'CC 21: all the effect blocks' }), R('Effect', 'wah', 'Wah', 27, { help: 'CC 27: 0 is off, 1 to 127 the position of the pedal' }),
  pick('Before the amp', 'pre', 'Type', 44, PRE.map((t) => t[0]), { relayout: true }), ...blocks('Before the amp', 'pre', 'pre', 45, 4, PRE),
  pick('Delay', 'delay', 'Type', 49, DELAYS), R('Delay', 'delayMix', 'Mix', 54), { key: 'delayTime', group: 'Delay', label: 'Time', cc2: [50, 51], max: 117 * 128 + 127, def: 3125, ...ms, help: 'CC 50 and 51, up to 1933 ms' }, R('Delay', 'delayFb', 'Feedback', 53, { def: 32 }), R('Delay', 'spread', 'Spread', 52),
  pick('After the amp', 'post', 'Type', 55, POST.map((t) => t[0]), { def: 4, relayout: true }), R('After the amp', 'postMix', 'Mix', 59), ...blocks('After the amp', 'post', 'post', 56, 3, POST),
  onoff('Reverb', 'send', 'Reverb', 22), pick('Reverb', 'reverb', 'Type', 24, REVERBS), R('Reverb', 'revMix', 'Mix', 18),
];
const NAME_KEYS = Array.from({ length: NAME }, (_, i) => `name${i}`), PLACE = PRESET_ROWS.length;
export const UNIT_ROWS = [
  pick('Outputs', 'config', 'Configuration', 84, ['Studio 1 (S1)', 'Studio 2 (S2)', 'Live 1 (L1)', 'Live 2 (L2)', 'Live 3 (L3)'], { help: 'CC 84. With headphones the unit uses S1' }),
  ...[['Treble', 85], ['Mid', 86], ['Bass', 87]].map(([l, cc]) => R('Live EQ', `eq${l}`, l, cc, { ...CENTER, help: `CC ${cc}. Works in Live 1 to 3` })),
  R('Tuner', 'tunerVolume', 'Bypass volume', 82, { help: 'CC 82: the volume while the tuner is on' }), R('Tuner', 'tunerPitch', 'Center frequency', 83, { min: 25, max: 55, def: 40, format: (v) => `${400 + v} Hz`, parse: (t) => { const m = /(\d+)/.exec(t); return m ? Number(m[1]) - (Number(m[1]) > 127 ? 400 : 0) : null; } }),
];

const strip = ({ block, ...r }) => { void block; return r; };
const P = liveTable([...PRESET_ROWS.map(strip), ...NAME_KEYS.map((key, i) => ({ key, group: 'Name', label: `Name ${i + 1}`, cc: 81, min: 32, max: 127, def: 32, hidden: true }))]), U = liveTable(UNIT_ROWS), BLOCK = new Map(PRESET_ROWS.filter((r) => r.block).map((r) => [r.key, r.block]));
/** The name: controller 81 with 0-15 sets the place, with 32-127 the character there. */
const character = (d, i, ctx) => [[0xb0 | chan(ctx), 81, i], [0xb0 | chan(ctx), 81, P.get(d, NAME_KEYS[i])]];
P.params = P.params.map((p) => {
  const i = NAME_KEYS.indexOf(p.key), b = BLOCK.get(p.key); if (i >= 0) return { ...p, send: (_v, ctx, d) => character(d, i, ctx) }; if (!b) return p;
  return { ...p, dynamic: (d) => { const t = b[1][P.get(d, b[0])]?.[b[2]]; if (!t) return { hidden: true }; const mid = t.endsWith('*'); return { label: mid ? t.slice(0, -1) : t, format: mid ? CENTER.format : undefined, parse: mid ? CENTER.parse : undefined, help: `CC ${P.byKey.get(p.key).cc}${mid ? '. 0 is the middle' : ''}` }; } };
});
const nameOf = (d) => NAME_KEYS.map((k) => { const c = P.get(d, k); return c < 127 ? String.fromCharCode(c) : ' '; }).join('').trimEnd();
const putName = (d, text) => { const t = String(text ?? '').padEnd(NAME); NAME_KEYS.forEach((k, i) => P.set(d, k, t.charCodeAt(i) & 127)); return d; };
const sendName = (d, ctx, before) => NAME_KEYS.flatMap((k, i) => (before && P.get(d, k) === P.get(before, k) ? [] : character(d, i, ctx)));

/** What the unit sends, into the preset: also 19 and 20 (the AMPS and EFFECTS knobs, which set more than one thing) and the name. */
function reader() {
  const one = liveTable(PRESET_ROWS.map(strip)).receiver(); let at = 0;
  return (raw, d, ctx) => {
    if ((raw[0] & 0xf0) !== 0xb0 || (raw[0] & 15) !== chan(ctx)) return null;
    const [, c, v] = raw, o = Uint8Array.from(d);
    if (c === 81) { if (v < NAME) { at = v; return null; } if (v < 32 || at >= NAME) return null; P.set(o, NAME_KEYS[at++], v); return o; }
    if (c === 19) { const a = Math.min(v, 32); P.set(o, 'amp', a); P.set(o, 'cab', AMP_CABS[a]); return o; }
    if (c === 20) { P.set(o, 'fx', v); return o; }
    const got = one(raw, d.subarray(0, 2 * PLACE), ctx); if (!got) return null; o.set(got); return o;
  };
}
const ASK = (ctx) => [0xb0 | chan(ctx), 80, 80];
/** Asks for all controllers; done 300 ms after the last one. */
async function readAll(api, table, hear) {
  let data = Uint8Array.from(api.data), count = 0, last = Date.now(); const start = last;
  const off = api.g.transport.on('midi', (raw) => { if ((raw[0] & 0xf0) !== 0xb0) return; last = Date.now(); const next = hear(raw, data, api.ctx); if (next) { data = next; count++; } });
  try { api.send(ASK(api.ctx)); while (Date.now() - start < 4000 && Date.now() - last < (count ? 300 : 2000)) await new Promise((r) => { setTimeout(r, 50); }); } finally { off?.(); }
  if (!count) throw new Error('No answer. On the unit: MIDI OUT, not THRU, and the same MIDI channel as here.');
  return data;
}
export const presetLabel = (n) => `${Math.floor(n / 5) + 1}${'ABCDE'[n % 5]}`;
const presetData = (d, ctx) => PRESET_ROWS.map((r) => P.byKey.get(r.key)).flatMap((r) => messages(r, P.get(d, r.key), chan(ctx)));
const layout = (t) => t.groups.filter((g) => g !== 'Name').map((group) => ({ group })), LAYOUT = layout(P);

export default {
  coverage: 'The preset that plays (amp, speaker, all its effects, name) and the settings of the unit, read and set with controllers. Built from the manual, not checked with the unit\'s own program or on hardware. The editor cannot read or store the 125 presets: the layout of the SysEx dump is not published.',
  fromDocs: true, deviceId: false, identity: false, keyboard: false,
  unitSetup: [
    { name: 'MIDI OUT/THRU', value: 'OUT (the TAP LED is off)', where: 'EDIT mode, button A (MIDI), then TAP', need: 'answers from the unit.', required: true, more: 'Set to THRU, the unit only passes on what it receives.' },
    { name: 'MIDI channel', value: 'the channel selected here', where: 'EDIT mode, button A (MIDI), then BANK UP and DOWN', need: 'everything this editor sends.', required: true },
  ],
  minGap: 3, recognise: () => false, isOwn: () => false, requests: [],
  simulate: () => {
    const st = { data: P.init(), unit: U.init() }, hear = reader(), unit = U.receiver(), ctx = { channel: 0 };
    putName(st.data, 'Demo');
    return { state: st, handle(m) {
      if (m[0] === 0xf0) return m[1] === 0x7e || m[1] === 0x7f ? [] : null;
      if (m[0] === 0xb0 && m[1] === 80 && m[2] === 80) return [...presetData(st.data, ctx), ...sendName(st.data, ctx), ...U.all(st.unit, ctx)].map((x) => Uint8Array.from(x));
      st.data = hear(m, st.data, ctx) ?? st.data; st.unit = unit(m, st.unit, ctx) ?? st.unit; return [];
    } };
  },
  objects: [
    P.object({
      key: 'preset', page: 'Preset', icon: '◆', label: 'Preset', params: P.params, receive: reader(), name: nameOf, layout: LAYOUT, cols: 4, autoLoad: true, fetchOnOpen: true, fetch: (api) => readAll(api, P, reader()),
      nameField: { length: NAME, get: nameOf, set: putName, send: sendName, keys: NAME_KEYS, help: 'The unit keeps the name but has no display for it' },
      note: 'The two effect blocks and the delay can be combined freely here; the EFFECTS knob has 16 fixed sets. To keep a preset, hold a preset button on the unit for 2 seconds.',
      sendAll: { label: 'Send to the V-Amp 3', title: 'Sends the whole preset (heard at once, not stored on the unit)', memory: false, build: (d, ctx) => [...presetData(d, ctx), ...sendName(d, ctx)] },
      actions: [
        { label: 'Init', title: 'Start from a plain preset (not sent until you change something or press Send)', run: (api) => api.setData(P.init()) },
        { label: 'Select a preset...', title: 'Selects a preset on the unit and reads it', run: async (api) => {
          const f = await api.form('Select a preset', [{ key: 'n', label: 'Preset', type: 'select', value: '0', options: Array.from({ length: PRESETS }, (_, i) => ({ value: String(i), label: presetLabel(i) })) }], 'Select', 'Changes to the preset that plays are lost if you did not store them on the unit.');
          if (!f) return; api.send([0xc0 | chan(api.ctx), Math.max(0, Math.min(PRESETS - 1, Number(f.n) || 0))]); await new Promise((r) => { setTimeout(r, 300); }); api.setData(await readAll(api, P, reader()));
        } },
      ],
      generator: fxGenerator({ params: P.params, layout: LAYOUT, alg: ['pre', 'delay', 'post'], label: 'Effect types' }), patchKinds: ['effect'], ...vamp3Translator({ P, nameOf, putName }),
    }),
    U.object({ key: 'unit', page: 'Unit', icon: '⚙', label: 'Unit settings', mainlib: false, autoLoad: false, fetchOnOpen: true, fetch: (api) => readAll(api, U, U.receiver()), note: 'These settings are for all presets.' }),
  ],
  midiNotes: ['Program changes 1 to 125 select the presets 1A to 25E, 128 the tuner.', 'A SysEx dump sent to the unit writes over its presets. This editor sends none.'],
  _test: { P, U, reader, nameOf, putName, presetData, ASK },
};
