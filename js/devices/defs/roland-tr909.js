// Roland TR-909 Rhythm Composer (1983): drum machine with 11 voices, 96 patterns of 16 steps in two memory banks, 8 tracks, and 16
// external instruments over MIDI. From its own program (version 4.0; version 1 answers the same; uPD7810), run in an emulator
// (tools/roland/tr/tr909_board.mjs); docs/devices/roland-tr909.md.
//
// Over MIDI: notes, song select (track and bank), song position, clock, and a memory bank as 16 blocks with the TR-707's
// handshake (roland-tr-transfer.js), taken and sent only while the unit is stopped. Song select brings it into Track Play and
// to the bank wanted, so no button is needed. Everything is stored one way: read both banks, put the changes in, send the banks
// that change, read again and compare. The sound knobs are not in the memory, and no message moves them.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes } from './translate-helpers.js';
import { trStore } from './roland-tr-transfer.js';
import * as M from './roland-tr909-memory.js';
import * as S from './roland-tr909-model.js';

const { stateOf, itemAt, kindOf, word, OP, upTo } = M;
const NAME = 'TR-909', FAMILY = 'roland-tr909', ON_PAGE = `Press STOP/CONT if the ${NAME} runs.`;
const time = { rest: (ms) => new Promise((r) => { setTimeout(r, ms); }) }; // (the tests put the emulated unit's own time here)
const channelOf = (ctx) => (ctx?.channel ?? 0) & 15;
/** The time from a song select to the next message, in ms: coming from Track Write the unit first empties what does not fit. */
const BANK_WAIT = 400;
const store = trStore({
  NAME, ON_PAGE, NO_ANSWER: 'Stop it (STOP/CONT) and check both MIDI cables.', WHY: `. The ${NAME} then goes to Track Play`, M, S, time, lastWait: 50,
  banks: { count: M.BANKS, size: M.BANK, name: M.bankName, select: M.selectBank, wait: BANK_WAIT },
});
const { answer, transfer, readMemory, rewrite, outcome, pending, sendChanges, putBack, describe, isBlock, runs, awaitOnSend } = store;

