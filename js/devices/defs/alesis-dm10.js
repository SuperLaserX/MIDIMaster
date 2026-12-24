// Alesis DM10 drum module (2010): 1080 instruments, 200 kits of 57 pads with two layers, 100 sequences with an accompaniment
// track, 22 trigger inputs. Everything here is from its own OS (1.00, sound ROM V1.03; Blackfin), run in an emulator
// (tools/alesis/emu/dm10_unit.mjs, check_dm10.mjs); docs/devices/alesis-dm10.md.
//
// Over MIDI the unit
//   takes single edits as NRPNs on any channel, for the kit it plays (alesis-dm10-params.js), and its trigger settings (SysEx 08);
//   sends its memory (what was stored on it, not the factory content) from Utility > SYS > SYSX. No SysEx asks for it, but
//   NRPN 126 presses the panel's buttons: UTILITY, F4, F4 start it from any page;
//   takes such a memory back only when it was switched on with STORE held (MIDI RESTORE), and then replaces everything.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { pickFiles } from '../../core/ui/dom.js';
import { hashBytes } from './translate-helpers.js';
import * as D from './alesis-dm10-data.js';
import * as M from './alesis-dm10-memory.js';
import * as P from './alesis-dm10-params.js';
import * as S from './alesis-dm10-model.js';
import * as T from './alesis-dm10-translate.js';
import { openSoundRom, FILE_BYTES } from './alesis-dm10-rom.js';

const { stateOf } = S, { pp2, pp3 } = P;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SEND_STEPS = 'press UTILITY, then SYS (F4), SYSX (F4), choose All Memory and press SEND (F4)';
const RESTORE_STEPS = 'Switch the DM10 off. Hold STORE while you switch it on, until the display shows MIDI RESTORE, Waiting...';
const press = (n) => P.nrpn(P.BUTTON, n);
/** The panel's way to the memory dump. None of the three can confirm anything that erases. */
const ASK = [9, 4, 4];
const askMessages = () => ASK.flatMap(press);
const wireMs = (n) => n * 0.32;
const flat = (list) => { const o = new Uint8Array(list.reduce((a, m) => a + m.length, 0)); let i = 0; for (const m of list) { o.set(m, i); i += m.length; } return o; };
const isMine = (r) => M.isUnit(r) && r[4] === 0x2f;

// ---------------------------------------------------------------- the whole memory: read, change, send
const parsed = new WeakMap();
const memoryOf = (bytes) => { if (!parsed.has(bytes)) parsed.set(bytes, M.parseBackup(M.split(bytes))); return parsed.get(bytes); };
const redraw = (g) => g.emit?.('groove-batch', { reload: true });
const setupData = (g) => (g.loadedKeys?.has('setup') ? g.objectData?.setup : null) ?? null;

/** Collect a memory dump: start() begins it (or tells the user how). first: ms for its first message. */
function hear(api, start, first) {
  const tr = api.g.transport;
  if (!tr?.on) return Promise.reject(new Error('No MIDI input is open.'));
  return new Promise((resolve, reject) => {
    const got = []; let timer = null, off = null;
    const end = (f, v) => { clearTimeout(timer); off?.(); f(v); };
    const wait = (ms, text) => { clearTimeout(timer); timer = setTimeout(() => end(reject, Object.assign(new Error(text), { silent: !got.length })), ms); };
    off = tr.on('sysex', (raw) => {
      if (M.isTriggers(raw) && !got.length) { end(reject, new Error('The DM10 sent only its trigger settings: choose All Memory on that page (Utility > SYS > SYSX), then try again.')); return; }
      if (!M.isBackup(raw)) return;
      if (M.isStart(raw)) got.length = 0; else if (!got.length) return;
      got.push(Uint8Array.from(raw));
      if (got.length % 50 === 0) api.g.setBusy?.(1, `Reading the DM10: ${got.length} parts`);
      if (M.isEnd(raw)) end(resolve, got); else wait(5000, 'The DM10 stopped sending in the middle. Try again.');
    });
    wait(first, `Nothing arrived. On the DM10: ${SEND_STEPS}.`);
    Promise.resolve().then(start).catch((err) => end(reject, err));
  });
}
async function readMessages(api) {
  const st = stateOf(api.g);
  return (st.reading ??= (async () => {
    try { return await hear(api, () => api.send(askMessages()), 4000); } catch (err) { if (!err?.silent) throw err; }
    api.toast(`The DM10 did not start by itself. Now ${SEND_STEPS}.`, 'info', 15000);
    return hear(api, () => {}, 120000);
  })().finally(() => { st.reading = null; }));
}
function take(g, copy, bytes) {
  const st = stateOf(g), was = setupData(g);
  const setup = copy.setup && st.copy && was ? S.merged(st, was, copy).setup : copy.setup;
  st.copy = copy; st.at = Date.now();
  for (const what of ['kits', 'sequences']) for (const [i, b] of [...st[what]]) S.keep(st, what, i, b);
  if (setup) g.setObjectData?.('setup', Uint8Array.from(setup));
  g.setObjectData?.('memory', bytes);
}
/** Read the memory; changes not sent stay on top. */
async function readMemory(api) {
  const g = api.g;
  keepName(g);
  g.setBusy?.(1, 'Reading the DM10');
  try { const bytes = flat(await readMessages(api)); take(g, memoryOf(bytes), bytes); } finally { g.setBusy?.(0); }
  redraw(g);
  return stateOf(g);
}
const needCopy = async (api) => { const st = stateOf(api.g); return st.copy ? st : readMemory(api); };

