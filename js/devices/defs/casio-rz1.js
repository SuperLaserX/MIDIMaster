// Casio RZ-1 (1986): drum machine, 12 sounds and 4 user samples, 100 patterns, 20 songs. From its own code (the 16 KB
// OS, uPD7811), run in an emulator (tools/casio/rz1_machine.mjs, check_rz1.mjs); docs/devices/casio-rz1.md.
//
// Over MIDI: notes in and out, Start / Stop / Continue, clock, song select, and SysEx for its two memories
// (casio-rz1-memory.js), on request, while it is stopped on PLAY PTN or PLAY SONG. No message for one pattern or
// setting: the editor reads the rhythm memory, puts the changes in and sends it back.
import { icon } from '../../core/ui/icons.js';
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes } from './translate-helpers.js';
import * as M from './casio-rz1-memory.js';
import * as S from './casio-rz1-model.js';
import { sampleWav } from './casio-rz1-wav.js';
import { memoryReads } from '../generic/groove/keep.js';

const { pp2, stateOf } = S;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const wireMs = (n) => n * 0.32; // DIN MIDI: 320 us a byte
const SETTLE_MS = 400; // it checks what it took and draws its page again (tools/casio/check_rz1.mjs)
const READY = 'Stop it (START/STOP) and leave it on PLAY PTN or PLAY SONG. MIDI IN and MIDI OUT must both be connected.';
const isRhythm = (raw) => { try { const d = M.memoryOf(raw); return d?.length === M.RHYTHM_SIZE && !!M.parseMemory(d); } catch { return false; } };
const isSamples = (raw) => M.samplesOk(M.memoryOf(raw));

// -------------------------------------------------------------- talking to it
/** Send bytes and wait for the first message ok() takes; null when none comes in ms after they went out. */
function ask(api, bytes, ok, ms) {
  const tr = api.g.transport;
  if (!tr?.on) return Promise.reject(new Error('No MIDI input is open.'));
  return new Promise((resolve, reject) => {
    let timer = null;
    const off = tr.on('sysex', (raw) => { if (ok(raw)) end(resolve, Uint8Array.from(raw)); });
    const end = (f, v) => { clearTimeout(timer); off?.(); f(v); };
    timer = setTimeout(() => end(resolve, null), wireMs(bytes.length) + ms);
    Promise.resolve(api.g.client.send(bytes)).catch((e) => end(reject, e));
  });
}
/** The MIDI channel it answers on: the last one, else each in turn. */
async function findChannel(api) {
  const st = stateOf(api.g);
  for (const ch of new Set([...(st.ch === null ? [] : [st.ch]), ...Array(16).keys()])) {
    if (await ask(api, M.probeMessage(ch), (raw) => M.isAnswer(raw) && M.channelOf(raw) === ch, 300)) { await sleep(SETTLE_MS); return (st.ch = ch); }
  }
  throw new Error(`The RZ-1 does not answer on any channel. ${READY}`);
}
async function requestMemory(api, what) {
  const ch = await findChannel(api), size = what === 'samples' ? M.SAMPLE_SIZE : M.RHYTHM_SIZE;
  const raw = await ask(api, M.requestMessage(what, ch), M.isAnswer, 4000), d = raw && M.memoryOf(raw);
  await sleep(SETTLE_MS);
  if (!raw) throw new Error(`The RZ-1 stopped answering. Nothing was changed. ${READY}`);
  if (d?.length !== size) throw new Error('The RZ-1\'s memory arrived incomplete. Nothing was changed. Try again.');
  return d;
}
async function sendMemory(api, d) {
  const st = stateOf(api.g), ok = await ask(api, M.memoryMessage(d, st.ch ?? 0), M.isAnswer, 4000);
  await sleep(SETTLE_MS);
  if (!ok) throw new Error(`The RZ-1 did not confirm the memory sent. Its memory may be incomplete: ${READY} Then send again, or use Put back.`);
  if (d.length === M.RHYTHM_SIZE) st.ch = d[0] & 15; // from now on it answers on the channel it was given
}