// ------------------------------------------------------------------ the groove pages
let shown = null; // the pickers get no api: the state of the device whose pages are open
const openState = (api) => { shown = stateOf(api.g); shown.g = api.g; return shown; };
const tempoOf = (st) => st.tempo ?? 120;
const num = (group, i) => 16 * group + i;
const told = (what, st) => st.copy || st[what].size;
const recsOf = (st) => (n) => itemAt(st, 'patterns', n);
const warn = (api, st, text) => { if (text && text !== st.said) api.toast(text, 'warn', 6000); st.said = text; };
const openPattern = (st, n) => S.patternModel(itemAt(st, 'patterns', n), tempoOf(st));
const patternText = (st, n) => `${M.patternName(n)}${told('patterns', st) ? ` ${S.patternWord(itemAt(st, 'patterns', n))}` : ''}`;
function openTrack(api, t) {
  const st = openState(api), rec = itemAt(st, 'tracks', t);
  st.track = t; st.tempo = M.tempoOfTrack(rec) ?? st.tempo;
  return S.trackModel(t, rec);
}
/** The bars the other tracks of track t's bank take. */
const barsBeside = (st, t) => upTo(4).reduce((n, k) => { const o = (t & 4) + k; return n + (o === t ? 0 : M.barsOf(itemAt(st, 'tracks', o))); }, 0);
const groove = {
  pages: ['pattern', 'song'], ppq: 4,
  parts: S.parts(), kitsLocal: true, kits: (key) => S.kitOf(key),
  // (an external instrument hangs on the unit's MIDI OUT, on a channel the unit does not tell)
  audition: (part, note, vel, ctx) => (part?.key === S.EXT ? [] : [[0x90 | channelOf(ctx), note, vel], [0x80 | channelOf(ctx), note, 0]]),
  patterns: {
    label: 'Pattern', banks: upTo(6).map((b) => [b, `${M.bankName(Math.floor(b / 3))}, group ${b % 3 + 1}`]), count: 16,
    slotLabel: (b, i) => (shown ? patternText(shown, num(b, i)) : M.patternName(num(b, i))),
    empty: () => S.patternModel(M.emptyPattern()),
    open: (api, b, i) => openPattern(openState(api), num(b, i)),
    read: async (api, b, i) => { const st = openState(api); await readMemory(api); st.patterns.delete(num(b, i)); return openPattern(st, num(b, i)); },
    writable: () => true,
    keep: (api, b, i, p) => {
      const st = openState(api), n = num(b, i), r = S.patternBytes(p, itemAt(st, 'patterns', n));
      if (p.tempo) st.tempo = p.tempo;
      M.keep(st, 'patterns', n, r.data);
      // the page goes on with the pattern as the unit can hold it (two levels, one hi-hat, one accent for a step)
      p.events = S.patternModel(r.data, tempoOf(st)).events;
      warn(api, st, r.foreign ? `${r.foreign} notes that no key has are left out.` : r.shared ? 'A step holds the closed or the open hi-hat: the new one replaces the other.' : '');
    },
    itemKey: (b, i) => `patterns:${num(b, i)}`,
    write: async (api, b, i, p) => { groove.patterns.keep(api, b, i, p); return (await sendChanges(api)) ?? []; },
    grids: [[1, 'Step']], lengthTicks: true, lengths: S.lengthsOf, limits: { grid: 1, length: M.STEPS, velocity: [1, 127] },
    noteFields: S.NOTE_FIELDS,
    getTitle: () => `Read the ${NAME}'s memory again; this pattern as it is there`,
    note: () => `Accent of one voice: velocity ${S.STRONG} or more. Total accent: the lane under the grid. Flams: Event list. Scale, shuffle and chain: Pattern details.`,
  },
  motion: { perStep: true, controls: [{ key: 'accent', label: 'TOTAL ACCENT', min: 0, max: 1, format: (v) => (v ? 'on' : 'off') }] },
  record: { trRec: { accent: { ctl: 'accent', label: 'TOTAL ACCENT', levels: [[1, 'on']] } } },
  songs: {
    label: 'Track', count: M.TRACKS, slotLabel: (t) => `${M.trackName(t)}${shown && told('tracks', shown) ? ` ${S.trackWord(itemAt(shown, 'tracks', t))}` : ''}`,
    open: openTrack,
    read: async (api, t) => { const st = openState(api); await readMemory(api); st.tracks.delete(t); return openTrack(api, t); },
    keep: (api, t, song) => {
      const st = openState(api), room = M.BARS - barsBeside(st, t), over = S.trackLength(song) - room;
      st.track = t;
      M.keep(st, 'tracks', t, S.trackBytes(t, song, itemAt(st, 'tracks', t), room));
      warn(api, st, over > 0 ? `The four tracks of a bank hold ${M.BARS} bars together. The last ${over} bars are left out.` : '');
    },
    itemKey: (t) => `tracks:${t}`,
    write: async (api, t, song) => { groove.songs.keep(api, t, song); if (!(await sendChanges(api))) throw new Error('Not sent.'); },
    // a track plays the patterns of its own bank only
    patternChoices: (ctx) => { const st = stateOf(ctx), from = ((st.track ?? 0) >> 2) * M.PER_BANK; return upTo(M.PER_BANK).map((n) => [from + n, patternText(st, from + n)]); },
    pattern: (api, v) => { const st = openState(api); return S.barPattern(v, recsOf(st), tempoOf(st)); },
    repeats: [1, M.BARS], maxSteps: M.BARS,
    tempo: (api) => stateOf(api.g).tempo, setTempo: (api, _t, bpm) => { stateOf(api.g).tempo = bpm; },
    slotNote: (api, t, song) => ({ text: `${M.BARS - barsBeside(stateOf(api.g), t) - S.trackLength(song)} bars free`, title: `The four tracks of ${M.bankName(t >> 2)} hold ${M.BARS} bars together` }),
    note: 'A step is a bar with its pattern, repeated. A track plays the patterns of its own bank. A bar with one pattern of a chain plays the whole chain. The tempo a track keeps: Pattern details.',
  },
  transport: {
    tempo: { min: M.TEMPO[0], max: M.TEMPO[1], step: 1 }, clock: 'always',
    start: () => [[0xfa]], stop: () => [[0xfc]], cont: () => [[0xfb]],
    unitNote: `The ${NAME} plays the pattern or track on its display, as stored in it. To follow the tempo here, it needs the sync mode MIDI: hold SHIFT and press TEMPO MODE once after power on.`,
  },
  preview: {
    label: 'Editor plays', unitLabel: `${NAME} plays`,
    note: ({ song } = {}) => (song ? 'Editor plays: the track as it is here, as notes to the unit, with shuffle, without flams and external instruments.' : 'Editor plays: the pattern as it is here, as notes to the unit, without shuffle, flams and external instruments.'),
    prepare: async (api) => { openState(api); return false; },
    channel: (part) => (part?.key === S.EXT ? null : channelOf(shown?.g?.ctx)),
  },
  batch: store.batch,
};