/** The only way kits, sequences and settings are stored from here. change(memory read) -> memory. */
async function rewrite(api, { title, text, button, change }) {
  const g = api.g, st = stateOf(g);
  if (!(await api.confirm(title, `${text} The DM10 is read first. You then switch it off and on twice: its memory can only be written in MIDI RESTORE mode, all at once.`, button))) return null;
  const now = memoryOf(flat(await readMessages(api))); // nothing is written when this fails
  const next = change(now), messages = M.buildBackup(next), minutes = Math.max(1, Math.round(wireMs(messages.length * 95) / 60000));
  if (!(await api.confirm('Ready to write', `${RESTORE_STEPS}. Then choose Write: everything stored on it is replaced (${S.memoryWord(next)}), about ${minutes} minute${minutes === 1 ? '' : 's'} on MIDI cables.`, 'Write'))) return null;
  st.before = now;
  try {
    for (const [i, m] of messages.entries()) {
      if (i % 25 === 0) g.setBusy?.(1, `Writing the DM10: ${i} of ${messages.length} parts`);
      await g.client.send(m, { gapAfter: wireMs(m.length) });
    }
  } finally { g.setBusy?.(0); }
  st.live = null;
  let diff = [], checked = false;
  if (await api.confirm('Switch it off and on', 'The display must show OK now (BAD DATA: use Put back on the Memory page). Switch the DM10 off and on again. When it plays again, choose Check to read it back.', 'Check')) {
    const back = flat(await readMessages(api));
    diff = S.differences(next, memoryOf(back)); checked = true;
    if (!diff.length) { S.clearEdits(st); st.copy = null; } // the setup page shows what is there now
    take(g, memoryOf(back), back);
  } else { S.clearEdits(st); st.copy = null; take(g, next, flat(messages)); }
  redraw(g);
  return { diff, checked };
}
const outcome = (r) => (r.diff.length ? [`Read back different: ${r.diff.slice(0, 8).join(', ')}${r.diff.length > 8 ? ` and ${r.diff.length - 8} more` : ''}. The changes are kept here.`] : []);
const said = (r, good) => (r.diff.length ? outcome(r)[0] : r.checked ? good : 'Written, not read back.');
const pending = (api) => { const st = stateOf(api.g); keepName(api.g); return S.pendingItems(st, setupData(api.g), () => api.g.setObjectData('setup', Uint8Array.from(st.copy.setup))); };
async function sendChanges(api) {
  const list = pending(api), st = stateOf(api.g);
  if (!list.length) { api.toast('No changes to send.', 'info', 2500); return null; }
  const setup = setupData(api.g);
  const r = await rewrite(api, { title: 'Send to the DM10', text: `${list.length} change${list.length === 1 ? '' : 's'}: ${list.slice(0, 6).map((x) => x.label).join(', ')}${list.length > 6 ? '...' : ''}. Everything else stored on it stays.`, button: 'Go on', change: (now) => S.merged(st, setup, now) });
  if (!r) return null;
  if (!r.diff.length) api.toast(said(r, 'Written and read back: the same.'), 'good', 4000);
  return outcome(r);
}
const sendAction = async (api) => { const lines = await sendChanges(api); if (lines?.length) api.toast(lines[0], 'warn', 9000); api.refresh(); };

// ---------------------------------------------------------------- the factory kits and sequences, from the user's own file
const ROM_KIND = 'dm10-sound-rom';
const ROM_NOTE = 'The tables of the DM10\'s sound ROM: the editor opens the factory kits and sequences from them (the unit does not send them). Kept here so the file is opened only once.';
/** The kept entries, the newest first. */
const keptRoms = async (g) => (await g.host.library.list(g.entry.id)).filter((x) => x.kind === ROM_KIND).sort((a, b) => (b.created ?? 0) - (a.created ?? 0));
async function romFromLibrary(g) {
  const lib = g.host?.library;
  if (!lib || !g.entry?.id) return null;
  for (const e of await keptRoms(g)) { try { return openSoundRom(Uint8Array.from(e.bytes)); } catch { /* the next */ } }
  return null;
}
async function keepRom(g, rom) {
  const lib = g.host?.library;
  if (g.demo || !lib || !g.entry?.id) return;
  const before = await keptRoms(g);
  await lib.put({ device: g.entry.id, name: 'DM10 sound ROM tables', bytes: rom.bytes, kind: ROM_KIND, notes: ROM_NOTE });
  for (const e of before) await lib.remove?.(e.id); // the new file replaces it
  g.emit?.('library');
}
const NO_ROM = 'This is a factory one: the DM10 does not send it, only its name is known here. Load it from the firmware, or store it once on the DM10 and read again.';
let ownRom = false; // the user's file is in use: the button says so
export const loadLabel = () => (ownRom ? 'Presets of your firmware in use…' : 'Load from firmware…');
async function soundRom(api, { ask = true, again = false } = {}) {
  const st = stateOf(api.g);
  if (st.rom && !again) { ownRom = true; return st.rom; }
  if (!again) st.rom = await romFromLibrary(api.g).catch(() => null);
  if (again || (!st.rom && ask)) {
    if (!(await api.confirm('Load from firmware', 'The DM10 does not send its factory kits and sequences. Open DM10_sound_rom-V1.03.syx from the update package of Alesis (unzip it first): they are read from it and kept in the Branch Library. Nothing is sent to the DM10.', 'Open the file'))) throw new Error(NO_ROM);
    const [f] = await (api.pickFiles ?? pickFiles)('.syx,.bin', false);
    if (!f) throw new Error(NO_ROM);
    st.rom = openSoundRom(new Uint8Array(await f.slice(0, FILE_BYTES).arrayBuffer()));
    await keepRom(api.g, st.rom).catch((err) => api.g.error?.(err, 'Keeping the sound ROM tables'));
  }
  ownRom = !!st.rom;
  if (st.rom) redraw(api.g);
  return st.rom;
}
const loadFirmware = async (api) => { await soundRom(api, { again: true }); api.toast('The factory kits and sequences are open.', 'good', 3000); api.refresh(); };

