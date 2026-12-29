// Twisted Electrons hapiNES L (firmware R10): the NES chip's two squares, triangle and noise with a sequencer of 16 patterns.
// Patterns and settings go over its USB serial port (the USB link: -link.js, -page.js, format in -data.js), notes and 24 controls
// over MIDI; it has no SysEx. All of it is from the unit's own program, run in an emulator (docs/devices/twisted-electrons-hapines.md).
import { toast, confirmDialog } from '../../core/ui/dom.js';
import * as H from './twisted-electrons-hapines-data.js';
import { linkOf, ready, linkAvailable } from './twisted-electrons-hapines-link.js';
import { completeDump, linkPage, FILES, placeName } from './twisted-electrons-hapines-page.js';

const { upTo, SET, PART_NAMES } = H, FAMILY = 'twisted-electrons-hapines', ch = (ctx) => (ctx?.channel ?? 0) & 15, ON_OFF = [[0, 'Off'], [1, 'On']];
const editors = new WeakMap(), editorOf = (ctx) => (ctx?.data ? editors.get(ctx.data) ?? null : null); // an editor's objectData -> the editor
const live = (g) => (g && linkOf(g).open ? linkOf(g) : null);
let warned = 0;
/** The link for a change made on the page; without it the change stays here, and the page says so once in a while. */
function linked(ctx) { const g = editorOf(ctx), L = live(g); if (!L && g && Date.now() - warned > 30000) { warned = Date.now(); toast('Changes stay here until the USB link is connected (USB link page).', 'info', 5000); } return L; }
const over = (ctx, what, f) => { const g = editorOf(ctx); if (g) ready(g).then((L) => f(L, g)).catch((err) => { if (err.code !== 'none') g.error(err, what); }); return []; };
const liveLink = (key) => (g) => { const L = live(g); return L ? { step: (from, to) => L.change(key, from, to) } : null; };
let shown = null; const notLive = () => !live(shown);