// ------------------------------------------------------------------ the whole memory, one bank
const startImage = () => M.buildMemory(M.emptyMemory());
const parsed = (d) => M.parseMemory(d);
/** One bank read as a memory (bank I of it). */
const ofBank = (d) => { const m = new Uint8Array(M.SIZE); m.set(d); m.set(startImage().subarray(M.BANK), M.BANK); return parsed(m); };
const filled = (m, k) => m.patterns.slice(48 * k, 48 * k + 48).filter((r) => !M.isEmptyPattern(r)).length;
const sum = (a, b) => `${a} patterns, ${b} bars`;
const memoryTitle = (d) => { const m = parsed(d); return sum(filled(m, 0) + filled(m, 1), M.usedBars(m, 0) + M.usedBars(m, 1)); };
const bankTitle = (d) => { const m = ofBank(d); return sum(filled(m, 0), M.usedBars(m, 0)); };
const factsOf = (read) => (key, group, label, of, help) => ({ key, label, help, group, readOnly: true, offset: 0, size: 1, get: () => 0, set: () => {}, options: [[0, '']], dynamic: (d) => { let t = '?'; try { t = of(read(d)); } catch { /* shown as ? */ } return { options: [[0, String(t)]] }; } });
const bankFacts = (fact, k, group) => [
  fact(`patterns${k}`, group, 'Patterns', (m) => `${filled(m, k)} of ${M.PER_BANK}`, 'Patterns with hits or accents'),
  ...upTo(4).map((t) => fact(`track${4 * k + t}`, group, `Track ${t + 1}`, (m) => S.trackWord(m.tracks[4 * k + t]), 'The bars in this track, and the tempo it keeps')),
  fact(`free${k}`, group, 'Free bars', (m) => `${M.BARS - M.usedBars(m, k)} of ${M.BARS}`, 'The four tracks of a bank share them'),
];
const toldAs = (r, good) => [outcome(r)[0] ?? good, r.diff.length ? 'warn' : 'good', 6000];
async function replaceAll(api) {
  const m = parsed(api.data);
  const r = await rewrite(api, { title: 'Replace everything', text: `Replaces all patterns and tracks of both banks on the ${NAME} with this memory (${memoryTitle(api.data)}).`, button: 'Replace everything', change: () => m });
  if (r) api.toast(...toldAs(r, 'Sent and read back: the same.'));
}
async function replaceBank(api, k) {
  const d = Uint8Array.from(api.data), name = M.bankName(k);
  const r = await rewrite(api, { title: `Replace ${name}`, text: `Replaces the 48 patterns and 4 tracks of ${name} on the ${NAME} with this bank (${bankTitle(d)}). The other bank stays.`, button: `Replace ${name}`, change: (now) => M.withBank(now, k, d) });
  if (r) api.toast(...toldAs(r, 'Sent and read back: the same.'));
}
async function showBank(api, k) {
  const st = stateOf(api.g);
  if (!st.copy) await readMemory(api);
  st.bank = k;
  api.g.setObjectData('bank', bankOf(st.copy, k));
  api.refresh?.();
}
const bankOf = (m, k) => M.buildMemory(m).slice(k * M.BANK, (k + 1) * M.BANK);
const isImage = (d, size) => d?.length === size;
const common = (kind, title, size, start) => ({
  toCommon: (d) => ({ model: COMMON_MODEL, kind: 'sequence', name: title(d), extra: { family: `${FAMILY}-${kind}`, model: FAMILY, memory: toBase64(d), match: hashBytes(d) } }),
  fromCommon: (c, base) => {
    const r = emptyReport(), d = c?.extra?.family === `${FAMILY}-${kind}` && c.extra.memory ? fromBase64(c.extra.memory) : null;
    if (isImage(d, size)) { r.mapped.push('all of it'); return { data: d, report: r }; }
    r.dropped.push('Patterns and tracks of another model (they do not translate as a whole)');
    return { data: Uint8Array.from(isImage(base, size) ? base : start()), report: r };
  },
});
const blockRuns = (msgs) => runs(msgs).map((run) => ({ run, data: M.imageOf(run) }));
const memoryBlocks = (d) => upTo(M.BANKS).flatMap((k) => M.dataMessages(d.subarray(k * M.BANK, (k + 1) * M.BANK)));
const memoryFact = factsOf(parsed), oneFact = factsOf(ofBank);
const memory = {
  key: 'memory', page: 'Memory', icon: '▤', label: 'Whole memory', size: M.SIZE, init: startImage, autoLoad: false, fetchOnOpen: false, notLive: true, cols: 3, name: () => '',
  params: upTo(M.BANKS).flatMap((k) => bankFacts(memoryFact, k, M.bankName(k))),
  fetch: async (api) => { await readMemory(api); return api.g.objectData.memory; },
  note: 'Both memory banks: 96 patterns and 8 tracks, as read. The knobs and the MIDI channels are not in it. Save it in the Branch Library before big changes.',
  actions: [
    { label: `Replace everything on the ${NAME}`, title: 'Send this whole memory: it replaces all patterns and tracks', needs: 'reply', run: replaceAll },
    { label: 'Put back', title: `Send the memory the ${NAME} had before the last send from here`, needs: 'reply', run: putBack },
  ],
  toSyx: (d) => memoryBlocks(M.buildMemory(parsed(d))),
  fromSyx: (msgs) => { const l = blockRuns(msgs); return l.length === 2 && l[0].data && l[1].data ? Uint8Array.from([...l[0].data, ...l[1].data]) : null; },
  ...common('memory', memoryTitle, M.SIZE, startImage),
};
const bank = {
  key: 'bank', page: 'One bank', icon: '▤', label: 'Memory bank', size: M.BANK, init: () => startImage().slice(0, M.BANK), autoLoad: false, fetchOnOpen: false, notLive: true, cols: 3, name: () => '',
  params: bankFacts(oneFact, 0, 'Memory bank'),
  fetch: async (api) => { const st = await readMemory(api); return bankOf(st.copy, st.bank ?? 0); },
  note: 'One memory bank, to copy it to the other one, or to load one from a file. A file holds no bank number.',
  actions: [
    ...upTo(M.BANKS).map((k) => ({ label: `Show ${M.bankName(k)}`, title: `Show ${M.bankName(k)} as it was read`, needs: 'reply', run: (api) => showBank(api, k) })),
    ...upTo(M.BANKS).map((k) => ({ label: `Replace ${M.bankName(k)}`, title: `Send the bank shown here to ${M.bankName(k)}: it replaces the patterns and tracks there`, needs: 'reply', run: (api) => replaceBank(api, k) })),
  ],
  toSyx: (d) => M.dataMessages(d),
  fromSyx: (msgs) => { const l = blockRuns(msgs); return l.length === 1 ? l[0].data : null; },
  ...common('bank', bankTitle, M.BANK, () => startImage().slice(0, M.BANK)),
};

