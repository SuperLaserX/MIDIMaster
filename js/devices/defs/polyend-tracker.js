// Polyend Tracker (2020): a sampler with 8 sample tracks and 4 MIDI tracks, laid out as a tracker; and what the Tracker Mini and the
// Tracker+ (polyend-tracker-synths.js) share with it. Its card holds projects: instruments with
// their samples, patterns, the song and the mixer. Its controllers reach the instrument selected on it, the mixer and the Performance mode.
// Everything here comes from its own program (1.9.2), run in tools/polyend/tracker_emu.py. docs/devices/polyend-tracker.md.
import { downloadBlob, pickFiles, safeFileName, formDialog } from '../../core/ui/dom.js';
import { PICK, readSound, toValues, wavOf } from '../../core/sample/keep.js';
import { hits } from '../../core/sample/edit.js';
import * as Play from '../../core/sample/player.js';
import * as T from './polyend-tracker-data.js';
import * as X from './polyend-tracker-protocol.js';
import * as S from './polyend-tracker-instrument.js';
import * as N from './polyend-tracker-pattern.js';
import * as J from './polyend-tracker-project.js';
import { livePage, fromProject, toProject, PATTERN_CC, PLACE_CC } from './polyend-tracker-live.js';
import * as C from './polyend-tracker-card.js';
import { storeAll } from './polyend-play-card.js';
import { toCommon, fromCommon } from './polyend-tracker-translate.js';

const { I } = X, FULL = 65535, bytesOf = async (f) => new Uint8Array(await f.arrayBuffer()), base = (n) => String(n ?? '').replace(/^.*[\\/]/, ''), stem = (n) => base(n).replace(/\.[^.]*$/, '');
const CHARS = (c) => c > 31 && c < 127, ch = (ctx) => (ctx?.channel ?? 0) & 15;

// ------------------------------------------------------------------ samples as WAV
const HALF = 22050, NORMAL = 44100, isHalf = (d) => d[I.rate] !== 0;
/** A sound file in an instrument. Its loop comes along; `half`: at 22.05 kHz, for half the memory. */
export async function loadSound(d, bytes, name, { half = false, how = 'mix', say } = {}) {
  const sound = await readSound(bytes), r = await toValues(sound, { rate: half ? HALF : NORMAL, bits: 16, how, say }); if (!r) return null;
  const o = Uint8Array.from(d), pcm = Int16Array.from(r.samples, (v) => v - 32768); X.setSound(o, pcm, { half }); if (!X.instrumentName(o)) X.setInstrumentName(o, stem(name));
  if (r.loop) { S.setMode(o, r.loop.alternate ? 3 : 1); X.set16(o, I.loopStart, Math.max(1, Math.min(FULL - 2, Math.round((r.loop.start * FULL) / pcm.length)))); X.set16(o, I.loopEnd, Math.max(X.u16(o, I.loopStart) + 1, Math.min(FULL - 1, Math.round(((r.loop.end + 1) * FULL) / pcm.length)))); }
  else if (o[I.mode] === X.WAVETABLE) S.setMode(o, 0);
  return { data: o, lowered: r.lowered, seconds: pcm.length / S.rateOf(o) };
}
const pcmOf = (d) => { const p = X.soundOf(d); if (!p) throw new Error(C.NO_SAMPLE); if (!p.length) throw new Error('This instrument has no sample yet: Load WAV.'); return p; };
/** The sample of an instrument as a WAV file, with its loop when it plays one. */
export function saveSound(d) {
  const p = pcmOf(d), mode = d[I.mode], loop = mode >= 1 && mode <= 3 ? { start: Math.floor((X.u16(d, I.loopStart) * p.length) / FULL), end: Math.min(p.length, Math.ceil((X.u16(d, I.loopEnd) * p.length) / FULL)) - 1, ...(mode === 3 ? { alternate: true } : {}) } : null;
  return wavOf(Uint16Array.from(p, (v) => v + 32768), isHalf(d) ? HALF : NORMAL, loop && loop.end > loop.start ? loop : null, 16);
}
const floats = (d) => [Float32Array.from(pcmOf(d), (v) => v / 32768)];
/** Slices where the level rises. */
export function slicesAtHits(d, sensitivity) { const x = floats(d), at = hits(x, S.rateOf(d), { sensitivity, max: X.SLICES }).slice(0, -1), o = Uint8Array.from(d); S.equalSlices(o, at.length); at.forEach((v, i) => X.set16(o, I.slices + 2 * i, Math.round((v * FULL) / x[0].length))); return o; }