const setupData = (g) => (g.loadedKeys?.has('setup') ? g.objectData?.setup : null) ?? null;
const redraw = (g) => g.emit?.('groove-batch', { reload: true });
const SETUP_SIZE = 4;
function take(g, copy) {
  const st = stateOf(g), was = setupData(g);
  st.setupNow = () => setupData(g);
  const head = st.copy && was ? S.merged(st, was, copy).head : copy.head;
  st.copy = copy; st.at = Date.now();
  for (const what of ['patterns', 'songs']) for (const [i, b] of [...st[what]]) S.keep(st, what, i, b);
  g.setObjectData?.('setup', head.slice(0, SETUP_SIZE));
  g.setObjectData?.('memory', M.buildMemory(copy));
}
/** Read the memory; the changes not sent stay on top. */
async function readMemory(api) {
  take(api.g, M.parseMemory(await requestMemory(api, 'rhythm')));
  redraw(api.g);
  return stateOf(api.g);
}
const needCopy = async (api) => { const st = stateOf(api.g); return st.copy ? st : readMemory(api); };

/**
 * The one way anything is stored: read the memory (nothing is written when that fails), put in what changed, send, read
 * back. change(memory read) -> memory. -> { diff } or null when it was cancelled.
 */
async function rewrite(api, { title, text, button, change }) {
  const g = api.g, st = stateOf(g);
  if (!(await api.confirm(title, `${text} Takes about 25 seconds. ${READY}`, button))) return null;
  const busy = (t) => g.setBusy?.(1, t);
  try {
    busy('Reading the RZ-1');
    const now = M.parseMemory(await requestMemory(api, 'rhythm'));
    const next = change(now), bytes = M.buildMemory(next); // (too full: refused here, before anything is sent)
    st.before = now;
    busy('Sending to the RZ-1: do not touch it');
    await sendMemory(api, bytes);
    busy('Checking what it holds');
    const back = M.parseMemory(await requestMemory(api, 'rhythm')), diff = S.differences(M.parseMemory(bytes), back);
    if (!diff.length) S.clearEdits(st);
    st.copy = back; st.at = Date.now();
    if (!diff.length) g.setObjectData?.('setup', back.head.slice(0, SETUP_SIZE));
    g.setObjectData?.('memory', M.buildMemory(back));
    redraw(g);
    return { diff };
  } finally { g.setBusy?.(0); }
}
const outcome = (r) => (r.diff.length ? [`Read back different: ${r.diff.slice(0, 8).join(', ')}${r.diff.length > 8 ? ` and ${r.diff.length - 8} more` : ''}. The changes are kept here.`] : []);
const pending = (api) => { const g = api.g, st = stateOf(g); return S.pendingItems(st, setupData(g), () => g.setObjectData('setup', st.copy.head.slice(0, SETUP_SIZE))); };
async function sendChanges(api) {
  const list = pending(api), st = stateOf(api.g);
  if (!list.length) { api.toast('No changes to send.', 'info', 2500); return null; }
  const r = await rewrite(api, { title: 'Send to the RZ-1', text: `${list.length} change${list.length === 1 ? '' : 's'}: ${list.slice(0, 6).map((x) => x.label).join(', ')}${list.length > 6 ? '...' : ''}. Everything else on it stays.`, button: 'Send', change: (now) => S.merged(st, setupData(api.g), now) });
  if (!r) return null;
  if (!r.diff.length) api.toast('Sent and read back: the same.', 'good', 3000);
  return outcome(r);
}
/** sendChanges for an object page: a difference is shown. */
const sendAction = async (api) => { const lines = await sendChanges(api); if (lines?.length) api.toast(lines[0], 'warn', 9000); api.refresh(); };

// -------------------------------------------------------------- Head Library
const FAMILY = 'casio-rz1';
const counts = (m) => ({ patterns: m.patterns.filter(Boolean).length, songs: m.songs.filter(Boolean).length });
const memoryTitle = (d) => { const c = counts(M.parseMemory(d)); return `${c.patterns} patterns, ${c.songs} songs`; };
const samplesTitle = (d) => { const n = [0, 1, 2, 3].filter((i) => S.peakOf(S.sampleBytes(d, i)) > 1).map((i) => i + 1); return n.length ? `Samples ${n.join(', ')}` : 'No samples'; };
/** A whole memory of this model goes along as it is; nothing of another model fits it. */
const native = (key, kind, title, init, what) => ({
  toCommon: (d) => ({ model: COMMON_MODEL, kind, name: title(d), extra: { family: `${FAMILY}-${key}`, model: FAMILY, memory: toBase64(d), match: hashBytes(d) } }),
  fromCommon: (c, base) => {
    const r = emptyReport();
    if (c?.extra?.family === `${FAMILY}-${key}` && c.extra.memory) { r.mapped.push('the whole memory'); return { data: fromBase64(c.extra.memory), report: r }; }
    r.dropped.push(what);
    return { data: Uint8Array.from(base?.length ? base : init()), report: r };
  },
});