// ------------------------------------------------------------------ patterns
const PITCH = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'].map((n, i) => [i, n]), HITS = [[0, '1'], [1, '2'], [2, '3'], [3, '4']];
const SOUNDS = upTo(H.DRUMS).map((v) => [v, v === H.DRUMS - 1 ? 'Random' : String(v + 1)]);
/** One lane of a part: field(s) of its steps. */
const lane = (part, key, label, options, read, fields) => upTo(H.STEPS).map((i) => ({
  key: `${key}${part}_${i + 1}`, label: `Step ${i + 1} ${label}`, group: PART_NAMES[part], min: 0, max: options.length - 1, options, at: { part, i, fields },
  get: (d) => read(H.readStep(d, part, i)), set: (d, v) => H.writeStep(d, part, i, { ...H.readStep(d, part, i), ...fields(v) }),
}));
const plain = (key) => [(s) => s[key], (v) => ({ [key]: v })];
const patternParams = [
  { key: 'length', label: 'Length', group: 'Pattern', get: H.lengthOf, set: H.setLength, min: 2, max: H.STEPS, unit: ' steps', relayout: true, help: 'All four parts have this length.' },
  ...[0, 1, 2].flatMap((p) => [...lane(p, 'pitch', 'Pitch', PITCH, ...plain('note')), ...lane(p, 'octave', 'Octave', upTo(5).map((v) => [v, String(v + 1)]), ...plain('octave')), ...lane(p, 'rest', 'Rest', ON_OFF, ...plain('rest')), ...lane(p, 'slide', 'Slide', ON_OFF, ...plain('slide')), ...lane(p, 'hits', 'Hits', HITS, ...plain('repeat'))]),
  ...lane(3, 'sound', 'Sound', SOUNDS, (s) => s.octave * 12 + s.note, (v) => ({ note: v % 12, octave: Math.floor(v / 12) })), ...lane(3, 'rest', 'Rest', ON_OFF, ...plain('rest')), ...lane(3, 'hits', 'Hits', HITS, ...plain('repeat')),
];
const NOTES = 'Rest is silent. Slide glides into the step. Hits plays the note more than once in the step.', lanes = { height: 54, end: (d) => H.lengthOf(d) };
const pattern = {
  key: 'pattern', page: 'Patterns', icon: '▦', label: 'Pattern', size: H.OBJECT_SIZE, init: () => H.initPattern(), params: patternParams, cols: 1, needs: 'link', mainlib: false, name: () => '',
  get notLive() { return notLive(); }, liveLink: liveLink('pattern'),
  layout: [{ group: 'Pattern' }, ...PART_NAMES.map((group) => ({ group, wide: true }))],
  groupInfo: { ...Object.fromEntries(PART_NAMES.slice(0, 3).map((n) => [n, { wide: true, note: NOTES, steps: lanes }])), Drums: { wide: true, note: 'Sound is one of 59 noises, or Random. Rest is silent. Hits plays the sound more than once in the step.', steps: lanes } },
  // (its flash store holds 255 pairs of bytes a part and a part has 256: the last pair is refused, traced and seen in the emulator)
  note: (_ctx, g) => `${placeName(g?.objectData?.pattern?.[H.PLACE] ?? 0)}. ${g?.objectData?.pattern?.[H.PLACE] === H.PATTERNS - 1 ? 'The unit forgets the octave and hits of steps 15 and 16 of this pattern when it is switched off: a fault of its firmware R10. ' : ''}${live(g) ? 'The unit takes each change at once and stores it when it stands still.' : 'Works over the USB link: connect it on the USB link page.'}`,
  fetchOnOpen: false,
  fetch: async ({ g, data }) => { const was = live(g), L = await ready(g); await L.dump(); return L.patternAt(was && data ? data[H.PLACE] : L.now.pattern); },
  sendParam: (p, _v, d, ctx) => { const L = linked(ctx); if (L) { if (p.at) L.step(d[H.PLACE], p.at.part, p.at.i, p.at.fields(p.get(d))); else L.length(d[H.PLACE], d); } return null; },
  sendAll: { label: 'Send', title: 'Replace the pattern of this number in the unit', needs: 'link', question: (d) => `Replace ${placeName(d[H.PLACE]).toLowerCase()} in the unit? What it holds now is lost there; the copy of this session stays in the Branch Library.`, build: (d, ctx) => over(ctx, 'Send', async (L) => { if (!(await L.pattern(Uint8Array.from(d)))) throw new Error('The unit did not keep the pattern. Send it again.'); toast('Sent and read back.', 'good', 2000); }) },
  toSyx: null,
  slots: {
    label: 'Patterns', banks: [[0, 'Patterns 1-16']], count: H.PATTERNS, slotLabel: (_b, i) => placeName(i), writable: () => true, scannable: () => false, needs: 'link', recallNeeds: 'link', storeNeeds: 'link', recall: () => [],
    note: 'The patterns have no names. Edit reads a pattern. Play makes it the only pattern in the chain. While the unit plays, it changes at the end of its pattern.',
    fetch: async ({ g }, _b, i) => { const L = await ready(g); await L.dump(); return L.patternAt(i); },
    play: async ({ g }, _b, i) => { const L = await ready(g); if (L.chained && !(await confirmDialog('Play', `The unit holds a chain of patterns. Playing ${placeName(i).toLowerCase()} replaces that chain, and the unit stores this. Play it?`, 'Play', true))) return; await L.select(i); },
    store: (_b, i, ctx, d) => { const g = editorOf(ctx); if (g) { const x = Uint8Array.from(d); x[H.PLACE] = i; const L = linkOf(g), job = ready(g).then(() => L.pattern(x)); L.stores = { i, job }; job.then((ok) => { if (ok) g.setObjectData('pattern', x, { fromUnit: true }); }, () => {}); } return []; },
    stored: async ({ g }, _b, i, d) => { const L = linkOf(g), s = L.stores; if (s?.i === i) { L.stores = null; return s.job; } const m = H.patternOf(await L.dump(), i); return H.clean(d.subarray(0, H.PATTERN_SIZE)).every((v, k) => v === m[k]); },
    storeQuestion: (_b, i) => `Store in ${placeName(i).toLowerCase()} of the unit? What it holds is replaced.`,
  },
  actions: [{ label: 'Init', title: 'An empty pattern of 16 steps on this page only; Send stores it', run: (api) => api.setData(H.initPattern(api.data?.[H.PLACE] ?? 0)) }],
};

