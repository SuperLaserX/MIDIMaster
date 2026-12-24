// Generalmusic WK2 HD, WK2000 HD and WK1 (docs/devices/gem-wk2.md): one operating system in three versions. Read from it and checked by running it
// (tools/gem/wk2_board.mjs, tests/gem-wk2-emu.test.js), not on hardware.
//
// The units take live changes on the channel of each track, and choose performances, styles and effects on their Common channel. They store nothing
// that comes by MIDI. What they send: the settings of all tracks when a performance is chosen, and a dump of the performances from their panel.

import { toast } from '../../core/ui/dom.js';
import { charRange } from '../generic/namefield.js';
import { demoUnit } from './gem-wk2-demo.js';
import * as X from './gem-wk2-protocol.js';
import * as P from './gem-wk2-params.js';
import * as T from './gem-wk2-translate.js';
import { EFFECTS, PARTS, REVERBS, ROTARY, STYLES, kitSelect } from './gem-wk2-data.js';

const upTo = (n) => Array.from({ length: n }, (_, i) => i);
const PLACES = 63, DUMP_STEPS = 'press ENTER on the MIDI functions page, choose Dump with + or -, turn the dial to PERF, then press ENTER twice. It takes about a minute.';
const COMMON_OFF = 'The unit sent nothing. Its Common channel must be the MIDI channel selected here, and its MIDI Out must be connected.';

const states = new WeakMap();
/** What is known of the connected unit: `bank`: the performances of its last dump. */
const stateOf = (ctx) => { const key = ctx?.data ?? states; let s = states.get(key); if (!s) states.set(key, s = { bank: null, dump: [] }); return s; };
const common = (ctx) => (ctx?.channel ?? 0) & 15;

// ------------------------------------------------------------------ listening
/** Puts a setting the unit sent into the performance; false: no track is on that channel. */
export function applyHeard(d, x) {
  let used = false;
  for (const t of upTo(P.TRACKS)) {
    if (P.channelOf(d, t) !== x.channel) continue; const at = P.trackAt(t); used = true;
    if (x.what === 'sound') { d[at + 3] = (d[at + 3] & 0xf0) | x.bank; d[at + 4] = x.value; }
    else if (x.what === 'volume') d[at + 1] = x.value; else if (x.what === 'pan') d[at + 2] = Math.max(1, x.value >> 1);
    else if (x.what === 'reverb') d[at + 7] = (d[at + 7] & 0xf0) | (x.value >> 3); else if (x.what === 'effect') d[at + 7] = (d[at + 7] & 15) | ((x.value >> 3) << 4);
    else if (x.what === 'bend') d[at + 8] = (d[at + 8] & 0xf0) | Math.min(12, x.value); else if (x.what === 'coarse') d[at + 10] = (x.value - 64) & 255;
  }
  return used;
}
const heard = { g: null, off: null, busy: false };
/** Keeps the open performance as the unit plays it, and a dump of the performances when one comes. Called from def.status, as that runs when a connection opens. */
function follow(g) {
  if (heard.g === g) return; heard.off?.(); Object.assign(heard, { g, off: null, busy: false }); if (!g?.transport?.on) return;
  const take = X.listener(); let timer = null;
  const drawn = () => { timer ??= setTimeout(() => { timer = null; g.emit?.('object', 'performance'); }, 200); };
  const offs = [
    g.transport.on('midi', (raw) => { const x = take(raw), d = g.objectData?.performance; if (x && d && !heard.busy && applyHeard(d, x)) drawn(); }),
    g.transport.on('sysex', (raw) => {
      const p = X.parseDump(raw); if (!p || p.kind === 'start') return; const st = stateOf(g.ctx); if (p.kind === 'header') st.dump = [];
      st.dump.push(Array.from(raw)); if (p.kind !== 'packet' || p.groups === 15) return;
      const [found] = X.readDumps(st.dump); st.dump = []; if (found?.data.length > P.SIZE + 7) { st.bank = P.split(found.data).slice(0, PLACES); drawn(); }
    }),
  ];
  heard.off = () => { offs.forEach((f) => f?.()); clearTimeout(timer); };
}
/** Collects what the unit sends for a performance on top of `d`, until it is silent again. */
function listen(g, d, { first, start }) {
  return new Promise((resolve, reject) => {
    const take = X.listener(); let count = 0, timer, off; heard.busy = true;
    const end = (done) => { clearTimeout(timer); off?.(); heard.busy = false; done(); };
    const wait = (ms) => { clearTimeout(timer); timer = setTimeout(() => end(() => (count > 40 ? resolve(d) : reject(new Error(COMMON_OFF)))), ms); };
    off = g.transport.on('midi', (raw) => { const x = take(raw); if (x && applyHeard(d, x)) count++; wait(count ? 500 : first); });
    wait(first); start?.();
  });
}
const choose = (api, i) => { for (const m of X.select(common(api.ctx), 48, i)) api.g.client.send(Uint8Array.from(m)); };
/** The performance on the page, or a new one: the unit does not send names, effects and channels, so the channels stay as set here. */
function basis(ctx, from) {
  const now = ctx.data?.performance, d = Uint8Array.from(from ?? P.init());
  if (now) for (const t of upTo(P.TRACKS)) d[P.trackAt(t) + P.CHANNEL] = now[P.trackAt(t) + P.CHANNEL]; d.fill(64, P.TONES_AT);
  if (!from) P.putName(d, ''); return d;
}