// -------------------------------------------------------------- demo mode: a unit answering as its OS does
/** A memory as the unit sends it: 128 bytes, then 7n 32, for each block but the last. */
function dumpMessage(d, ch) {
  const plain = M.memoryMessage(d, ch), out = [...plain.slice(0, 5), 0x30];
  for (let i = 0; i < d.length * 2; i += 256) { for (let k = 0; k < 256; k++) out.push(plain[7 + i + k]); if (i + 256 < d.length * 2) out.push(0x70 | ch, 0x32); }
  return Uint8Array.from([...out, 0xf7]);
}
function demoMemory() {
  const m = M.startMemory(); m.head[3] = 118;
  const bar = (list, o = {}) => M.encodePattern({ comp: 5, unit: 1, beats: 4, bars: 1, ...o, hits: list.flatMap(([sound, level, ...steps]) => steps.map((step) => ({ step, sound, level }))) });
  const eight = [0, 2, 4, 6, 8, 10, 12, 14];
  m.patterns[0] = bar([[3, 1, 0, 6, 8], [5, 3, 4, 12], [7, 1, ...eight]]);
  m.patterns[1] = bar([[3, 1, 0, 8, 11], [5, 3, 4, 12], [7, 2, ...eight.slice(0, 7)], [6, 1, 14], [10, 2, 3, 6, 10]]);
  m.patterns[2] = bar([[3, 1, 0, 1, 4, 5], [5, 1, 2, 6], [9, 1, 0, 1, 2, 3, 4, 5, 6, 7]], { comp: 3, swing: 4 });
  m.patterns[3] = bar([[5, 1, 0, 1, 2, 3], [0, 3, 4, 5], [1, 1, 6, 7, 8, 9], [2, 1, 10, 12, 13], [11, 3, 15]]);
  m.songs[0] = M.encodeSong({ steps: [0, 0, 1, 3, 1, 1] }); m.songs[1] = M.encodeSong({ steps: [2, 2], chain: 0 });
  return M.buildMemory(m);
}
function demoSamples() {
  const d = new Uint8Array(M.SAMPLE_SIZE);
  for (let i = 0; i < 2 * M.SAMPLE_BYTES; i++) { const t = i % M.SAMPLE_BYTES, a = 100 * Math.exp(-t / 900); d[i] = Math.round(i < M.SAMPLE_BYTES ? a * Math.sin(t / 12) : a * Math.sin((t * t) / 190)) & 0xff; }
  return d;
}
function simulate() {
  const st = { memory: demoMemory(), samples: demoSamples(), playing: false, notes: [], refused: 0 };
  return {
    state: st,
    handle(b) {
      if (b[0] === 0xfa || b[0] === 0xfb) st.playing = true;
      if (b[0] === 0xfc) st.playing = false;
      if ((b[0] & 0xf0) === 0x90 && b[2] && (b[0] & 15) === (st.memory[0] & 15) && !(st.memory[0] & 0x80)) st.notes.push(S.soundOf(b[1]));
      if (!M.isUnit(b) || st.playing || M.channelOf(b) !== (st.memory[0] & 15)) return [];
      const ch = st.memory[0] & 15, done = Uint8Array.from([...b.slice(0, 5), 0x30, 0xf7]);
      if (b[5] === 0x14 || b[5] === 0x10) return [dumpMessage(b[5] === 0x14 ? st.memory : st.samples, ch)];
      if (b.length === 8) return [done];
      const d = M.memoryOf(b);
      if (d?.length === M.SAMPLE_SIZE) st.samples = d;
      else { try { M.parseMemory(d); st.memory = d; } catch { st.refused++; st.memory = M.buildMemory(M.startMemory()); } }
      return [done];
    },
  };
}

