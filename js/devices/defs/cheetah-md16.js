// Cheetah MD16 (1989): 16 bit drum machine, eight voices, 41 samples and cartridges, 16 pads on four levels (64 pads,
// those of level 4 with three sounds each), 254 patterns and 254 songs. From its own OS 2.06 (Mitsubishi M50734), run in an
// emulator (tools/m740, tools/cheetah/md16_board.mjs); docs/devices/cheetah-md16.md.
//
// Over MIDI it knows one SysEx message, its whole battery memory (cheetah-md16-memory.js), sent from its panel only and
// taken at any time. It answers no request. It stores that message as it arrives, so its first part alone (settings and
// pads, half a second) changes just those: that is Live edits, off until asked for. Everything else that is stored goes as
// one memory: read, changes put in, sent.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, hashBytes, tidy } from './translate-helpers.js';
import { padLabel } from './drum-pads.js';
import * as M from './cheetah-md16-memory.js';
import * as P from './cheetah-md16-params.js';
import * as S from './cheetah-md16-model.js';

const NAME = 'MD16', { stateOf } = S;
const upTo = (n) => Array.from({ length: n }, (_, i) => i);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const wireMs = (n) => n * 0.32; // DIN MIDI: 320 us a byte
/** After MIDI Stop, a program change or the short message: how long it needs before it takes the next one. */
export const STOP_MS = 200;
export const SEND_STEPS = 'hold SHIFT and press FUNC until SYS EX DUMP shows, then press START/STOP';
const OBJ = M.PADS + 1; // the pads object: its bytes, then which pads (0 main, 1 auxiliary, 255 none yet)
const NONE = 255;
const padsObject = (d, n = NONE) => { const o = new Uint8Array(OBJ); o.set(d.slice(0, M.PADS)); o[M.PADS] = n; return o; };
const padBytes = (d) => Uint8Array.from(d.slice(0, M.PADS));
const setName = (n) => (n === 1 ? 'Auxiliary pads' : 'Main pads');

// ------------------------------------------------------------------ reading: the unit sends when its panel says so
/** Wait for the memory; who asks meanwhile gets the same one. */
function listen(api) {
  const st = stateOf(api.g);
  return (st.waiting ??= hear(api).finally(() => { st.waiting = null; }));
}
function hear(api, first = 120000) {
  const tr = api.g?.transport;
  if (!tr?.on) return Promise.reject(new Error('No MIDI input is open to receive the memory.'));
  api.toast?.(`Now on the ${NAME}: ${SEND_STEPS}. It takes 40 seconds.`, 'info', 15000);
  return new Promise((resolve, reject) => {
    let off = null;
    const timer = setTimeout(() => { off?.(); reject(new Error(`Nothing arrived. On the ${NAME}: ${SEND_STEPS}.`)); }, first);
    off = tr.on('sysex', (raw) => {
      if (!M.isOwn(raw) || raw.length < 200) return;
      clearTimeout(timer); off?.();
      if (M.isMemory(raw)) resolve(M.memoryOf(raw)); else reject(new Error('The memory arrived incomplete. Nothing was changed. Send it again.'));
    });
    // demo mode: the simulated unit sends as if the keys were pressed
    if (tr.sim?.panel && typeof tr._reply === 'function') tr.sim.panel().forEach((m) => tr._reply(m, 300));
  });
}
const dataOf = (g, key) => (g.loadedKeys?.has(key) ? g.objectData?.[key] : null) ?? null;
/** Which pads the Pads page shows: 0 the main ones, 1 the auxiliary ones, 255 a set from a file. */
const shownSet = (g) => dataOf(g, 'pads')?.[M.PADS] ?? NONE;
const redraw = (g) => g.emit?.('groove-batch', { reload: true });
const showPads = (g, n) => { const st = stateOf(g), d = S.padsAt(st, n); if (d) g.setObjectData?.('pads', padsObject(d, n)); };
/** A memory read is the copy now; the changes not sent stay on top. */
function take(g, copy, mem) {
  const st = stateOf(g), head = dataOf(g, 'setup'), was = shownSet(g);
  const next = S.merged(st, head, copy);
  const edited = S.headEdited(st, head);
  const old = st.copy;
  st.copy = copy; st.at = Date.now();
  for (const n of [...st.sets.keys()]) { const d = n ? next.aux : next.pads; if (d && old) S.keepPads(st, n, d); }
  for (const what of ['patterns', 'songs']) for (const [i, b] of [...st[what]]) S.keep(st, what, i, b);
  g.setObjectData?.('setup', Uint8Array.from(edited ? next.head : copy.head));
  showPads(g, was === 1 && S.padsAt(st, 1) ? 1 : 0);
  g.setObjectData?.('memory', mem);
}
async function readMemory(api) {
  const mem = await listen(api);
  take(api.g, M.parseMemory(mem), mem);
  redraw(api.g);
  return stateOf(api.g);
}
const needCopy = async (api) => { const st = stateOf(api.g); return st.copy ? st : readMemory(api); };

// ------------------------------------------------------------------ storing
/** What makes it ready to take its memory: MIDI Stop, then its own pattern chosen again. */
const quiet = (head) => { const c = S.setting(head, 'rxChannel'); return M.quiet(c > 15 ? 0 : c, S.setting(head, 'pattern')); };
const LEAVE = `Leave its edit modes first, hit no pads and send it no other MIDI meanwhile.`;
/**
 * The one way anything is stored: read the memory (nothing is written when that fails), put in what changed, send. Then
 * its display says OK; a check reads it once more. change(memory read) -> memory. -> { diff, checked } or null (cancelled).
 */