// ---------------------------------------------------------------- kits
/** Whether the unit plays the kit d: chosen or sent from here. */
const isLive = (d, x) => { const st = stateOf(x); return !!st.live && (st.live.slot === d[P.SLOT] && d[P.SLOT] < M.KITS ? true : st.live.data === d); };
function kitEdited(d, x) { const st = stateOf(x); if (d[P.SLOT] < M.KITS && st.copy) S.keep(st, 'kits', d[P.SLOT], P.kitFile(d)); }
// the name is no live edit: a kit renamed in the box counts as changed when the changes are looked at or another kit comes
const renamed = new WeakSet();
function keepName(g) { const d = g.objectData?.kit; if (d && renamed.delete(d)) kitEdited(d, g); }
const KIT_PARAMS = P.kitParams({ live: isLive, edited: kitEdited });
const byKey = new Map(KIT_PARAMS.map((p) => [p.key, p]));
const setupOf = (g) => setupData(g) ?? stateOf(g).copy?.setup ?? null;
const padOf = (g) => { const d = g.objectData?.kit; return d?.length === P.KIT_OBJ ? d[P.PAD] : 0; };
async function kitFrom(api, i) {
  keepName(api.g);
  const st = await needCopy(api);
  let f = S.kitAt(st, i);
  if (!f) { await soundRom(api); f = S.kitAt(st, i); }
  if (!f) throw new Error(NO_ROM);
  return P.kitObject(f, i, padOf(api.g));
}
async function fetchKit(api) {
  const had = api.g.loadedKeys?.has('kit') ? api.g.objectData?.kit?.[P.SLOT] : null, st = await readMemory(api);
  const i = had < M.KITS && had !== null && S.kitAt(st, had) ? had : st.copy.kits.findIndex(Boolean);
  if (i < 0 && !st.rom && !(await soundRom(api, { ask: false }))) { api.toast('No kit is stored on the DM10 yet: this is a plain one. The factory kits: Load from firmware.', 'info', 7000); return P.kitObject(newKit()); }
  return kitFrom(api, Math.max(0, i));
}
async function playKit(api, _b, i) {
  const n = 100 * Number(_b) + i, st = stateOf(api.g), setup = setupOf(api.g);
  if (setup && !setup[0x0f]) throw new Error('Set Prog Chng to RECEIVE on the DM10 first (Utility > MIDI > External).');
  const ch = S.drumChannel(setup);
  api.send([[0xb0 | ch, 0, 0], [0xb0 | ch, 32, Math.floor(n / 100)], [0xc0 | ch, n % 100]]);
  st.live = { slot: n, data: null };
  const f = S.kitAt(st, n);
  if (f) api.g?.setObjectData?.('kit', P.kitObject(f, n, padOf(api.g)));
  if (f && st.kits.has(n)) api.toast('Changes made here while another kit played are not on the DM10 yet: Send to the unit sends them.', 'info', 5000);
}
/** The whole kit as live edits: heard at once, stored only by the unit's STORE button or Send changes. */
async function sendKit(api) {
  const d = api.data, list = P.kitMessages(d), g = api.g, st = stateOf(g), STEP = 48; // twelve edits at a time, at the speed of a MIDI cable
  try {
    for (let i = 0; i < list.length; i += STEP) {
      if (i % (STEP * 10) === 0) g.setBusy?.(1, `Sending the kit: ${Math.round((100 * i) / list.length)} %`);
      api.send(list.slice(i, i + STEP));
      if (!g.demo) await sleep(wireMs(3 * STEP) + 5);
    }
    api.send(P.nrpn(P.SELECT_PAD, d[P.PAD]));
  } finally { g.setBusy?.(0); }
  st.live = { slot: d[P.SLOT], data: d };
  api.toast('Sent into the kit the DM10 plays (its name stays). To keep it: STORE on the DM10, or Send changes here.', 'good', 6000);
}
async function putInto(api) {
  const st = await needCopy(api), names = S.kitNames(st);
  const r = await api.form('Put into a kit', [{ key: 'to', label: 'Kit', type: 'select', value: String(api.data[P.SLOT] < M.KITS ? api.data[P.SLOT] : 100), options: names.map((t, i) => ({ value: String(i), label: `${pp3(i)}  ${t}` })) }], 'Put');
  if (!r) return;
  const n = Number(r.to), d = P.kitObject(P.kitFile(api.data), n, api.data[P.PAD]);
  S.keep(st, 'kits', n, P.kitFile(d));
  api.g.setObjectData('kit', d);
  redraw(api.g);
  api.toast(`Kept here as kit ${pp3(n)}. Send changes writes it.`, 'info', 4000);
}
async function factoryKit(api) {
  const n = api.data[P.SLOT], st = await needCopy(api);
  if (n >= M.KITS) { api.toast('This kit has no number on the DM10.', 'info', 3000); return; }
  const f = (await soundRom(api)).kit(n);
  if (st.kits.has(n) && !st.copy.kits[n]) st.kits.delete(n); else S.keep(st, 'kits', n, null);
  api.g.setObjectData('kit', P.kitObject(f, n, api.data[P.PAD]));
  redraw(api.g);
}