// ------------------------------------------------------------------ sending
function sender(model) {
  const { kitShift } = model;
  const sound = (d, t, ch) => { if (t) return X.select(ch, P.bankOf(d, t), d[P.trackAt(t) + 4]); const to = kitSelect(P.bankOf(d, 0) * 128 + d[P.trackAt(0) + 4], kitShift); return to ? X.select(ch, ...to) : []; };
  const tone = (d, t, ch, k) => X.nrpn(ch, 1, P.TONES[k][2], d[P.toneAt(k, t)]);
  const TRACK = {
    bank: sound, sound, kit: sound, channel: () => [],
    volume: (d, t, ch) => [X.cc(ch, 7, d[P.trackAt(t) + 1])], pan: (d, t, ch) => [X.cc(ch, 10, 2 * d[P.trackAt(t) + 2])],
    reverb: (d, t, ch) => [X.cc(ch, 91, (d[P.trackAt(t) + 7] & 15) << 3)], effect: (d, t, ch) => [X.cc(ch, 93, (d[P.trackAt(t) + 7] >> 4) << 3)],
    bend: (d, t, ch) => X.rpn(ch, 0, Math.min(12, d[P.trackAt(t) + 8] & 15)), fine: (d, t, ch) => X.rpn(ch, 1, (d[P.FINE + t] + 64) & 127), coarse: (d, t, ch) => X.rpn(ch, 2, (d[P.trackAt(t) + 10] + 64) & 127),
    ...Object.fromEntries(P.TONES.map(([key], k) => [key, (d, t, ch) => tone(d, t, ch, k)])),
  };
  const effectType = (d, ctx) => { const v = P.fxType(d); return v === ROTARY ? [X.cc(common(ctx), 16, 64), X.cc(common(ctx), 48, EFFECTS[v].cc)] : v === 10 ? [X.ENSEMBLE_1] : [X.effect(X.FX.type, v)]; };
  /** One of the two settings: null when only choosing the type brings the value. */
  const one = (d, w) => { if (P.fxType(d) === ROTARY) return []; const step = P.stepOf.effect(d, w); return step === null ? null : [X.effect(w ? X.FX.second : X.FX.first, step * 8)]; };
  const whole = (d, ctx) => [...effectType(d, ctx), ...(one(d, 0) ?? []), ...(one(d, 1) ?? [])];
  const COMMON = {
    reverbType: (d) => [X.effect(X.FX.reverbType, P.reverbType(d))], reverbTime: (d) => [X.effect(X.FX.reverbTime, P.stepOf.reverbTime(d) * 8)], effectType,
    effectA: (d, ctx) => one(d, 0) ?? whole(d, ctx), effectB: (d, ctx) => one(d, 1) ?? whole(d, ctx),
  };
  const param = (p, _v, d, ctx) => { const m = /^t(\d+)\.(\w+)$/.exec(p.key); if (!m) return COMMON[p.key](d, ctx); const t = Number(m[1]), ch = P.channelOf(d, t); return ch > 15 ? [] : TRACK[m[2]](d, t, ch); };
  const ORDER = [sound, ...['volume', 'pan', 'reverb', 'effect', 'bend', 'fine', 'coarse', ...P.TONES.map(([key]) => key)].map((k) => TRACK[k])];
  const all = (d, ctx) => [...upTo(P.TRACKS).flatMap((t) => { const ch = P.channelOf(d, t); return ch > 15 ? [] : ORDER.flatMap((f) => f(d, t, ch)); }), ...COMMON.reverbType(d), ...COMMON.reverbTime(d), ...whole(d, ctx)];
  return { param, all };
}