async function rewrite(api, { title, text, button, change }) {
  const g = api.g, st = stateOf(g);
  if (st.playing || st.previewing) throw new Error(`Stop playing first: the ${NAME} stops when it takes its memory.`);
  if (!(await api.confirm(title, `${text} The ${NAME} is read first: after this, ${SEND_STEPS}. Then the editor sends the whole memory back: about a minute in all. ${LEAVE}`, button))) return null;
  try {
    g.setBusy?.(1, `Waiting for the ${NAME}: SYS EX DUMP, then START/STOP`);
    const now = M.parseMemory(await listen(api));
    const next = change(now), mem = M.buildMemory(next), message = M.memoryMessage(mem);
    st.before = now;
    await sleep(500); // its display is back from the dump
    g.setBusy?.(1, `Sending to the ${NAME}: 21 seconds`);
    for (const x of [M.STOP, ...quiet(now.head)]) { await g.client.send(x); await sleep(wireMs(x.length) + STOP_MS); }
    await g.client.send(message);
    await sleep(g.demo ? 50 : wireMs(message.length) + 200);
    g.setBusy?.(0);
    let back = null;
    if (await api.confirm('Sent', `The ${NAME} shows OK when all of it arrived. With MIDI ERROR, send it again. To compare what it has now, choose Check, then ${SEND_STEPS}.`, 'Check')) {
      g.setBusy?.(1, `Waiting for the ${NAME}: SYS EX DUMP, then START/STOP`);
      back = M.parseMemory(await listen(api));
    }
    const diff = back ? S.differences(next, back) : [];
    if (!diff.length) S.clearEdits(st);
    st.copy = back ?? M.parseMemory(mem); st.at = Date.now();
    if (!diff.length) g.setObjectData?.('setup', Uint8Array.from(st.copy.head));
    showPads(g, shownSet(g) === 1 && S.padsAt(st, 1) ? 1 : 0);
    g.setObjectData?.('memory', M.buildMemory(st.copy));
    redraw(g);
    return { diff, checked: !!back };
  } finally { g.setBusy?.(0); }
}
const outcome = (r) => (r.diff.length ? [`It has something else: ${r.diff.slice(0, 8).join(', ')}${r.diff.length > 8 ? ` and ${r.diff.length - 8} more` : ''}. The changes are kept here.`] : []);
const said = (r) => (r.diff.length ? outcome(r)[0] : r.checked ? 'Sent and compared: the same.' : 'Sent.');
const pending = (api) => {
  const g = api.g, st = stateOf(g);
  return S.pendingItems(st, dataOf(g, 'setup'), () => g.setObjectData('setup', Uint8Array.from(st.copy.head)), (n) => { if (shownSet(g) === n) showPads(g, S.padsAt(st, n) ? n : 0); });
};
async function sendChanges(api) {
  const list = pending(api), st = stateOf(api.g);
  if (!list.length) { api.toast('No changes to send.', 'info', 2500); return null; }
  const head = dataOf(api.g, 'setup');
  const r = await rewrite(api, { title: `Send to the ${NAME}`, text: `${list.length} change${list.length === 1 ? '' : 's'}: ${list.slice(0, 6).map((x) => x.label).join(', ')}${list.length > 6 ? ' ...' : ''}. Everything else on it stays.`, button: 'Send', change: (now) => S.merged(st, head, now) });
  if (!r) return null;
  if (!r.diff.length) api.toast(said(r), 'good', 3000);
  return outcome(r);
}
const sendAction = async (api) => { const lines = await sendChanges(api); if (lines?.length) api.toast(lines[0], 'warn', 9000); api.refresh?.(); };

// ------------------------------------------------------------------ live edits: the first part of the memory alone
/** MIDI can make it quiet: it takes Stop and program changes. */
const canQuiet = (head) => !!S.setting(head, 'rxStart') && !!S.setting(head, 'rxPatt');
/** The settings (and pads) as they are here, as messages; the copy has them too then. */
function liveMessages(st, head, pads = null) {
  const before = quiet(st.copy.head); // on the channel it has now
  st.copy = { ...st.copy, head: Uint8Array.from(head), pads: pads ? Uint8Array.from(pads) : st.copy.pads };
  if (pads) st.sets.delete(0);
  const n = pads ? M.HEAD + M.PADS : M.HEAD, mem = new Uint8Array(M.HEAD + M.PADS);
  mem.set(st.copy.head); mem.set(st.copy.pads, M.HEAD);
  return [...before, M.firstPart(mem, n)];
}
function sendPads(_p, _v, d, ctx) {
  const st = stateOf(ctx), n = d[M.PADS];
  if (!st.copy || n > 1) return null;
  S.keepPads(st, n, padBytes(d));
  return st.live && n === 0 ? liveMessages(st, st.copy.head, padBytes(d)) : null;
}
function sendSetting(_p, _v, d, ctx) {
  const st = stateOf(ctx);
  if (!st.live || !st.copy || !S.headEdited(st, d)) return null;
  const out = liveMessages(st, S.headOf(st, d));
  if (!canQuiet(d)) st.live = false; // Stop or program changes do nothing from now on
  return out;
}
async function liveOn(api) {
  const g = api.g, st = stateOf(g);
  if (!(await api.confirm('Live edits', `Every change of a main pad or a setting is stored in the ${NAME} at once (up to a second; it stops playing, and its sounds end). It is read once more first: ${SEND_STEPS}. While this is on, change nothing on the ${NAME} itself: a pattern or song recorded, edited or cleared there would be lost or damaged. Turn it off before you do.`, 'Start'))) return;
  await readMemory(api);
  const pads = st.sets.get(0) ?? null, head = dataOf(g, 'setup');
  if (![st.copy.head, S.headOf(st, head)].every(canQuiet)) throw new Error('Live edits need RX PATT/SONG and RX STRT/STOP on (MIDI 7 and 8): the editor ends every sound first, or the change can arrive damaged.');
  st.live = true;
  if (pads || S.headEdited(st, head)) api.send(liveMessages(st, S.headOf(st, head), pads ?? st.copy.pads));
  api.toast(`Live edits are on. Its display stays on LOADING / BUSY until you press a key: that is normal.`, 'good', 7000);
  redraw(g); api.refresh?.();
}
function liveOff(api) {
  const st = stateOf(api.g);
  if (st.copy) api.send(liveMessages(st, st.copy.head, st.copy.pads)); // once more, in case a pad was hit while the last one arrived
  st.live = false;
  api.toast('Live edits are off: changes wait here until Send changes.', 'info', 4000);
  api.refresh?.();
}
const COMMON_ACTIONS = [
  { label: 'Send changes', title: `Read the ${NAME}, put in every change made here and on the other pages, send it back`, needs: 'reply', run: sendAction },
  { label: 'Live edits', title: 'Store every change of a main pad or setting as you make it (asks first)', needs: 'reply', available: (g) => !stateOf(g).live, run: liveOn },
  { label: 'Stop live edits', title: 'Changes wait for Send changes again', available: (g) => stateOf(g).live, run: async (api) => liveOff(api) },
];

