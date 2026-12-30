// Behringer RD-8 (OS 2.0): drum machine with eleven analog voices, 16 songs of 16 patterns each. From its own OS 2.0.6
// (STM32F4), run in an emulator (tools/behringer/rd8_emu.py); docs/devices/behringer-rd8.md.
//
// Patterns, songs and settings are read and written over USB. Its knobs are analog and not on MIDI, but the cutoff (CC 74).
// The MIDI sockets take the same messages and give songs and settings, no patterns: asked for one there, OS 2.0.6 sends it cut
// off and damages the pattern in use, so that is never asked. What says "in use" is the unit's working copy: a pattern read is
// that copy when it belongs to the song in use. A store writes the memory and that copy, and stops the RD-8.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes, tidy } from './translate-helpers.js';
import * as X from './behringer-rd8-codec.js';
import * as V from './behringer-rd8-params.js';
import * as R from './behringer-rd8-groove.js';
import { simulate } from './behringer-rd8-sim.js';

const { M, F, G, SHARED, SONGS, same } = X, { stateOf, placeKey } = R;
const NAME = 'RD-8', FAMILY = 'behringer-rd8', USB = /rd-?8/i;
const upTo = (n) => Array.from({ length: n }, (_, i) => i);
const idOf = (x) => (x?.deviceId ?? 0) & 15;
const placeName = (song, pattern) => `Song ${song + 1}, pattern ${pattern + 1}`;
const redraw = (g) => g.emit?.('groove-batch', { reload: true });

// ------------------------------------------------------------------ reading
async function ask(g, bytes, take, timeout = 1500) {
  const r = await g.client.request(Uint8Array.from(bytes), { match: (_m, raw) => !!take(raw), timeout });
  return take(Uint8Array.from(r.raw ?? r));
}
const versionIn = (raw) => { const m = X.parse(raw); return m?.cmd === 0x09 ? { version: Array.from(m.data.slice(1, 4)) } : null; };
/** A dump; when none comes it is asked for its version, which it gives even with USB out off. */
async function readDump(g, flags, song, pattern, kind) {
  try {
    return await ask(g, M.request(idOf(g.ctx), flags, song, pattern), (raw) => { const x = X.dumpOf(raw); return x && !x.old && x.kind === kind && (kind === 'settings' || (x.song === song && x.pattern === pattern)) ? x : null; });
  } catch (err) {
    if (err?.cancelled) throw err;
    const there = await ask(g, M.version(idOf(g.ctx)), versionIn, 700).catch(() => null);
    if (there) throw new Error(`The ${NAME} is there but sends no data: set USB OUT to a channel (SETTINGS, step 2, TAP/HOLD).`);
    throw err;
  }
}
async function readPattern(g, song, pattern) {
  if (!g.can('patterns')) throw new Error(g.cannot('patterns')); // over DIN the request itself does harm
  const { data } = await readDump(g, F.PATTERN, song, pattern, 'pattern');
  R.took(stateOf(g), 'patterns', placeKey(song, pattern), data);
  return data;
}
async function readSong(g, song) {
  const { data } = await readDump(g, F.SONG, song, 0, 'song');
  R.took(stateOf(g), 'songs', song, data);
  return data;
}
async function readSettings(g) {
  const { data } = await readDump(g, F.SETTINGS, 0, 0, 'settings');
  stateOf(g).using = { song: data[G.song] & 15, pattern: data[G.pattern] & 15 };
  return data;
}
/** The Pattern settings and Song settings pages follow what the groove pages change, and the other way round. */
function show(g, what, key) {
  const st = stateOf(g), e = st[what].get(key), here = what === 'patterns' ? st.place : st.song;
  if (e && here === key) g.setObjectData?.(what === 'patterns' ? 'pattern' : 'song', e.data);
}
const follow = (what) => (_p, _v, d, ctx) => { const st = stateOf(ctx), key = what === 'patterns' ? st.place : st.song; if (key !== null) R.keep(st, what, key, d); return null; };

