// Twisted Electrons Deton8 (firmware R8 to R11): eight 8-bit drum voices with a sequencer of 16 patterns. Patterns, song and settings go
// over its USB serial port (the USB link: -link.js, -page.js, packets in -data.js), notes and 33 controls over MIDI, a new kit over
// either. All of it is from the unit's own program R11, run in an emulator (docs/devices/twisted-electrons-deton8.md).
import { toast, confirmDialog } from '../../core/ui/dom.js';
import * as D from './twisted-electrons-deton8-data.js';
import { linkOf, ready, linkAvailable } from './twisted-electrons-deton8-link.js';
import { completeDump, linkPage, kitPage, FILES, placeName, USB } from './twisted-electrons-deton8-page.js';

const { upTo, VOICES } = D, FAMILY = 'twisted-electrons-deton8', ch = (ctx) => (ctx?.channel ?? 9) & 15, ON_OFF = [[0, 'Off'], [1, 'On']];
const editors = new WeakMap(), editorOf = (ctx) => (ctx?.data ? editors.get(ctx.data) ?? null : null); // an editor's objectData -> the editor
const live = (g) => (g && linkOf(g).open ? linkOf(g) : null);
let warned = 0;
/** The link for a change made on the page; without it the change stays here, and the page says so once in a while. */
function linked(ctx) { const g = editorOf(ctx), L = live(g); if (!L && g && Date.now() - warned > 30000) { warned = Date.now(); toast('Changes stay here until the USB link is connected (USB link page).', 'info', 5000); } return L; }
const over = (ctx, what, f) => { const g = editorOf(ctx); if (g) ready(g).then((L) => f(L, g)).catch((err) => { if (err.code !== 'none') g.error(err, what); }); return []; };
const liveLink = (key) => (g) => { const L = live(g); return L ? { step: (from, to) => L.change(key, from, to) } : null; };
let shown = null; const notLive = () => !live(shown);
const pageNote = (g, more = '') => `${more}${live(g) ? 'The unit takes each change at once. It stores the changes about four seconds after you stop it.' : 'Works over the USB link: connect it on the USB link page.'}`;

// ------------------------------------------------------------------ patterns
const patternParams = VOICES.flatMap((name, v) => upTo(D.STEPS).map((i) => ({ key: `hit${v}_${i + 1}`, label: `Step ${i + 1} ${name}`, group: 'Steps', min: 0, max: 1, options: ON_OFF, at: { v, i }, get: (d) => D.hit(d, v, i), set: (d, x) => D.setHit(d, v, i, x) })));
const pattern = {
  key: 'pattern', page: 'Patterns', icon: '▦', label: 'Pattern', size: D.OBJECT_SIZE, init: () => D.initPattern(), params: patternParams, cols: 1, needs: 'link', mainlib: false, name: () => '',
  get notLive() { return notLive(); }, liveLink: liveLink('pattern'),
  layout: [{ group: 'Steps', wide: true }], groupInfo: { Steps: { wide: true, note: 'The voices that play on each step.', steps: { height: 26 } } },
  note: (_ctx, g) => pageNote(g, `${placeName(g?.objectData?.pattern?.[D.PLACE] ?? 0)}. The unit does not send the length of a pattern or its recorded knob movements: they stay as they are in the unit. `),
  fetchOnOpen: false,
  fetch: async ({ g, data }) => { const was = live(g), L = await ready(g); await L.readAll(); return Uint8Array.from(L.patterns[was && data ? data[D.PLACE] : L.now.pattern]); },
  sendParam: (p, _v, d, ctx) => { linked(ctx)?.hits(d[D.PLACE], [[p.at.v, p.at.i, p.get(d)]]); return null; },
  sendAll: { label: 'Send', title: 'Replace the steps of the pattern of this number in the unit', needs: 'link', question: (d) => `Replace the steps of ${placeName(d[D.PLACE]).toLowerCase()} in the unit? What it holds now is lost there; the copy of this session stays in the Branch Library.`, build: (d, ctx) => over(ctx, 'Send', async (L) => { await L.pattern(Uint8Array.from(d)); toast('Sent. The unit holds this pattern.', 'good', 2000); }) },
  toSyx: null,
  slots: {
    label: 'Patterns', banks: [[0, 'Patterns 1-16']], count: D.PATTERNS, slotLabel: (_b, i) => placeName(i), writable: () => true, scannable: () => false, needs: 'link', recallNeeds: 'link', storeNeeds: 'link', recall: () => [],
    note: 'The patterns have no names. Edit reads a pattern. Play makes it the only pattern in the song. While the unit plays, it changes at the end of its pattern.',
    fetch: async ({ g }, _b, i) => { const L = await ready(g); await L.readAll(); return Uint8Array.from(L.patterns[i]); },
    play: async ({ g }, _b, i) => { const L = await ready(g); if (L.chained && !(await confirmDialog('Play', `The unit holds a song of several patterns. Playing ${placeName(i).toLowerCase()} replaces that song, and the unit stores this. Play it?`, 'Play', true))) return; await L.select(i); },
    store: (_b, i, ctx, d) => { const g = editorOf(ctx); if (g) { const x = Uint8Array.from(d); x[D.PLACE] = i; const L = linkOf(g), job = ready(g).then(() => L.pattern(x)); L.stores = { i, job }; job.then(() => g.setObjectData('pattern', x, { fromUnit: true }), () => {}); } return []; },
    stored: async ({ g }, _b, i, d) => { const L = linkOf(g), s = L.stores; if (s?.i === i) { L.stores = null; return s.job; } await L.readAll(); return d.subarray(0, D.STEPS).every((v, k) => v === L.patterns[i][k]); },
    storeQuestion: (_b, i) => `Store in ${placeName(i).toLowerCase()} of the unit? The steps it holds are replaced.`,
  },
  actions: [{ label: 'Clear', title: 'An empty pattern on this page only; Send stores it', run: (api) => api.setData(D.initPattern(api.data?.[D.PLACE] ?? 0)) }],
};