// -------------------------------------------------------------- monitor text, library
const describe = (raw) => {
  if (!M.isUnit(raw)) return null;
  const d = M.memoryOf(raw);
  if (d?.length === M.SAMPLE_SIZE) return `RZ-1 samples: ${samplesTitle(d)}`;
  if (d) { try { return `RZ-1 memory: ${memoryTitle(d)}`; } catch { return 'RZ-1 memory (damaged)'; } }
  return { 0x10: 'RZ-1: ask for the samples', 0x14: 'RZ-1: ask for the rhythm memory', 0x24: 'RZ-1: are you there?', 0x30: 'RZ-1: ready' }[raw[5]] ?? 'RZ-1 message';
};
const libraryItems = (msgs) => msgs.flatMap((raw, i) => {
  const d = M.memoryOf(raw);
  if (isRhythm(raw)) return [{ key: `m${i}`, label: 'Rhythm memory', name: memoryTitle(d), object: 'memory', data: d, msgs: [raw] }, { key: `s${i}`, label: 'Setup', name: '', object: 'setup', data: d.slice(0, SETUP_SIZE), msgs: [raw] }];
  if (isSamples(raw)) return [{ key: `a${i}`, label: 'Sample memory', name: samplesTitle(d), object: 'samples', data: d, msgs: [raw] }];
  return M.isUnit(raw) ? [{ key: `x${i}`, label: describe(raw), name: '', object: null, msgs: [raw] }] : [];
});