// ------------------------------------------------------------------ storing
const labelOf = (what, key) => (what === 'patterns' ? placeName(key >> 4, key & 15) : `Song ${key + 1}`);
function pending(api) {
  const st = stateOf(api.g);
  return ['songs', 'patterns'].flatMap((what) => [...st[what]].filter(([, e]) => R.edited(e)).sort((a, b) => a[0] - b[0]).map(([key, e]) => ({
    key: `${what}:${key}`, what, id: key, label: `${labelOf(what, key)}${what === 'songs' ? ' (order and settings)' : ''}`, detail: e.read ? '' : 'not read before: it replaces what is there',
    undo: () => { if (e.read) R.took(st, what, key, e.read); else st[what].delete(key); show(api.g, what, key); },
  })));
}
const storing = (what, key, d, id) => (what === 'patterns' ? M.storePattern(id, key >> 4, key & 15, d) : M.storeSong(id, key, d));
/** Reads a place again: does it hold d? Null: this connection cannot tell. */
async function holds(g, what, key, d) {
  if (!g.can(what === 'patterns' ? 'patterns' : 'reply')) return null;
  return same(what === 'patterns' ? await readPattern(g, key >> 4, key & 15) : await readSong(g, key), (what === 'patterns' ? X.cleanPattern : X.cleanSong)(d));
}
async function sendChanges(api) {
  const { g } = api, st = stateOf(g), list = pending(api), wrong = [], unsure = [];
  if (!list.length) return null;
  if (!(await api.confirm(`Store on the ${NAME}`, `${list.length} change${list.length > 1 ? 's' : ''}: ${list.slice(0, 6).map((x) => x.label).join('; ')}${list.length > 6 ? ' ...' : ''}. The ${NAME} stops playing.`, 'Store'))) return null;
  try {
    for (const [i, x] of list.entries()) {
      g.setBusy?.(1, `Storing ${x.label} (${i + 1} of ${list.length})`);
      const d = Uint8Array.from(st[x.what].get(x.id).data);
      await g.client.send(Uint8Array.from(storing(x.what, x.id, d, idOf(g.ctx))));
      const ok = await holds(g, x.what, x.id, d);
      if (ok === false) { R.keep(st, x.what, x.id, d); wrong.push(x.label); } else { if (ok === null) { unsure.push(x.label); R.took(st, x.what, x.id, d); } show(g, x.what, x.id); }
    }
  } finally { g.setBusy?.(0); }
  redraw(g);
  if (!wrong.length && !unsure.length) api.toast(`Stored and read back: ${list.length}.`, 'good', 3000);
  return [...(wrong.length ? [`Not kept by the ${NAME}: ${wrong.join('; ')}. The changes are still here.`] : []), ...(unsure.length ? [`Sent, but not checked (patterns can be read over USB only): ${unsure.join('; ')}.`] : [])];
}
async function readAll(api) {
  const { g } = api, st = stateOf(g), kept = pending(api).map((x) => [x.what, x.id, st[x.what].get(x.id).data]);
  try {
    for (const s of upTo(SONGS)) {
      g.setBusy?.(1, `Reading song ${s + 1} of ${SONGS}`);
      await readSong(g, s);
      if (g.can('patterns')) for (const p of upTo(16)) await readPattern(g, s, p);
    }
  } finally { g.setBusy?.(0); for (const [what, key, d] of kept) R.keep(st, what, key, d); }
}

// ------------------------------------------------------------------ Head Library: patterns and songs go back into an RD-8
const native = (what, name, size, init, missing) => ({
  toCommon: (d) => ({ model: COMMON_MODEL, kind: 'sequence', name: name(d), extra: { family: `${FAMILY}-${what}`, model: FAMILY, memory: toBase64(d), match: hashBytes(d) } }),
  fromCommon: (c, base) => {
    const r = emptyReport(), d = c?.extra?.family === `${FAMILY}-${what}` && c.extra.memory ? fromBase64(c.extra.memory) : null;
    if (d?.length === size) { r.mapped.push('all of it'); return { data: d, report: tidy(r) }; }
    r.dropped.push(missing);
    return { data: Uint8Array.from(base?.length === size ? base : init()), report: tidy(r) };
  },
});