// ------------------------------------------------------------------ our own demo
const tone = (n, f) => new Int16Array(n).map((_, i) => Math.round(30000 * f(i / NORMAL, i / n)));
function demoInstruments() {
  let r = 1; const noise = () => { r = (Math.imul(r, 1103515245) + 12345) >>> 0; return r / 2 ** 31 - 1; }, saw = (x) => 2 * (x % 1) - 1;
  const one = (name, pcm, edit = {}) => { const d = X.setInstrumentName(X.initInstrument(), name); X.setSound(d, pcm); for (const [k, v] of Object.entries(edit)) S.PARAMS.find((p) => p.key === k).set(d, v); return d; };
  return [
    one('Kick', tone(16000, (t, u) => Math.sin(2 * Math.PI * (50 * t + 6 * (1 - Math.exp(-30 * t)))) * (1 - u) ** 2)), one('Snare', tone(12000, (t, u) => (0.6 * noise() + 0.4 * Math.sin(2 * Math.PI * 190 * t)) * (1 - u) ** 3)), one('Hat', tone(5000, (t, u) => 0.6 * noise() * (1 - u) ** 5)),
    one('Bass', tone(8820, (t) => 0.7 * saw(65 * t)), { mode: 1, filter: 1, cutoff: 45, resonance: 30, a2type: 1, a2amount: 60, a2attack: 0, a2decay: 400, a2sustain: 0 }), one('Waves', tone(16384, (t, u) => (1 - u) * Math.sin((2 * Math.PI * (t * NORMAL)) / 2048) + 0.6 * u * saw((t * NORMAL) / 2048)), { mode: 6, position: 3, a3type: 2, a3speed: 4 }),
  ];
}
function demoPattern(tracks) {
  const d = X.initPattern(tracks), put = (t, s, note, ins, ...fx) => { const a = X.stepAt(t, s); d[a] = note; d[a + 1] = ins; fx.forEach((v, i) => { d[a + 2 + i] = v; }); }; X.setPatternName(d, 'First');
  for (let s = 0; s < 32; s++) { if (s % 4 === 0) put(0, s, 48, 0); if (s % 8 === 4) put(1, s, 48, 1); if (s % 2 === 0) put(2, s, 48, 2, 18, s % 4 ? 100 : 60); } put(2, 30, 48, 2, 3, 3);
  [[0, 36], [3, 36], [6, 39], [10, 34], [16, 36], [22, 43], [26, 41]].forEach(([s, n]) => put(3, s, n, 3)); d[X.stepAt(3, 30)] = X.OFF; if (tracks > X.TRACKS) [[0, 55], [8, 58], [16, 55], [24, 51]].forEach(([s, n]) => put(8, s, n, 64)); return d;
}
/** more: the files that the synths of a unit add to its project. */
export function demoCard(tracks = X.TRACKS, more = null) {
  const p = J.initProject(tracks > X.TRACKS), names = X.initNames(); X.setTextAt(p, X.P.path, 33, 'Demo song'); X.setFloat(p, X.P.tempo, 124); d8(p, [1, 1, 2, 1]); p[X.usedAt(1)] = p[X.usedAt(2)] = 1; X.setNameIn(names, 1, 'First');
  const files = more?.(p) ?? {}; return C.memoryCard({ ...files, 'Demo song/project.mt': X.writeProject(p), 'Demo song/patterns/pattern_01.mtp': X.writePattern(demoPattern(tracks)), 'Demo song/patterns/pattern_02.mtp': X.writePattern(X.initPattern(tracks)), 'Demo song/patterns/patternsMetadata': names, ...Object.fromEntries(demoInstruments().map((d, i) => [`Demo song/instruments/${i + 1} ${X.instrumentName(d)}.pti`, X.writeInstrument(d)])) });
}
const d8 = (p, song) => song.forEach((n, i) => { p[X.SONG + i] = n; });

