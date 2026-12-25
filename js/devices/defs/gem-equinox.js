// GEM Equinox (Generalmusic, 1997; the 61, 76 and 88 key models and the Pro run the same system): a workstation with samples, sixteen
// tracks, effects and drawbars. Read from its OS and checked by running that OS in an emulator (tools/gem/mios_board.mjs,
// tests/gem-equinox-emu.test.js). Facts, traps and what is missing: docs/devices/gem-equinox.md. Messages: gem-equinox-protocol.js.
//
// The unit keeps everything as files of its RAM disk. A dump sent to it waits until Resource Receive is pressed on its MIDI DUMP page, and
// a dump asked for holds every object of its kind: there is no single request and no edit buffer for sounds. Only the settings of the
// performance being played and some global ones travel one by one.

import { toast } from '../../core/ui/dom.js';
import { charRange } from '../generic/namefield.js';
import { chan, describeMessage, dumpStep, readKind as readKindOf, takeWave as takeWaveOf, three } from './gem-dump-io.js';
import * as X from './gem-equinox-protocol.js';
import * as S from './gem-equinox-sound.js';
import * as P from './gem-equinox-params.js';
import * as T from './gem-equinox-translate.js';
import { samplesPage, simulateSamples } from './gem-equinox-samples.js';

const MODEL = 'Equinox';
const upTo = (n) => Array.from({ length: n }, (_, i) => i);
const D = X.DUMPS, RECEIVE = 'Resource Receive';
const PRESS = `Now press ${RECEIVE} on the ${MODEL}: MIDI, MIDI DUMP.`;
const kindOf = (type) => Object.values(D).find((d) => d.type === type)?.name ?? 'Data';

// ------------------------------------------------------------------ what the unit was read to hold, for this session
const states = new WeakMap();
function stateOf(ctx) {
  const key = ctx?.data || states;
  if (!states.has(key)) states.set(key, { sounds: null, performances: null });
  return states.get(key);
}
const at = (bank, i) => bank * 128 + i;

const readKind = (api, type) => readKindOf(api, type, MODEL);

/** The two files of each user sound, joined: Map(bank * 128 + program -> the editor's bytes). */
export function pairSounds(files) {
  const out = new Map();
  for (const f of files) {
    if (f.program & 0x80) continue;
    const p = files.find((x) => x.bank === f.bank && x.program === (f.program | 0x80));
    if (p?.content.length === P.PROGRAM && P.PROGRAM + f.content.length <= P.SOUND) { try { S.parseSound(f.content); out.set(at(f.bank, f.program), P.joinSound(p.content, f.content)); } catch { /* not a sound */ } }
  }
  return out;
}
const loadSounds = async (api) => (stateOf(api.ctx).sounds = pairSounds(await readKind(api, D.sounds.type)));
const pairPerformances = (files) => new Map(files.filter((f) => f.content.length === P.PERFORMANCE).map((f) => [f.bank * 16 + f.program, Uint8Array.from(f.content)]));
async function loadPerformances(api) {
  const all = [...await readKind(api, D.performances.type), ...await readKind(api, D.drawbars.type)];
  return (stateOf(api.ctx).performances = pairPerformances(all));
}

const soundMessages = (d, bank, i, ctx) => X.buildDump(D.sounds.type, P.placeSound(d, bank, i), P.soundName(d), chan(ctx));
/** Performance banks 1 to 7 travel as one kind, bank 8 (the drawbar ones) as another. */
const performanceKind = (bank) => (bank === 7 ? D.drawbars : D.performances);
export function performanceMessages(map, bank, ctx) {
  const kind = performanceKind(bank), files = [...map].filter(([k]) => performanceKind(k >> 4) === kind).sort((a, b) => a[0] - b[0]).map(([k, d]) => {
    const c = Array.from(d); c[3] = P.CLASS_PERFORMANCE; c[4] = k >> 4; c[5] = k & 15; return { bank: k >> 4, program: k & 15, content: c };
  });
  return X.buildDump(kind.type, files, kind.name, chan(ctx));
}

// ------------------------------------------------------------------ objects
const NAME = { length: 10, chars: charRange(32, 126), help: 'Letters, digits and signs, ten at most' };
const refuse = (text) => { toast(text, 'warn', 8000); return []; };
const NO_WAVE = `This sound has no wave yet. Use Take wave to give it one of a sound of the ${MODEL}.`;

const takeWave = async (api) => takeWaveOf(api, { model: MODEL, part: P, known: stateOf(api.ctx).sounds ?? await loadSounds(api), soundName: P.soundName, nameAt: P.nameAt });