// ------------------------------------------------------------------ settings
const chords = [[0, 3], [0, 3, 7], [0, 3, 7, 12], [0, 3, 7, 12, 15], [0, 3, 7, 12, 15, 19], [0, 3, 7, 12, 15, 19, 24], [0, 7], [0, 12, 24], [0, 4], [0, 4, 7], [0, 4, 7, 12], [0, 4, 7, 12, 16], [0, 4, 7, 12, 16, 19], [0, 4, 7, 12, 16, 19, 24], [0, 4], [0, 12, 24, 28]];
export const ARPS = chords.map((c, i) => [i, `${i + 1}: ${c.join(' ')}`]);
/** One setting (4 bits); shown value = up(stored), cc: the control that makes it heard at once, with its value. */
const one = (i, key, label, group, more = {}) => { const { up = (v) => v, down = (v) => v, ...rest } = more; return { key, label, group, stores: [i], get: (d) => up(H.setting(d, i)), set: (d, v) => H.putSetting(d, i, down(v)), ...rest }; };
const sw = (i, key, label, group, cc, help) => one(i, key, label, group, { options: ON_OFF, control: 'switch', ...(cc ? { cc: [cc, (v) => (v ? 127 : 0)] } : {}), help });
const decay = (i, key, part, cc) => one(i, key, `Decay, ${part}`, 'Sound', { min: 0, max: 15, cc: [cc, (v) => 127 - v * 8] });
const LATER = 'Counts after the unit is switched off and on.';
/** "120", "120 BPM" or "200 ms" as the step time of the unit (1/512 s). */
const readTime = (t) => { const bpm = /([\d.]+)\s*bpm/i.exec(t), ms = /([\d.]+)\s*ms/i.exec(t), n = Number((bpm ?? ms ?? /([\d.]+)/.exec(t))?.[1]); return n > 0 ? Math.max(50, Math.min(255, Math.round(!bpm && ms ? n * 0.512 : 7680 / n))) : null; };
const settingParams = [
  one(SET.width1, 'width1', 'Pulse width, Square 1', 'Sound', { min: 1, max: 16, up: (v) => v + 1, down: (v) => v - 1, cc: [29, (v) => (v - 1) * 8] }), one(SET.width2, 'width2', 'Pulse width, Square 2', 'Sound', { min: 1, max: 16, up: (v) => v + 1, down: (v) => v - 1, cc: [30, (v) => (v - 1) * 8] }),
  decay(SET.decayTriangle, 'decayTriangle', 'Triangle', 23), decay(SET.decay1, 'decay1', 'Square 1', 24), decay(SET.decay2, 'decay2', 'Square 2', 25), one(SET.decayDrums, 'decayDrums', 'Decay, Drums', 'Sound', { min: 1, max: 15, cc: [27, (v) => v * 8] }),
  ...[[1, SET.arp1, 113, SET.arp1Type, 15, SET.arp1Time, 28], [2, SET.arp2, 83, SET.arp2Type, 16, SET.arp2Time, 31]].flatMap(([n, on, onCc, type, typeCc, time, timeCc]) => [
    sw(on, `arp${n}`, 'Arpeggio', `Arpeggio, Square ${n}`, onCc), one(type, `arpType${n}`, 'Notes', `Arpeggio, Square ${n}`, { options: ARPS, cc: [typeCc, (v) => v * 8], help: 'The notes above the note of the step, in semitones.' }),
    one(time, `arpSpeed${n}`, 'Speed', `Arpeggio, Square ${n}`, { min: 1, max: 16, up: (v) => 16 - v, down: (v) => 16 - v, cc: [timeCc, (v) => Math.min(127, v * 8)] })]),
  ...[[1, SET.vibrato1, 82, SET.depth1, 12], [2, SET.vibrato2, 38, SET.depth2, 13]].flatMap(([n, on, onCc, depth, depthCc]) => [{ ...sw(on, `vibrato${n}`, `Vibrato, Square ${n}`, 'Vibrato', onCc), lineStart: true }, one(depth, `depth${n}`, `Depth, Square ${n}`, 'Vibrato', { min: 1, max: 15, cc: [depthCc, (v) => Math.round(v * 127 / 15)] })]),
  ...PART_NAMES.map((n, b) => ({ key: `part${b}`, label: n, group: 'Parts that play', stores: [SET.parts], get: (d) => H.setting(d, SET.parts) >> b & 1, set: (d, v) => H.putSetting(d, SET.parts, H.setting(d, SET.parts) & ~(1 << b) | v << b), options: ON_OFF, control: 'switch' })),
  { key: 'stepTime', label: 'Step time', group: 'Tempo', stores: [SET.timeHigh, SET.timeLow], get: H.stepTime, set: (d, v) => { H.putSetting(d, SET.timeHigh, v >> 4); H.putSetting(d, SET.timeLow, v & 15); }, min: 50, max: 255, control: 'knob', format: (v) => `${(v / 0.512).toFixed(0)} ms, ${H.beats(v).toFixed(1)} BPM`, parse: readTime, help: 'Type a tempo in BPM, or a time such as 200 ms. Four steps are one beat.' },
  one(SET.transposeLast, 'transposeLength', 'Length', 'Transpose', { min: 1, max: 16, up: (v) => v + 1, down: (v) => v - 1, relayout: true }), ...upTo(16).map((i) => one(SET.transpose + i, `transpose${i + 1}`, `Step ${i + 1} Transpose`, 'Transpose', { min: 0, max: 12, unit: ' semitones' })),
  one(SET.chainLast, 'chainLength', 'Patterns in the chain', 'Chain', { min: 1, max: 16, up: (v) => v + 1, down: (v) => v - 1, relayout: true }), ...upTo(16).map((i) => one(SET.chain + i, `chain${i + 1}`, `${i + 1}`, 'Chain', { options: upTo(16).map((n) => [n, placeName(n)]), dynamic: (d) => ({ hidden: i > H.setting(d, SET.chainLast) }) })),
  { key: 'clockOut', label: 'Clock out', group: 'Clock', stores: [SET.clockOut], get: (d) => (H.setting(d, SET.clockOut) === 14 ? 0 : 1), set: (d, v) => H.putSetting(d, SET.clockOut, v ? 0 : 14), options: ON_OFF, control: 'switch', help: 'The pulses at the clock output.' },
  one(SET.clockRate, 'clockRate', 'Clock in', 'Clock', { options: [[0, 'Two steps a pulse'], [1, 'One step a pulse']] }), one(SET.midiRate, 'midiRate', 'MIDI clock', 'Clock', { options: [[0, 'Normal'], [1, 'Double speed']], help: 'Normal: the step that MIDI clock division on the Play page names. Double speed: half of it.' }),
  sw(SET.preview, 'preview', 'Hear notes while editing', 'Panel', null, `When you enter a step on the unit, it sounds. ${LATER}`),
  ...PART_NAMES.map((n, i) => one(SET.channel + i, `channel${i}`, n, 'MIDI channels', { options: upTo(16).map((c) => [c, `Channel ${c + 1}`]) })),
];
const ccOf = (p, d, ctx) => (p.cc ? [0xb0 | ch(ctx), p.cc[0], p.cc[1](p.get(d))] : null);
const settings = {
  key: 'settings', page: 'Settings', icon: '⚙', label: 'Settings', size: H.SETTINGS_SIZE, init: H.initSettings, params: settingParams, cols: 3, needs: 'link', mainlib: false, name: () => '',
  get notLive() { return notLive(); }, liveLink: liveLink('settings'),
  layout: ['Sound', 'Arpeggio, Square 1', 'Arpeggio, Square 2', 'Vibrato', 'Clock', 'MIDI channels', 'Parts that play', 'Tempo', 'Panel'].map((group) => ({ group })).concat([{ group: 'Transpose', wide: true }, { group: 'Chain', wide: true }]),
  groupInfo: {
    Sound: { note: 'The unit stores these; MIDI makes them heard at once.', envelope: false }, 'Parts that play': { note: LATER }, Tempo: { note: LATER }, Chain: { note: `The patterns, played one after the other. ${LATER}` },
    Transpose: { wide: true, note: `Semitones up, one value for each time the pattern plays. ${LATER}`, steps: { height: 60, end: (d) => H.setting(d, SET.transposeLast) + 1 } },
  },
  note: (_ctx, g) => (live(g) ? 'The unit takes each change at once and stores it when it stands still.' : 'Works over the USB link: connect it on the USB link page. Without it, the controls with a MIDI message are heard but not stored.'),
  fetchOnOpen: false, fetch: async ({ g }) => { const L = await ready(g); await L.dump(); return H.settingsOf(L.memory); },
  sendParam: (p, _v, d, ctx) => { const L = linked(ctx); if (L) for (const i of p.stores) L.setting(i, H.setting(d, i)); return ccOf(p, d, ctx); },
  sendAll: { label: 'Send', title: 'Replace the settings of the unit', needs: 'link', question: () => 'Replace the settings of the unit, its chain and its tempo with the ones shown here?', build: (d, ctx) => { over(ctx, 'Send', async (L) => { if (!(await L.settings(Uint8Array.from(d)))) throw new Error('The unit did not keep every setting. Send them again.'); toast('Sent and read back. Switch the unit off and on to hear every setting.', 'good', 5000); }); return settingParams.map((p) => ccOf(p, d, ctx)).filter(Boolean); } },
  toSyx: null,
};