// ------------------------------------------------------------------ the page of the player's own controls
const SW = [[32, 'harmony', 'Harmony'], [33, 'arrange', 'Arrange'], [37, 'arrangeMemory', 'Arrange memory'], [38, 'lowerMemory', 'Lower memory'], [40, 'keyStart', 'Key start'], [48, 'singleTouch', 'Single touch play'], [49, 'styleLock', 'Style lock'], [51, 'tempoLock', 'Tempo lock'], [61, 'rotary', 'Rotary']];
const KINDS = [[32, 'style', 'Style', STYLES.map((n, i) => [i, n])], [44, 'userStyle', 'User style', upTo(8).map((i) => [i, `User ${i + 1}`])], [62, 'songStyle', 'Song style', upTo(7).map((i) => [i, `Song style ${i + 1}`])], [56, 'song', 'Song', upTo(7).map((i) => [i, `Song ${i + 1}`])]];
const shot = (n) => ({ ctx }) => X.cc(common(ctx), 80, n);
const button = (label, title, make) => ({ label, title, run: (api) => api.send(make(api)) });
const arranger = {
  key: 'arranger', page: 'Styles', icon: '♫', label: 'Styles and songs', size: 16, init: () => new Uint8Array(16), mainlib: false, cols: 3,
  note: 'The unit does not report these. They need its Common channel.',
  params: [
    ...KINDS.map(([bank, key, label, options], i) => ({ key, label, group: 'Play', offset: i, options, send: (v, ctx) => X.select(common(ctx), bank, v) })),
    ...SW.map(([n, key, label], i) => ({ key, label, group: 'Switches', offset: 4 + i, options: [[0, 'Off'], [1, 'On']], control: 'switch', send: (v, ctx) => X.cc(common(ctx), 81, n | (v ? 64 : 0)) })),
  ],
  actions: [
    button('Start', 'Starts the style or song', () => [0xfa]), button('Stop', 'Stops the style or song', () => [0xfc]), button('Intro', 'Plays the intro', shot(8)), button('Ending', 'Plays the ending', shot(16)),
    ...upTo(4).map((i) => button(`Var ${i + 1}`, `Variation ${i + 1} of the style`, shot(24 + i))), button('Fill <', 'A fill, then the variation before', shot(1)), button('Fill ><', 'A fill, then the same variation', shot(0)), button('Fill >', 'A fill, then the next variation', shot(2)),
    button('Tempo -', 'One step slower', shot(67)), button('Tempo +', 'One step faster', shot(66)), button('Fade in / out', 'Fades the music in or out', shot(59)),
  ],
};
const master = {
  key: 'master', page: 'Master', icon: '⚙', label: 'Master settings', size: 4, init: () => Uint8Array.from([64, 24, 100, 100]), mainlib: false, cols: 2,
  note: 'The unit does not report these.',
  params: [
    { key: 'tune', label: 'Master tune', group: 'Tuning', offset: 0, min: 0, max: 127, format: (v) => (v > 64 ? `+${v - 64}` : String(v - 64)), send: (v) => X.tune(v) },
    { key: 'transpose', label: 'Transpose', group: 'Tuning', offset: 1, min: 0, max: 48, format: (v) => (v > 24 ? `+${v - 24}` : String(v - 24)), help: 'Semitones', send: (v) => X.transpose(v) },
    { key: 'reverbLevel', label: 'Reverb level', group: 'Effects', offset: 2, min: 0, max: 127, control: 'fader', send: (v) => X.effect(X.FX.reverbLevel, v) },
    { key: 'effectLevel', label: 'Effect level', group: 'Effects', offset: 3, min: 0, max: 127, control: 'fader', send: (v) => X.effect(X.FX.level, v) },
  ],
  sendAll: { label: 'Send', memory: false, build: (d) => master.params.map((p) => p.send(d[p.offset])) },
};