const only = (type) => (msgs) => X.readDumps(msgs).filter((d) => d.type === type).flatMap((d) => d.files);
const sound = {
  key: 'sound', page: 'Sound', icon: '◆', label: 'Sound', size: P.SOUND, init: P.initSound, params: P.soundParams(), cols: 3, notLive: true,
  name: P.soundName, setName: P.nameSound, sections: P.SOUND_SECTIONS,
  groupInfo: {
    ...Object.fromEntries(P.ENV_GROUPS.map((g) => [g, { envelope: P.envelopeSpec }])),
    MultiFX: { note: P.FX_NOTE },
  },
  layout: [...P.TRACK_GROUPS, ...P.FX_GROUPS, ...P.LAYER_CARDS, ...P.OSC_CARDS, ...P.ENV_GROUPS, ...P.CURVE_GROUPS.filter((g) => !P.OSC_CARDS.includes(g))].map((group) => ({ group })),
  nameField: { ...NAME, get: P.soundName, set: P.nameSound },
  note: `Changes stay in the editor until you Store the sound and press ${RECEIVE} on the ${MODEL}.`,
  actions: [
    { label: 'Init', title: 'A plain sound to start from. It needs a wave before it can be stored', run: async (api) => api.setData(P.initSound()) },
    { label: 'Take wave…', title: `Gives an oscillator the wave of one of the ${MODEL}'s user sounds`, run: takeWave },
  ],
  toSyx: (d, ctx) => soundMessages(d, 0, 0, ctx), fromSyx: (msgs) => [...pairSounds(only(D.sounds.type)(msgs)).values()][0] ?? null,
  slots: {
    label: 'User sounds', banks: upTo(16).map((b) => [b, `User ${b + 1}`]), count: 128, slotLabel: (_b, i) => three(i), name: P.soundName, namesOnOpen: false,
    scanBank: async (api, bank, onName) => { const m = await loadSounds(api); for (const i of upTo(128)) onName(i, m.has(at(bank, i)) ? P.soundName(m.get(at(bank, i))) : ''); },
    scanNote: () => `The ${MODEL} sends all its user sounds together, with their waves: this can take some minutes.`,
    fetch: async (api, b, i) => { const m = stateOf(api.ctx).sounds ?? await loadSounds(api), d = m.get(at(b, i)); if (!d) throw new Error(`User ${b + 1} ${three(i)} is empty.`); return Uint8Array.from(d); },
    store: (b, i, ctx, d) => { if (!P.hasWaves(d)) return refuse(NO_WAVE); stateOf(ctx).sounds?.set(at(b, i), Uint8Array.from(d)); toast(PRESS, 'info', 12000); return soundMessages(d, b, i, ctx); },
    storeQuestion: (b, i, ctx) => { const n = ctx?.names?.sound?.get?.(`${b}:${i}`); return `Send this sound for User ${b + 1} ${three(i)}${n ? ` (${n.trim()})` : ''}? It is replaced once you press ${RECEIVE} on the ${MODEL}. The other sounds stay.`; },
    note: `Sounds saved on the ${MODEL}. Its own banks A to GMX are not sent: save one into a user bank there to edit it here.`,
  },
  toCommon: T.soundToCommon, fromCommon: T.soundFromCommon,
};

