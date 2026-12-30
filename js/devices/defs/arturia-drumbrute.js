// Arturia DrumBrute (program 1.2.1): analog drum machine, 17 drums, 4 banks of 16 patterns. From its own program (STM32F1), run in an
// emulator (tools/arturia/drumbrute_emu.py); docs/devices/arturia-drumbrute.md.
//
// Patterns and settings are read and written over USB; its MIDI sockets take no such messages. Its sound knobs are analog and not on
// MIDI. Its 16 songs are not reachable either.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes, tidy } from './translate-helpers.js';
import * as X from './arturia-drumbrute-codec.js';
import * as V from './arturia-drumbrute-params.js';
import * as R from './arturia-drumbrute-groove.js';
import { simulate } from './arturia-drumbrute-sim.js';

const { S } = V, { stateOf, placeKey } = R;
const NAME = 'DrumBrute', FAMILY = 'arturia-drumbrute', USB = /drum ?brute(?! ?impact)/i;
const upTo = (n) => Array.from({ length: n }, (_x, i) => i);
const labelAt = (b, i) => `${V.BANK_NAMES[b]}, pattern ${i + 1}`, labelOf = (key) => labelAt(key >> 4, key & 15);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** The unit writes its memory 0.5 s after the last message; until then no other pattern may be asked for. */
const STORE_MS = 900;
const redraw = (g) => g.emit?.('groove-batch', { reload: true });

// ------------------------------------------------------------------ reading and writing
/** Sends one message and waits until the unit is done with it. take(raw) -> the answer wanted, null for a write. */
async function ask(g, bytes, take = null) {
  let got = null;
  await g.client.request(Uint8Array.from(bytes), { match: (_m, raw) => { if (take) got ??= take(raw); return (!take || got !== null) && X.isAck(raw); }, timeout: 1500 });
  return got;
}
const settled = async (st) => { const left = (st.busyUntil ?? 0) - Date.now(); if (left > 0) await wait(left); };
/** One thing at a time: two pages that read or store at once would mix two patterns in the unit's buffer. */
function alone(g, fn) { const st = stateOf(g), run = (st.queue ?? Promise.resolve()).catch(() => {}).then(fn); st.queue = run; return run; }
const readData = (g, b, i) => alone(g, async () => {
  if (!g.can('patterns')) throw new Error(g.cannot('patterns'));
  await settled(stateOf(g));
  const d = X.initPattern();
  for (const p of X.PIECES) {
    const values = await ask(g, X.askPiece(p, b, i), (raw) => { const x = X.pieceOf(raw); return x?.piece === p && x.bank === b && x.index === i ? x.values : null; });
    p.put(d, values);
  }
  return d;
});
async function readPattern(g, b, i) { const d = await readData(g, b, i); R.took(stateOf(g), placeKey(b, i), d); return d; }
const writePattern = (g, b, i, d) => alone(g, async () => {
  if (!g.can('patterns')) throw new Error(g.cannot('patterns'));
  const st = stateOf(g); await settled(st);
  try {
    for (const m of X.storeMessages(b, i, d)) await ask(g, m, X.isRequest(m) ? X.pieceOf : null);
  } finally { st.busyUntil = Date.now() + STORE_MS; }
});
async function readSettings(g) {
  return alone(g, async () => {
    const d = V.initSettings();
    for (const p of V.SETTINGS_PARAMS) d[p.offset] = await ask(g, X.askSetting(p.offset), (raw) => { const x = X.settingOf(raw); return x?.[0] === p.offset ? x[1] : null; });
    return d;
  });
}
const choose = (c, key) => [[0xb0 | c, 0, key >> 4], [0xc0 | c, key & 15]];
const show = (g, key) => { const st = stateOf(g), e = st.patterns.get(key); if (e && st.place === key) g.setObjectData?.('pattern', e.data); };
function follow(_p, _v, d, ctx) { const st = stateOf(ctx); if (st.place !== null) R.keep(st, st.place, d); return null; }