// ------------------------------------------------------------------ the pads
const padParam = (f, n) => {
  const [key, label, byte, shift, bits, c, help] = f;
  const p = { sendKey: 'live', key: `s${n}.${key}`, label: `${M.setupName(n)} ${label}`, group: M.setupName(n), offset: M.NOTES + M.SETUP * n + byte, shift, bits, help };
  Object.assign(p, Array.isArray(c[0]) ? { options: c, control: c === P.OFF_ON ? 'switch' : 'list' } : { min: c[0], max: c[1], control: 'number' });
  const fixed = (d) => (d[M.NOTES + M.SETUP * n] >> 7) & 1;
  if (key === 'fixed') p.relayout = true;
  if (key === 'volume' || key === 'response') p.dynamic = (d) => ((key === 'volume') === !!fixed(d) ? {} : { readOnly: true, options: [[(d[p.offset] >> shift) & ((1 << bits) - 1), '-']] });
  return p;
};
const FIELD_ORDER = ['sample', 'tuning', 'reverse', 'pan', 'envelope', 'fixed', 'volume', 'response', 'setups', 'output', 'voices', 'opposite', 'echo', 'rollPan', 'autoPan', 'autoPitch', 'autoReverse', 'human', 'randStart', 'randPitch'];
const FIELDS = [...P.SOUND_FIELDS, ...P.PAD_FIELDS];
const ORDERED = FIELD_ORDER.map((k) => FIELDS.find((f) => f[0] === k));
const PAD_PARAMS = [
  ...upTo(M.SETUPS).flatMap((n) => ORDERED.map((f) => padParam(f, n))),
  ...upTo(M.NOTES).map((i) => ({ sendKey: 'live', key: `note${i}`, label: `PAD ${i + 1} MIDI note`, group: 'MIDI notes', offset: i, options: P.NOTES, control: 'list', relayout: true, help: 'VOICE 22. The note this pad sends and answers to' })),
];
const padParams = new Map(PAD_PARAMS.map((p) => [p.key, p]));
/** The six tables: levels 1-3, and the three sounds of level 4. */
const LEVELS = [...[0, 1, 2].map((k) => ({ key: `L${k + 1}`, label: `Level ${k + 1}`, pads: upTo(16).map((i) => 16 * k + i), setup: (pad) => pad })),
  ...['A', 'B', 'C'].map((t, k) => ({ key: `L4${t}`, label: `Level 4 ${t}`, title: `The pads of level 4 play three sounds at once: this is sound ${t}`, pads: upTo(16).map((i) => 48 + i), setup: (pad) => M.setupsOf(pad)[k] }))];
const SHORT = Object.fromEntries(FIELDS.map((f) => [f[0], f[7]]));
Object.assign(SHORT, { fixed: 'Fixed', volume: 'Volume', response: 'Resp.' });
const kitTable = {
  label: 'Pads', keepOrder: true,
  maps: (d) => {
    const notes = S.padNotes(d);
    return LEVELS.map((l) => ({ key: l.key, label: l.label, title: l.title, kit: { label: '', notes: l.pads.map((pad) => ({ note: notes[pad], label: M.setupName(l.setup(pad)), title: `Sample ${P.sampleText(d[M.NOTES + M.SETUP * l.setup(pad) + 1])}` })) } }));
  },
  columns: [...ORDERED.map((f) => ({ key: f[0], label: SHORT[f[0]], help: `${f[1]}: ${f[6]}` })), { key: 'note', label: 'MIDI note', help: 'VOICE 22. The note this pad sends and answers to' }],
  param: (key, col, note) => {
    const l = LEVELS.find((x) => x.key === key), pad = kitTable.notes?.indexOf(note) ?? -1;
    if (!l || !l.pads.includes(pad)) return null;
    return padParams.get(col === 'note' ? `note${pad}` : `s${l.setup(pad)}.${col}`) ?? null;
  },
  channel: (_k, g) => S.channelOf(stateOf(g)),
  playTitle: `Play a pad on the ${NAME} when its name is clicked, with the pads stored in it (needs RX NOTES on)`,
};
const maps0 = kitTable.maps;
kitTable.maps = (d) => { kitTable.notes = S.padNotes(d); return maps0(d); }; // param() gets no data: the table drawn last
const padsTitle = (d) => `Samples ${upTo(8).map((n) => d[M.NOTES + M.SETUP * n + 1]).map((v) => (v === M.NO_SAMPLE ? 'OFF' : v + 1)).join(' ')} ...`;
async function putPads(api) {
  const st = await needCopy(api);
  const r = await api.form('Put into the memory', [{ key: 'to', label: 'As', type: 'select', value: '0', options: [{ value: '0', label: setName(0) }, ...(st.copy.aux ? [{ value: '1', label: setName(1) }] : [])] }], 'Put');
  if (!r) return;
  const n = Number(r.to), d = padBytes(api.data);
  S.keepPads(st, n, d);
  api.g.setObjectData('pads', padsObject(d, n));
  redraw(api.g);
  api.toast(`${setName(n)} changed here. Send changes writes them.`, 'info', 4000);
}