const performance = {
  key: 'performance', page: 'Performance', icon: '▤', label: 'Performance', size: P.PERFORMANCE, init: P.initPerformance, params: P.performanceParams(), cols: 3, namesFrom: ['sound'],
  name: (d) => P.nameAt(d, 7), setName: (d, n) => P.putName(d, 7, n),
  sections: [...upTo(P.TRACKS).map((t) => ({ key: P.trackSection(t), label: `Track ${t + 1}` })), { key: 'effects', label: 'Effects' }],
  layout: [...P.TRACK_GROUPS, ...P.FX_GROUPS].map((group) => ({ group })),
  groupInfo: { MultiFX: { note: P.FX_NOTE }, 'MIDI in keeps out': { note: 'What the track does not take from MIDI IN.' }, 'MIDI out keeps out': { note: 'What the track does not send to MIDI OUT.' } },
  nameField: { ...NAME, get: (d) => P.nameAt(d, 7), set: (d, t) => P.putName(d, 7, t) },
  sendParam: (p, _v, d, ctx) => {
    const f = P.liveField(p.offset);
    if (!f || (f.object === 0x14 && f.field === 10 && d[P.MODE] !== 0)) return []; // that number is the second MultiFX's type
    return X.setLive(f.object, f.track, f.field, Array.from(d.subarray(p.offset, p.offset + (p.size || 1))), chan(ctx));
  },
  multi: {
    page: 'MIDI channels', label: 'Tracks', count: P.TRACKS, section: P.trackSection, partLabel: (n, d) => (d ? `${n + 1} ${P.nameAt(d, P.TRACK + n * P.TRACK_SIZE + 4)}` : `Track ${n + 1}`), on: (n, d) => d[P.TRACK + n * P.TRACK_SIZE + 0x1a] > 0,
    channels: upTo(16).map((c) => [c + 1, String(c + 1)]),
    columns: [
      { label: 'Bank', params: ['Bank'], role: 'bank' }, { label: 'Program', params: ['Program'], role: 'patch' }, { label: 'In port', params: ['In port'] }, { label: 'Channel', params: ['In channel'], role: 'channel' },
      { label: 'Volume', params: ['Volume'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Transpose', params: ['Transpose'] }, { label: 'Keys', params: ['Lowest key', 'Highest key'] },
    ],
    note: 'Sixteen tracks, each on its own port and channel.',
  },
  note: `Select the same performance on the ${MODEL} to hear changes as you make them. Sounds, keys, pitch bend and the sends between effects are heard after Store only.`,
  actions: [{ label: 'Init', title: 'Sixteen tracks on channels 1 to 16. Nothing is sent', run: async (api) => api.setData(P.initPerformance()) }],
  toSyx: (d, ctx) => performanceMessages(new Map([[0, d]]), 0, ctx),
  fromSyx: (msgs) => [...pairPerformances(X.readDumps(msgs).filter((d) => d.type === 3 || d.type === 4).flatMap((d) => d.files)).values()][0] ?? null,
  slots: {
    label: 'User performances', banks: upTo(8).map((b) => [b, `Bank ${b + 1}`]), count: 16, slotLabel: (_b, i) => String(i + 1).padStart(2, '0'), name: (d) => P.nameAt(d, 7), namesOnOpen: false,
    scanBank: async (api, bank, onName) => { const m = await loadPerformances(api); for (const i of upTo(16)) onName(i, m.has(bank * 16 + i) ? P.nameAt(m.get(bank * 16 + i), 7) : ''); },
    fetch: async (api, b, i) => { const m = await loadPerformances(api), d = m.get(b * 16 + i); if (!d) throw new Error(`Bank ${b + 1} performance ${i + 1} is empty.`); return Uint8Array.from(d); },
    store: (b, i, ctx, d) => {
      const m = stateOf(ctx).performances;
      if (!m) return refuse(`Read the names first: a store replaces all user performances of the ${MODEL}, so the editor has to know them.`);
      m.set(b * 16 + i, Uint8Array.from(d)); toast(PRESS, 'info', 12000); return performanceMessages(m, b, ctx);
    },
    storeQuestion: (b, i, ctx) => {
      const m = stateOf(ctx).performances, n = m ? [...m.keys()].filter((k) => performanceKind(k >> 4) === performanceKind(b) && k !== b * 16 + i).length : 0;
      return m ? `Send this performance for bank ${b + 1}, ${i + 1}? The ${MODEL} replaces ${b === 7 ? 'all of bank 8' : 'banks 1 to 7'} once you press ${RECEIVE}: this one and the ${n} others as they were last read here go out together.` : 'The performances have to be read first (Read names). Nothing will be sent.';
    },
    note: `Performances saved on the ${MODEL}. To edit one of its own, save it into a user bank there first.`,
  },
  toCommon: T.performanceToCommon, fromCommon: T.performanceFromCommon,
};

const global = {
  key: 'global', page: 'Global', icon: '⚙', label: 'Global settings', size: P.GLOBALS.length, init: () => Uint8Array.from([0, 0, 3, 3, 0, 0, 1, 1, 1, 0, 0, 0]), params: P.GLOBAL_PARAMS, cols: 3, mainlib: false, autoLoad: true,
  fetch: async (api) => {
    const o = chan(api.ctx), d = global.init();
    for (const [object, count, bias] of [[7, 2, 0x40], [2, 2, 0], [8, 1, 0], [10, 8, 0]]) {
      const m = await api.request(X.askLive(object, 0, 0, count, o), (raw) => X.parseLive(raw)?.object === object, (raw) => X.parseLive(raw, bias));
      P.GLOBALS.forEach(([ob, field], i) => { if (ob === object && m.data[field] !== undefined) d[i] = m.data[field]; });
    }
    return d;
  },
  sendParam: (p, _v, d, ctx) => X.setLive(P.GLOBALS[p.offset][0], 0, P.GLOBALS[p.offset][1], [d[p.offset]], chan(ctx)),
  note: 'Changes are heard at once.',
};

// ------------------------------------------------------------------ dumps
const REPLACES = { 0: 'its whole setup, SysEx switch and number included', 3: 'its user performances in banks 1 to 7', 4: 'its user performances in bank 8', 5: 'its songs', 6: 'its user grooves', 7: 'its user arpeggios', 8: 'its user panels' };
const dumpsIn = (msgs) => { try { return X.readDumps(msgs); } catch { return []; } };
const headers = (msgs) => msgs.map((m) => X.parseMessage(Array.from(m))).filter((m) => m?.step === X.STEP.header);
export function tidySend(msgs, ctx) {
  if (headers(msgs).length > 1) return refuse(`The ${MODEL} takes one kind of data at a time. Send the parts one by one, and press ${RECEIVE} after each.`);
  if (headers(msgs).length && !dumpsIn(msgs).length) return refuse('This dump is damaged or cut short. Nothing was sent.');
  if (headers(msgs).length) toast(PRESS, 'info', 12000);
  return msgs.map((m) => (X.parseMessage(Array.from(m)) ? X.rechannel(Array.from(m), chan(ctx).channel) : m));
}
const STEPS = [[D.global, 'Setup', 2], [D.sounds, 'User sounds', 60], [D.kits, 'User drum kits', 10], [D.performances, 'User performances', 20], [D.drawbars, 'User drawbars', 5], [D.songs, 'Songs', 60], [D.grooves, 'User grooves', 10], [D.arpeggios, 'User arpeggios', 5], [D.panels, 'User panels', 5]];

// ------------------------------------------------------------------ demo mode: sounds of our own
function demoUnit() {
  const held = new Map(), globals = new Map([['7:0', 0x40], ['7:1', 0x40], ['2:0', 3], ['2:1', 3], ['8:0', 0], ...[0, 1, 1, 1, 1, 0, 0, 0].map((v, i) => [`10:${i}`, v])]);
  const put = (type, files, clear) => { const m = clear || !held.has(type) ? new Map() : held.get(type); for (const f of files) m.set(f.bank * 256 + f.program, f); held.set(type, m); };
  const make = (name, i, change) => {
    let d = P.initSound();
    d = P.editSound(d, (s) => { const e = s.layers[0].elements[0]; e.zones = [[0x7f, 0]]; e.data = [0, 1, 2, 3, 4, 5, 6, 7]; [...'DEMO WAVE'].forEach((c, k) => { e.settings[2 + k] = c.charCodeAt(0); }); change?.(s, e); });
    return P.placeSound(P.nameSound(d, name), 0, i);
  };
  put(1, [
    ...make('Demo Keys', 0, (_s, e) => { e.envelopes.ampOn = { steps: [{ time: 0, level: 100 }, { time: 80, level: 30 }], loop: 0 }; }),
    ...make('Demo Pad', 1, (_s, e) => { S.setField(e, 'filter.type', 1); S.setField(e, 'filter.cutoff', 90); e.envelopes.ampOn = { steps: [{ time: 70, level: 100 }], loop: 0 }; }),
    ...make('Demo Duo', 2, (s, e) => { s.layers[0].head[3] = 5; const two = structuredClone(e); S.setField(two, 'wave.fine', 6); s.layers[0].elements.push(two); }),
  ]);
  const perf = (name, k) => { const d = P.initPerformance(); P.putName(d, 7, name); d[4] = k >> 4; d[5] = k & 15; for (const t of upTo(4)) P.setTrackSound(d, P.TRACK + t * P.TRACK_SIZE, t, 3 * k + t); return { bank: k >> 4, program: k & 15, content: Array.from(d) }; };
  put(3, [perf('Demo Split', 0), perf('Demo Stage', 1)]);
  let coming = null; const samples = simulateSamples();
  return { samples, handle(raw) {
    const sample = samples.handle(raw); if (sample) return sample;
    const m = Array.from(raw), p = X.parseMessage(m);
    if (p?.step === X.STEP.request) { const files = [...(held.get(m[6])?.values() ?? [])]; return files.length ? X.buildDump(m[6], files, kindOf(m[6]), { channel: p.channel }) : []; }
    if (p?.step === X.STEP.header) { coming = [m]; return []; }
    if (p?.step === X.STEP.packet && coming) { coming.push(m); const d = dumpsIn(coming)[0]; if (d) { put(d.type, d.files, d.type > 2); coming = null; } return []; }
    if (m[1] === X.MAKER && (m[2] & 0xf0) === 0x30) {
      if (m[3] === 1) { globals.set(`${m[7]}:${m[8]}`, ((m[9] << 4) | m[10]) + (m[7] === 7 ? 0x40 : 0) & 255); return []; }
      const data = upTo(m[10]).flatMap((i) => { const v = globals.get(`${m[6]}:${m[7] + i}`) ?? 0; return [v >> 4, v & 15]; }), out = [X.MAKER, m[2], 1, 1, 0x12, m[5], m[6], m[7], ...data];
      return [[0xf0, ...out, out.reduce((a, v) => a ^ v, 0), 0xf7]];
    }
    return m[0] === 0xf0 ? [] : null;
  } };
}

export default {
  coverage: 'Edits user sounds, user performances and global settings. Samples go both ways as WAV files. The own sounds of the unit and most MultiFX names are in a memory that no OS update holds. Checked in an emulator, not on hardware.',
  pages: [samplesPage],
  sysex: { manufacturer: [X.MAKER], deviceIdDefault: 0 }, identity: false, minGap: 20,
  unitSetup: [
    { name: 'System excl.', value: 'On', where: 'MIDI page with 1. Common channel, item 9', need: 'everything this editor reads and sends.', required: true, more: 'Off: the unit neither answers nor takes anything.' },
    { name: 'Sysex I.D.#', value: 'The device ID set here', where: 'Same page, item 10', need: 'everything this editor reads and sends.', required: true },
    { name: RECEIVE, value: 'Press it after each store or dump', where: 'MIDI, MIDI DUMP', need: 'storing sounds and performances and sending dumps back.', more: 'The unit keeps what arrives aside until this is pressed. One kind of data at a time.' },
  ],
  isOwn: (raw) => raw[0] === 0xf0 && raw[1] === X.MAKER, isRequest: (raw) => X.parseMessage(Array.from(raw))?.step === X.STEP.request, recognise: (raw) => { const m = X.parseMessage(Array.from(raw)); return !!m && (m.step === X.STEP.header || m.step === X.STEP.packet); },
  speedTest: { only: true, read: { probe: { label: 'a global setting', bytes: (ctx) => X.askLive(10, 0, 0, 1, chan(ctx)), match: (raw) => X.parseLive(raw)?.object === 10 }, dump: 'global' } },
  simulate: demoUnit,
  describe: (raw) => describeMessage(raw, MODEL, kindOf),
  libraryItems: (msgs, ctx) => {
    let dumps; try { dumps = X.readDumps(msgs); } catch { return msgs.map((m, i) => ({ key: String(i), label: `Message ${i + 1}`, name: '', msgs: [m] })); }
    return dumps.flatMap((d, n) => {
      if (d.type === 1) { const l = [...pairSounds(d.files)]; if (l.length) return l.map(([k, x]) => ({ key: `${n}:${k}`, label: `User ${(k >> 7) + 1} ${three(k & 127)}`, name: P.soundName(x), object: 'sound', data: x, msgs: soundMessages(x, k >> 7, k & 127, ctx) })); }
      if (d.type === 3 || d.type === 4) { const l = [...pairPerformances(d.files)]; if (l.length) return l.map(([k, x]) => ({ key: `${n}:${k}`, label: `Performance ${(k >> 4) + 1}-${(k & 15) + 1}`, name: P.nameAt(x, 7), object: 'performance', data: x, msgs: performanceMessages(new Map([[k, x]]), k >> 4, ctx) })); }
      return [{ key: String(n), label: `${kindOf(d.type)} (${d.count})`, name: '', msgs: d.msgs }];
    });
  },
  tidySend,
  sendQuestion: (msgs) => {
    const d = dumpsIn(msgs); if (d.length !== 1) return null;
    const what = d[0].type === 1 ? `${d[0].files.filter((f) => f.program < 128).length} user sound(s) of the same numbers` : d[0].type === 2 ? 'the drum kits of the same numbers' : REPLACES[d[0].type];
    return { title: `Send to the ${MODEL}`, text: `Once you press ${RECEIVE} on the ${MODEL}, this replaces ${what}.`, more: d[0].type > 2 ? 'All of that kind is cleared first, also what is not in this dump.' : 'The others stay.', ok: 'Send' };
  },
  fullDump: STEPS.map((x) => dumpStep(...x)),
  requests: STEPS.map(([d, label]) => ({ label, bytes: (ctx) => X.requestDump(d.type, chan(ctx)) })),
  objects: [sound, performance, global],
};