// ------------------------------------------------------------------ pages
const slotsOf = (what) => ({
  needs: what === 'patterns' ? 'patterns' : 'reply', storeNeeds: 'sysex', writable: () => true, scannable: () => false,
  storeQuestion: (b, i) => `Store in ${labelOf(what, what === 'patterns' ? placeKey(b, i) : i)}? It replaces what is there, and the ${NAME} stops playing.`,
  store: (b, i, ctx, d) => storing(what, what === 'patterns' ? placeKey(b, i) : i, d, idOf(ctx)),
  stored: async ({ g }, b, i, d) => {
    const st = stateOf(g), key = what === 'patterns' ? placeKey(b, i) : i, ok = await holds(g, what, key, d);
    if (ok === null) throw new Error('not readable here');
    if (ok) st[what === 'patterns' ? 'place' : 'song'] = key;
    return ok;
  },
});
const shown = (what) => (ctx) => { const st = stateOf(ctx), key = what === 'patterns' ? st.place : st.song; return `${key === null ? `Not read from the ${NAME} yet.` : `${labelOf(what, key)}.`} Changes wait here until Store, or Send changes on the Pattern page.`; };
const patternObj = {
  key: 'pattern', page: 'Pattern settings', icon: '▤', label: 'Pattern', size: X.PATTERN, init: X.initPattern, needs: 'sysex', notLive: true, cols: 3,
  params: V.PATTERN_PARAMS, sections: V.PATTERN_SECTIONS, layout: V.PATTERN_LAYOUT, groupInfo: V.PATTERN_INFO,
  name: V.patternTitle, note: shown('patterns'), sendParam: follow('patterns'),
  fetch: async ({ g }) => { await readSettings(g); const st = stateOf(g), u = st.using, d = await readPattern(g, u.song, u.pattern); st.place = placeKey(u.song, u.pattern); return d; },
  actions: [{ label: 'Init', title: 'An empty pattern, here only', run: (api) => { const d = X.initPattern(); api.setData(d); follow('patterns')(null, null, d, api.ctx); api.refresh?.(); } }],
  slots: {
    ...slotsOf('patterns'), label: 'Patterns', banks: upTo(SONGS).map((s) => [s, `Song ${s + 1}`]), count: 16, slotLabel: (_b, i) => `Pattern ${i + 1}`,
    note: () => 'Every song has 16 patterns of its own. Auto fill plays patterns 13 to 16.',
    fetch: async ({ g }, b, i) => { const d = await readPattern(g, b, i); stateOf(g).place = placeKey(b, i); return d; },
  },
  toSyx: (d) => { const [song, pattern] = [0, 0]; return M.storePattern(0, song, pattern, d); },
  fromSyx: (msgs) => { for (const m of msgs) { const x = X.dumpOf(m); if (x?.kind === 'pattern') return x.data; } return null; },
  ...native('pattern', V.patternTitle, X.PATTERN, X.initPattern, 'patterns of another model (they do not translate)'),
};
const songObj = {
  key: 'song', page: 'Song settings', icon: '♫', label: 'Song', size: X.SONG, init: X.initSong, needs: 'sysex', notLive: true, cols: 3,
  params: V.SONG_PARAMS, sections: V.SONG_SECTIONS, layout: V.SONG_LAYOUT, groupInfo: V.SONG_INFO,
  name: V.songTitle, note: (ctx) => `${shown('songs')(ctx)} The order of its patterns: Song page.`, sendParam: follow('songs'),
  fetch: async ({ g }) => { await readSettings(g); const st = stateOf(g), s = st.using.song, d = await readSong(g, s); st.song = s; return d; },
  slots: {
    ...slotsOf('songs'), label: 'Songs', banks: [[0, 'Songs']], count: SONGS, slotLabel: (_b, i) => `Song ${i + 1}`,
    fetch: async ({ g }, _b, i) => { const d = await readSong(g, i); stateOf(g).song = i; return d; },
  },
  toSyx: (d) => M.storeSong(0, 0, d),
  fromSyx: (msgs) => { for (const m of msgs) { const x = X.dumpOf(m); if (x?.kind === 'song') return x.data; } return null; },
  ...native('song', V.songTitle, X.SONG, X.initSong, 'songs of another model (they do not translate)'),
};
const settingsObj = {
  key: 'system', page: 'Settings', icon: '⚙', label: 'Settings', size: X.SETTINGS, init: X.initSettings, needs: 'sysex', autoLoad: true, cols: 3,
  params: V.SETTINGS_PARAMS, sections: V.SETTINGS_SECTIONS, layout: V.SETTINGS_LAYOUT, groupInfo: V.SETTINGS_INFO, name: () => '',
  note: 'Unit and Notes change at once. The global values go with Send settings.',
  fetch: ({ g }) => readSettings(g),
  receive: (raw) => { const x = X.dumpOf(raw); return x?.kind === 'settings' ? x.data : null; },
  sendParam: (p, _v, d, ctx) => (p.live ? M[p.live](idOf(ctx), d, p.index) : null),
  sendAll: { label: 'Send settings', title: 'Every setting, the global values too', needs: 'sysex', build: (d, ctx) => M.settings(idOf(ctx), d), question: () => `Replaces every setting of the ${NAME}. It stops playing.` },
  toSyx: (d) => M.settings(0, d),
  fromSyx: (msgs) => { for (const m of msgs) { const x = X.dumpOf(m); if (x?.kind === 'settings') return x.data; } return null; },
};