// ------------------------------------------------------------------ controls that the unit does not store
const PITCHES = upTo(21).map((k) => [Math.ceil(k * 127 / 20), k > 10 ? `+${k - 10}` : String(k - 10)]);
const cc = (n, offset, key, label, group, more) => ({ key, label, group, offset, min: 0, max: 127, cc: n, ...more });
const PLAY = [[1, 0], [22, 64], [40, 0], [41, 0], [42, 0], [20, 64], [33, 32], [73, 0]];
const play = {
  key: 'playing', page: 'Play', icon: '♪', label: 'Play', size: PLAY.length, cols: 3, needs: 'cc', mainlib: false, name: () => '', init: () => Uint8Array.from(PLAY, (x) => x[1]),
  params: [
    cc(5, 0, 'slideAll', 'Slide every note', 'Slide', { options: [[0, 'Off'], [127, 'On']], control: 'switch' }), cc(40, 2, 'glide0', 'Slide time, Triangle', 'Slide'), cc(41, 3, 'glide1', 'Slide time, Square 1', 'Slide'), cc(42, 4, 'glide2', 'Slide time, Square 2', 'Slide'),
    cc(22, 1, 'drumPitch', 'Drum pitch', 'Sound', { options: PITCHES }), cc(20, 5, 'vibratoRate', 'Vibrato rate', 'Sound'),
    cc(33, 6, 'division', 'MIDI clock division', 'Unit', { options: [[0, 'A step each quarter note'], [32, 'A step each eighth note'], [64, 'A step each sixteenth note']], help: 'With MIDI clock at Double speed on the Settings page, twice as fast.' }), cc(73, 7, 'lock', 'Lock the knobs', 'Unit', { options: [[0, 'Off'], [127, 'On']], control: 'switch', help: 'On: the unit does not read its knobs.' }),
  ],
  note: 'Heard at once over MIDI, on any channel, and lost when the unit is switched off. The unit does not say where these stand.',
  sendParam: (p, _v, d, ctx) => [0xb0 | ch(ctx), p.cc, d[p.offset]],
  sendAll: { label: 'Send', title: 'All controls of this page', memory: false, build: (d, ctx) => play.params.map((p) => [0xb0 | ch(ctx), p.cc, d[p.offset]]) },
  actions: [{ label: 'Start', title: 'MIDI Start', run: (api) => api.send([0xfa]) }, { label: 'Stop', title: 'MIDI Stop', run: (api) => api.send([0xfc]) }], toSyx: null,
};