// -------------------------------------------------------------- the groove pages
// the pickers get no api: the pages' last opened device gives the names (one is open at a time)
let shown = null;
const openState = (api) => (shown = stateOf(api.g));
const now = () => shown ?? stateOf(M);
const KIT = { key: 'M', label: '', map: S.ROWS.map((s) => ({ note: S.noteOf(s), sound: S.soundName(s), pad: '', label: S.soundName(s) })) };
function keepPattern(api, i, p) {
  const st = stateOf(api.g), r = S.patternBytes(p);
  if (p.tempo) st.tempo = p.tempo;
  S.keep(st, 'patterns', i, r.bytes);
  const said = [r.dropped && `${r.dropped} hits left out: TOM 1 / TOM 2 and the other pairs share a voice, one of the two a step`, r.moved && `${r.moved} hits moved to the nearest step`, r.swingLost && 'swing is off: the RZ-1 has it only at 1/8', r.foreign && `${r.foreign} notes no sound of the RZ-1 takes left out`].filter(Boolean);
  if (said.length) api.toast(`Pattern ${pp2(i)}: ${said.join('; ')}.`, 'warn', 6000);
  if (said.length || p.swingAt) setTimeout(() => redraw(api.g), 0); // shown as it is kept
}
const faultOf = (st, song) => S.songFault(song.steps.map((s) => s.pattern ?? 0), (n) => S.patternAt(st, n));
/** The Pattern and Song pages read the memory by themselves, once. */
const WHOLE = { read: readMemory, unread: (api) => !stateOf(api.g).copy };
const groove = {
  pages: ['pattern', 'song'], ppq: S.TICKS,
  parts: [{ key: 'M', label: 'Sounds', kind: 'drum', channel: 0, kit: 'M', vel: 64 }],
  kits: () => KIT, kitsLocal: true,
  audition: (_part, note, vel, ctx) => { const ch = stateOf(ctx ?? M).ch ?? ctx?.channel ?? 0; return [[0x90 | ch, note, vel || 64], [0x80 | ch, note, 64]]; },
  patterns: memoryReads({
    label: 'Pattern', banks: [['U', 'Patterns']], count: M.PATTERNS,
    slotLabel: (_b, i) => `${pp2(i)} ${shown ? S.patternWord(S.patternAt(shown, i)) : ''}`.trim(),
    empty: () => S.patternModel(null, now()),
    open: (api, _b, i) => { const st = openState(api); return S.patternModel(S.patternAt(st, i), st); },
    read: async (api, _b, i) => { const st = await readMemory(api); st.patterns.delete(i); return S.patternModel(S.patternAt(st, i), st); }, // Get: as the unit has it
    writable: () => true,
    keep: (api, _b, i, p) => keepPattern(api, i, p),
    itemKey: (_b, i) => `pat:${i}`,
    write: async (api, _b, i, p) => { keepPattern(api, i, p); return (await sendChanges(api)) ?? []; },
    grids: [[6, '1/16'], [48, '1/2'], [24, '1/4'], [16, '1/6'], [12, '1/8'], [8, '1/12'], [4, '1/24'], [3, '1/32'], [2, '1/48'], [1, '1/96']],
    lengthTicks: true, lengths: S.lengthsOf,
    limits: { grid: 1, length: 99 * 99 * 12, velocity: [1, 127] },
    getTitle: () => 'Read the RZ-1\'s memory again; this pattern as it is there',
    note: () => 'A hit is normal (velocity 64), ACCENT (over 96) or MUTE (48 and under). One of each pair a step: TOM 1 / TOM 2, TOM 3 / BD, RIM / SD, the two HH, CLAPS / RIDE, COWBELL / CRASH, SAMPLE 1 / 2, SAMPLE 3 / 4. A pattern without hits is deleted. Time signature, step, swing, silent bars: Pattern list.',
  }, WHOLE),
  songs: memoryReads({
    label: 'Song', count: M.SONGS, slotLabel: (i) => `${pp2(i + 1)} ${shown ? S.songWord(S.songAt(shown, i)) : ''}`.trim(),
    read: async (api, i) => { const st = await readMemory(api); st.songs.delete(i); return S.songModel(S.songAt(st, i)); },
    open: (api, i) => { const st = openState(api), s = S.songModel(S.songAt(st, i)); st.songFault = faultOf(st, s); return s; },
    keep: (api, i, song) => {
      const st = stateOf(api.g), was = st.songFault, f = faultOf(st, song);
      S.keep(st, 'songs', i, S.songBytes(song));
      st.songFault = f;
      if (f !== was) setTimeout(() => redraw(api.g), 0); // the line about the song is drawn with the page
    },
    itemKey: (i) => `song:${i}`,
    write: async (api, i, song) => { S.keep(stateOf(api.g), 'songs', i, S.songBytes(song)); if (!(await sendChanges(api))) throw new Error('Not sent.'); },
    patternChoices: (ctx) => { const st = stateOf(ctx); return Array.from({ length: M.PATTERNS }, (_, v) => [v, `${pp2(v)} ${S.patternWord(S.patternAt(st, v))}`]); },
    pattern: (api, v) => { const st = stateOf(api.g), b = S.patternAt(st, v); return b ? S.patternModel(b, st) : null; },
    maxSteps: M.MAX_STEPS,
    loop: { options: S.CHAIN, label: 'CHAIN' },
    tempo: (api) => S.tempoOf(stateOf(api.g)),
    setTempo: (api, _i, bpm) => { stateOf(api.g).tempo = bpm; },
    slotNote: (api, _i, song) => { const f = faultOf(stateOf(api.g), song); return f ? { text: `The RZ-1 ${f}`, title: 'An empty pattern ends a song. A pattern without hits can be made on the Pattern list' } : null; },
    note: 'CHAIN is the song that follows; to itself, it repeats. Without one the song stops. The editor plays the one song.',
  }, WHOLE),
  transport: {
    tempo: { min: 40, max: 250, step: 1 },
    start: () => [0xfa], cont: () => [0xfb], stop: () => [0xfc],
    clock: 'always',
    unitNote: 'The RZ-1 plays the pattern or song selected on its panel, as stored in it. With CLOCK=EXT (MIDI CLOCK key) it follows the tempo here, with CLOCK=INT its own.',
  },
  preview: {
    label: 'Editor plays', unitLabel: 'RZ-1 plays',
    note: 'The pattern or song as it is here, sent as notes to the RZ-1.',
    prepare: async (api) => {
      const st = await needCopy(api);
      if (S.setupNow(st)[0] & 0x80) api.toast('The RZ-1 is set to NOTE=DIS and stays silent. Setup, Notes: ENA, then Send.', 'warn', 8000);
      return true;
    },
    preparing: 'Reading the RZ-1',
    channel: () => now().ch ?? 0,
  },
  batch: {
    pending,
    send: sendChanges,
    refresh: readMemory,
    age: (api) => { const st = stateOf(api.g); return st.copy ? { text: `Read at ${new Date(st.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`, title: 'The RZ-1 says nothing when its memory changes. Send reads it again first and keeps what changed there.' } : null; },
    empty: (api) => (stateOf(api.g).copy ? null : 'Not read yet. Stop the RZ-1 on PLAY PTN or PLAY SONG, then select Get all (8 seconds).'),
    note: 'Reads the RZ-1, puts your changes in, sends its whole rhythm memory back and compares.',
  },
};