const liveObj = {
  key: 'live', page: 'Filter', icon: '◐', label: 'Filter', size: 1, init: () => Uint8Array.of(127), mainlib: false, readOnly: true, needs: 'cc', cols: 3, name: () => '',
  note: 'The one sound control on MIDI. The other knobs of the RD-8 are analog: MIDI neither reads nor moves them.',
  params: [{ key: 'cutoff', label: 'Cutoff', group: 'Filter', offset: 0, min: 0, max: 127, control: 'fader', help: 'As the CUTOFF knob. No effect while Automation plays', send: (v, ctx) => { const c = inChannel(ctx); return c === null ? null : [0xb0 | c, 74, v]; } }],
};

// ------------------------------------------------------------------ the groove pages
const settingsIn = (ctx) => (ctx?.loaded?.has('system') ? ctx.data?.system : null) ?? null;
/** The channel it listens to; null with "out": then it takes no notes and no controller at all, whatever the manual says. */
const inChannel = (ctx) => { const d = settingsIn(ctx), c = d ? d[ctx?.link?.key === 'din' ? G.midiIn : G.usbIn] : 16; return c < 16 ? c : c === 16 ? 0 : null; };
/** The note this voice is played by on the unit (the pages use fixed ones). */
const noteOn = (note, ctx) => { const v = X.DEFAULT_NOTES.indexOf(note), d = settingsIn(ctx); return v >= 0 && d ? d[G.notes + v] : note; };
function patternAt(g, song, pattern) { const e = stateOf(g).patterns.get(placeKey(song, pattern)); return e ? R.patternModel(e.data) : null; }
function keepPattern(api, b, i, p) {
  const st = stateOf(api.g), key = placeKey(b, i), base = st.patterns.get(key)?.data ?? X.initPattern(), d = R.patternBytes(p, base);
  const longer = d[X.P.last] > base[X.P.last];
  R.keep(st, 'patterns', key, d); show(api.g, 'patterns', key);
  if (longer) queueMicrotask(() => redraw(api.g)); // the steps the pattern had there before show again
}
const groove = {
  pages: ['pattern', 'song'], ppq: 4,
  parts: [{ key: 'RD', label: NAME, kind: 'drum', channel: 9, kit: 'voices' }],
  kits: () => R.KIT, kitsLocal: true,
  patterns: {
    label: 'Pattern', banks: upTo(SONGS).map((s) => [s, `Song ${s + 1}`]), count: 16, slotLabel: (_b, i) => `Pattern ${i + 1}`,
    empty: () => R.patternModel(X.initPattern()),
    autoRead: 'groove-read', autoKey: placeKey,
    open: ({ g }, b, i) => patternAt(g, b, i),
    read: async ({ g }, b, i) => { const d = await readPattern(g, b, i); show(g, 'patterns', placeKey(b, i)); return R.patternModel(d); },
    writable: () => true, keep: keepPattern, itemKey: (b, i) => `patterns:${placeKey(b, i)}`,
    write: async (api, b, i, p) => { keepPattern(api, b, i, p); return (await sendChanges(api)) ?? []; },
    grids: [[1, 'Step']], lengthTicks: true, lengths: upTo(X.STEPS).map((i) => [i + 1, `${i + 1} step${i ? 's' : ''}`]),
    limits: { grid: 1, length: X.STEPS, velocity: [100, 100] },
    noteFields: R.NOTE_FIELDS,
    getTitle: () => 'Read this pattern again: as it plays when its song is in use, else as stored',
    note: () => 'A hit has no velocity: Accent makes a step louder. Probability, flam and repeat of a step: Event list, or the voice on the Pattern settings page. Steps after the last one stay stored.',
  },
  songs: {
    label: 'Song', count: SONGS, slotLabel: (i) => `Song ${i + 1}`,
    autoRead: 'groove-read',
    open: ({ g }, i) => { const e = stateOf(g).songs.get(i); return e ? R.songModel(e.data) : null; },
    read: async ({ g }, i) => { const d = await readSong(g, i); show(g, 'songs', i); return R.songModel(d); },
    keep: ({ g }, i, s) => { const st = stateOf(g); R.keep(st, 'songs', i, R.songBytes(s, st.songs.get(i)?.data)); st.shownSong = i; show(g, 'songs', i); },
    itemKey: (i) => `songs:${i}`,
    write: async (api, i, s) => { groove.songs.keep(api, i, s); if (!(await sendChanges(api))) throw new Error('Not sent.'); },
    patternChoices: () => upTo(16).map((p) => [p, `Pattern ${p + 1}`]),
    pattern: async (api, v) => { const { g } = api, s = g.grooveState?.song?.index ?? 0; return patternAt(g, s, v) ?? R.patternModel(await readPattern(g, s, v)); },
    repeats: [0, 255], maxSteps: 16,
    tempo: ({ g }, i) => { const d = settingsIn(g.ctx), from = d?.[G.prefs]; return from === 1 ? d[SHARED.settings.tempo] : from === 0 ? stateOf(g).songs.get(i)?.data[SHARED.song.tempo] ?? null : null; },
    note: 'Its own 16 patterns in order. Repeats 0 is "hold": that pattern goes on until you stop. Tempo and the rest: Song settings.',
  },
  motion: { controls: R.LANES, perStep: true },
  record: { trRec: { accent: { ctl: 'accent', label: 'Accent', levels: [[1, 'on']] } } },
  audition: (_part, note, vel, ctx) => { const c = inChannel(ctx), n = noteOn(note, ctx); return c === null ? [] : [[0x90 | c, n, vel >= 110 ? 127 : 100], [0x80 | c, n, 0]]; },
  transport: {
    tempo: { min: 20, max: 240, step: 1 },
    ready: (api) => { const d = settingsIn(api.g.ctx), want = api.g.ctx.link?.key === 'din' ? 1 : 2; if (d && d[G.clockSource] !== want) { api.toast(`Set Clock source to ${want === 1 ? 'MIDI' : 'USB'} on the Settings page: the ${NAME} ignores Start now.`, 'warn', 7000); return false; } return true; },
    start: () => [0xfa], cont: () => [0xfb], stop: () => [0xfc], clock: 'always',
    unitNote: `The ${NAME} plays the pattern or song selected on it, as it holds it, at the tempo here. It needs Clock source on USB (or MIDI).`,
  },
  batch: {
    pending, send: sendChanges, refresh: readAll, sendLabel: 'Send changes', refreshLabel: 'Get all',
    age: ({ g }) => { const st = stateOf(g); return st.at ? { text: `Last read at ${new Date(st.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`, title: `The ${NAME} does not say when a pattern changes on it: Get reads it again.` } : null; },
    empty: ({ g }) => (stateOf(g).at ? null : 'Not read yet. Get reads the one shown, Get all reads all songs and patterns.'),
    refreshTitle: 'Read all 16 songs and 256 patterns', note: `Stores every change and reads it back. The ${NAME} stops playing.`,
  },
};