function pending(api) {
  const st = stateOf(api.g);
  return [...st.patterns].filter(([, e]) => R.edited(e)).sort((a, b) => a[0] - b[0]).map(([key, e]) => ({
    key: `patterns:${key}`, id: key, label: labelOf(key), detail: e.read ? '' : 'not read before: it replaces what is there',
    undo: () => { if (e.read) R.took(st, key, e.read); else st.patterns.delete(key); show(api.g, key); },
  }));
}
/** Stores a pattern and reads it back from the memory: is it there? */
async function storeAndCheck(g, key, data) {
  const d = X.cleanPattern(data), b = key >> 4, i = key & 15;
  await writePattern(g, b, i, d);
  return X.same(await readPattern(g, b, i), d);
}
async function sendChanges(api) {
  const { g } = api, st = stateOf(g), list = pending(api), wrong = [];
  if (!list.length) return null;
  if (!(await api.confirm(`Store on the ${NAME}`, `${list.length} pattern${list.length > 1 ? 's' : ''}: ${list.slice(0, 6).map((x) => x.label).join('; ')}${list.length > 6 ? ' ...' : ''}. Replaces what is stored there.`, 'Store'))) return null;
  try {
    for (const [n, x] of list.entries()) {
      g.setBusy?.(1, `Storing ${x.label} (${n + 1} of ${list.length})`);
      const d = Uint8Array.from(st.patterns.get(x.id).data);
      if (!(await storeAndCheck(g, x.id, d))) { R.keep(st, x.id, d); wrong.push(x.label); }
      show(g, x.id);
    }
  } finally { g.setBusy?.(0); }
  redraw(g);
  if (!wrong.length) api.toast(`Stored and read back: ${list.length}.`, 'good', 3000);
  return wrong.length ? [`Not kept by the ${NAME}: ${wrong.join('; ')}. The changes are still here.`] : [];
}
async function readAll(api) {
  const { g } = api, st = stateOf(g), kept = pending(api).map((x) => [x.id, st.patterns.get(x.id).data]);
  try {
    for (const key of upTo(X.BANKS * X.COUNT)) { g.setBusy?.(1, `Reading ${labelOf(key)}`); await readPattern(g, key >> 4, key & 15); }
  } finally { g.setBusy?.(0); for (const [key, d] of kept) R.keep(st, key, d); }
}

// ------------------------------------------------------------------ pages
const patternObj = {
  key: 'pattern', page: 'Pattern settings', icon: '▤', label: 'Pattern', size: X.PATTERN, init: X.initPattern, needs: 'sysex', notLive: true, cols: 3,
  params: V.PATTERN_PARAMS, sections: V.PATTERN_SECTIONS, layout: V.PATTERN_LAYOUT, groupInfo: V.PATTERN_INFO, name: V.patternTitle, sendParam: follow,
  note: (ctx) => { const st = stateOf(ctx); return `${st.place === null ? `Not read from the ${NAME} yet.` : `${labelOf(st.place)}.`} Changes wait here until Store, or Send changes on the Pattern page.`; },
  fetch: async ({ g }) => { const st = stateOf(g), key = st.shown, d = await readPattern(g, key >> 4, key & 15); st.place = key; return d; },
  actions: [{ label: 'Init', title: 'An empty pattern, here only', run: (api) => { const d = X.initPattern(); api.setData(d); follow(null, null, d, api.ctx); api.refresh?.(); } }],
  slots: {
    label: 'Patterns', banks: V.BANK_NAMES.map((n, b) => [b, n]), count: X.COUNT, slotLabel: (_b, i) => `Pattern ${i + 1}`,
    needs: 'patterns', storeNeeds: 'patterns', writable: () => true, scannable: () => false,
    note: () => `A pattern changed on the ${NAME} is read as it was last saved there.`,
    storeQuestion: (b, i) => `Store in ${labelAt(b, i)}? It replaces what is there.`,
    fetch: async ({ g }, b, i) => { const d = await readPattern(g, b, i); stateOf(g).place = placeKey(b, i); return d; },
    store: (b, i, _ctx, d) => X.storeMessages(b, i, d),
    stored: async ({ g }, b, i, d) => { const ok = X.same(await readPattern(g, b, i), X.cleanPattern(d)); if (ok) stateOf(g).place = placeKey(b, i); return ok; },
  },
  toSyx: (d) => X.storeMessages(0, 0, d),
  fromSyx: (msgs) => X.patternsOf(msgs).find((x) => !x.missing)?.data ?? null,
  toCommon: (d) => ({ model: COMMON_MODEL, kind: 'sequence', name: V.patternTitle(d), extra: { family: FAMILY, model: FAMILY, memory: toBase64(d), match: hashBytes(d) } }),
  fromCommon: (c, base) => {
    const r = emptyReport(), d = c?.extra?.family === FAMILY && c.extra.memory ? fromBase64(c.extra.memory) : null;
    if (d?.length === X.PATTERN) { r.mapped.push('all of it'); return { data: X.cleanPattern(d), report: tidy(r) }; }
    r.dropped.push('patterns of another model (they do not translate)');
    return { data: Uint8Array.from(base?.length === X.PATTERN ? base : X.initPattern()), report: tidy(r) };
  },
};
const settingsMessages = (d) => V.SETTINGS_PARAMS.map((p) => X.setSetting(p.offset, d[p.offset] & 127));
const settingsIn = (msgs) => {
  const got = msgs.map(X.settingOf).filter(Boolean);
  if (!got.length) return null;
  const d = V.initSettings(); for (const [n, v] of got) d[n] = v;
  return d;
};
const settingsObj = {
  key: 'system', page: 'Settings', icon: '⚙', label: 'Settings', size: X.SETTINGS, init: V.initSettings, needs: 'sysex', autoLoad: true, cols: 3,
  params: V.SETTINGS_PARAMS, layout: V.SETTINGS_LAYOUT, name: () => '', note: 'Each change goes to the unit at once and stays there.',
  fetch: ({ g }) => readSettings(g),
  sendParam: (p, _v, d) => X.setSetting(p.offset, d[p.offset]),
  sendAll: { label: 'Send settings', title: 'Every setting on this page', needs: 'patterns', memory: true, build: settingsMessages, question: () => `Replaces every setting of the ${NAME}.` },
  toSyx: settingsMessages, fromSyx: settingsIn,
};