// ------------------------------------------------------------------ Head Library
const FAMILY = 'cheetah-md16';
const semis = (t) => 12 * Math.log2(Math.max(1, t) / 64); // 64 as recorded, 127 an octave up, 32 one down
const field = (key) => FIELDS.find((f) => f[0] === key);
function padsToCommon(d) {
  const get = (n, key) => P.read(d, field(key), M.NOTES + M.SETUP * n);
  return {
    model: COMMON_MODEL, kind: 'rhythm', name: padsTitle(d),
    notes: upTo(M.SETUPS).filter((n) => get(n, 'sample') !== M.NO_SAMPLE).map((n) => {
      const pan = get(n, 'pan'), t = semis(get(n, 'tuning')), sample = get(n, 'sample');
      return { note: d[n < 48 ? n : 48 + Math.floor((n - 48) / 3)], label: M.setupName(n), name: P.SAMPLE_NAMES[sample] ?? `MD16 sample ${sample + 1}`, level: get(n, 'fixed') ? (get(n, 'volume') + 1) / 32 : 1, pan: pan ? clamp((pan - 8) / 7, -1, 1) : 0, coarse: Math.round(t), fine: Math.round((t - Math.round(t)) * 100) };
    }),
    extra: { family: FAMILY, model: FAMILY, pads: toBase64(padBytes(d)), match: hashBytes(padBytes(d)) },
  };
}
const KNOWN = [[0, 0, /kick|bass ?drum|\bbd\b/i, [35, 36]], [1, 26, /side|rim|stick/i, [37]]];
function padsFromCommon(c, base) {
  const r = emptyReport(), n = base?.length === OBJ ? base[M.PADS] : NONE;
  if (c?.extra?.family === FAMILY && c.extra.pads) { r.mapped.push('all pads'); return { data: padsObject(fromBase64(c.extra.pads), n), report: r }; }
  const d = padsObject(base?.length === OBJ ? base : S.initPads(), n), notes = (c?.notes ?? []).filter((x) => typeof x?.note === 'number');
  let used = 0;
  for (const [pad, sample, re, gm] of KNOWN) {
    const x = notes.find((y) => re.test(`${y.name ?? ''} ${y.label ?? ''}`)) ?? notes.find((y) => gm.includes(y.note));
    if (!x) continue;
    const at = M.NOTES + M.SETUP * pad, put = (key, v) => { const s = d.slice(at, at + M.SETUP); d.set(P.write(s, field(key), v), at); };
    put('sample', sample);
    if (typeof x.pan === 'number') put('pan', clamp(Math.round(8 + x.pan * 7), 1, 15));
    put('tuning', clamp(Math.round(64 * 2 ** (((x.coarse || 0) + (x.fine || 0) / 100) / 12)), 1, 127));
    if (typeof x.level === 'number') { put('fixed', 1); put('volume', clamp(Math.round(x.level * 32) - 1, 0, 31)); }
    used++;
  }
  if (used) r.approximated.push(`${used === 2 ? 'bass drum and side stick' : 'one drum'}: the nearest sample, with its volume, pan and tuning`);
  if (notes.length > used) r.dropped.push(`${notes.length - used} more sounds: the names of the ${NAME}'s samples are not known, so choose them by ear`);
  return { data: d, report: tidy(r) };
}
const counts = (m) => ({ patterns: m.patterns.filter(Boolean).length, songs: m.songs.filter(Boolean).length });
const memoryTitle = (d) => { const c = counts(M.parseMemory(d)); return `${c.patterns} pattern${c.patterns === 1 ? '' : 's'}, ${c.songs} song${c.songs === 1 ? '' : 's'}`; };
const memToCommon = (d) => ({ model: COMMON_MODEL, kind: 'sequence', name: memoryTitle(d), extra: { family: `${FAMILY}-memory`, model: FAMILY, memory: toBase64(d), match: hashBytes(d) } });
function memFromCommon(c, base) {
  const r = emptyReport();
  if (c?.extra?.family === `${FAMILY}-memory` && c.extra.memory) { r.mapped.push('the whole memory'); return { data: fromBase64(c.extra.memory), report: r }; }
  r.dropped.push('patterns and songs of another model (they do not translate)');
  return { data: Uint8Array.from(base?.length ? base : M.buildMemory(S.emptyMemory())), report: r };
}