const pick = (cat, i) => { const c = String.fromCharCode(65 + D.CATEGORIES.indexOf(cat)); let n = -1; for (let k = 0; k <= i; k++) { const x = D.INSTRUMENT_CATEGORY.indexOf(c, n + 1); if (x < 0) break; n = x; } return n; };
/** A plain kit of the editor's own; k picks other instruments of the same kinds. */
function newKit(name = 'Init kit', k = 0) {
  const at = (cat, i) => pick(cat, i + k);
  return P.makeKit(name, {
    Kick1: [at('KICKS', 0), 90], Kick2: [at('KICKS', 1), 90], SnrHd: [at('SNARES', 0), 88], SnrRim: [at('SNARES', 3), 84],
    Tom1Hd: [at('TOMS', 0), 85, -20, 3], Tom2Hd: [at('TOMS', 1), 85, 0, 0], Tom3Hd: [at('TOMS', 2), 85, 20, -3],
    HiHat: [at('HI-HATS', 0), 78, -15], Crash: [at('CRASH', 0), 80, -25], Ride: [at('RIDE', 0), 76, 25],
    Prc1Hd: [at('LATIN PERC', 0), 75, -30], Prc2Hd: [at('LATIN PERC', 20), 75, 30], Prc3Hd: [at('ETHNIC PERC', 0), 75], Prc4Hd: [at('CRASH', 5), 78, 30], Accomp: [at('BASS', 3), 80],
  });
}
const kitGrid = {
  label: 'Pads', section: 'pads', keepOrder: true, octave: -2,
  maps: () => [{ key: 'pads', label: '56 pads', title: 'Each pad answers to its own fixed note', kit: { label: '', notes: D.PADS.slice(0, P.ACCOMP).map((pad, p) => ({ note: D.PAD_NOTES[p], label: pad, title: p > 20 ? 'Plays by MIDI only' : '' })) } }],
  columns: [
    ['ainst', 'Instrument A', 'The first layer: number and name'], ['alevel', 'Level A', '0 is OFF', true], ['apan', 'Pan A', 'L50 to R50'], ['asemi', 'Semitone A', '-12 to 12'],
    ['binst', 'Instrument B', 'The second layer, played together with the first'], ['blevel', 'Level B', '0 is OFF'], ['rev', 'Reverb', 'Reverb send'], ['fx', 'Effects', 'Effect send'], ['out', 'Output', 'MAIN or AUX'], ['mute', 'MuteGroup', 'Pads of one group cut each other off'],
  ].map(([key, label, help, dims]) => ({ key, label, help, ...(dims ? { dims: true } : {}) })),
  param: (_k, col, note) => byKey.get(`p${D.PAD_NOTES.indexOf(note)}.${col}`) ?? null,
  channel: (_k, g) => S.drumChannel(setupOf(g)),
  playTitle: 'Play a pad on the DM10 when its name is clicked (the kit it plays now)',
  note: 'Everything else of a pad, and the Accomp pad, is on the Pad tab.',
};
const NAME_CHARS = (c) => (c >= 32 && c < 127) || c === 0xf1;
const nameHelp = '12 characters: letters, digits, signs and ñ';

// ---------------------------------------------------------------- Head Library: the whole memory
const memoryTitle = (d) => { try { return S.memoryWord(memoryOf(d)); } catch { return 'damaged'; } };
const memToCommon = (d) => ({ model: COMMON_MODEL, kind: 'sequence', name: `DM10 memory: ${memoryTitle(d)}`, extra: { family: 'alesis-dm10-memory', model: 'alesis-dm10', memory: toBase64(d), match: hashBytes(d) } });
const startSetup = () => fromBase64(D.SETUP_START);
const emptyBackup = () => flat(M.buildBackup({ ...M.emptyMemory(), setup: startSetup() }));
function memFromCommon(c, base) {
  const r = emptyReport();
  if (c?.extra?.family === 'alesis-dm10-memory' && c.extra.memory) { r.mapped.push('the whole memory'); return { data: fromBase64(c.extra.memory), report: r }; }
  r.dropped.push('sequences of another model (they do not translate)');
  return { data: Uint8Array.from(base?.length ? base : emptyBackup()), report: r };
}