// -------------------------------------------------------------- memory and samples
const fact = (group, key, label, get, help) => ({ key, label, help, group, readOnly: true, offset: 0, size: 1, get: () => 0, set: () => {}, options: [[0, '']], dynamic: (d) => { let t = '?'; try { t = get(d); } catch { /* shown as ? */ } return { options: [[0, String(t)]] }; } });
const room = (n, of) => `${Math.round((100 * n) / of)}% used, ${of - n} bytes free`;
const FACTS = [
  fact('Memory', 'patterns', 'Patterns', (d) => `${counts(M.parseMemory(d)).patterns} of 100`, 'Patterns that are not empty'),
  fact('Memory', 'songs', 'Songs', (d) => `${counts(M.parseMemory(d)).songs} of 20`, 'Songs that are not empty'),
  fact('Memory', 'proom', 'Pattern memory', (d) => room(M.used(M.parseMemory(d)).patterns, M.PATTERN_ROOM), 'A pattern takes 4 bytes and 3 for each step, played or not: a bar of 4/4 in 1/16 takes 52'),
  fact('Memory', 'sroom', 'Song memory', (d) => room(M.used(M.parseMemory(d)).songs, M.SONG_ROOM), 'A song takes a byte a step and one for each pattern in it'),
];
async function replaceAll(api) {
  const m = M.parseMemory(api.data), c = counts(m);
  const r = await rewrite(api, { title: 'Replace everything', text: `Replaces all patterns, songs and settings on the RZ-1 with this memory (${c.patterns} patterns, ${c.songs} songs). The samples stay.`, button: 'Replace everything', change: () => m });
  if (r) api.toast(outcome(r)[0] ?? 'Sent and read back: the same.', r.diff.length ? 'warn' : 'good', 6000);
}
async function putBack(api) {
  const m = stateOf(api.g).before;
  if (!m) { api.toast('Nothing was sent to the RZ-1 since it was connected.', 'info', 4000); return; }
  const r = await rewrite(api, { title: 'Put back', text: 'Replaces all patterns, songs and settings on the RZ-1 with those it had before the last send.', button: 'Put back', change: () => m });
  if (r) api.toast(outcome(r)[0] ?? 'Put back.', r.diff.length ? 'warn' : 'good', 6000);
}
async function readSamples(api) {
  const d = await requestMemory(api, 'samples');
  if (!M.samplesOk(d)) throw new Error('The RZ-1\'s sample memory does not add up. Nothing was changed.');
  return d;
}
async function writeSamples(api, d, title, text) {
  const g = api.g, st = stateOf(g);
  if (!M.samplesOk(d)) throw new Error('This is no RZ-1 sample memory.');
  if (!(await api.confirm(title, `${text} Takes about 45 seconds. ${READY}`, title))) return;
  try {
    g.setBusy?.(1, 'Reading the samples on the RZ-1');
    const before = await readSamples(api);
    g.setBusy?.(1, 'Sending the samples: do not touch the RZ-1');
    st.samplesBefore = before;
    await sendMemory(api, d);
    g.setBusy?.(1, 'Checking what it holds');
    const back = await readSamples(api), n = back.reduce((k, v, i) => k + (v !== d[i]), 0);
    api.toast(n ? `Read back different: ${n} bytes. Send again.` : 'Sent and read back: the same.', n ? 'warn' : 'good', 6000);
  } finally { g.setBusy?.(0); }
}
const sendSamples = (api) => writeSamples(api, Uint8Array.from(api.data), 'Send samples', 'Replaces all four samples on the RZ-1 with these.');
async function putSamplesBack(api) {
  const d = stateOf(api.g).samplesBefore;
  if (!d) { api.toast('No samples were sent to the RZ-1 since it was connected.', 'info', 4000); return; }
  await writeSamples(api, d, 'Put samples back', 'Replaces the samples on the RZ-1 with those it had before the last send.');
}
/** A sample's card: its wave, and a button that plays the one stored in the unit. */
const sampleCard = (i) => ({ data, g }) => {
  const NS = 'http://www.w3.org/2000/svg', box = document.createElement('div'), svg = document.createElementNS(NS, 'svg'), line = document.createElementNS(NS, 'path');
  const b = S.sampleBytes(data, i), W = 256, step = b.length / W; let path = '';
  for (let x = 0; x < W; x++) { let lo = 0, hi = 0; for (const v of b.slice(Math.floor(x * step), Math.floor((x + 1) * step))) { const s = v > 127 ? v - 256 : v; lo = Math.min(lo, s); hi = Math.max(hi, s); } path += `M${x + 0.5} ${(32 - hi / 4 - 0.4).toFixed(1)}V${(32 - lo / 4 + 0.4).toFixed(1)}`; }
  svg.setAttribute('viewBox', '0 0 256 64'); svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', `The wave of sample ${i + 1}`); svg.style.cssText = 'display:block;width:100%;max-width:420px;height:64px;margin-bottom:8px';
  line.setAttribute('d', path); line.setAttribute('stroke', 'currentColor'); line.setAttribute('fill', 'none'); svg.append(line);
  const play = document.createElement('button');
  play.type = 'button'; play.className = 'btn small ghost'; play.append(icon('play'), 'Play'); play.style.marginBottom = '10px';
  play.title = `Send note ${S.noteOf(12 + i)}. The RZ-1 plays the sample stored in it`;
  play.onclick = () => { if (!g.connected) return; const ch = stateOf(g).ch ?? 0; g.client.sendNow?.(Uint8Array.from([0x90 | ch, S.noteOf(12 + i), 64])); setTimeout(() => g.client.sendNow?.(Uint8Array.from([0x80 | ch, S.noteOf(12 + i), 64])), 200); };
  box.append(svg, play);
  return box;
};
const SAMPLE_PARAMS = [
  { key: 'link', label: 'Linked', group: 'Memory', help: 'Banks joined to one longer sample (0.2, 0.4 or 0.8 seconds). Every pad of a joined group plays the whole of it', offset: M.SAMPLE_SIZE - 1, options: S.LINKS },
  ...[0, 1, 2, 3].map((i) => fact(`SAMPLE ${i + 1}`, `peak${i}`, 'Peak', (d) => `${Math.round((S.peakOf(S.sampleBytes(d, i)) * 100) / 128)}%`, 'The loudest point; 100% is as loud as the RZ-1 stores')),
];
const listsPage = {
  key: 'rz1-lists', label: 'Pattern list', icon: '☰',
  view: (root, g) => {
    let v = null, gone = false;
    import('./casio-rz1-lists.js').then((m) => { if (!gone) v = m.listsPage(root, g, def); }).catch((err) => g.error?.(err, 'Pattern list'));
    return { destroy: () => { gone = true; v?.destroy?.(); } };
  },
};