// ------------------------------------------------------------------ demo mode: a unit that stores what arrives, as its OS does
function simulate() {
  const demo = S.emptyMemory(), pads = demo.pads;
  const beat = (name, beats, list) => { const sounds = [], hits = []; for (const [pad, vol, ...ticks] of list) { const n = sounds.push(M.soundOf(pads, pad)) - 1; ticks.forEach((tick) => hits.push({ tick, sound: n, value: vol })); } return M.encodePattern({ steps: [0x88, 0x88, 0x88, 0x88], flags: 0x13, mix: 255, name, length: beats * M.TICKS, hits, sounds }); };
  const eighths = upTo(16).map((i) => i * 48);
  demo.patterns[0] = beat('BASIC', 8, [[0, 28, 0, 192, 240, 384, 576], [1, 26, 96, 288, 480, 672], [4, 16, ...eighths]]);
  demo.patterns[1] = beat('BUSY', 8, [[0, 30, 0, 144, 192, 384, 528, 576], [1, 28, 96, 288, 480, 672, 744], [4, 14, ...eighths], [5, 20, 360, 744]]);
  demo.patterns[2] = beat('FILL', 4, [[8, 28, 0, 24, 48, 72], [9, 28, 96, 120, 144, 168], [10, 30, 192, 216, 240, 264], [0, 31, 0, 96, 192, 288], [12, 31, 288]]);
  demo.songs[0] = M.encodeSong({ name: 'DEMO', steps: [{ pattern: 0, repeats: 3 }, { pattern: 2, repeats: 1 }, { pattern: 1, repeats: 4 }], tempo: 116, changes: [{ tempo: 124, at: 112, rate: 0 }] });
  S.putSetting(demo.head, 'chain0', 0);
  const st = { memory: M.buildMemory(demo), errors: 0, playing: false };
  return {
    state: st,
    panel: () => [M.memoryMessage(st.memory)],
    handle(b) {
      if (b[0] === 0xfa || b[0] === 0xfb) { st.playing = true; return []; }
      if (b[0] === 0xfc) { st.playing = false; return []; }
      if (b[0] === 0xf0 && b[1] === 0x7e) return []; // it knows no identity request
      if (!M.isOwn(b)) return null;
      const n = Math.max(0, (b.length - 4) >> 1), whole = M.memoryOf(b);
      st.playing = false;
      st.memory.set(whole.slice(0, Math.max(0, Math.min(M.SIZE, n - 1))));
      if (n > M.SIZE && !M.isMemory(b)) st.errors++;
      return [];
    },
  };
}

// ------------------------------------------------------------------ monitor text, library
function describe(raw) {
  if (!M.isOwn(raw)) return null;
  if (raw.length === M.LENGTH) { if (!M.isMemory(raw)) return `${NAME} memory (damaged)`; try { return `${NAME} memory: ${memoryTitle(M.memoryOf(raw))}`; } catch { return `${NAME} memory (damaged)`; } }
  if (raw.length === M.STOP.length) return `${NAME}: stop, ready for its memory`;
  const n = (raw.length - 4) / 2 - 1;
  return n === M.HEAD ? `${NAME} settings` : n === M.HEAD + M.PADS ? `${NAME} settings and pads` : `${NAME} memory (cut short)`;
}
function libraryItems(msgs) {
  return msgs.flatMap((raw, i) => {
    let m = null, data = null;
    if (M.isMemory(raw)) { data = M.memoryOf(raw); try { m = M.parseMemory(data); } catch { /* listed as it is */ } }
    if (!m) return M.isOwn(raw) ? [{ key: `x${i}`, label: describe(raw), name: '', object: null, msgs: [raw] }] : [];
    const sets = [[0, m.pads], [1, m.aux]].filter(([, d]) => d);
    return [{ key: `m${i}`, label: 'Whole memory', name: memoryTitle(data), object: 'memory', data, msgs: [raw] },
      ...sets.map(([n, d]) => ({ key: `m${i}p${n}`, label: setName(n), name: padsTitle(d), object: 'pads', data: padsObject(d), msgs: [raw] }))];
  });
}
/** Asked before a file goes out as it is. */
const sendQuestion = (msgs) => (msgs.some(M.isMemory) ? { title: 'Replace everything', text: `This replaces all patterns, songs, pads and settings on the ${NAME}. ${LEAVE}`, ok: 'Replace everything' } : null);