// ---------------------------------------------------------------- demo mode: a unit that answers as its OS does
function simulate() {
  const m = M.emptyMemory(); m.setup = startSetup(); m.setup[0x0f] = 1;
  m.kits[0] = newKit('Demo Kit', 0); m.kits[1] = newKit('Demo Kit 2', 9); m.kits[100] = newKit('Demo Kit 3', 20);
  const beat = (name, bars, tempo, hits, bass = []) => M.encodeSequence({ name, beats: 4, unit: 4, bars, loop: 1, tempo,
    drums: Array.from({ length: bars }, (_, b) => hits.flatMap(([note, vel, ...at]) => at.map((x) => ({ tick: Math.round((b * 4 + x) * M.PPQ), note, vel, pedal: 0, gate: 6 })))).flat(),
    accomp: Array.from({ length: bars }, (_, b) => bass.map(([note, x, len]) => ({ tick: Math.round((b * 4 + x) * M.PPQ), note, vel: 96, pedal: 0, gate: len }))).flat() });
  const eighths = [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5];
  m.sequences[75] = beat('Demo beat', 2, 112, [[36, 110, 0, 2, 2.5], [38, 104, 1, 3], [42, 80, ...eighths]], [[36, 0, 80], [36, 2, 40], [43, 3, 80]]);
  m.sequences[76] = beat('Demo toms', 1, 96, [[36, 108, 0, 1, 2, 3], [50, 100, 0, 0.25], [47, 100, 1, 1.25], [41, 104, 2, 2.25], [49, 110, 3]]);
  const st = { memory: m, kit: 0, bank: 0, edits: [], presses: [], cc: {}, restore: null, refused: 0 };
  const dump = () => M.buildBackup(st.memory);
  return {
    state: st, panel: dump,
    handle(b) {
      const s = b[0] & 0xf0, ch = b[0] & 15, setup = st.memory.setup;
      if (s === 0xb0) {
        if (b[1] === 32) st.bank = b[2]; else if (b[1] === 0) st.msb = b[2]; else st.cc[b[1]] = b[2];
        if (b[1] !== 38 || st.cc[99] !== 0) return [];
        const n = st.cc[98], v = ((st.cc[6] ?? 0) << 7) | b[2];
        if (n !== P.BUTTON) { st.edits.push([n, v]); return []; }
        st.presses = [...st.presses, v].slice(-3);
        return st.presses.join() === ASK.join() ? dump() : [];
      }
      if (s === 0xc0) { if (setup[0x0f] && (setup[4] === 0 || setup[4] === ch + 1) && st.bank < 2 && b[1] < 100) st.kit = 100 * st.bank + b[1]; return []; }
      if (b[0] !== 0xf0) return [];
      if (!M.isUnit(b)) return b[1] === 0x7e ? [] : null; // it answers no identity request
      if (M.isStart(b)) st.restore = [b]; else if (st.restore && (M.isPacket(b) || M.isEnd(b))) {
        st.restore.push(b);
        if (M.isEnd(b)) { try { st.memory = M.parseBackup(st.restore); } catch { st.refused++; } st.restore = null; }
      } else if (M.isTriggers(b)) { const now = Uint8Array.from(setup); now.set(M.triggersOf(b), M.TRIGGERS_AT); st.memory.setup = now; }
      return [];
    },
  };
}

// ---------------------------------------------------------------- monitor text, library
const NRPN_WORDS = new Map([...P.KIT_ROWS.map((r) => [r.nrpn, `${r.group} ${r.label}`]), ...P.PAD_ROWS.map((r) => [r.nrpn, `pad ${r.label}`]), ...P.LAYER_ROWS.map((r) => [r.nrpn, `layer ${r.label}`]), ...P.TRIGGER_ROWS.map((r) => [r[5], `trigger ${r[1]}`]), [P.SELECT_PAD, 'choose pad'], [P.SELECT_LAYER, 'choose layer'], [P.SELECT_TRIGGER, 'choose trigger'], [P.BUTTON, 'press button']]);
function describe(raw) {
  if (!M.isUnit(raw)) return null;
  if (M.isStart(raw)) return `DM10 memory: begins (OS ${String.fromCharCode(...raw.slice(6, -1)).split('\0')[0]})`;
  if (M.isPacket(raw)) { const p = M.unpack(raw.slice(6, -1)); return `DM10 memory: part ${p[0] | (p[1] << 8)}`; }
  if (M.isEnd(raw)) return 'DM10 memory: end';
  if (M.isTriggers(raw)) return 'DM10 trigger settings';
  return `DM10 message ${raw[5].toString(16).padStart(2, '0')}`;
}
function libraryItems(msgs) {
  const out = [], runs = []; let run = null;
  for (const [i, raw] of msgs.entries()) {
    if (M.isStart(raw)) { run = { i, list: [raw] }; runs.push(run); } else if (run && (M.isPacket(raw) || M.isEnd(raw))) { run.list.push(raw); if (M.isEnd(raw)) run = null; } else if (M.isUnit(raw)) out.push({ key: `x${i}`, label: describe(raw), name: '', object: null, msgs: [raw] });
  }
  for (const r of runs) {
    let m; const data = flat(r.list);
    try { m = memoryOf(data); } catch (err) { out.push({ key: `b${r.i}`, label: 'Whole memory (damaged)', name: err.message, object: null, msgs: r.list }); continue; }
    out.push({ key: `m${r.i}`, label: 'Whole memory', name: S.memoryWord(m), object: 'memory', data, msgs: r.list });
    m.kits.forEach((k, i) => { if (k) out.push({ key: `m${r.i}k${i}`, label: `Kit ${pp3(i)}`, name: M.getName(k), object: 'kit', data: P.kitObject(k), msgs: [] }); });
  }
  return out;
}