// ------------------------------------------------------------------ files, dumps, monitor text
function libraryItems(msgs) {
  return msgs.flatMap((raw, k) => {
    const x = X.dumpOf(raw);
    if (!x) return X.isOwn(raw) && raw.length > 100 ? [{ key: `x${k}`, label: describe(raw), name: '', object: null, msgs: [raw] }] : [];
    const label = x.kind === 'settings' ? 'Settings' : x.kind === 'song' ? (x.song === null ? 'Song in use' : `Song ${x.song + 1}`) : x.song === null ? `Pattern ${x.pattern + 1} in use` : placeName(x.song, x.pattern);
    return [{ key: `${x.kind}${k}`, label, name: x.kind === 'pattern' ? V.patternTitle(x.data) : x.kind === 'song' ? V.songTitle(x.data) : '', object: x.kind === 'settings' ? 'system' : x.kind, data: x.data, msgs: [X.storeOf(x)] }];
  });
}
const CMDS = { 0x00: 'set device ID', 0x01: 'answer', 0x02: 'request mode', 0x03: 'mode', 0x04: 'request model', 0x05: 'model', 0x06: 'request name', 0x07: 'name', 0x08: 'request version', 0x09: 'version', 0x0e: 'set channels', 0x1a: 'set analog clock', 0x1b: 'set clock source', 0x28: 'set forwarding', 0x29: 'set MIDI notes', 0x2a: 'set song chain', 0x2c: 'set trigger out', 0x2d: 'set "taken from"', 0x75: 'request status', 0x76: 'status', 0x7d: 'start all over' };
function describe(raw) {
  const x = X.dumpOf(raw), m = X.parse(raw);
  if (x) return `${NAME} ${x.kind === 'settings' ? 'settings' : x.kind === 'song' ? `song ${x.song === null ? 'in use' : x.song + 1}` : x.song === null ? `pattern ${x.pattern + 1} in use` : `pattern ${x.pattern + 1} of song ${x.song + 1}`}${x.old ? ' (OS 1)' : ''}`;
  if (!m) return X.isOwn(raw) ? `${NAME} message (OS 1)` : null;
  if (m.cmd === 0x01) return `${NAME}: ${m.data[0] ? 'refused' : 'taken'}`;
  if (m.cmd === 0x77) return `${NAME} request ${m.data[0] & 0x20 ? 'settings' : m.data[0] & 1 ? `pattern ${m.data[2] + 1} of song ${m.data[1] + 1}` : `song ${m.data[1] + 1}`}`;
  if (m.cmd === 0x09) return `${NAME} OS ${Array.from(m.data.slice(1, 4)).join('.')}`;
  return `${NAME} ${CMDS[m.cmd] ?? 'message'}`;
}
const ERASES = (m) => m && (m.cmd === 0x7d || m.cmd === 0x03);
/** Dumps go back as stores: OS 2.0.6 answers a song sent as it sent it by storing the song in use instead. */
const rewriteOnSend = (raw) => { const x = X.dumpOf(raw); return x ? [X.storeOf(x)] : null; };
const step = (entry, group, label, flags, song, pattern, kind, needs) => ({
  entry, group, label, bytes: (ctx) => (needs && ctx?.link?.key === 'din' ? M.version(idOf(ctx)) : M.request(idOf(ctx), flags, song, pattern)),
  expect: 1, timeout: 1500, quiet: 200, seconds: 0.05, retry: 1, silentOk: !!needs,
  accept: (raw) => { const x = X.dumpOf(raw); return x?.kind === kind && (kind === 'settings' || (x.song === song && x.pattern === pattern)); },
});
const fullDump = [
  ...upTo(SONGS).flatMap((s) => [step(`Song ${s + 1}`, 'Songs', `Song ${s + 1}`, F.SONG, s, 0, 'song'), ...upTo(16).map((p) => step(`Song ${s + 1}`, 'Patterns (USB only)', placeName(s, p), F.PATTERN, s, p, 'pattern', true))]),
  step(undefined, 'Settings', 'Settings', F.SETTINGS, 0, 0, 'settings'),
];