// ------------------------------------------------------------------ the notes of the drum kit
const drumList = P.drumParams(), drumParam = new Map(drumList.map((p) => [p.key, p]));
const drumMessages = (d, at, ctx) => { const now = ctx?.data?.performance, ch = now ? P.channelOf(now, 0) : 9; return ch > 15 ? [] : X.nrpn(ch, P.DRUM_COLUMNS[at % 5][2], P.NOTES[Math.floor(at / 5)], d[at]); };
const drums = {
  key: 'drums', page: 'Drum notes', icon: '▦', label: 'Drum notes', size: P.DRUMS_SIZE, init: P.initDrums, params: drumList, mainlib: false,
  sections: [...new Set(drumList.map((p) => p.section))].map((key) => ({ key, label: `Octave ${Number(key.slice(1)) - 1}` })),
  kit: {
    label: 'Drum notes', columns: P.DRUM_COLUMNS.map(([key, label]) => ({ key, label })), param: (_m, col, note) => drumParam.get(`n${note}.${col}`) ?? null, channel: (_m, g) => { const d = g.objectData?.performance, ch = d ? P.channelOf(d, 0) : 9; return ch > 15 ? null : ch; }, playTitle: 'Plays on the channel of the Drum track',
    maps: () => [{ key: 'kit', label: '', kit: { label: 'Kit of the Drum track', title: '', notes: P.NOTES.map((note) => ({ note, label: P.noteLabel(note) })) } }],
  },
  note: 'The unit does not report these: the table starts with values of this app. A change sets that note until another kit is chosen.',
  sendParam: (p, _v, d, ctx) => drumMessages(d, p.offset, ctx),
};