// ---------------------------------------------------------------- the groove pages
let shown = null; // the open device's state: slot labels get no api
const openState = (api) => (shown = stateOf(api.g));
const seqWord = (i) => { const b = shown ? S.storedSequence(shown, i) : null; return `${pp2(i)} ${b ? M.getName(b) : S.sequenceSlotName(i)}`; };
const model = (api, i) => { const st = openState(api), b = S.sequenceAt(st, i); return b || i >= 75 ? S.patternModel(b, { setup: setupOf(api.g) }, i) : null; };
const keepSequence = (api, i, p) => S.keep(stateOf(api.g), 'sequences', i, S.patternBytes(p));
const groove = {
  pages: ['pattern'], ppq: M.PPQ, parts: S.PARTS, noteOctave: -2,
  kitsLocal: true,
  kits: (kit, api) => { const d = api?.g?.objectData?.kit; return { key: String(kit), label: 'Pads', map: S.SEQUENCE_PADS.map(({ note, pad, p }) => { const i = d?.length === P.KIT_OBJ ? P.instrumentAt(d, P.layerAt(p, 0)) : -1; return { note, pad, sound: i >= 0 ? D.INSTRUMENTS[i] : '', label: pad }; }) }; },
  patterns: {
    label: 'Sequence', banks: [['U', 'Sequences']], count: M.SEQUENCES, slotLabel: (_b, i) => seqWord(i),
    empty: (_b, i = 99) => S.patternModel(null, {}, i),
    open: (api, _b, i) => model(api, i),
    read: async (api, _b, i) => {
      const st = await readMemory(api); st.sequences.delete(i);
      if (!model(api, i)) await soundRom(api);
      return model(api, i);
    },
    writable: () => true,
    keep: (api, _b, i, p) => keepSequence(api, i, p),
    itemKey: (_b, i) => `seq:${i}`,
    write: async (api, _b, i, p) => { keepSequence(api, i, p); return (await sendChanges(api)) ?? []; },
    grids: [[M.PPQ, '1/4'], [256, '1/4 triplet'], [192, '1/8'], [128, '1/8 triplet'], [96, '1/16'], [64, '1/16 triplet'], [48, '1/32'], [32, '1/32 triplet'], [24, '1/64']],
    lengths: () => Array.from({ length: 99 }, (_, i) => [i + 1, `${i + 1} bar${i ? 's' : ''}`]),
    limits: { grid: 1, length: 99 * 24 * M.PPQ * 2, velocity: [1, 127] },
    getTitle: () => 'Read the memory of the DM10 again; this sequence as it is there',
    note: (_b) => 'Name, time signature, bars, loop and tempo are on the Sequence list page. Factory sequences open after Load from firmware there.',
  },
  ctlLabel: (ctl) => (ctl === 'bend' ? 'Pitch wheel' : String(ctl)),
  ctlRange: (ctl) => (ctl === 'bend' ? { min: 0, max: 16383 } : { min: 0, max: 127 }),
  transport: { unit: false, tempo: { min: 30, max: 300, step: 1 } },
  preview: {
    label: 'Editor plays',
    note: 'The sequence as it is here, sent as notes: drums on the drum channel, the accompaniment on its own channel, with the kit the DM10 plays.',
    channel: (part) => part.channel ?? 0,
    knob: (_part, ctl, value, ch) => (ctl === 'bend' ? [[0xe0 | ch, value & 0x7f, (value >> 7) & 0x7f]] : []),
  },
  batch: {
    pending, send: sendChanges, refresh: readMemory,
    age: (api) => { const st = stateOf(api.g); return st.copy ? { text: `Read at ${new Date(st.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`, title: 'The DM10 says nothing when its memory changes. Send reads it again first and keeps what changed there.' } : null; },
    empty: (api) => (stateOf(api.g).copy ? null : 'Not read yet: Get all reads the DM10.'),
    note: 'Reads the DM10, puts your changes in and writes its whole memory back: you switch it to MIDI RESTORE for that.',
  },
};
const listPage = {
  key: 'dm10-sequences', label: 'Sequence list', icon: '☰',
  view: (root, g) => {
    let v = null, gone = false;
    import('./alesis-dm10-lists.js').then((x) => { if (!gone) v = x.sequencesPage(root, g, def, { load: loadFirmware, loadLabel, setupOf }); }).catch((err) => g.error?.(err, 'Sequence list'));
    return { destroy: () => { gone = true; v?.destroy?.(); } };
  },
};

// ---------------------------------------------------------------- the setup and memory pages
const SETUP_PARAMS = P.setupParams({ live: () => true, edited: () => {} });
const fact = (key, label, get, help) => ({ key, label, help, group: 'Memory', readOnly: true, offset: 0, size: 1, get: () => 0, set: () => {}, options: [[0, '']], dynamic: (d) => { let t = '?'; try { t = get(memoryOf(d)); } catch { /* shown as ? */ } return { options: [[0, String(t)]] }; } });
const FACTS = [
  fact('kits', 'Stored kits', (m) => `${S.counts(m).kits} of ${M.KITS}`, 'The others are the DM10\'s own: it does not send them'),
  fact('sequences', 'Stored sequences', (m) => `${S.counts(m).sequences} of ${M.SEQUENCES}`, 'The others are the DM10\'s own: it does not send them'),
  fact('used', 'Memory used', (m) => `${(M.blocksOf(m) / 327.68).toFixed(1)} %`, 'Of the memory for kits, sequences and settings'),
  fact('os', 'OS', (m) => `${m.versions[0]}, sounds ${m.versions[1]}`, 'As the DM10 wrote it into the memory'),
];
async function replaceAll(api) {
  const m = memoryOf(api.data);
  const r = await rewrite(api, { title: 'Replace everything', text: `Replaces everything stored on the DM10 with this memory (${S.memoryWord(m)}, the setup).`, button: 'Go on', change: () => m });
  if (r) api.toast(said(r, 'Written and read back: the same.'), r.diff.length ? 'warn' : 'good', 6000);
}
async function putBack(api) {
  const m = stateOf(api.g).before;
  if (!m) { api.toast('Nothing was written to the DM10 since it was connected.', 'info', 4000); return; }
  if (!(await api.confirm('Put back', `${RESTORE_STEPS}. Then choose Write: the memory it had before the last write goes back.`, 'Write'))) return;
  try { for (const x of M.buildBackup(m)) await api.g.client.send(x, { gapAfter: wireMs(x.length) }); } finally { api.g.setBusy?.(0); }
  api.toast('Sent. When the display shows OK, switch the DM10 off and on.', 'info', 8000);
}
const WARN = 'It is written in one go, in MIDI RESTORE mode.';