// ------------------------------------------------------------------ library
/** Two whole transfers one after the other are the two banks; one alone is a bank. */
function libraryItems(msgs) {
  const l = blockRuns(msgs), out = [];
  for (let i = 0; i < l.length; i++) {
    const { run, data } = l[i], next = l[i + 1];
    if (data && next?.data) { const both = Uint8Array.from([...data, ...next.data]); out.push({ key: `m${i++}`, label: 'Whole memory', name: memoryTitle(both), object: 'memory', data: both, msgs: [...run, ...next.run] }); }
    else out.push(data ? { key: `b${i}`, label: 'Memory bank', name: bankTitle(data), object: 'bank', data, msgs: run } : { key: `x${i}`, label: 'Memory bank, damaged', name: '', object: null, msgs: run });
  }
  return out;
}
const isSelect = (m) => m[0] === 0xf3;
const select = (k) => Uint8Array.from(M.selectBank(k));
/** A file goes out as the unit takes it: the last whole memory (or bank) in it, with the handshake's own words. */
function tidySend(msgs) {
  const rest = msgs.filter((m) => kindOf(m) === null && !isSelect(m)), last = libraryItems(msgs).filter((x) => x.object).at(-1);
  if (!last) return rest;
  if (last.object === 'bank') return [...rest, ...M.sendMessages(last.data)];
  return [...rest, ...upTo(M.BANKS).flatMap((k) => [select(k), ...M.sendMessages(last.data.subarray(k * M.BANK, (k + 1) * M.BANK))]), select(0)];
}
const sendQuestion = (msgs) => (!msgs.some((m) => kindOf(m) === 'wsf') ? null : msgs.some(isSelect)
  ? { title: 'Replace everything', text: `This replaces all patterns and tracks of both banks on the ${NAME}. ${ON_PAGE}`, ok: 'Replace everything' }
  : { title: 'Replace the bank', text: `This replaces the memory bank that is selected on the ${NAME}. Press TRACK 1, then hold SHIFT and press BANK I or II to select it. To choose the bank here, open this entry in the editor.`, ok: 'Replace the bank' });