/** unit: 'Tracker', 'Tracker Mini' or 'Tracker+': they keep the same files. ports: how its USB ports are called. synths: what the synthesizers of the
 *  last two add (polyend-tracker-synths.js): { FX, effects, patches, demoFiles(project), config: the page of the unit's settings, file, read, write }. */
export function trackerDefinition({ id, unit, ports, synths = null }) {
  const more = synths?.patches ?? {}, config = synths?.config, configPath = config && `../${config.file}`, tracks = synths ? X.MORE_TRACKS : X.TRACKS, effects = synths?.effects, N1 = N.patternPage({ tracks, FX: synths?.FX }), J1 = J.projectPage({ effects, synths: !!synths }), V = livePage({ effects, synths: !!synths });
  const choose = (g) => C.chooseCard(g, id, more.also && ((root) => more.also(g, root)), config && [config.file]), down = (api, bytes, name) => (api.download ?? downloadBlob)(bytes, name);
  const pick = async (api, ext) => { const f = await (api.pickFiles ?? pickFiles)(ext, false); return f?.[0]; };
  const form = (api) => api.form ?? api.dialogs?.form ?? formDialog;
  function ready(g) {
    if (g.demo && !C.cardOf(g)) { C.setCard(g, demoCard(tracks, synths?.demoFiles)); more.demo?.(g); }
    const sync = () => { const c = C.cardOf(g), p = C.projectOf(c, c?.open?.project ?? c?.project); N.setInstruments(new Map([...(p?.instruments ?? [])].map(([n, x]) => [n, x.name]))); }; g.polyendInstruments ??= g.on?.('polyend-play-card', sync) ?? true; sync();
  }
  const needCard = async (api) => { ready(api.g); return C.cardOf(api.g) ?? choose(api.g); }, refuse = (what) => { throw new Error(`This is no ${what} that the ${unit} would load.`); };
  const tools = { ready, needCard, choose };
  const read = { instrument: X.readInstrument, pattern: (b) => X.readPattern(b, tracks), project: X.readProject };
  const saver = (fn) => async (api) => { if (!await needCard(api)) return; const t = await fn(api.g, api.data, api.dialogs); if (t) api.toast(`${t}: on the card.`, 'good', 3000); };
  const opener = (key, ext, what) => async (api) => { const f = await pick(api, ext); if (!f) return; const d = read[key](await bytesOf(f)) ?? refuse(what); api.g.setObjectData(key, d); api.toast(`${f.name} is open.`, 'good', 2500); };
  const RELOAD = `The ${unit} plays the change when it opens the project again.`;

  const instrument = {
    key: 'instrument', page: 'Instrument', icon: '◆', label: 'Instrument', size: X.INSTRUMENT_SIZE, init: X.initInstrument, params: S.PARAMS, sections: S.SECTIONS, layout: S.LAYOUT, groupInfo: S.INFO, cols: 3,
    name: X.instrumentName, setName: (d, t) => { X.setInstrumentName(d, t); }, nameField: [{ length: X.NAME - 1, chars: CHARS, help: 'Up to 31 characters', get: X.instrumentName, set: X.setInstrumentName }],
    note: `Values with a controller go at once to the instrument selected on the ${unit}, while its sequence is stopped. The others (play mode, start, end, loop, slices, delay and hold of an envelope) and the sample need the card. A controller has 128 places, so long times land near the value here.`,
    sendParam: (p, _v, d, ctx) => { const m = S.messagesFor(p.key, d, ch(ctx)); return m.length ? m : null; },
    sendAll: { memory: false, label: `Send to the ${unit}`, title: `Every value with a controller, into the instrument selected on the ${unit}. It must have the same play mode. Nothing is stored on the card.`, build: (d, ctx) => S.allMessages(d, ch(ctx)) },
    actions: [
      { label: 'Save to card', title: 'Into a project on the card, with its sample, read back to check', run: saver(C.saveInstrument) },
      { label: 'Open file', title: 'A single .pti file', run: opener('instrument', '.pti', 'instrument') },
      { label: 'Save as file', title: 'A .pti file on this computer, with its sample', run: (api) => { const b = X.writeInstrument(api.data); if (!b) throw new Error(C.NO_SAMPLE); down(api, b, `${safeFileName(X.instrumentName(api.data)) || 'Instrument'}.pti`); } },
      { label: 'Load WAV', title: 'A WAV or AIFF file as the sample of this instrument, with its loop', run: async (api) => {
        const f = await pick(api, PICK.replace(',.zip,.json', '')); if (!f) return; const b = await bytesOf(f), many = (await readSound(b)).channels.length > 1;
        const r = await form(api)('Load WAV', [{ key: 'rate', label: 'Sample rate', type: 'select', value: 'full', options: [{ value: 'full', label: '44.1 kHz' }, { value: 'half', label: '22.05 kHz: half the memory' }] }, ...(many ? [{ key: 'how', label: 'Channels', type: 'select', value: 'mix', options: [{ value: 'mix', label: 'Both, mixed' }, { value: 'left', label: 'Left' }, { value: 'right', label: 'Right' }] }] : [])], 'Load', `The sample becomes 16 bit and mono, as the ${unit} keeps it. Start, end, loop and slices start again.`); if (!r) return;
        const o = await loadSound(api.data, b, f.name, { half: r.rate === 'half', how: r.how }); if (!o) return; api.g.setObjectData('instrument', o.data); api.toast(`${f.name}: ${o.seconds.toFixed(2)} s.${o.lowered ? ` It was too loud and is ${o.lowered.toFixed(1)} dB lower now.` : ''}`, 'good', 3500);
      } },
      { label: 'Save WAV', title: 'The sample, with its loop', run: (api) => down(api, saveSound(api.data), `${safeFileName(X.instrumentName(api.data)) || 'Sample'}.wav`) },
      { label: 'Listen', title: 'The sample itself on this computer, without the settings. A second click stops it.', run: async (api) => { if (Play.playing('polyend-tracker')) { Play.stop(); return; } await Play.play({ channels: floats(api.data), rate: S.rateOf(api.data) }, { key: 'polyend-tracker' }); } },
      { label: 'Make slices', title: 'Slices of the same length, or one at each hit', run: async (api) => {
        const r = await form(api)('Make slices', [{ key: 'how', label: 'Slices', type: 'select', value: 'equal', options: [{ value: 'equal', label: 'Same length' }, { value: 'hits', label: 'At the hits' }] }, { key: 'count', label: 'How many (same length)', type: 'number', value: 16, min: 1, max: X.SLICES }, { key: 'level', label: 'Sensitivity (hits)', type: 'number', value: 50, min: 1, max: 100 }], 'Make', 'They take the place of the slices there are.'); if (!r) return;
        const n = Math.max(1, Math.min(X.SLICES, Math.round(Number(r.count)) || 16)), d = r.how === 'hits' ? slicesAtHits(api.data, Math.max(1, Math.min(100, Number(r.level) || 50))) : S.equalSlices(Uint8Array.from(api.data), n); if (![4, 5].includes(d[I.mode])) S.setMode(d, 4);
        api.g.setObjectData('instrument', d); api.toast(`${d[I.sliceCount]} slices.`, 'good', 2500);
      } },
    ],
    toCommon, fromCommon, generator: { exclude: ['Playback', 'Slices'] },
  };
  const live = {
    key: 'live', page: 'Live', icon: '◐', label: 'Live', size: V.size, init: V.init, params: V.params, layout: V.layout, groupInfo: V.info, mainlib: false, generator: false, name: () => '', cols: 3,
    note: `Mixer levels and the Performance mode of the ${unit}, live. The ${unit} keeps the levels when you save the project on it.`,
    sendParam: (p, _v, d, ctx) => V.message(V.params.find((x) => x.key === p.key), d, ch(ctx)),
    sendAll: { memory: false, label: 'Send the mixer', title: 'The twelve levels. Nothing is stored on the card.', build: (d, ctx) => V.some('Mixer', d, ch(ctx)) },
    actions: [
      ...(synths ? [{ label: 'Send the synth', title: `Macros, sends, panning and gain, into the synth selected on the ${unit}. Nothing is stored on the card.`, sends: true, run: async (api) => { await api.send(V.some('Synth', api.data, ch(api.ctx))); } }] : []),
      { label: 'Take from the project', title: 'Levels, patterns and effects of the Project page', run: (api) => { const p = api.g.objectData?.project; if (!p) throw new Error('Open the settings of a project on the Card page first.'); api.g.setObjectData('live', fromProject(api.data, p)); } },
      { label: 'Levels to the project', title: 'The twelve levels into the Project page. Save to card there stores them.', run: (api) => { const p = api.g.objectData?.project; if (!p) throw new Error('Open the settings of a project on the Card page first.'); api.g.setObjectData('project', toProject(api.data, p)); api.toast('The levels are on the Project page.', 'good', 2500); } },
    ],
  };
  const pattern = {
    key: 'pattern', page: 'Pattern', icon: '▦', label: 'Pattern', mainlib: false, generator: false, notLive: true, size: X.patternSize(tracks), init: () => X.initPattern(tracks), name: X.patternName, setName: (d, t) => { X.setPatternName(d, t); },
    nameField: [{ length: X.PATTERN_NAME - 1, chars: CHARS, help: 'Up to 30 characters', get: X.patternName, set: X.setPatternName }], params: N1.PARAMS, layout: N1.LAYOUT, groupInfo: N1.INFO, cols: 4,
    note: `Open a pattern on the Card page, and save it there. ${RELOAD} Tracks 1 to 8 play instruments, ${synths ? '9 to 16 MIDI and synths' : '9 to 12 MIDI'}.`,
    actions: [
      { label: 'Save to card', title: 'Into a project on the card, with its name, read back to check', run: saver(C.savePattern) }, { label: 'Open file', title: 'A single .mtp file', run: opener('pattern', '.mtp', 'pattern') },
      { label: 'Save as file', title: 'A .mtp file on this computer, without its name', run: (api) => down(api, X.writePattern(api.data), `pattern_${String(C.cardOf(api.g)?.open?.pattern ?? 1).padStart(2, '0')}.mtp`) },
    ],
  };
  const project = {
    key: 'project', page: 'Project', icon: '◫', label: 'Project', mainlib: false, generator: false, notLive: true, size: X.PROJECT_SIZE, init: () => J.initProject(!!synths), name: X.projectName, params: J1.params, sections: J1.sections, layout: J1.layout, groupInfo: J.PROJECT_INFO, nameField: J1.names, cols: 3,
    note: `The song and the settings of a project. Open them on the Card page. ${RELOAD}`,
    actions: [
      { label: 'Save to card', title: 'Into the project they came from, read back to check', run: saver(C.saveProject) }, { label: 'Open file', title: 'A single project.mt file', run: opener('project', '.mt', 'project file') },
      { label: 'Save as file', title: 'A project.mt file on this computer', run: (api) => down(api, X.writeProject(api.data), 'project.mt') },
    ],
  };
  const global = config && {
    key: 'global', page: 'Global', icon: '⚙', label: 'Global settings', mainlib: false, generator: false, notLive: true, size: config.size, init: config.init, name: () => '', params: config.params, sections: config.sections, layout: config.layout, cols: 3,
    note: `The settings of the ${unit} itself, from the file ${config.file} on its card. It reads them when it starts: eject the drive, then switch it off and on. A setting that you change on it before that writes over yours.`,
    actions: [{ label: 'Save to card', title: 'Read back to check', run: async (api) => { if (!await needCard(api)) return; if (!C.cardOf(api.g).open?.global) throw new Error('Open the global settings on the Card page first.'); if (await storeAll(api.g, [[configPath, config.write(api.data)]], 'The global settings', api.dialogs)) api.toast('The global settings: on the card.', 'good', 3000); } }],
  };
  const safe = (fn, b) => { try { return fn(b); } catch { return null; } }, file = (kind, ext, key, page, more = {}) => ({
    kind: `${id}-${key}`, label: `${unit} ${kind}`, accept: ext, ext, identify: (b, n) => { const d = String(n ?? '').toLowerCase().endsWith(ext) && safe(read[key], b); return d ? { name: (key === 'instrument' && X.instrumentName(d)) || base(n), notes: kind } : null; }, ...more,
    actions: [{ label: 'Open', title: `On the ${page} page`, run: async (api, e) => { api.g.setObjectData(key, read[key](e.bytes)); api.toast(`The ${kind} is on the ${page} page.`, 'good', 2500); } }],
  });
  const asPatch = (b, n) => { const d = String(n ?? '').toLowerCase().endsWith('.pti') && safe(X.readInstrument, b); return d ? [{ object: 'instrument', name: X.instrumentName(d) || stem(n), data: d }] : []; };
  return {
    simulate: () => ({ state: {}, handle: () => null }), deviceId: false, sds: false, identity: false, noSysex: true, minGap: 1, speedTest: { only: true }, ports: { input: ports, output: ports },
    unitSetup: [
      { name: 'CC in', value: 'The port used here', where: 'Config, MIDI', need: 'live changes.', required: true, more: 'USB, MIDI In jack, or USB + MIDI In jack.' }, { name: 'CC in channel', value: 'All, or the channel used here', where: 'Config, MIDI', need: 'live changes.', required: true },
      { name: 'USB Storage Mode', value: 'On, while files are changed', where: `The ${unit} shows a page with its name`, need: 'the Card page. A card reader works too.', when: 'Card page' },
    ],
    coverage: `Edits every value of an instrument with its sample, patterns, the song, the mixer, the MIDI instruments${more.coverage ?? ''}${config ? ', the settings of the unit itself' : ''} and the Performance mode, through the files on the ${unit}'s card. Live by MIDI: the instrument selected on the ${unit}, ${synths ? 'the macros and the mix of the selected synth, ' : ''}the mixer and the Performance mode.`,
    recognise: () => false, isOwn: () => false, describe: (raw) => ((raw?.[0] & 0xf0) === 0xb0 ? describeCc(raw[1], raw[2], unit, V.params) : null), libraryItems: (msgs) => msgs.map((m, i) => ({ key: String(i), label: `Message ${i + 1}`, name: '', msgs: [m] })),
    files: [file('instrument', '.pti', 'instrument', 'Instrument', { patches: (b, e) => asPatch(b, e?.name) }), file('pattern', '.mtp', 'pattern', 'Pattern'), file('project settings', '.mt', 'project', 'Project'), ...(more.files ?? [])],
    readFile: (n, b) => { const l = asPatch(b, n); return l.length ? l : more.readFile?.(n, b) ?? null; }, status: (g) => { ready(g); return []; },
    pages: [{ key: 'card', label: 'Card', icon: '▤', view: (root, g) => { ready(g); return C.cardPage(root, g, { unit, id, tracks, choose: () => choose(g), rows: more.rows, config: config && { path: configPath, read: config.read }, note: `Open USB Storage Mode on the ${unit}: it then shows as a drive. Its card in a card reader works as well. Eject the drive before you leave the mode, then open the project again on the ${unit}: the project it has open is a copy in Workspace, and saving it there writes over yours.` }); } }, ...(more.pages?.(tools) ?? [])],
    objects: [instrument, live, ...(more.objects?.(tools) ?? []), pattern, project, ...(global ? [global] : [])], _parts: { read, ready, V, J: J1, N: N1, effects: effects ?? T.PERFORMANCE, FX: synths?.FX ?? T.FX, tracks },
  };
}
const describeCc = (c, v, unit, params) => { const p = params.find((x) => x.cc === c); if (p) return `${unit} ${p.group === 'Mixer' ? p.label : p.group === 'Synth' ? `synth, ${p.label}` : p.group === 'Patterns' ? `pattern of track ${c - PATTERN_CC + 1}` : `Performance place ${c - PLACE_CC + 1}`}: ${v}`; const k = Object.keys(S.LIVE).find((x) => S.LIVE[x][0] === c), q = k && S.PARAMS.find((x) => x.key === k); return q ? `${unit} ${/^a\d/.test(k) ? `${q.group}, ` : ''}${q.label}: ${v}` : null; };

export default trackerDefinition({ id: 'polyend-tracker', unit: 'Tracker', ports: /^(?!.*(mini|plus|\+)).*\btracker\b/i });