// ------------------------------------------------------------------ the groove pages
let shown = null; // slotLabel gets no api: the state of the page opened last (one device is open at a time)
const openState = (api) => (shown = stateOf(api.g));
const kits = (kit, api) => ({ key: String(kit), label: 'Pads', note: '#: the sample\'s number. After the 64 pads: sounds of this pattern that no pad has now.', map: S.rowsOf(kit, S.padsAt(stateOf(api?.g ?? {})) ?? S.initPads()).map((r) => ({ ...r, label: padLabel(r.pad, '', r.sound).label })) });
async function prepare(api) {
  const st = await needCopy(api), head = S.headOf(st, dataOf(api.g, 'setup'));
  if (!S.setting(head, 'rxNotes')) throw new Error(`The ${NAME} plays no incoming notes: set RX NOTES to ON (MIDI 6, or the Setup page here).`);
  if (S.setting(head, 'rxSamples')) throw new Error(`Incoming notes play samples by number now: set RX SAMPLE No. to OFF (MIDI 10, or the Setup page here).`);
  st.previewing = true;
  return true;
}
const MAX_BEATS = Math.floor(M.MAX_LENGTH / M.TICKS);
const LENGTHS = [...upTo(64).map((i) => i + 1), ...upTo(MAX_BEATS).map((i) => i + 1).filter((n) => n > 64 && n % 4 === 0)].map((n) => [n * M.TICKS, `${n} beat${n > 1 ? 's' : ''}`]);
const lengths = (p) => (LENGTHS.some(([v]) => v === p.length) ? LENGTHS : [...LENGTHS, [p.length, S.beatsText(p.length)]].sort((a, b) => a[0] - b[0]));
const groove = {
  pages: ['pattern', 'song'], ppq: M.TICKS,
  parts: [{ key: 'M', label: 'Pads', kind: 'drum' }],
  kits, kitsLocal: true,
  patterns: {
    label: 'Pattern', banks: [['U', 'Patterns']], count: M.PLACES,
    slotLabel: (_b, i) => `${i + 1} ${shown ? S.patternName(S.patternAt(shown, i)) : ''}`.trim(),
    empty: (_b, i) => S.patternModel(null, shown ?? stateOf({}), i),
    open: (api, _b, i) => { const st = openState(api); return S.patternModel(S.patternAt(st, i), st, i); },
    read: async (api, _b, i) => { const st = await readMemory(api); st.patterns.delete(i); return S.patternModel(S.patternAt(st, i), st, i); }, // Get: as the unit has it
    writable: () => true,
    keep: (api, _b, i, p) => { const st = stateOf(api.g); if (p.tempo) st.tempo = p.tempo; S.keep(st, 'patterns', i, S.patternBytes(p, st, S.patternAt(st, i))); },
    itemKey: (_b, i) => `pat:${i}`,
    write: async (api, _b, i, p) => { const st = stateOf(api.g); S.keep(st, 'patterns', i, S.patternBytes(p, st, S.patternAt(st, i))); return (await sendChanges(api)) ?? []; },
    grids: P.QUANTISE.slice(1).map((t) => [4 * M.TICKS / Number(t.slice(2)), t]).filter(([n]) => n >= 3).reverse(),
    lengthTicks: true, lengths, window: { bars: 4 },
    limits: { grid: 1, length: M.MAX_LENGTH, velocity: [1, 127] },
    noteFields: [
      { key: 'opp', label: 'Opp. pan', options: [[0, 'OFF'], [1, 'ON']], default: 0, help: 'OPPOSITE PAN: the other side' },
      { key: 'postQ', label: 'Post-quant.', options: [[0, 'OFF'], [1, 'ON']], default: 0, help: 'Plays on the quantise grid, whatever its time is' },
      { key: 'rand', label: 'Timing rand.', options: [[0, 'OFF'], [1, 'ON']], default: 0, help: 'TIMING RAND.: moves a little each time (Randomise on the Setup page says how far)' },
    ],
    getTitle: () => `Read the memory of the ${NAME} again; this pattern as it is there`,
    note: () => 'A hit takes the sound its pad has now and keeps it. 32 volumes. Its length does nothing. Name, sounds and pans of a pattern: Pattern details.',
  },
  songs: {
    label: 'Song', count: M.PLACES, slotLabel: (i) => `${i + 1} ${shown ? S.songName(S.songAt(shown, i)) : ''}`.trim(),
    read: async (api, i) => { const st = await readMemory(api); st.songs.delete(i); return S.songModel(S.songAt(st, i)); },
    open: (api, i) => S.songModel(S.songAt(openState(api), i)),
    keep: (api, i, s) => { const st = stateOf(api.g); S.keep(st, 'songs', i, S.songBytes(s, S.songAt(st, i))); },
    itemKey: (i) => `song:${i}`,
    write: async (api, i, s) => { const st = stateOf(api.g); S.keep(st, 'songs', i, S.songBytes(s, S.songAt(st, i))); if (!(await sendChanges(api))) throw new Error('Not sent.'); },
    patternChoices: (ctx) => S.patternChoices(stateOf(ctx)),
    pattern: (api, v) => { const st = stateOf(api.g), b = S.patternAt(st, v); return b ? S.patternModel(b, st, v) : null; },
    repeats: [1, 255], maxSteps: M.MAX_STEPS,
    tempo: (api, _i, s) => s.tempo || S.tempoOf(stateOf(api.g)),
    slotNote: (_api, _i, s) => (s.changes?.length ? { text: `${s.changes.length} tempo change${s.changes.length > 1 ? 's' : ''}`, title: 'On the Pattern details page, Songs. The editor plays the whole song at its first tempo.' } : null),
    note: 'Patterns in order, each up to 255 times. Name and tempo changes: Pattern details, Songs.',
  },
  transport: {
    tempo: { min: P.TEMPO[0], max: P.TEMPO[1], step: 1 },
    ready: (api) => { const st = stateOf(api.g); if (st.previewing) return false; st.playing = true; return true; },
    start: () => [0xfa], cont: () => [0xfb],
    stop: (ctx) => { stateOf(ctx).playing = false; return [0xfc]; },
    clock: 'always',
    unitNote: `The ${NAME} plays the pattern or song chosen on it, as stored in it. It follows the tempo here with SYNC CLOCK on MIDI (MIDI 1).`,
  },
  preview: {
    label: 'Editor plays', unitLabel: `${NAME} plays`,
    note: `Editor plays: the pattern or song as it is here, as notes to the pads stored in the ${NAME}. Hits with a sound no pad has are silent, and changed sounds of a pattern are heard only when it plays by itself.`,
    prepare, preparing: `Getting the ${NAME} ready`,
    finish: async (api) => { stateOf(api.g).previewing = false; },
    channel: (part) => part.channel ?? 0,
  },
  batch: {
    pending, send: sendChanges, refresh: readMemory,
    age: (api) => { const st = stateOf(api.g); return st.copy ? { text: `Read at ${new Date(st.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`, title: `The ${NAME} says nothing when its memory changes. Send reads it again first and keeps what changed there.` } : null; },
    empty: (api) => (stateOf(api.g).copy ? null : `Not read yet: press Get all, then on the ${NAME} ${SEND_STEPS}.`),
    note: `Reads the ${NAME}, puts your changes in and sends its whole memory back.`,
  },
};