// ------------------------------------------------------------------ demo mode: a unit answering as its program does
function demoMemory() {
  const m = M.emptyMemory(), beat = (lines, more = {}) => M.encodePattern({
    last: 16, scale: 0, chain: false, shuffle: 0, flam: 4, ...more,
    steps: upTo(16).map((s) => ({ accent: !!more.total?.includes(s), extAccent: false, hits: lines.flatMap(([v, soft, loud = [], flams = []]) => (flams.includes(s) || loud.includes(s) || soft.includes(s) ? [{ v, accent: loud.includes(s), flam: flams.includes(s) }] : [])), ext: more.ext?.[s] ?? [] })),
  });
  [
    beat([[0, [3, 10], [0, 7]], [1, [], [4, 12]], [7, [1, 3, 5, 9, 11, 13], [0, 4, 8, 12]], [8, [14]]], { total: [12] }),
    beat([[0, [], [0, 4, 8, 12]], [6, [4, 12]], [8, [2, 6, 10, 14]], [10, [0, 8]]], { ext: { 0: [0], 6: [3], 11: [5] } }),
    beat([[0, [0, 9]], [5, [2, 7, 13]], [1, [], [4], [12]], [7, [0, 2, 4, 6, 8, 10, 12, 14]]], { shuffle: 3, chain: true }),
    beat([[2, [0, 2]], [3, [4, 5]], [4, [6], [7]], [9, [0]]], { last: 8, flam: 2 }),
    beat([[0, [0, 6]], [1, [3, 9]], [10, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]]], { last: 12, scale: 2 }),
  ].forEach((rec, i) => { m.patterns[i] = rec; });
  m.patterns[M.PER_BANK] = beat([[0, [], [0, 8]], [6, [4, 12]], [7, [2, 6, 10, 14]]]);
  m.tracks[0] = Uint8Array.from([84, ...[0, 0, 0, 1, 0, 0, 2].map(M.barOf)]); m.tracks[1] = Uint8Array.from([0, ...[4, 4, 4, 4].map(M.barOf)]); m.tracks[4] = Uint8Array.from([0, 0, 0]);
  return m;
}
function simulate() {
  // mode: 'play' (Track Play) or another; tx: the block it sent; rx: { ok } while it takes a transfer
  const st = { mode: 'play', running: false, bank: 0, track: 0, image: M.buildMemory(demoMemory()), tx: null, rx: null, notes: [] };
  const own = () => st.image.subarray(st.bank * M.BANK, (st.bank + 1) * M.BANK);
  const block = () => [M.dataMessage(st.tx, own()), word(st.tx < M.BLOCKS - 1 ? OP.cnt : OP.eof)];
  return {
    state: st,
    handle(b) {
      if (b[0] !== 0xf0) { // all of it goes on to its MIDI OUT but the clock
        if (b[0] === 0xfa || b[0] === 0xfb) st.running = true;
        if (b[0] === 0xfc) st.running = false;
        if ((b[0] & 0xf0) === 0x90 && b[2] && b[1] >= 35 && b[1] <= 51) st.notes.push([b[1], b[2]]);
        if (b[0] === 0xf3 && b[1] < 8 && !st.running) { st.mode = 'play'; st.bank = b[1] >> 2; st.track = b[1]; }
        return b[0] >= 0xf8 ? [] : [b];
      }
      const k = kindOf(b);
      if (k === 'rqf' || k === 'wsf') { // starts anew, whatever was going on
        st.tx = st.rx = null;
        if (st.mode !== 'play' || st.running) return [word(OP.rjc)];
        if (k === 'rqf') { st.tx = 0; return block(); }
        st.rx = { ok: false }; return [word(OP.rqf)];
      }
      if (st.tx !== null && (k === 'pas' || k === 'err')) {
        if (k === 'pas') st.tx++;
        if (st.tx < M.BLOCKS) return block();
        st.tx = null; return [];
      }
      if (st.rx && (k === 'dat' || k === 'cnt' || k === 'eof')) {
        if (k === 'dat') {
          const d = b.slice(5, -2), n = b[4] & 15;
          for (let i = 0; i < d.length >> 1; i++) own()[n * 256 + i] = d[2 * i] & 15 | (d[2 * i + 1] & 15) << 4;
          st.rx.ok = b.length === 519 && !(b.slice(5, 518).reduce((x, v) => x + v, 0) & 127); return [];
        }
        const { ok } = st.rx; st.rx = ok && k === 'eof' ? null : { ok: false };
        return [word(ok ? OP.pas : OP.err)];
      }
      if (k === 'rjc') st.tx = st.rx = null;
      return [b];
    },
  };
}