/** The complete dump: the channel it answers on, then one memory, kept in the form that the RZ-1 takes back. */
const dumpStep = (label, what, seconds) => ({
  label, entry: label, seconds,
  run: async (io) => {
    const heard = async (bytes, ok, ms) => { const m = io.waitFor(ok, wireMs(bytes.length) + ms); io.send(Uint8Array.from(bytes)); return m; };
    for (let ch = 0; ch < 16 && !io.signal?.aborted; ch++) {
      if (!await heard(M.probeMessage(ch), (raw) => M.isAnswer(raw) && M.channelOf(raw) === ch, 300)) continue;
      await io.wait(SETTLE_MS);
      const raw = await heard(M.requestMessage(what, ch), M.isAnswer, 4000), d = raw && M.memoryOf(raw); await io.wait(SETTLE_MS);
      if (d?.length !== (what === 'samples' ? M.SAMPLE_SIZE : M.RHYTHM_SIZE)) throw new Error('The memory arrived incomplete');
      return [Uint8Array.from(M.memoryMessage(d, ch))];
    }
    throw new Error(`No answer. ${READY}`);
  },
});
const initMemory = () => M.buildMemory(M.startMemory()), initSamples = () => new Uint8Array(M.SAMPLE_SIZE);
const def = {
  coverage: 'Edits the RZ-1\'s 100 patterns, 20 songs with their chains, tempo and MIDI settings. Reads and sends its four samples, also as WAV files. The unit must be stopped, with MIDI IN and OUT connected. Checked with its own OS in an emulator, not on hardware.',
  sysex: { manufacturer: [0x44], model: 0x01 },
  unitSetup: [
    { name: 'Display', value: 'PLAY PTN or PLAY SONG, stopped', required: true, where: 'the PATTERN or SONG key; START/STOP stops it', need: 'reading and sending its memory.', more: 'It ignores the editor while it plays, records, or shows another page. The editor finds its MIDI channel by itself.' },
    { name: 'NOTE', value: 'ENA', where: 'MIDI CH key, then the VALUE keys', need: 'playing sounds and patterns from the editor.' },
    { name: 'CLOCK', value: 'EXT', where: 'MIDI CLOCK key, then the VALUE keys', need: 'the RZ-1 following the editor\'s tempo.', more: 'It is INT each time the RZ-1 is switched on. With EXT its START/STOP key plays only while a clock arrives.' },
  ],
  describe,
  recognise: (raw) => isRhythm(raw) || isSamples(raw),
  isOwn: M.isUnit,
  isRequest: (raw) => M.isUnit(raw) && !M.memoryOf(raw) && raw[5] !== 0x30,
  simulate,
  libraryItems,
  fullDump: [dumpStep('Patterns and songs', 'rhythm', 8), dumpStep('Samples', 'samples', 15)],
  pages: [listsPage],
  groove,
  objects: [
    {
      key: 'setup', page: 'Setup', icon: '⚙', label: 'Setup', size: SETUP_SIZE, autoLoad: false, init: () => M.startMemory().head.slice(0, SETUP_SIZE), notLive: true,
      fetch: async (api) => { api.g.loadedKeys?.delete?.('setup'); await readMemory(api); return api.g.objectData.setup; },
      params: S.SETUP_PARAMS, cols: 3,
      name: () => '',
      note: 'Changes wait here until Send changes. CLOCK (INT / EXT) and the step COMP starts with are not in the memory: set them on the RZ-1.',
      actions: [{ label: 'Send changes', title: 'Read the RZ-1, put in every change made here and on the other pages, send it back', run: sendAction }],
      fromSyx: (msgs) => { const m = msgs.find(isRhythm); return m ? M.memoryOf(m).slice(0, SETUP_SIZE) : null; },
    },
    {
      key: 'samples', page: 'Samples', icon: '∿', label: 'Sample memory', size: M.SAMPLE_SIZE, autoLoad: false, fetchOnOpen: false, init: initSamples, notLive: true,
      fetch: readSamples,
      params: SAMPLE_PARAMS, cols: 2,
      groupInfo: Object.fromEntries([0, 1, 2, 3].map((i) => [`SAMPLE ${i + 1}`, { draw: sampleCard(i), envelope: false }])),
      name: () => '',
      note: 'The four samples as one memory: save them in the Branch Library or as WAV files, send them back. Reading takes 16 seconds.',
      actions: [
        { label: 'Send samples', title: 'Send these four samples: they replace those on the RZ-1', run: sendSamples },
        { label: 'Put back', title: 'Send the samples the RZ-1 had before the last send from here', run: putSamplesBack },
        ...sampleWav(readSamples),
      ],
      toSyx: (d) => M.memoryMessage(d),
      fromSyx: (msgs) => { const m = msgs.find(isSamples); return m ? M.memoryOf(m) : null; },
      ...native('samples', 'sequence', samplesTitle, initSamples, 'samples of another model (they do not translate)'),
    },
    {
      key: 'memory', page: 'Memory', icon: '▤', label: 'Rhythm memory', init: initMemory, params: FACTS, cols: 2, notLive: true,
      name: () => '',
      fetch: async (api) => { await readMemory(api); return api.g.objectData.memory; },
      note: 'All patterns, songs and settings, as read. Save it in the Branch Library before big changes.',
      actions: [
        { label: 'Replace everything on the RZ-1', title: 'Send this whole memory: it replaces all patterns, songs and settings', run: replaceAll },
        { label: 'Put back', title: 'Send the memory the RZ-1 had before the last send from here', run: putBack },
      ],
      toSyx: (d) => M.memoryMessage(d),
      fromSyx: (msgs) => { const m = msgs.find(isRhythm); return m ? M.memoryOf(m) : null; },
      ...native('memory', 'sequence', memoryTitle, initMemory, 'patterns and songs of another model (they do not translate)'),
    },
  ],
  midiNotes: [
    `Notes it takes: ${S.SOUNDS.map(([n, , list]) => `${n} ${list.join(', ')}`).join('; ')}. Velocity 1-48 MUTE, 49-96 normal, 97-127 ACCENT.`,
    'Song select 0-19 picks a song (song mode, stopped). Start, Stop and Continue work always, the clock only with CLOCK=EXT. No program change, no control change.',
  ],
};
def._test = { simulate, libraryItems, rewrite, readMemory, readSamples, sendChanges, pending, findChannel, dumpMessage, writeSamples };
export default def;
