// Arturia MiniBrute 2 and 2S (program 1.0.18, the same for both): analog synthesizers with a sequencer. From their own program (STM32),
// run in an emulator (tools/arturia/minibrute2_emu.py); docs/devices/arturia-minibrute-2.md.
//
// Sequences and settings are read and written over USB. The sound is analog knobs and patch cables: none of it is on MIDI.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes, tidy } from './translate-helpers.js';
import * as X from './arturia-minibrute2-codec.js';
import * as V from './arturia-minibrute2-params.js';
import * as R from './arturia-minibrute2-groove.js';
import { simulate } from './arturia-minibrute2-sim.js';

const { stateOf, placeKey } = R, FAMILY = 'arturia-minibrute-2';
const upTo = (n) => Array.from({ length: n }, (_x, i) => i);
/** Selecting a bank waits until the unit has stored up to 16 sequences. */
const ACK_MS = 1500, BANK_MS = 15000;
const redraw = (g) => g.emit?.('groove-batch', { reload: true });

/** m: { name, s (the 2S), banks, count, one: what it calls a sequence, ports }. */
export function miniBrute2(m) {
  const NAME = m.name, it = m.one.toLowerCase(), them = `${it}s`, title = V.titleOf(m), page = V.sequencePage(m), settings = V.settingsPage(m);
  const bankName = (b) => (m.banks > 1 ? `Bank ${'ABCD'[b]}` : ''), labelAt = (b, i) => (m.banks > 1 || b ? `Bank ${'ABCD'[b]}, ${it} ${i + 1}` : `${m.one} ${i + 1}`), labelOf = (key) => labelAt(key >> 4, key & 15);
  const banks = upTo(m.banks).map((b) => [b, bankName(b) || `${m.one}s`]), places = upTo(m.banks).flatMap((b) => upTo(m.count).map((i) => placeKey(b, i)));

  // ---------------------------------------------------------------- reading and writing
  /** Sends one message and waits until the unit is done with it. take(raw) -> the answer wanted, null for a write. */
  async function ask(g, bytes, take = null) {
    let got = null;
    await g.client.request(Uint8Array.from(bytes), { match: (_m, raw) => { if (take) got ??= take(raw); return (!take || got !== null) && X.isAck(raw); }, timeout: X.bankOf(bytes) !== null ? BANK_MS : ACK_MS });
    return got;
  }
  /** One thing at a time: two pages that read or store at once would change the bank under each other. */
  function alone(g, fn) { const st = stateOf(g), run = (st.queue ?? Promise.resolve()).catch(() => {}).then(fn); st.queue = run; return run; }
  const can = (g) => { if (!g.can('patterns')) throw new Error(g.cannot('patterns')); };
  const select = (g, b) => ask(g, X.selectBank(b), (raw) => (X.bankOf(raw) === b ? true : null));
  async function readHere(g, b, i) {
    const d = X.initSequence();
    for (const p of X.PIECES) p.put(d, await ask(g, X.askPiece(p, b, i), (raw) => { const x = X.pieceOf(raw); return x?.piece === p && x.bank === b && x.index === i ? x.values : null; }));
    return X.cleanSequence(d);
  }
  const readData = (g, b, i) => alone(g, async () => { can(g); await select(g, b); return readHere(g, b, i); });
  async function readSequence(g, b, i) { const d = await readData(g, b, i); R.took(stateOf(g), placeKey(b, i), d); return d; }
  /** Stores sequences ([key, data]) bank by bank and reads them back from the memory. Returns the keys that are not there. */
  const storeAndCheck = (g, items, step = () => {}) => alone(g, async () => {
    can(g);
    const st = stateOf(g), wrong = [];
    for (const b of new Set(items.map(([key]) => key >> 4))) {
      const here = items.filter(([key]) => key >> 4 === b);
      await select(g, b);
      for (const [key, d] of here) { step(key); for (const msg of X.sequenceMessages(b, key & 15, d)) await ask(g, msg); }
      step(null); await select(g, b ? 0 : 1); await select(g, b);
      for (const [key, d] of here) { const now = await readHere(g, b, key & 15), want = X.cleanSequence(d); R.took(st, key, now); if (!X.same(now, want)) { R.keep(st, key, want); wrong.push(key); } }
    }
    return wrong;
  });
  const readSettings = (g) => alone(g, async () => {
    const d = V.initSettings();
    for (const n of new Set(settings.params.map((p) => p.offset))) d[n] = await ask(g, X.askSetting(n), (raw) => { const x = X.settingOf(raw); return x?.[0] === n ? x[1] : null; });
    return d;
  });
  const show = (g, key) => { const st = stateOf(g), e = st.sequences.get(key); if (e && st.place === key) g.setObjectData?.('pattern', e.data); };
  function follow(_p, _v, d, ctx) { const st = stateOf(ctx); if (st.place !== null) R.keep(st, st.place, d); return null; }

  function pending(api) {
    const st = stateOf(api.g);
    return [...st.sequences].filter(([, e]) => R.edited(e)).sort((a, b) => a[0] - b[0]).map(([key, e]) => ({
      key: `patterns:${key}`, id: key, label: labelOf(key), detail: e.read ? '' : 'not read before: it replaces what is there',
      undo: () => { if (e.read) R.took(st, key, e.read); else st.sequences.delete(key); show(api.g, key); },
    }));
  }
  async function sendChanges(api) {
    const { g } = api, st = stateOf(g), items = pending(api);
    if (!items.length) return null;
    if (!(await api.confirm(`Store on the ${NAME}`, `${items.length} ${items.length > 1 ? them : it}: ${items.slice(0, 6).map((x) => x.label).join('; ')}${items.length > 6 ? ' ...' : ''}. Replaces what is stored there. Its panel waits for 20 s after that.`, 'Store'))) return null;
    let n = 0, wrong;
    try {
      wrong = await storeAndCheck(g, items.map((x) => [x.id, Uint8Array.from(st.sequences.get(x.id).data)]), (key) => g.setBusy?.(1, key === null ? 'Checking' : `Storing ${labelOf(key)} (${n += 1} of ${items.length})`));
      for (const x of items) show(g, x.id);
    } finally { g.setBusy?.(0); }
    redraw(g);
    if (!wrong.length) api.toast(`Stored and read back: ${items.length}.`, 'good', 3000);
    return wrong.length ? [`Not kept by the ${NAME}: ${wrong.map(labelOf).join('; ')}. The changes are still here.`] : [];
  }
  async function readAll(api) {
    const { g } = api, st = stateOf(g), kept = pending(api).map((x) => [x.id, st.sequences.get(x.id).data]);
    try {
      for (const key of places) { g.setBusy?.(1, `Reading ${labelOf(key)}`); await readSequence(g, key >> 4, key & 15); }
    } finally { g.setBusy?.(0); for (const [key, d] of kept) R.keep(st, key, d); }
  }

  // ---------------------------------------------------------------- pages
  const sequenceObj = {
    key: 'pattern', page: `${m.one} settings`, icon: '▤', label: m.one, size: X.SEQUENCE, init: X.initSequence, needs: 'sysex', notLive: true, cols: 3,
    params: page.params, sections: page.sections, layout: page.layout, groupInfo: page.info, name: title, sendParam: follow,
    note: (ctx) => { const st = stateOf(ctx); return `${st.place === null ? `Not read from the ${NAME} yet.` : `${labelOf(st.place)}.`} Changes wait here until Store, or Send changes on the Pattern page.`; },
    fetch: async ({ g }) => { const st = stateOf(g), key = st.shown, d = await readSequence(g, key >> 4, key & 15); st.place = key; return d; },
    actions: [{ label: 'Init', title: `An empty ${it}, here only`, run: (api) => { const d = X.initSequence(); api.setData(d); follow(null, null, d, api.ctx); api.refresh?.(); } }],
    slots: {
      label: `${m.one}s`, banks, count: m.count, slotLabel: (_b, i) => `${m.one} ${i + 1}`,
      needs: 'patterns', storeNeeds: 'patterns', writable: () => true, scannable: () => false,
      note: () => `The panel of the ${NAME} waits for 20 s after reading or storing.`,
      storeQuestion: (b, i) => `Store in ${labelAt(b, i)}? It replaces what is there.`,
      fetch: async ({ g }, b, i) => { const d = await readSequence(g, b, i); stateOf(g).place = placeKey(b, i); return d; },
      store: (b, i, _ctx, d) => X.storeMessages(b, i, d),
      stored: async ({ g }, b, i, d) => { const ok = X.same(await readSequence(g, b, i), X.cleanSequence(d)); if (ok) stateOf(g).place = placeKey(b, i); return ok; },
    },
    toSyx: (d) => X.storeMessages(0, 0, d),
    fromSyx: (msgs) => { const d = X.sequencesOf(msgs).find((x) => !x.missing)?.data; return d ? X.cleanSequence(d) : null; },
    toCommon: (d) => ({ model: COMMON_MODEL, kind: 'sequence', name: title(d), extra: { family: FAMILY, model: m.s ? `${FAMILY}s` : FAMILY, memory: toBase64(d), match: hashBytes(d) } }),
    fromCommon: (c, base) => {
      const r = emptyReport(), d = c?.extra?.family === FAMILY && c.extra.memory ? fromBase64(c.extra.memory) : null;
      if (d?.length === X.SEQUENCE) {
        r.mapped.push('all steps');
        if (!m.s && c.extra.model !== FAMILY) r.dropped.push('tempo, time division and the gate of single steps (only a tie stays)');
        return { data: X.cleanSequence(d), report: tidy(r) };
      }
      r.dropped.push('sequences of another model (they do not translate)');
      return { data: Uint8Array.from(base?.length === X.SEQUENCE ? base : X.initSequence()), report: tidy(r) };
    },
  };
  const settingsMessages = (d) => settings.params.map((p) => X.setSetting(p.offset, d[p.offset] & 127));
  const settingsIn = (msgs) => {
    const got = msgs.map(X.settingOf).filter(Boolean);
    if (!got.length) return null;
    const d = V.initSettings(); for (const [n, v] of got) d[n] = v;
    return d;
  };
  const settingsObj = {
    key: 'system', page: 'Settings', icon: '⚙', label: 'Settings', size: X.SETTINGS, init: V.initSettings, needs: 'sysex', autoLoad: true, cols: 3,
    params: settings.params, layout: settings.layout, groupInfo: settings.info, name: () => '', note: `Each change works at once. The ${NAME} stores it 10 s later: do not switch it off before that.`,
    fetch: ({ g }) => readSettings(g),
    sendParam: (p, _v, d) => X.setSetting(p.offset, d[p.offset]),
    sendAll: { label: 'Send settings', title: 'Every setting on this page', needs: 'patterns', memory: true, build: settingsMessages, question: () => `Replaces every setting of the ${NAME}.` },
    toSyx: settingsMessages, fromSyx: settingsIn,
  };

  // ---------------------------------------------------------------- the groove page
  /** The channel it is played by. */
  const channelOf = (ctx) => { const d = (ctx?.loaded?.has('system') ? ctx.data?.system : null) ?? V.initSettings(), n = d[V.S.input]; return (n > 15 ? d[V.S.channel] : n) & 15; };
  function keepSequence(api, b, i, p) {
    const st = stateOf(api.g), key = placeKey(b, i), base = st.sequences.get(key)?.data ?? X.initSequence(), d = R.sequenceBytes(m, p, base);
    R.keep(st, key, d); show(api.g, key);
    // the steps it had there before show again; of two notes on a step one is left
    if (V.lengthOf(d) > V.lengthOf(base) || V.played(d) !== p.events.length) queueMicrotask(() => redraw(api.g));
  }
  const groove = {
    pages: ['pattern'], ppq: 4 * R.TICKS, parts: [R.partOf(m)],
    patterns: {
      label: m.one, banks, count: m.count, slotLabel: (_b, i) => `${m.one} ${i + 1}`,
      empty: () => R.sequenceModel(m, X.initSequence()),
      open: ({ g }, b, i) => { const st = stateOf(g), e = st.sequences.get(placeKey(b, i)); st.shown = placeKey(b, i); return e ? R.sequenceModel(m, e.data) : null; },
      read: async ({ g }, b, i) => { const d = await readSequence(g, b, i); show(g, placeKey(b, i)); return R.sequenceModel(m, d); },
      writable: () => true, keep: keepSequence, itemKey: (b, i) => `patterns:${placeKey(b, i)}`,
      write: async (api, b, i, p) => { keepSequence(api, b, i, p); return (await sendChanges(api)) ?? []; },
      grids: [[R.TICKS, 'Step']], lengthTicks: true, lengths: R.seqLengths,
      limits: { grid: R.TICKS, gateGrid: R.TICKS, length: X.STEPS * R.TICKS, velocity: [1, 127] }, noteFields: R.noteFields(m),
      getTitle: () => `Read this ${it} again, as it is stored on the ${NAME}`,
      note: () => `One note a step. ${m.s ? 'Gate' : 'Tie'}, slide and repeats of a note: Event list. The ${V.trackNames(m).slice(1).join(' and ')} tracks: ${m.one} settings page.${m.s ? '' : ' The MiniBrute 2 plays it at its own tempo and time division.'}`,
    },
    record: { trRec: true },
    audition: (_part, note, vel, ctx) => { const c = channelOf(ctx); return [[0x90 | c, note, vel], [0x80 | c, note, 0]]; },
    transport: {
      tempo: { min: 30, max: 240, step: 0.01 }, start: () => [[0xfa]], cont: () => [0xfb], stop: () => [0xfc], clock: 'always',
      unitNote: `The ${NAME} plays the ${it} that is selected on it, as stored. It needs Sync on USB.`,
    },
    batch: {
      pending, send: sendChanges, refresh: readAll, sendLabel: 'Send changes', refreshLabel: 'Get all',
      age: ({ g }) => { const st = stateOf(g); return st.at ? { text: `Last read at ${new Date(st.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`, title: `The ${NAME} does not say when a ${it} changes on it: Get reads it again.` } : null; },
      empty: ({ g }) => (stateOf(g).at ? null : `Not read yet: Get for one, Get all for every ${it}.`),
      refreshTitle: `Read all ${places.length} ${them}`, note: 'Stores every change and reads it back.',
    },
  };

  // ---------------------------------------------------------------- files, dumps, monitor text
  function libraryItems(msgs) {
    const items = X.sequencesOf(msgs).filter((x) => x.used !== false || x.missing).map((x, k) => ({ key: `p${k}`, label: labelAt(x.bank, x.index) + (x.missing ? ' (incomplete)' : ''), name: x.missing ? '' : title(x.data), object: x.missing ? null : 'pattern', ...(x.missing ? {} : { data: X.cleanSequence(x.data) }),
      msgs: x.missing ? [X.selectBank(x.bank), ...msgs.filter((raw) => { const p = X.pieceOf(raw); return p?.bank === x.bank && p.index === x.index; })] : X.storeMessages(x.bank, x.index, x.data) }));
    const d = settingsIn(msgs);
    return d ? [...items, { key: 'settings', label: 'Settings', name: '', object: 'system', data: d, msgs: msgs.filter(X.settingOf) }] : items;
  }
  const NAMES = { 0x60: 'root notes', 0x61: 'directions', 0x62: 'time divisions', 0x63: 'lengths', 0x64: 'swing', 0x65: 'scales', 0x68: 'track types', 0x69: 'LFO waves', 0x6a: 'voltages', 0x6b: 'gate length', 0x6c: 'notes', 0x6d: 'slides', 0x6e: 'gates', 0x6f: 'repeats', 0x70: 'steps', 0x71: 'track 2 values', 0x72: 'track 2 second values', 0x73: 'track 2 steps', 0x74: 'track 3 values', 0x75: 'track 3 second values', 0x76: 'track 3 steps', 0x77: 'tempo', 0x78: 'tempo', 0x79: 'tempo', 0x7a: 'used' };
  const settingName = (n) => settings.params.find((p) => p.offset === n)?.label ?? n;
  function describe(raw) {
    if (!X.isOwn(raw)) return null;
    if (X.isAck(raw)) return `${NAME}: done`;
    if (X.isService(raw)) return `${NAME} service message`;
    const x = X.pieceOf(raw), s = X.settingOf(raw), b = X.bankOf(raw);
    if (b !== null) return `${NAME}: bank ${'ABCD'[b]}`;
    if (x) return `${NAME} ${labelAt(x.bank, x.index)}: ${NAMES[x.piece.param]}`;
    if (s) return `${NAME} setting: ${settingName(s[0])}`;
    if (X.isRequest(raw)) return `${NAME} request: ${raw[6] === 1 ? `setting ${settingName(raw[9])}` : NAMES[raw[8]] ?? it}`;
    return `${NAME} message`;
  }
  const step = (entry, group, label, bytes, accept, timeout = ACK_MS) => ({ entry, group, label, bytes, accept, expect: 1, timeout, quiet: 100, seconds: 0.01, retry: 1, end: undefined });
  const fullDump = [
    ...upTo(m.banks).flatMap((b) => [step(bankName(b) || `${m.one}s`, `${m.one}s`, bankName(b) || `${m.one}s`, X.selectBank(b), (raw) => X.bankOf(raw) === b, BANK_MS),
      ...upTo(m.count).flatMap((i) => [...X.PIECES.map((p) => X.askPiece(p, b, i)), X.askUsed(b, i)].map((bytes) => step(bankName(b) || `${m.one}s`, `${m.one}s`, labelAt(b, i), bytes, (raw) => { const x = X.pieceOf(raw); return x?.bank === b && x.index === i && x.piece.param === bytes[8] && x.piece.idx.join() === Array.from(bytes.slice(12, 11 + bytes[9])).join(); })))]),
    ...settings.params.map((p) => step('Settings', 'Settings', p.label, X.askSetting(p.offset), (raw) => X.settingOf(raw)?.[0] === p.offset)),
  ];

  const def = {
    simulate: () => simulate(m),
    coverage: `Edits every ${it} and setting of a ${NAME} with program 1.0.18. Not covered: its sound (analog knobs and patch cables), which is not on MIDI. Checked with its own program in an emulator, not on hardware.`,
    sysex: { manufacturer: [0x00, 0x20, 0x6b] }, deviceId: false,
    // the 2 and the 2S give the same answer: the USB name tells which one it is
    identity: (raw) => raw[5] === 0x00 && raw[6] === 0x20 && raw[7] === 0x6b && raw[8] === 0x04 && raw[9] === 0x00 && raw[10] === 0x04 && raw[11] === 0x01,
    ports: { input: m.ports, output: m.ports },
    link: ({ input, output }) => (m.ports.test(output) && m.ports.test(input)
      ? { key: 'usb', label: 'USB', can: ['sysex', 'cc', 'pc', 'notes', 'reply', 'patterns'], note: 'Everything works here.' }
      : { key: 'din', label: 'MIDI IN', can: ['cc', 'pc', 'notes'], note: `${m.one}s and settings need USB. Notes and clock work here.` }),
    linkNeeds: { patterns: `the ${NAME}'s own USB port in both directions`, sysex: `the ${NAME}'s own USB port` },
    gapAfter: (b) => (b[0] !== 0xf0 ? 0 : X.isOwn(b) ? 5 : 0),
    unitSetup: [
      { name: 'Connection', value: 'USB', required: true, need: `${them} and settings.`, more: 'It answers over USB only. MIDI IN takes notes and clock.' },
      { name: 'Sequencer', value: 'stopped', need: `reading and storing ${them}.`, more: 'Its panel does not react until 20 s after the last message.' },
      { name: 'Sync', value: 'USB', where: 'the Sync button', need: 'Start, Stop and the editor\'s tempo.' },
      { name: 'Program', value: '1.0.18', need: 'everything here.', more: 'The editor was made from this one.' },
    ],
    describe, isOwn: X.isOwn, isRequest: X.isRequest, recognise: (raw) => !!X.pieceOf(raw),
    libraryItems, sendItems: true,
    skipOnSend: (raw) => (X.isService(raw) ? 'service message (tests, calibration, loader)' : X.isAck(raw) ? 'message that holds no data' : null),
    awaitOnSend: (raw) => (X.bankOf(raw) !== null ? { answer: X.isAck, ok: X.isAck, timeout: BANK_MS } : X.pieceOf(raw) ? { answer: X.isAck, ok: X.isAck, timeout: ACK_MS } : null),
    sendQuestion: (msgs) => {
      const p = X.sequencesOf(msgs), bad = p.filter((x) => x.missing), set = msgs.some(X.settingOf);
      if (!p.length && !set) return null;
      const what = [p.length ? `${p.length === 1 ? labelAt(p[0].bank, p[0].index) : `${p.length} ${them}`}` : '', set ? 'settings' : ''].filter(Boolean).join(' and ');
      return { title: `Store on the ${NAME}`, text: `Stores ${what}, replacing what is there.${p.length ? ' It is stored for good 20 s after the last message: leave it on until then.' : ''}${bad.length ? ` ${bad.length === 1 ? `A ${it} is` : `${bad.length} ${them} are`} incomplete: the rest stays as it is there.` : ''}`, ok: 'Store' };
    },
    groove, objects: [sequenceObj, settingsObj],
    requests: [{ label: 'Settings: MIDI channel', bytes: X.askSetting(V.S.channel), needs: 'reply' }],
    fullDump,
    midiNotes: [
      `Notes on the Input channel (Settings page) play it. Notes on the channel of Transposition transpose a playing ${it}.`,
      'Start, Stop, Continue and clock work with Sync on USB or MIDI.',
      'Its knobs send and take no MIDI.',
    ],
  };
  def._test = { m, stateOf, readSequence, storeAndCheck, readSettings, pending, sendChanges, readAll, keepSequence, channelOf };
  return def;
}