// ------------------------------------------------------------------ the groove page
const settingsOf = (ctx) => (ctx?.loaded?.has('system') ? ctx.data?.system : null) ?? null;
const channelOf = (ctx) => (settingsOf(ctx)?.[S.channel] ?? 9) & 15;
/** The note this drum is played by on the unit (the page uses those of a new one). */
const noteOn = (note, ctx) => { const t = V.DEFAULT_NOTES.indexOf(note), d = settingsOf(ctx); return t >= 0 && d ? d[S.notes + t] : note; };
function keepPattern(api, b, i, p) {
  const st = stateOf(api.g), key = placeKey(b, i), base = st.patterns.get(key)?.data ?? X.initPattern(), d = R.patternBytes(p, base);
  R.keep(st, key, d); show(api.g, key);
  if (V.lengthOf(d) > V.lengthOf(base)) queueMicrotask(() => redraw(api.g)); // the steps it had there before show again
}
const groove = {
  pages: ['pattern'], ppq: 4,
  parts: [{ key: 'DB', label: NAME, kind: 'drum', channel: 9, kit: 'drums' }],
  kits: () => R.KIT, kitsLocal: true,
  patterns: {
    label: 'Pattern', banks: V.BANK_NAMES.map((n, b) => [b, n]), count: X.COUNT, slotLabel: (_b, i) => `Pattern ${i + 1}`,
    empty: () => R.patternModel(X.initPattern()),
    autoRead: 'groove-read', autoKey: placeKey,
    // (Start selects the pattern shown; another one chosen while it plays: now)
    play: async (api, b, i, { playing = false } = {}) => { if (playing) api.send(choose(channelOf(api.ctx), placeKey(b, i))); return true; },
    open: ({ g }, b, i) => { const st = stateOf(g), e = st.patterns.get(placeKey(b, i)); st.shown = placeKey(b, i); return e ? R.patternModel(e.data) : null; },
    read: async ({ g }, b, i) => { const d = await readPattern(g, b, i); show(g, placeKey(b, i)); return R.patternModel(d); },
    writable: () => true, keep: keepPattern, itemKey: (b, i) => `patterns:${placeKey(b, i)}`,
    write: async (api, b, i, p) => { keepPattern(api, b, i, p); return (await sendChanges(api)) ?? []; },
    grids: [[1, 'Step']], lengthTicks: true, lengths: upTo(X.STEPS).map((i) => [i + 1, `${i + 1} step${i ? 's' : ''}`]),
    limits: { grid: 1, length: X.STEPS, velocity: [1, 127] }, noteFields: R.NOTE_FIELDS,
    getTitle: () => `Read this pattern again, as it is stored on the ${NAME}`,
    note: () => 'A step sets one hit of a drum and how hard it is. Repeats and shift of a step: Event list, or the drum on the Pattern settings page. Steps after the last one stay stored.',
  },
  record: { trRec: true },
  audition: (_part, note, vel, ctx) => { const c = channelOf(ctx), n = noteOn(note, ctx); return [[0x90 | c, n, vel], [0x80 | c, n, 0]]; },
  transport: {
    tempo: { min: 30, max: 300, step: 0.01 },
    start: (ctx) => { const c = channelOf(ctx), key = stateOf(ctx).shown; return [...choose(c, key), [0xfa]]; },
    cont: () => [0xfb], stop: () => [0xfc], clock: 'always',
    unitNote: `The ${NAME} plays this pattern as stored on it, at the tempo here. It needs Auto-sync on (Settings page) or Sync on USB, and must not be in Song mode.`,
  },
  batch: {
    pending, send: sendChanges, refresh: readAll, sendLabel: 'Send changes', refreshLabel: 'Get all',
    age: ({ g }) => { const st = stateOf(g); return st.at ? { text: `Last read at ${new Date(st.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`, title: `The ${NAME} does not say when a pattern changes on it: Get reads it again.` } : null; },
    empty: ({ g }) => (stateOf(g).at ? null : 'Not read yet. Get reads one pattern, Get all reads all 64.'),
    refreshTitle: 'Read all 64 patterns', note: 'Stores every change and reads it back.',
  },
};