const def = {
  coverage: 'Edits the DM10\'s kits (57 pads with two layers from its 1080 instruments, with level, pan, tuning, filter and velocity settings, effects, equalizer, compressor and what each pad sends over MIDI), sequences with accompaniment, trigger inputs and setup. Kit and trigger changes are heard at once. Storing writes the whole memory in the unit\'s MIDI RESTORE mode. Factory kits and sequences open from the maker\'s sound ROM file. Checked with its own OS 1.00 running in an emulator, not yet on a real DM10.',
  sysex: { manufacturer: [0x00, 0x00, 0x0e], model: 0x2f },
  deviceId: false, identity: false,
  minGap: 4,
  unitSetup: [
    { name: 'Prog Chng (External)', value: 'RECEIVE', where: 'Utility > MIDI > External', need: 'Play in the kit list.' },
    { name: 'Drum Chan', value: '10, or OMNI', where: 'Utility > MIDI', need: 'playing pads before the DM10 has been read.', more: 'Once it has been read, the editor uses the channel set there.' },
    { name: 'WriteProt', value: 'OFF', where: 'Utility > SYS > O/S > MEM', need: 'STORE on the DM10 itself.' },
    { name: 'MIDI RESTORE mode', value: 'on', where: 'Switch it off, then hold STORE while switching it on', need: 'writing kits, sequences and settings from the editor.', more: 'The editor says when. The DM10 stores data only this way and replaces everything, so the editor reads it first. The display ends with OK: switch it off and on.' },
  ],
  describe,
  recognise: (raw) => isMine(raw) && (M.isBackup(raw) || M.isTriggers(raw)),
  isOwn: isMine,
  isRequest: () => false,
  simulate, libraryItems,
  pages: [listPage],
  groove,
  restore: async (g) => { const st = stateOf(g); st.rom ??= await romFromLibrary(g).catch(() => null); ownRom = !!st.rom; if (st.rom) redraw(g); },
  files: [{ kind: ROM_KIND, label: 'DM10 sound ROM tables', accept: '.bin', ext: '.bin', identify: (bytes) => { try { openSoundRom(bytes); return { name: 'DM10 sound ROM tables', notes: ROM_NOTE }; } catch { return null; } }, actions: [] }],
  objects: [
    {
      key: 'kit', page: 'Kit', icon: '▦', label: 'Kit', size: P.KIT_OBJ, init: () => P.kitObject(newKit()),
      fetch: fetchKit,
      params: KIT_PARAMS, cols: 3,
      sections: [{ key: 'pads', label: 'Pads' }, { key: 'pad', label: 'Pad' }, { key: 'fx', label: 'Effects' }, { key: 'kit', label: 'Kit' }],
      layout: ['Pads', 'Pad', 'Layer A', 'Layer B', 'Sends', 'Playing', 'MIDI out', 'Chord', 'Reverb', 'Effect', 'Compressor', 'Equalizer', 'Kit', 'Program change'].map((group) => ({ group })),
      kit: kitGrid,
      multi: {
        page: 'MIDI channels', label: 'Pads', count: P.PADS, section: (i) => `pad${i}`, partLabel: (i) => D.PADS[i],
        channels: Array.from({ length: 16 }, (_, i) => [i, pp2(i + 1)]),
        note: 'The channel and note each pad sends when it is hit. Incoming notes play the pads on the drum channel and the accompaniment on its own channel (Setup page), each pad by its fixed note.',
        columns: [{ label: 'Instrument', params: ['Instrument A'], role: 'patch' }, { label: 'Channel', params: ['Channel'], role: 'channel' }, { label: 'Note', params: ['Note'] }, { label: 'Level', params: ['Level A'], role: 'level' }, { label: 'Pan', params: ['Pan A'], role: 'pan' }, { label: 'Output', params: ['Output'] }],
      },
      name: P.kitName, setName: (d, n) => { P.setKitName(d, n); },
      nameField: { length: M.NAME - 1, chars: NAME_CHARS, help: nameHelp, get: P.kitName, set: (d, t) => { const to = P.setKitName(d, t) ?? d; renamed.add(to); return to; } },
      category: () => 'drums', patchKinds: ['rhythm'],
      toCommon: T.kitToCommon, fromCommon: T.kitFromCommon,
      note: 'Play in the list picks a kit on the DM10: changes are then heard at once. They stay here until Send changes, or press STORE on the DM10.',
      actions: [
        { label: 'Send to the unit', title: 'Every value of this kit into the kit the DM10 plays now (about 10 seconds). It is not stored', run: sendKit },
        { label: 'Put into a kit', title: 'Keep this kit under a number of the DM10, until Send changes writes it', run: putInto },
        { label: 'Factory kit', title: 'The DM10\'s own kit of this number again (from the firmware file); Send changes then takes the stored one off the DM10', run: factoryKit },
        { get label() { return loadLabel(); }, title: 'Open the factory kits and sequences from the sound ROM file of Alesis. They are kept in the Branch Library and open with the device; another file replaces them', run: loadFirmware },
        { label: 'Send changes', title: `Write every change made here and on the other pages. ${WARN}`, run: sendAction },
      ],
      fromSyx: (msgs) => libraryItems(msgs).find((x) => x.object === 'kit')?.data ?? null,
      slots: {
        label: 'Kits', banks: [[0, 'Kits 000-099'], [1, 'Kits 100-199']], count: 100, slotLabel: (b, i) => pp3(100 * Number(b) + i),
        names: (b, ctx) => S.kitNames(stateOf(ctx)).slice(100 * Number(b), 100 * Number(b) + 100),
        note: () => 'The DM10 sends only kits stored on it. The factory kits open after Load from firmware.',
        writable: () => false,
        name: P.kitName,
        fetch: (api, b, i) => kitFrom(api, 100 * Number(b) + i),
        play: playKit,
      },
    },
    {
      key: 'setup', page: 'Setup', icon: '⚙', label: 'Setup', size: M.SETUP_SIZE, init: startSetup, mainlib: false,
      fetch: async (api) => { api.g.loadedKeys?.delete?.('setup'); const st = await readMemory(api); if (!st.copy.setup) { api.toast('The DM10 has its first settings still: change one on it and it stores them.', 'info', 6000); return startSetup(); } return Uint8Array.from(st.copy.setup); },
      params: SETUP_PARAMS, cols: 3,
      sections: [{ key: 'midi', label: 'MIDI' }, { key: 'trig', label: 'Triggers' }, { key: 'metro', label: 'Metronome' }, { key: 'rec', label: 'Recording' }, { key: 'general', label: 'General' }],
      layout: [...['MIDI input', 'MIDI external', 'MIDI output', 'Trigger output', 'General', 'Metronome', 'Tempo', 'Recording', 'Count-in'].map((group) => ({ group })),
        { group: 'Trigger inputs', wide: true, rows: D.TRIGGERS.map((label, t) => ({ label, keys: P.TRIGGER_ROWS.map(([k]) => `t${t}.${k}`) })) }, { group: 'Hi-hat and ride' }],
      name: () => '',
      note: 'Trigger inputs change at once, until the DM10 is switched off. Send changes stores them and everything else.',
      actions: [
        { label: 'Send triggers', title: 'All trigger inputs at once: they work until the DM10 is switched off', run: async (api) => { api.send(M.triggersMessage(api.data)); api.toast('Sent.', 'good', 2000); } },
        { label: 'Send changes', title: `Write every change made here and on the other pages. ${WARN}`, run: sendAction },
      ],
    },
    {
      key: 'memory', page: 'Memory', icon: '▤', label: 'Whole memory', init: emptyBackup, params: FACTS, cols: 3, notLive: true,
      name: () => '',
      fetch: async (api) => { await readMemory(api); return api.g.objectData.memory; },
      note: 'What was stored on the DM10: kits, sequences and the setup. Save it in the Branch Library before big changes.',
      actions: [
        { label: 'Replace everything on the DM10', title: `This memory in place of everything stored on it. ${WARN}`, run: replaceAll },
        { label: 'Put back', title: 'The memory it had before the last write from here', run: putBack },
      ],
      toSyx: (d) => M.split(d).flatMap((m) => Array.from(m)),
      fromSyx: (msgs) => { const l = msgs.filter(M.isBackup); if (!l.length) return null; const d = flat(l); try { memoryOf(d); } catch { return null; } return d; },
      toCommon: memToCommon, fromCommon: memFromCommon,
    },
  ],
  fullDump: [{ label: 'Whole memory', entry: 'Whole memory', bytes: askMessages, accept: M.isBackup, expect: (got) => got.some(M.isEnd), timeout: 5000, quiet: 5000, retry: 1, seconds: 30 }],
  midiNotes: [
    'Notes on the drum channel play the pads, each by its fixed note (36 Kick1, 38 SnrHd, 46 HiHat ...); 42, 44 and 53 play the closed hi-hat, its pedal and the ride bell. Notes on the accompaniment channel play the Accomp pad in tune.',
    'Program change 0-99 chooses a kit (Prog Chng RECEIVE); bank CC 32 = 1 before it: kits 100-199.',
    'NRPNs edit the kit it plays, on any channel. With MIDI Thru ENABLED it sends back what it gets.',
  ],
};
export default def;
export const _test = { KIT_PARAMS, SETUP_PARAMS, simulate, libraryItems, readMemory, sendChanges, pending, sendKit, playKit, putInto, factoryKit, fetchKit, kitFrom, soundRom, rewrite, replaceAll, newKit, emptyBackup, startSetup, isLive, flat, memoryOf, stateOf, model, keepSequence, memToCommon, memFromCommon, askMessages, groove };