// ------------------------------------------------------------------ the definition
export function wk2Unit(model) {
  const { name: MODEL } = model, { param, all } = sender(model), label = (i) => String(i + 1);
  const performance = {
    key: 'performance', page: 'Performance', icon: '▤', label: 'Performance', size: P.SIZE, init: P.init, params: P.PARAMS, cols: 3, fetchOnOpen: false, readNeedsButton: 'choose a performance on the unit',
    name: P.nameOf, setName: P.putName, nameField: { length: 8, ...charRange(32, 126), get: P.nameOf, set: P.putName, help: 'The name in this app: the unit takes no names by MIDI' },
    sections: [{ key: 'common', label: 'Effects' }, ...upTo(P.TRACKS).map((t) => ({ key: P.section(t), label: PARTS[t] }))], layout: [...P.GROUPS.common, ...P.GROUPS.track].map((group) => ({ group })),
    groupInfo: { Tone: { note: 'Added to the sound. The unit cannot store these.' } },
    fetch: async (api) => { const demo = !!api.g.transport.sim; if (!demo) api.toast?.(`Now choose a performance on the ${MODEL}.`, '', 8000); return listen(api.g, basis(api.ctx), { first: demo ? 2000 : 30000, start: () => { if (demo) choose(api, 0); } }); },
    sendParam: param, sendAll: { label: 'Send', memory: false, build: all },
    note: `You hear changes at once. To keep them, store the performance on the ${MODEL}: it stores nothing by MIDI. Lower, Upper 1 and Upper 2 take changes only while they are on.`,
    actions: [{ label: 'Init', title: 'A piano on Upper 1, every track on its usual channel', run: async (api) => api.setData(P.init()) }],
    multi: {
      page: 'MIDI channels', label: 'Tracks', count: P.TRACKS, section: P.section, partLabel: (t) => PARTS[t], on: (t, d) => P.channelOf(d, t) < 16, channels: upTo(16).map((c) => [c, String(c + 1)]),
      columns: [{ label: 'Bank', params: ['Bank'], role: 'bank' }, { label: 'Sound', params: ['Sound', 'Kit'], role: 'patch' }, { label: 'Channel', params: ['Channel'], role: 'channel' }, { label: 'Volume', params: ['Volume'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Reverb', params: ['Reverb send'] }, { label: 'Effect', params: ['Effect send'] }, { label: 'Transpose', params: ['Transpose'] }],
      note: `Set the channels as on the ${MODEL}: they cannot be changed by MIDI. Tracks on one channel change together.`,
    },
    toSyx: (d) => X.buildDump(d), fromSyx: (msgs) => X.readDumps(msgs).flatMap((x) => P.split(x.data))[0] ?? null,
    slots: {
      label: 'Performances', banks: [[0, 'Performances']], count: PLACES, slotLabel: (_b, i) => label(i), name: P.nameOf, writable: () => false, scannable: () => false,
      names: (_b, ctx) => stateOf(ctx).bank?.map(P.nameOf) ?? null,
      recall: (_b, i, ctx) => X.select(common(ctx), 48, i),
      fetch: async (api, _b, i) => listen(api.g, basis(api.ctx, stateOf(api.ctx).bank?.[i]), { first: 3000, start: () => choose(api, i) }),
      note: () => 'Edit chooses the performance on the unit and reads its tracks. Names and effects come only with a dump from its panel.',
    },
    toCommon: T.toCommon, fromCommon: T.fromCommon,
  };
  const single = (msgs) => X.readDumps(msgs).flatMap((x) => P.split(x.data));
  const libraryItems = (msgs) => { const list = single(msgs); return list.map((data, i) => ({ key: String(i), label: list.length > 1 ? `Performance ${label(i)}` : 'Performance', name: P.nameOf(data), object: 'performance', data, msgs: X.buildDump(data) })); };
  return {
    coverage: `Edits the sounds, mixer, tuning, tone and effects of the performance that plays, live, and the notes of the drum kit. Chooses performances, styles and songs. The ${MODEL} stores nothing by MIDI. Checked with its operating system in an emulator, not on hardware.`,
    sysex: { manufacturer: [X.MAKER], deviceIdDefault: 0 }, deviceId: false, identity: false, minGap: 1,
    // the unit takes messages from a queue of 1 KB; choosing a performance or a sound, and an effect type, keeps it busy
    gapAfter: (b, ctx) => ((b[0] & 0xf0) === 0xc0 ? ((b[0] & 15) === common(ctx) ? 500 : 30) : b[0] === 0xf0 ? 60 : b[1] === 48 && (b[0] & 0xf0) === 0xb0 ? 400 : 0),
    unitSetup: [
      { name: 'Common', value: 'The MIDI channel selected here', where: 'MIDI functions, Channel, after track 16.', need: 'choosing performances and styles, and reading.', required: true, more: 'The unit\'s own performances have it Off. Channel 16 is a good choice.' },
      { name: 'Chn/Lock', value: 'On', where: 'MIDI functions.', need: 'keeping the channels.', required: true, more: 'With Off, each performance brings its own channels and switches the Common channel off.' },
      { name: 'Channel', value: 'As on the MIDI channels page here', where: 'MIDI functions, Channel.', need: 'changes to reach the right track.' },
    ],
    status: (g) => { follow(g); return []; },
    isOwn: (raw) => !!X.parseDump(raw) || X.isLive(raw), isRequest: () => false, recognise: (raw) => !!X.parseDump(raw),
    panelDump: { text: DUMP_STEPS, quiet: 4000 },
    describe: (raw) => { const p = X.parseDump(raw); return p ? `${MODEL} performance dump, ${p.kind === 'packet' ? `packet ${p.n + 1}` : p.kind}` : X.isLive(raw) ? `${MODEL} setting` : null; },
    libraryItems,
    /** The unit ignores a dump: one performance goes as live messages. */
    tidySend: (msgs, ctx) => {
      if (!msgs.some((m) => X.parseDump(m))) return msgs; const list = single(msgs);
      if (list.length === 1) return all(list[0], ctx); toast(list.length ? `The ${MODEL} takes no dump. Open one performance and send it.` : 'This dump is damaged or cut short. Nothing was sent.', 'warn', 8000); return [];
    },
    simulate: () => demoUnit(model),
    objects: [performance, drums, arranger, master],
  };
}
export const _test = { stateOf, sender, listen, REVERBS };