// ------------------------------------------------------------------ files, dumps, monitor text
const part = (x) => (x.missing ? ' (incomplete)' : '');
function libraryItems(msgs) {
  const items = X.patternsOf(msgs).map((x, k) => ({ key: `p${k}`, label: labelAt(x.bank, x.index) + part(x), name: x.missing ? '' : V.patternTitle(x.data), object: x.missing ? null : 'pattern', ...(x.missing ? {} : { data: x.data }), msgs: x.missing ? msgs.filter((m) => { const p = X.pieceOf(m); return p?.bank === x.bank && p.index === x.index; }) : X.storeMessages(x.bank, x.index, x.data) }));
  const d = settingsIn(msgs);
  return d ? [...items, { key: 'settings', label: 'Settings', name: '', object: 'system', data: d, msgs: msgs.filter(X.settingOf) }] : items;
}
const NAMES = { 0x50: 'tempo', 0x51: 'tempo', 0x52: 'tempo', 0x61: 'randomness', 0x62: 'time division', 0x63: 'lengths', 0x64: 'swing', 0x65: 'polyrhythm', 0x68: 'shifts', 0x69: 'hits', 0x6a: 'velocities', 0x6b: 'repeats', 0x6c: 'swing per drum', 0x6d: 'randomness per drum', 0x6e: 'own swing', 0x6f: 'own randomness' };
function describe(raw) {
  if (!X.isOwn(raw)) return null;
  if (X.isAck(raw)) return `${NAME}: done`;
  if (X.isService(raw)) return `${NAME} service message`;
  const x = X.pieceOf(raw), s = X.settingOf(raw), what = (p, idx) => `${NAMES[p]}${idx.length === 2 ? ` of ${V.DRUMS[idx[0] - 1]}` : ''}`;
  if (x) return `${NAME} ${labelAt(x.bank, x.index)}: ${what(x.piece.param, x.piece.idx)}`;
  if (s) return `${NAME} setting: ${V.SETTINGS_PARAMS.find((p) => p.offset === s[0])?.label ?? s[0]}`;
  if (X.isRequest(raw)) return `${NAME} request: ${raw[6] === 1 ? `setting ${V.SETTINGS_PARAMS.find((p) => p.offset === raw[9])?.label ?? raw[9]}` : NAMES[raw[8]] ?? 'pattern'}`;
  return `${NAME} message`;
}
const step = (entry, group, label, bytes, accept) => ({ entry, group, label, bytes, accept, expect: 1, timeout: 1500, quiet: 100, seconds: 0.01, retry: 1, end: undefined });
const fullDump = [
  ...upTo(X.BANKS * X.COUNT).flatMap((key) => X.PIECES.map((p) => step(V.BANK_NAMES[key >> 4], 'Patterns', labelOf(key), X.askPiece(p, key >> 4, key & 15), (raw) => { const x = X.pieceOf(raw); return x?.piece === p && x.bank * 16 + x.index === key; }))),
  ...V.SETTINGS_PARAMS.map((p) => step('Settings', 'Settings', p.label, X.askSetting(p.offset), (raw) => X.settingOf(raw)?.[0] === p.offset)),
];