// ------------------------------------------------------------------ the song and the settings
const setupParams = [
  { key: 'songLength', label: 'Patterns in the song', group: 'Song', offset: 0, min: 1, max: D.PATTERNS, relayout: true }, ...upTo(D.PATTERNS).map((i) => ({ key: `song${i + 1}`, label: `${i + 1}`, group: 'Song', offset: i + 1, options: upTo(D.PATTERNS).map((n) => [n, placeName(n)]), dynamic: (d) => ({ hidden: i >= d[0] }) })),
  { key: 'channel', label: 'MIDI channel', group: 'MIDI', offset: D.SONG, options: upTo(16).map((c) => [c + 1, `Channel ${c + 1}`]), help: 'The channel of the notes. The unit takes controls on every channel.' },
  { key: 'clock', label: 'MIDI clock', group: 'Clock', offset: D.SONG + 2, options: [[0, 'Six clocks a step'], [1, 'One clock a step']], help: 'Six clocks a step is a sixteenth note, the usual one.' },
  { key: 'sync', label: 'Sync sockets', group: 'Clock', offset: D.SONG + 1, options: [[0, 'Two steps a pulse'], [1, 'One step a pulse']], help: 'For both SYNC sockets, in and out.' },
];
const setup = {
  key: 'setup', page: 'Song and settings', icon: '⚙', label: 'Song and settings', size: D.SETUP, init: D.initSetup, params: setupParams, cols: 2, needs: 'link', mainlib: false, name: () => '',
  get notLive() { return notLive(); }, liveLink: liveLink('setup'), layout: [{ group: 'Song', wide: true }, { group: 'MIDI' }, { group: 'Clock' }],
  groupInfo: { Song: { wide: true, note: 'The patterns, played one after the other and then from the start. While the unit plays, a change starts the song again at the end of the pattern.' } }, note: (_ctx, g) => pageNote(g),
  fetchOnOpen: false, fetch: async ({ g }) => { const L = await ready(g); await L.readAll(); return Uint8Array.from(L.setupNow); },
  sendParam: (p, _v, d, ctx) => { linked(ctx)?.fields([[p.offset, d[p.offset]]]); return null; },
  sendAll: { label: 'Send', title: 'Replace the song and the settings of the unit', needs: 'link', question: () => 'Replace the song and the settings of the unit with the ones shown here?', build: (d, ctx) => over(ctx, 'Send', async (L) => { await L.setup(Uint8Array.from(d)); toast('Sent. The unit holds these.', 'good', 2000); }) },
  toSyx: null,
};