// ------------------------------------------------------------------ the setup page
const numbered = (n, first) => [...(first ? [[255, first]] : []), ...upTo(M.PLACES).map((v) => [v, String(v + 1)])].slice(0, n);
const listed = { pattern: [S.patternChoices, 'OFF'], patternAt: [S.patternChoices, null], song: [S.songChoices, 'END'], songAt: [S.songChoices, null] };
const SETUP_PARAMS = [
  ...P.SETTINGS.map(([a, shift, bits, key, label, group, c, help]) => {
    const p = { key, sendKey: 'live', label, group, help, offset: M.at(a), shift, bits, ...(['rxStart', 'rxPatt'].includes(key) ? { relayout: true } : {}) };
    if (typeof c === 'string') {
      const [choices, first] = listed[c], options = numbered(300, first);
      return { ...p, options, control: 'list', dynamic: (d, ctx) => { const st = ctx ? stateOf(ctx) : null, o = st?.copy ? [...(first ? [[255, first]] : []), ...choices(st)] : options; return { options: o }; } };
    }
    return { ...p, ...(Array.isArray(c[0]) ? { options: c, control: c === P.OFF_ON ? 'switch' : 'list' } : { min: c[0], max: c[1], control: 'number' }) };
  }),
  { key: 'newLength', sendKey: 'live', label: 'Set length', group: P.GROUPS.rec, help: 'PATT 3. How long a new pattern is, in 96ths of a beat (384 is four beats)', offset: P.NEW_LENGTH, size: 2, min: M.MIN_LENGTH, max: M.MAX_LENGTH, control: 'number', get: (d) => S.wordAt(d, P.NEW_LENGTH), set: (d, v) => S.putWord(d, P.NEW_LENGTH, v), format: (v) => S.beatsText(v) },
  { key: 'cue', sendKey: 'live', label: 'Cue point', group: P.GROUPS.play, help: 'SHIFT PATT 3. Where in the song it starts, in quarters of a beat from the start', format: (v) => `beat ${v / 4}`, offset: P.CUE, size: 2, min: 0, max: 0xffff, control: 'number', get: (d) => S.wordAt(d, P.CUE), set: (d, v) => S.putWord(d, P.CUE, v) },
];
const G = P.GROUPS;

// ------------------------------------------------------------------ the memory page
const fact = (key, label, get, help) => ({ key, label, help, group: 'Memory', readOnly: true, offset: 0, size: 1, get: () => 0, set: () => {}, options: [[0, '']], dynamic: (d) => { let t = '?'; try { t = get(M.parseMemory(d)); } catch { /* shown as ? */ } return { options: [[0, String(t)]] }; } });
const FACTS = [
  fact('patterns', 'Patterns', (m) => `${counts(m).patterns} of ${M.PLACES}`, 'Patterns in use'),
  fact('songs', 'Songs', (m) => `${counts(m).songs} of ${M.PLACES}`, 'Songs in use'),
  fact('aux', 'Auxiliary pads', (m) => (m.aux ? 'in use (640 bytes)' : 'none'), 'A second set of all pads (SHIFT FUNC, SWAP ALL PADS). Clear them with CLR AUX PADS'),
  fact('free', 'Free', (m) => `${M.freeBytes(m)} bytes`, 'Room for patterns and songs. A hit takes 2 to 5 bytes'),
];
async function replaceAll(api) {
  const m = M.parseMemory(api.data), c = counts(m);
  const r = await rewrite(api, { title: 'Replace everything', text: `Replaces all patterns, songs, pads and settings on the ${NAME} with this memory (${c.patterns} patterns, ${c.songs} songs).`, button: 'Replace everything', change: () => m });
  if (r) api.toast(said(r), r.diff.length ? 'warn' : 'good', 6000);
}
async function putBack(api) {
  const m = stateOf(api.g).before;
  if (!m) { api.toast(`Nothing was sent to the ${NAME} since it was connected.`, 'info', 4000); return; }
  const r = await rewrite(api, { title: 'Put back', text: `Replaces everything on the ${NAME} with the memory it had before the last send.`, button: 'Put back', change: () => m });
  if (r) api.toast(said(r), r.diff.length ? 'warn' : 'good', 6000);
}