const def = {
  simulate,
  coverage: `Edits every pattern and setting of a ${NAME} with program 1.2.1. Not covered: its sounds (analog knobs) and its songs, which are not on MIDI. Checked with its own program in an emulator, not on hardware.`,
  sysex: { manufacturer: [0x00, 0x20, 0x6b] }, deviceId: false,
  identity: (raw) => raw[5] === 0x00 && raw[6] === 0x20 && raw[7] === 0x6b && raw[8] === 0x05 && raw[9] === 0x00 && raw[10] === 0x01 && raw[11] === 0x01,
  ports: { input: USB, output: USB },
  link: ({ input, output }) => (USB.test(output) && USB.test(input)
    ? { key: 'usb', label: 'USB', can: ['sysex', 'cc', 'pc', 'notes', 'reply', 'patterns'], note: 'Everything works here.' }
    : { key: 'din', label: 'MIDI IN', can: ['cc', 'pc', 'notes'], note: `The MIDI sockets take notes, program changes and clock only. Patterns and settings need USB.` }),
  linkNeeds: { patterns: `the ${NAME}'s own USB port in both directions`, sysex: `the ${NAME}'s own USB port` },
  // a setting goes to the memory at once and nothing says when that is done; a pattern goes there 0.5 s after its last message; its input holds 256 bytes
  gapAfter: (b) => (b[0] !== 0xf0 ? 0 : X.settingOf(b) ? 150 : X.isRenew(b) ? STORE_MS : X.pieceOf(b) || X.isRequest(b) ? 5 : 0),
  unitSetup: [
    { name: 'Connection', value: 'USB', required: true, need: 'patterns and settings.', more: 'The MIDI sockets take notes, program changes and clock only.' },
    { name: 'Sync', value: 'USB, or Auto-sync on', where: 'the Sync button', need: 'Start, Stop and the editor\'s tempo.', more: 'Auto-sync is on the Settings page here.' },
    { name: 'Program', value: '1.2.1', need: 'everything here.', more: 'The editor was made from this one.' },
  ],
  defaultChannel: 9, // the unit's own default: channel 10
  describe, isOwn: X.isOwn, isRequest: X.isRequest, recognise: (raw) => !!X.pieceOf(raw),
  libraryItems, sendItems: true,
  skipOnSend: (raw) => (X.isService(raw) ? 'service message (tests, reset, loader)' : X.isAck(raw) ? 'message that holds no data' : null),
  awaitOnSend: (raw) => (X.pieceOf(raw) || X.isRenew(raw) ? { answer: X.isAck, ok: X.isAck, timeout: 1500 } : null),
  sendQuestion: (msgs) => {
    const p = X.patternsOf(msgs), bad = p.filter((x) => x.missing), set = msgs.some(X.settingOf);
    if (!p.length && !set) return null;
    const what = [p.length ? `${p.length === 1 ? labelAt(p[0].bank, p[0].index) : `${p.length} patterns`}` : '', set ? 'settings' : ''].filter(Boolean).join(' and ');
    return { title: `Store on the ${NAME}`, text: `Stores ${what}, replacing what is there.${bad.length ? ` ${bad.length === 1 ? 'A pattern is' : `${bad.length} patterns are`} incomplete: the rest of it can become a mix with another pattern.` : ''}`, ok: 'Store' };
  },
  groove, objects: [patternObj, settingsObj],
  requests: [{ label: 'Settings: MIDI channel', bytes: X.askSetting(S.channel), needs: 'reply' }],
  fullDump,
  midiNotes: [
    'Notes play the drums by the Drum map on the Settings page. While it records, they are recorded.',
    'Bank select (controller 0, value 0-3 for A-D) and program change 1-16 select a pattern, not in Song mode. Song select selects a song.',
    'Controller 122 switches Local control, 120 and 123 stop all sound. The controller of the touch strip plays its roll or loop, with its MIDI on.',
    'Start, Stop, Continue, song position and clock work with Sync on USB or MIDI, or with Auto-sync on.',
  ],
};
def._test = { stateOf, readPattern, writePattern, readSettings, pending, sendChanges, readAll, keepPattern, channelOf, noteOn, STORE_MS };
export default def;