// ------------------------------------------------------------------ the sounds: controls that the unit does not store
const NOTE = 24, signed = (v) => (v > 8 ? `+${v - 8}` : String(v - 8)); // (the unit takes every eighth note for the same voice)
const CC = []; // offset -> [first value (at power-on, but the cutoff, which is 0 there), the messages for a value]
const cc = (n, start, out, p) => { CC.push([start, (v) => [[n, out(v)]]]); return { offset: CC.length - 1, min: 0, max: 127, cc: n, ...p }; }, plain = (v) => v;
const soundParams = [
  ...VOICES.flatMap((name, v) => [
    cc(10 + v, 64, plain, { key: `volume${v}`, label: 'Volume', group: name, help: 'Above 63 the voice gets rough: bits are taken away.' }), cc(30 + v, v === 7 ? 0 : 8, (x) => x * 8, { key: `pitch${v}`, label: 'Pitch', group: name, max: 15, format: signed, parse: (t) => { const n = Number(String(t).replace('+', '')); return Number.isFinite(n) ? Math.max(0, Math.min(15, Math.round(n) + 8)) : null; } }),
    cc(20 + v, 7, (x) => x * 8, { key: `decay${v}`, label: 'Decay', group: name, min: 1, max: 15, help: 'More is longer.' })]),
  cc(7, 127, plain, { key: 'master', label: 'Volume', group: 'Master' }),
  { key: 'effect', label: 'Effect', group: 'Effect', offset: CC.push([0, (v) => [[43, v === 1 ? 127 : 0], [46, v === 2 ? 127 : 0]].sort((a, b) => a[1] - b[1])]) - 1, options: [[0, 'Off'], [1, 'Low pass filter'], [2, 'Ring modulator']], cc: 43 },
  cc(44, 127, plain, { key: 'cutoff', label: 'Cutoff', group: 'Effect' }), cc(45, 57, (v) => 127 - v, { key: 'resonance', label: 'Resonance', group: 'Effect' }), cc(47, 16, (v) => (v - 1) * 4, { key: 'ring', label: 'Ring frequency', group: 'Effect', min: 1, max: 32 }),
  cc(40, 0, (v) => (v ? 127 : 0), { key: 'stutter', label: 'Stutter', group: 'Stutter', max: 1, options: ON_OFF, control: 'switch' }), cc(41, 104, plain, { key: 'stutterPitch', label: 'Pitch', group: 'Stutter', help: 'The manual gives this control as the rate. The unit uses it as the pitch.' }), cc(42, 0, plain, { key: 'stutterRate', label: 'Rate and size', group: 'Stutter', help: 'Beat repeat: how often in a step. The other stutter modes: the size of the piece that repeats.' }),
];
const say = (p, d, ctx) => CC[p.offset][1](d[p.offset]).map(([n, v]) => [0xb0 | ch(ctx), n, v]), hitVoice = (v) => (api) => { const c = ch(api.ctx); api.send([0x90 | c, NOTE + v, 100]); setTimeout(() => api.send([0x80 | c, NOTE + v, 0]), 120); };
const sounds = {
  key: 'sounds', page: 'Sounds', icon: '♪', label: 'Sounds', size: CC.length, cols: 4, needs: 'cc', mainlib: false, name: () => '', init: () => Uint8Array.from(CC, (x) => x[0]), params: soundParams,
  layout: [...VOICES, 'Master', 'Effect', 'Stutter'].map((group) => ({ group })), groupInfo: Object.fromEntries(VOICES.map((n) => [n, { envelope: false }])),
  note: 'Heard at once over MIDI, and lost when the unit is switched off. The unit does not say where its knobs stand. The buttons play the voices on the MIDI channel of this editor.',
  sendParam: (p, _v, d, ctx) => { const m = say(p, d, ctx); return m.length > 1 ? m : m[0]; }, sendAll: { label: 'Send', title: 'All controls of this page', memory: false, build: (d, ctx) => soundParams.flatMap((p) => say(p, d, ctx)) },
  actions: [...VOICES.map((label, v) => ({ label, title: `Play ${label}`, run: hitVoice(v) })), { label: 'Start', title: 'MIDI Start', run: (api) => api.send([0xfa]) }, { label: 'Stop', title: 'MIDI Stop', run: (api) => api.send([0xfc]) }], toSyx: null,
};