const def = {
  simulate,
  coverage: `Edits every pattern, song and setting of an ${NAME} with OS 2.0. Not covered: its sounds (analog knobs, not on MIDI; only the filter cutoff is). Checked with its own OS 2.0.6 in an emulator, not on hardware.`,
  sysex: { manufacturer: [0x00, 0x20, 0x32], deviceIdDefault: 0 },
  identity: false,
  ports: { input: USB, output: USB },
  link: ({ input, output }) => (USB.test(output) && USB.test(input)
    ? { key: 'usb', label: 'USB', can: ['sysex', 'cc', 'notes', 'reply', 'patterns'], gap: 5, note: 'Everything works here.' }
    : { key: 'din', label: 'MIDI', can: ['sysex', 'cc', 'notes', 'reply'], note: 'Patterns can be sent but not read over MIDI, and nothing confirms a change. Use USB for both directions.' }),
  linkNeeds: { patterns: `the ${NAME}'s own USB port in both directions` },
  // it writes its memory chip before it takes the next message
  gapAfter: (b) => (b[0] !== 0xf0 ? 0 : X.dumpOf(b) ? 150 : X.parse(b) && ![0x08, 0x77].includes(b[8]) ? 40 : 0),
  unitSetup: [
    { name: 'USB OUT', value: 'a channel, not off', where: 'SETTINGS, step 2, TAP/HOLD to its second page', required: true, need: 'reading patterns, songs and settings.', more: 'With USB OUT off the RD-8 sends nothing but its version. It is on channel 1 when the unit is new.' },
    { name: 'Clock source', value: 'USB (or MIDI)', need: 'Start, Stop and the editor\'s tempo.', more: 'Also on the Settings page here.' },
    { name: 'OS', value: '2.0 or later', need: 'everything but notes and the cutoff.', more: 'OS 1 has other messages. Its dumps from a file can be opened here and sent to an RD-8 with OS 2.' },
  ],
  connectTasks: [{ label: 'Reading the version', needs: 'patterns', run: async (api) => { const v = await ask(api.g, M.version(idOf(api.ctx)), versionIn, 1000).catch(() => null); stateOf(api.g).version = v?.version ?? null; if (v && v.version[0] !== 2) api.toast(`This ${NAME} has OS ${v.version.join('.')}: the editor was made from OS 2.0.6.`, 'warn', 9000); } }],
  describe, isOwn: X.isOwn, isRequest: (raw) => { const m = X.parse(raw); return !!m && ([0x02, 0x04, 0x06, 0x08, 0x75].includes(m.cmd) || m.cmd === 0x77); },
  recognise: (raw) => !!X.dumpOf(raw),
  libraryItems, sendItems: true, rewriteOnSend,
  skipOnSend: (raw) => (ERASES(X.parse(raw)) ? 'message that erases the unit or starts its loader' : null),
  awaitOnSend: (raw, ctx) => (ctx?.link?.key === 'din' || !X.dumpOf(raw) ? null : { answer: (r) => X.answerOf(r) !== null, ok: (r) => X.answerOf(r) === true, timeout: 2000 }),
  sendQuestion: (msgs) => { const n = msgs.map(X.dumpOf).filter(Boolean); return n.length ? { title: `Store on the ${NAME}`, text: `Stores ${n.length === 1 ? labelText(n[0]) : `${n.length} patterns, songs or settings`}, replacing what is there. The ${NAME} stops playing.`, ok: 'Store' } : null; },
  groove,
  objects: [patternObj, songObj, liveObj, settingsObj],
  requests: [{ label: 'Version', bytes: (ctx) => M.version(idOf(ctx)), needs: 'patterns' }, { label: 'Settings', bytes: (ctx) => M.request(idOf(ctx), F.SETTINGS), needs: 'reply' }],
  fullDump,
  midiNotes: [
    'Notes play the voices by the notes on the Settings page. Velocity 110 and more plays an accent, less plays without one. While it records steps, notes are recorded.',
    'Controller 74 is the filter cutoff ; while Automation plays it has no effect. No other controller, and no program change, does anything.',
    'Its patterns go out as notes: velocity 100, with an accent 127, note repeats one by one, a flam as one note.',
    'Start, Stop, Continue and MIDI clock work with Clock source on USB or MIDI, for the connection it names.',
  ],
};
const labelText = (x) => (x.kind === 'settings' ? 'the settings' : x.kind === 'song' ? `song ${(x.song ?? 0) + 1}` : `pattern ${x.pattern + 1}${x.song === null ? ' of the song in use' : ` of song ${x.song + 1}`}`);
def._test = { stateOf, readPattern, readSong, readSettings, pending, sendChanges, readAll, keepPattern, inChannel, noteOn };
export default def;