const def = {
  coverage: `Edits the 96 patterns and the 8 tracks of the ${NAME} in the editor's copy of its memory. The unit sends and takes a memory bank only while it is stopped. Not covered: the sound knobs and the MIDI channels (panel only). Checked with its own OS in an emulator, not on hardware.`,
  sysex: { manufacturer: [0x41] },
  deviceId: false, identity: false, // its messages carry no number, and it answers no identity request
  controllers: false, // it takes none (CC 124 to 127 switch its omni and mono modes)
  minGap: 2, gapAfter: (b) => (b[0] === 0xf3 ? BANK_WAIT : 0),
  answer, awaitOnSend, tidySend, sendQuestion,
  unitSetup: [
    { name: 'Sequencer', value: 'stopped', required: true, where: 'Press STOP/CONT if it runs', need: 'reading and sending its memory.', more: 'The editor selects Track Play and the memory bank by itself. While the unit runs, it refuses a transfer.' },
    { name: 'Receive channel', value: 'as after power on (all channels)', where: 'Press TRACK 1, hold SHUFFLE/FLAM, press Main Key 1-16', need: 'playing its voices from the editor.', more: 'After power on it takes notes on every channel. When you select a channel on the unit, select the same one here.' },
    { name: 'Sync mode', value: 'MIDI', where: 'Hold SHIFT, press TEMPO MODE', need: 'the tempo of the editor when the unit plays.', more: 'Each press selects the next one: INT, MIDI, DIN. After power on it is INT: the unit follows Start and Stop, with its own tempo.' },
    { name: 'Cartridge', value: 'not selected', where: 'Press TRACK 1, then ENTER to change it', need: 'reading and sending the memory of the unit.', more: 'Only with a memory cartridge inserted. While it is selected, the unit sends the banks of the cartridge and refuses to take one.' },
  ],
  describe, recognise: (raw) => isBlock(raw), isOwn: (raw) => kindOf(raw) !== null, isRequest: (raw) => kindOf(raw) === 'rqf',
  simulate, libraryItems, groove,
  skipOnSend: (raw) => { const k = kindOf(raw); return k === null || k === 'dat' ? null : 'part of a transfer'; },
  requests: [{ label: 'Selected memory bank', bytes: () => word(OP.rqf) }],
  objects: [memory, bank],
  pages: [{
    key: 'tr909-details', label: 'Pattern details', icon: '☰',
    view: (root, g) => {
      let v = null, gone = false;
      import('./roland-tr909-details.js').then((m) => { if (!gone) v = m.detailsPage(root, g, def); }).catch((err) => g.error?.(err, 'Pattern details'));
      return { destroy: () => { gone = true; v?.destroy?.(); } };
    },
  }],
  // a step ends with the unit's EOF, not with the 16th block: a song select that comes before the EOF is lost, and the unit would
  // send the same bank again
  fullDump: upTo(M.BANKS).map((k) => ({ label: `Memory bank ${['I', 'II'][k]}`, entry: 'Whole memory', separate: true, bytes: () => [select(k), word(OP.rqf)], accept: (raw) => isBlock(raw) || kindOf(raw) === 'eof', expect: (got) => kindOf(got.at(-1)) === 'eof' && !!M.imageOf(got), timeout: 3000, quiet: 1500, seconds: 5, refusal: (raw) => (kindOf(raw) === 'rjc' ? `it runs. ${ON_PAGE}` : null) })),
  afterFullDump: ({ g, results }) => {
    for (const r of results) if (r.count) { r.messages = r.messages.filter(isBlock); r.count = r.messages.length; r.bytes = r.messages.reduce((n, m) => n + m.length, 0); }
    const [one, two] = results.map((r) => M.imageOf(r.messages));
    if (one && two && M.same(one, two)) g.error?.(new Error('Both memory banks read the same. If they are different on the unit, your MIDI interface does not pass Song Select messages, and this dump holds only one of them.'), 'Complete dump');
  },
  midiNotes: [
    'Notes 35 to 51 play the voices, in every mode: 35 and 36 Bass Drum, 38 and 40 Snare Drum, 41 43 Low Tom, 45 47 Mid Tom, 48 50 Hi Tom, 37 Rim Shot, 39 Hand Clap, 42 44 Closed and 46 Open Hi-Hat, 49 Crash, 51 Ride. The velocity sets the level.',
    'Song select 0-3 selects tracks 1-4 of bank I, 4-7 those of bank II, and puts the stopped unit into Track Play. Song position sets the bar.',
    'The unit sends the hits of the external instruments as notes 36 to 51, on channel 11 after power on. To change the channel: in Track Play, hold LAST STEP and press a Main Key.',
    'It passes everything from MIDI IN on to MIDI OUT.',
    'Not in its memory: knobs, sync mode, MIDI channels. A complete dump leaves the unit on bank II.',
  ],
};
def._test = { T: { name: NAME }, time, answer, readMemory, rewrite, sendChanges, pending, openState, memory, bank, groove, runs, startImage, transfer, replaceBank };
export default def;