// ------------------------------------------------------------------ demo: the MIDI side of a unit (the serial side: -sim.js)
export function simulate() { const st = { cc: {}, held: new Set() }; return { state: st, handle(b) { const k = b[0] & 0xf0; if (k === 0x90 && b[2]) st.held.add(b[1]); else if (k === 0x80 || k === 0x90) st.held.delete(b[1]); else if (k === 0xb0) st.cc[b[1]] = b[2]; return null; } }; }
const CC_NAMES = new Map([...settingParams.filter((p) => p.cc).map((p) => [p.cc[0], /Square|Triangle|Drums/.test(p.label) ? p.label : `${p.group}: ${p.label}`]), ...play.params.map((p) => [p.cc, p.label]), [1, 'Pulse width of the part on this channel']]);
function follow(g) { shown = g; if (g?.objectData) editors.set(g.objectData, g); if (g?.demo && g.host) { const L = linkOf(g); if (L.state === 'idle' && !L.tried) { L.tried = true; L.connect().catch(() => {}); } } }
const USB = /hapi ?nes/i, can = () => ['notes', 'cc', ...(linkAvailable() ? ['link'] : [])];
export default {
  simulate, noSysex: true, deviceId: false, identity: false, deviceIds: [FAMILY], ports: { input: USB, output: USB },
  coverage: 'Edits the 16 patterns and all settings live over the USB link (Chrome, Edge or the desktop app), with a copy kept before the first change; 24 controls over MIDI. Checked with its own firmware R10 in an emulator, not yet on hardware.',
  unitSetup: [
    { name: 'Firmware', value: 'R10', where: "the maker's update", need: 'the USB link.', required: true, more: 'The USB link page shows the version when it is connected.' },
    { name: 'MIDI channels', value: '1, 2, 3 and 10, or your own', where: 'the Settings page', need: 'notes: each part has its own channel.' },
  ],
  link: ({ output = '' } = {}) => (USB.test(output) ? { key: 'usb', label: 'USB', can: can(), note: 'MIDI carries notes and controls. Patterns and settings go over the USB link page.' } : { key: 'din', label: 'MIDI', can: can(), note: 'Notes and controls. Patterns and settings need USB: see the USB link page.' }),
  linkNeeds: { link: 'Chrome, Edge or the desktop app, for the USB link', reply: 'a message the hapiNES L does not have', sysex: 'a message the hapiNES L does not have' },
  status: (g) => { follow(g); return []; },
  describe: (b) => ((b?.[0] & 0xf0) === 0xb0 && CC_NAMES.has(b[1]) ? `hapiNES L ${CC_NAMES.get(b[1])} ${b[2]}` : null),
  recognise: () => false, isOwn: () => false, isRequest: () => false, libraryItems: () => [],
  files: FILES, completeDump, completeDumpTitle: 'The 16 patterns and the settings, over the USB link',
  pages: [{ key: 'link', label: 'USB link', icon: '⇄', view: linkPage }],
  objects: [pattern, settings, play],
};
export const _test = { pattern, settings, play, follow, chords };