// ------------------------------------------------------------------ demo: the MIDI side of a unit (the serial side: -sim.js)
export function simulate() { const st = { cc: {}, notes: [], kit: 0 }; return { state: st, handle(b) { const k = b[0] & 0xf0; if (k === 0x90 && b[2]) st.notes.push(b[1]); else if (k === 0xb0) st.cc[b[1]] = b[2]; else if (D.isKit(b)) st.kit++; return null; } }; }
const CC_NAMES = new Map([...soundParams.map((p) => [p.cc, `${p.group}: ${p.label}`]), [43, 'Filter'], [46, 'Ring modulator']]);
function follow(g) { shown = g; if (g?.objectData) editors.set(g.objectData, g); if (g?.demo && g.host) { const L = linkOf(g); if (L.state === 'idle' && !L.tried) { L.tried = true; L.connect().catch(() => {}); } } }
const can = () => ['notes', 'cc', 'sysex', ...(linkAvailable() ? ['link'] : [])];
export default {
  simulate, sysex: { manufacturer: [0x7d] }, deviceId: false, identity: false, deviceIds: [FAMILY], defaultChannel: 9, ports: { input: USB, output: USB },
  coverage: 'Edits the steps of the 16 patterns, the song and the settings live over the USB link (Chrome, Edge or the desktop app), with a copy kept before the first change; sends a new kit of your own WAV files; 33 controls over MIDI. Not covered, as the unit does not send them: its kit, the length of a pattern, recorded knob movements. Checked with its own firmware R11 in an emulator, not yet on hardware.',
  unitSetup: [
    { name: 'Firmware', value: 'R8 or later', where: "the maker's update", need: 'the USB link.', required: true, more: 'For a new kit use R9 or later: R8 can damage kits.' },
    { name: 'MIDI channel', value: '10, or your own', where: 'the Song and settings page', need: 'notes. Controls work on every channel.', more: 'On the unit (R10 or later): hold one of the 16 pads while you switch it on.' },
  ],
  link: ({ output = '' } = {}) => (USB.test(output) ? { key: 'usb', label: 'USB', can: can(), note: 'MIDI carries notes, controls and a new kit. Patterns, song and settings go over the USB link page.' } : { key: 'din', label: 'MIDI', can: can(), note: 'Notes, controls and a new kit. Patterns, song and settings need USB: see the USB link page.' }),
  linkNeeds: { link: 'Chrome, Edge or the desktop app, for the USB link', reply: 'a message the Deton8 does not have' },
  status: (g) => { follow(g); return []; },
  describe: (b) => ((b?.[0] & 0xf0) === 0xb0 && CC_NAMES.has(b[1]) ? `Deton8 ${CC_NAMES.get(b[1])} ${b[2]}` : D.isKit(b) ? `Deton8 kit, ${{ 0x53: 'start', 0x44: `part ${b[6] + 1} of ${D.BLOCKS}`, 0x4d: 'end' }[b[5]] ?? 'unknown'}` : null),
  recognise: D.isKit, isOwn: D.isKit, isRequest: () => false, libraryItems: () => [],
  files: FILES, completeDump, completeDumpTitle: 'The 16 patterns, the song and the settings, over the USB link',
  pages: [{ key: 'kit', label: 'Kit', icon: '♫', view: kitPage }, { key: 'link', label: 'USB link', icon: '⇄', view: linkPage }],
  objects: [pattern, setup, sounds],
};
export const _test = { pattern, setup, sounds, follow };