const def = {
  simulate,
  coverage: `Edits everything in the ${NAME}'s memory: patterns, songs with tempo changes, the 64 pads and all settings. The ${NAME} sends its memory only from its panel: the editor says what to press. From its OS 2.06; checked against that OS running in an emulator, not on a real ${NAME}.`,
  sysex: { manufacturer: [0x36] },
  deviceId: false, identity: false, // its messages carry no number, and it answers nothing
  /** After what goes before its memory it needs a moment; a part of the memory takes its time on the wire. */
  gapAfter: (bytes) => (bytes[0] === 0xfc || (bytes[0] & 0xf0) === 0xc0 ? STOP_MS : M.isOwn(bytes) ? wireMs(bytes.length) + (bytes.length === M.STOP.length ? STOP_MS : 50) : 0),
  unitSetup: [
    { name: 'SYS EX DUMP', value: 'when the editor asks', where: 'SHIFT FUNC until it shows, then START/STOP', required: true, need: 'reading the memory, and before every Send.', more: 'It takes 40 seconds and shows OK. Nothing on MIDI can ask for it.' },
    { name: 'SET LOAD TYPE', value: '1', where: 'SHIFT FUNC until it shows', required: true, need: 'storing anything.', more: '1 is what it starts with. 2 and 3 only compare what arrives.' },
    { name: 'RX PATT/SONG and RX STRT/STOP', value: 'ON', required: true, where: 'MIDI until each shows (7 and 8)', need: 'storing without errors, Start and Stop.', more: 'The editor stops it and ends its sounds first: while it plays or sounds, bytes of its memory can get lost.' },
    { name: 'RX NOTES', value: 'ON', where: 'MIDI until it shows (or the Setup page here)', need: 'playing pads and patterns from the editor.' },
    { name: 'SYNC CLOCK', value: 'MIDI', where: 'MIDI until it shows (or the Setup page here)', need: 'the tempo of the editor when the unit plays.' },
  ],
  recognise: (raw) => M.isMemory(raw),
  isOwn: M.isOwn, isRequest: () => false,
  panelDump: { text: SEND_STEPS, quiet: 3000, expect: 1 },
  describe, libraryItems, sendQuestion,
  groove,
  pages: [{
    key: 'md16-details', label: 'Pattern details', icon: '☰',
    view: (root, g) => {
      let v = null, gone = false;
      import('./cheetah-md16-lists.js').then((m) => { if (!gone) v = m.listsPage(root, g, def); }).catch((err) => g.error?.(err, 'Pattern details'));
      return { destroy: () => { gone = true; v?.destroy?.(); } };
    },
  }],
  objects: [
    {
      key: 'pads', page: 'Pads', icon: '▦', label: 'Pads', size: OBJ, autoLoad: false, fetchOnOpen: false, notLive: true, init: () => padsObject(S.initPads()),
      params: PAD_PARAMS, kit: kitTable, sendParam: sendPads,
      name: (d) => `${d[M.PADS] < 2 ? `${setName(d[M.PADS])}: ` : ''}${padsTitle(d)}`, category: () => 'none', patchKinds: ['rhythm'],
      toCommon: padsToCommon, fromCommon: padsFromCommon,
      note: (ctx) => { const st = stateOf(ctx); return st.live ? 'Live edits are on: each change of a main pad is stored at once. Change nothing on the unit itself meanwhile.' : 'Changes wait here until Send changes. Patterns keep the sounds they were recorded with: Pattern details changes those.'; },
      fetch: async (api) => { const n = shownSet(api.g), st = await readMemory(api), k = n === 1 && S.padsAt(st, 1) ? 1 : 0; return padsObject(S.padsAt(st, k), k); },
      actions: [...COMMON_ACTIONS, { label: 'Put into the memory', title: `Use these pads (from the library) as the ${NAME}'s own`, needs: 'reply', run: putPads },
        { label: 'Show the auxiliary pads', title: 'The second set, which SWAP ALL PADS (SHIFT FUNC) exchanges with the main one', available: (g) => shownSet(g) !== 1 && !!S.padsAt(stateOf(g), 1), run: async (api) => { showPads(api.g, 1); api.refresh?.(); } },
        { label: 'Show the main pads', title: 'The pads that play now', available: (g) => shownSet(g) === 1, run: async (api) => { showPads(api.g, 0); api.refresh?.(); } }],
      fromSyx: (msgs) => { const m = msgs.find(M.isMemory); return m ? padsObject(M.parseMemory(M.memoryOf(m)).pads) : null; },
    },
    {
      key: 'setup', page: 'Setup', icon: '⚙', label: 'Setup', size: M.HEAD, autoLoad: false, fetchOnOpen: false, notLive: true, init: S.initHead, sendParam: sendSetting,
      fetch: async (api) => { api.g.loadedKeys?.delete?.('setup'); const st = await readMemory(api); return Uint8Array.from(st.copy.head); },
      params: SETUP_PARAMS, cols: 3, name: () => '',
      layout: [G.play, G.tempo, G.rec, G.click, G.mix, G.midi, G.a, G.b, G.echo, G.trig, G.foot, G.chain].map((group) => ({ group })),
      groupInfo: { [G.trig]: { steps: false, note: 'With a pattern set, the pad starts it and does not sound.' }, [G.chain]: { steps: false, note: 'Songs played one after the other.' }, [G.mix]: { steps: false }, [G.a]: { note: 'For pads with Use setups on A.' }, [G.b]: { note: 'For pads with Use setups on B.' } },
      note: (ctx) => (stateOf(ctx).live ? 'Live edits are on: each change is stored at once, and the unit stops playing.' : 'Named as on the display; the tooltip gives the key and number. Changes wait here until Send changes.'),
      actions: COMMON_ACTIONS,
    },
    {
      key: 'memory', page: 'Memory', icon: '▤', label: 'Whole memory', autoLoad: false, fetchOnOpen: false, init: () => M.buildMemory(S.emptyMemory()), params: FACTS, cols: 3, notLive: true, name: () => '',
      fetch: async (api) => { await readMemory(api); return api.g.objectData.memory; },
      note: 'All patterns, songs, pads and settings, as read. Save it in the Branch Library before big changes.',
      actions: [
        { label: `Replace everything on the ${NAME}`, title: 'Send this whole memory: it replaces all patterns, songs, pads and settings', needs: 'reply', run: replaceAll },
        { label: 'Put back', title: `Send the memory the ${NAME} had before the last send from here`, needs: 'reply', run: putBack },
      ],
      toSyx: (d) => M.memoryMessage(d),
      fromSyx: (msgs) => { const m = msgs.find(M.isMemory); return m ? M.memoryOf(m) : null; },
      toCommon: memToCommon, fromCommon: memFromCommon,
    },
  ],
  midiNotes: [
    'Notes play the 64 pads by their MIDI notes (Pads page), or samples by number with RX SAMPLE No. on. Velocity gives 32 volumes.',
    'Program change 1-127 and song select choose the pattern (or song) of that number; 0 does nothing.',
    'Controller 7 sets Master vol. in four steps. Controller 70, value 0-64: swap all pads. Controller 71, value 0-64: rotate the pads. 124 and 125: omni off and on.',
    'Start, Stop, Continue, song position and MIDI clock (SYNC CLOCK on MIDI).',
  ],
};
def._test = { stateOf, readMemory, rewrite, sendChanges, pending, liveOn, liveOff, padsObject, PAD_PARAMS, SETUP_PARAMS, kitTable, LEVELS, padsToCommon, padsFromCommon, memToCommon, memFromCommon, prepare };
export default def;
