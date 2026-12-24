// Boss DR-880 Dr. Rhythm (OS 2.00, 2005): drum machine with a bass part and guitar effects. 440 drum instruments, 40
// bass tones, 100 preset and 100 user kits of 60 instruments, 500 preset and 500 user patterns (drums, bass, chords and
// fill-ins), 100 songs, total sound controls (EQ and reverb) and guitar effects. From its own code, run in an emulator
// (tools/boss/dr880_machine.mjs); docs/devices/boss-dr880.md has the details.
//
// Over SysEx it knows one thing: five files (patterns and songs, kits, total sound control, guitar effects, system),
// and only while it waits on EDIT > MIDI > BULK LOAD. There it sends a file when asked and takes one; after a load it
// leaves the page. So nothing is edited live: the editor reads the files, keeps the changes, and Send reads the files
// they are in again, puts them in and sends those files.
import * as D from './boss-dr880-data.js';
import * as M from './boss-dr880-memory.js';
import * as S from './boss-dr880-model.js';
import { withFirmware } from './firmware-presets.js';
import * as T from './boss-dr880-translate.js';
import { byteName } from '../generic/namefield.js';
import { padLabel } from './drum-pads.js';

const { stateOf } = S;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const dev = (ctx) => ctx?.deviceId ?? 0x10;
const PAGE = 'On the DR-880 open [EDIT] > MIDI > BULK LOAD: it shows "Waiting...".';
const ALL = M.FILES.map((f) => f.key);
const messagesIn = (key) => Math.ceil(M.fileOf(key).size / 128);
/** Seconds for files over a connection: 161 bytes a piece and the unit's own pause (50 ms over MIDI, 25 ms over USB). */
export const seconds = (keys, din) => Math.round(keys.reduce((a, k) => a + messagesIn(k), 0) * (din ? 0.1015 : 0.03));
const isDin = (g) => (g.ctx?.link ? g.ctx.link.key === 'din' : false);
const about = (s) => (s < 90 ? `${Math.max(1, s)} seconds` : `${(s / 60).toFixed(1).replace('.0', '')} minutes`);

// ---------------------------------------------------------------- read, change, send, read back
async function requestFile(api, key, busy) {
  const f = M.fileOf(key), total = messagesIn(key);
  let n = 0, r;
  try {
    r = await api.g.client.request(M.askFile(key, dev(api.ctx ?? api.g.ctx)), {
      collect: (_m, raw) => { const ok = M.isStart(raw) || M.isEnd(raw) || M.dataOf(raw)?.head === f.head; if (ok && ++n % 64 === 0) busy(`${f.label}: ${Math.min(99, Math.round((100 * n) / total))}%`); return ok; },
      complete: (list) => M.isEnd(list[list.length - 1].raw ?? list[list.length - 1]), timeout: 5000, quiet: 3000,
    });
  } catch (err) {
    if (err?.cancelled) throw err;
    throw new Error(n ? `The DR-880 stopped sending (${f.label}).` : `The DR-880 did not answer. ${PAGE} MIDI must go both ways; over USB, USB Mode must be MIDI.`);
  }
  const { files } = M.filesOf((r.messages ?? []).map((m) => m.raw ?? m));
  if (!files[key]) throw new Error(`${f.label} did not come over complete. Nothing was changed: try again.`);
  return files[key];
}
/** Files as the unit has them now, checked: { key: parsed or body }. Throws, and nothing was written, when one fails. */
async function readFiles(api, keys) {
  const g = api.g, out = {};
  const busy = (t) => g.setBusy?.(1, `Reading ${t}`);
  try { for (const k of keys) { busy(M.fileOf(k).label); out[k] = await requestFile(api, k, busy); } } finally { g.setBusy?.(0); }
  return S.parsed(out);
}
const systemData = (g) => (g.loadedKeys?.has('system') ? g.objectData?.system : null) ?? null;
const redraw = (g) => g.emit?.('groove-batch', { reload: true });
function take(g, files) {
  const st = stateOf(g), was = systemData(g), edited = S.systemEdited(st, was);
  const sys = files.sys ? (edited ? S.merged(st, was, files).sys : files.sys) : null;
  st.copy = { ...st.copy, ...files }; st.at = Date.now();
  for (const kind of S.KINDS) for (const [i, x] of [...st[kind]]) S.keep(st, kind, i, x);
  if (sys) g.setObjectData?.('system', sys);
  if (ALL.every((k) => st.copy[k])) g.setObjectData?.('memory', packMemory(S.bodies(st.copy)));
  redraw(g);
  return st;
}
/** Read files into the editor's copy; the changes not sent stay on top. */
export const readMemory = async (api, keys = ALL) => take(api.g, await readFiles(api, keys));
const need = async (api, key) => { const st = stateOf(api.g); return st.copy[key] ? st : readMemory(api, [key]); };

function notPlaying(g) {
  const st = stateOf(g);
  if (st.playing || st.previewing) throw new Error('Stop playing first.');
}
/**
 * The one way anything is stored: read the files (nothing is written when that fails), put the changes in, send, and
 * read them back once the unit waits again. change(files read) -> files. -> { diff, checked } or null (cancelled).
 */
export async function rewrite(api, { title, text, button, keys, change }) {
  const g = api.g, st = stateOf(g), din = isDin(g);
  notPlaying(g);
  const time = about(2 * seconds(keys, din) + 2);
  if (!(await api.confirm(title, `${text} ${PAGE} It is read first, then sent ${keys.map((k) => M.fileOf(k).label.toLowerCase()).join(', ')} (about ${time}).`, button))) return null;
  const now = await readFiles(api, keys);
  const next = change(now), send = S.bodies(next);
  for (const [k, b] of Object.entries(send)) { const f = S.fault(k, b); if (f) throw new Error(`Nothing was sent: ${f}.`); }
  st.before = { ...st.before, ...now };
  const msgs = M.dumpMessages(send, dev(api.ctx ?? g.ctx));
  try {
    for (let i = 0; i < msgs.length; i++) {
      if (i % 32 === 0) g.setBusy?.(1, `Sending to the DR-880: ${Math.round((100 * i) / msgs.length)}%`);
      await g.client.send(msgs[i]);
    }
    await sleep(g.demo ? 10 : 500);
  } finally { g.setBusy?.(0); }
  const check = await api.confirm('Check', 'The DR-880 stores the data and leaves the page. Open BULK LOAD on it again ("Waiting..."), then Check reads the data back.', 'Check');
  const back = check ? await readFiles(api, keys) : S.parsed(send), diff = check ? S.differences(S.parsed(send), back) : [];
  if (!diff.length) S.clearEdits(st);
  if (back.sys && !diff.length) { st.copy.sys = back.sys; g.setObjectData?.('system', back.sys); }
  take(g, back);
  return { diff, checked: !!check };
}
const outcome = (r) => (r.diff.length ? [`Read back different: ${r.diff.slice(0, 8).join(', ')}${r.diff.length > 8 ? ` and ${r.diff.length - 8} more` : ''}. The changes are kept here.`] : r.checked ? [] : ['Sent, not read back.']);
const pending = (api) => { const st = stateOf(api.g); return S.pendingItems(st, systemData(api.g), () => api.g.setObjectData('system', st.copy.sys)); };
export async function sendChanges(api) {
  const st = stateOf(api.g), sys = systemData(api.g), list = pending(api), keys = S.filesToSend(st, sys);
  if (!list.length) { api.toast('No changes to send.', 'info', 2500); return null; }
  const r = await rewrite(api, { title: 'Send to the DR-880', text: `${list.length} change${list.length === 1 ? '' : 's'}: ${list.slice(0, 6).map((x) => x.label).join(', ')}${list.length > 6 ? '...' : ''}. Everything else on it stays.`, button: 'Send', keys, change: (now) => S.merged(st, sys, now) });
  if (!r) return null;
  if (!r.diff.length && r.checked) api.toast('Sent and read back: the same.', 'good', 3000);
  return outcome(r);
}
const sendAction = async (api) => { const lines = await sendChanges(api); if (lines?.length) api.toast(lines[0], 'warn', 9000); api.refresh(); };
const SEND = { label: 'Send changes', title: 'Read the DR-880, put in every change made here and on the other pages, send it back', run: sendAction };

// ---------------------------------------------------------------- parameters
const LONG = 32; // longer lists of amounts are knobs that show the unit's text
const key = (p) => `p${p.toString(16)}`;
function param([p, label, offset, lo, hi, list], extra = {}) {
  const t = S.textsOf(list), out = { key: key(p), label, offset, ...extra };
  if (D.SCALED.includes(p)) {
    const o = offset;
    Object.assign(out, { get: (d) => D.SHOWN[d[o] & 127], set: (d, v) => { d[o] = D.STORED[v]; }, min: 0, max: 100 });
  } else if (lo < 0) out.signed = true;
  if (t && t.length <= LONG) out.options = t.map((x, i) => [lo + i, x]);
  else { out.min = lo; out.max = hi; if (t) out.format = (v) => t[v - lo] ?? String(v); }
  return out;
}
const INST_OPTIONS = D.INSTS.map((_, i) => [i, S.instText(i)]), BASS_OPTIONS = D.BASSES.map((_, i) => [i, S.bassText(i)]);
const field = (help) => ({ ...byteName({ at: 0, length: 12 }), help });
const NAME = field('12 characters of the DR-880\'s display');

// ---- kits
const PAD_PARAMS = new Map();
const KIT_PARAMS = [
  ...D.KIT.map((r) => param(r, { section: 'bass', group: 'Drums' })),
  ...S.SLOTS.flatMap(({ note, pad }) => D.PAD.map((r) => {
    const o = 0x10 + 12 * (note - S.FIRST_NOTE) + r[2], p = r[0];
    const x = { ...param([p, r[1], o, r[3], r[4], r[5]]), key: `n${note}.${p.toString(16)}`, label: `${pad} ${r[1]}`, group: pad, section: 'pads' };
    if (p === 0x3b) { x.size = 2; x.littleEndian = true; x.options = INST_OPTIONS; delete x.min; delete x.max; }
    PAD_PARAMS.set(x.key, x);
    return x;
  })),
  ...D.BASS.map((r) => param(r, { section: 'bass', group: 'Bass part', ...(r[0] === 0x81 ? { options: BASS_OPTIONS } : {}) })),
  ...[['Kick', D.FX_KICK], ['Snare', D.FX_SNARE], ['Others', D.FX_OTHERS], ['Bass', D.FX_BASS]].flatMap(([who, rows]) => {
    let block = 'output';
    return rows.map((r) => { if (/ On\/Off$/.test(r[1])) block = { EQ: 'EQ', Cmp: 'compressor', Amp: 'amp' }[r[1].split(' ')[0]]; return param(r, { section: 'fx', group: `${who}: ${block}` }); });
  }),
];
const PAD_HELP = {
  0x3b: 'The drum instrument, by its number and name', 0x3e: 'How much goes to the reverb of the total sound control', 0x3f: 'Semitones', 0x40: 'Cents',
  0x44: 'MASTER, one of the kit\'s three insert effects, or the individual outputs', 0x45: 'Instruments of the same group cut each other off (hi-hats)',
};
const kitTable = {
  label: 'Instruments', keepOrder: true, section: 'pads',
  maps: (d) => [{ key: 'kit', label: '60 instruments', kit: { label: '', notes: S.SLOTS.map(({ note, pad }) => ({ note, label: pad, title: D.INSTS[S.instAt(d, note)] ?? '' })) } }],
  columns: D.PAD.map(([p, label]) => ({ key: p.toString(16), label, help: PAD_HELP[p], ...(p === 0x3c ? { dims: true } : {}) })),
  param: (_k, col, note) => PAD_PARAMS.get(`n${note}.${col}`) ?? null,
  channel: (_k, g) => S.channelOf(stateOf(g), 'D'),
  playTitle: 'Play an instrument of the kit chosen on the DR-880 when its name is clicked. This page\'s changes are heard once they are sent.',
};

// ---- guitar effects: the effect type decides which blocks there are
const BLOCKS = [[0xbb, 'Amp', 0], [0xc3, 'Noise suppressor', 0], [0xc5, 'FX', 0], [0xe1, 'Delay', 0], [0xe5, 'Reverb', 0], [0xea, 'Compressor', 1], [0xf0, 'Amp', 1], [0xf8, 'Noise suppressor', 1], [0xfa, 'FX', 1], [0x112, 'Delay', 1], [0x116, 'Acoustic processor', 2], [0x11a, 'EQ', 2], [0x11f, 'Chorus', 2], [0x123, 'Reverb', 2]];
const FX = [ // [first, last parameter, what Fx Select says, where that is]
  ...[[0xc7, 0xc8], [0xc9, 0xcf], [0xd0, 0xd0], [0xd1, 0xd3], [0xd4, 0xd7], [0xd8, 0xdb], [0xdc, 0xdd], [0xde, 0xe0]].map(([a, b], i) => [a, b, i, 0xc6]),
  ...[[0xfc, 0x100], [0x101, 0x101], [0x102, 0x104], [0x105, 0x108], [0x109, 0x10c], [0x10d, 0x10e], [0x10f, 0x111]].map(([a, b], i) => [a, b, i, 0xfb]),
];
const gfxAt = (p) => D.GFX.find((r) => r[0] === p)[2];
const GFX_PARAMS = [
  { key: 'type', label: 'Effect type', group: 'Patch', offset: 12, options: S.EFFECT_TYPES.map((t, i) => [i, t]), help: 'For electric guitar, bass or acoustic guitar: each has its own effects' },
  { key: 'level', label: 'Patch Level', group: 'Patch', offset: 13, min: 0, max: 100 },
  ...D.GFX.map((r) => {
    const [, name, type] = BLOCKS.findLast(([first]) => first <= r[0]), fx = FX.find(([a, b]) => r[0] >= a && r[0] <= b), sel = fx ? gfxAt(fx[3]) : 0;
    return param(r, { group: `${['Guitar', 'Bass', 'Acoustic'][type]}: ${name}`, ...(r[4] > 255 ? { size: 2 } : {}), dynamic: (d) => ({ hidden: d[12] !== type || (!!fx && d[sel] !== fx[2]) }) });
  }),
];

// ---- system: 512 numbers of 4 bytes
const word = (i, k, label, group, rest) => ({ key: k, label, group, offset: 4 * i, size: 4, littleEndian: true, signed: true, ...rest });
const list = (t, lo = 0) => ({ options: t.map((x, i) => [lo + i, x]) });
const step2 = { min: 0, max: 100, format: (v) => `${2 * v}%` }, db = { min: 0, max: 40, format: (v) => `${v > 20 ? '+' : ''}${v - 20}dB` };
const CHANNELS = list([...Array.from({ length: 16 }, (_, i) => String(i + 1)), 'OFF']);
const pick = (n, text) => ({ options: Array.from({ length: n }, (_, i) => [i, text(i)]) });
const SYSTEM_PARAMS = [
  word(0, 'outSel', 'Output Sel', 'Output', { ...list(['GUITAR AMP', 'LINE/PHONES']), help: 'What MASTER OUT is connected to' }),
  word(1, 'dOutLev', 'D.Out Lev', 'Output', { ...step2, help: 'Level of the digital output' }),
  word(2, 'lowEq', 'Low EQ', 'Output', db), word(3, 'highEq', 'High EQ', 'Output', db), word(4, 'ambience', 'Ambience', 'Output', step2),
  word(5, 'gtrOut', 'Guitar Out Assign', 'Output', list(['MASTER', 'IND. A', 'IND. B', 'IND. A+B'])),
  word(6, 'gtrSel', 'Guitar Output Sel', 'Output', { ...list(['GUITAR AMP', 'LINE/PHONES']), help: 'Used when Guitar Out Assign is not MASTER' }),
  word(18, 'chDrum', 'MIDI Ch.Drum', 'MIDI', CHANNELS), word(19, 'chBass', 'MIDI Ch.Bass', 'MIDI', CHANNELS),
  word(22, 'rxVol', 'Rx MIDI Vol', 'MIDI', list(['OFF', 'ON'])),
  word(20, 'sync', 'Sync Mode', 'MIDI', { ...list(['INTERNAL', 'MIDI', 'REMOTE', 'AUTO']), help: 'MIDI: follows clock and Start / Stop. REMOTE: Start / Stop only. AUTO: clock when it comes' }),
  word(21, 'device', 'Device ID', 'MIDI', { ...list(Array.from({ length: 16 }, (_, i) => String(17 + i)), 16), help: 'Set the same one on the Connect page, counted from 0 (17 is 16)' }),
  word(23, 'usb', 'USB Mode', 'MIDI', { ...list(['STORAGE', 'MIDI']), help: 'MIDI: this editor works over USB. STORAGE: the DR-880 is a drive' }),
  word(7, 'contrast', 'LCD Contrast', 'Panel', { min: 0, max: 15, format: (v) => String(v + 1) }), word(8, 'padSens', 'Pad Sens', 'Panel', { min: 0, max: 10 }),
  word(9, 'tune', 'Master Tune', 'Panel', { min: -5, max: 5, format: (v) => `${440 + v}Hz` }),
  word(27, 'kitMode', 'Kit SelMod', 'Panel', { ...list(['LINK', 'MANUAL']), help: 'LINK: a pattern or song brings its kit. MANUAL: the kit chosen on the panel stays' }),
  word(28, 'tscMode', 'TSC SelMod', 'Panel', { ...list(['LINK', 'MANUAL']), help: 'The same for the total sound control' }),
  word(24, 'metro', 'Measures', 'Metronome', { ...list(['OFF', '1MEAS', '2MEAS']), help: 'Count-in' }), word(25, 'metroInst', 'Inst', 'Metronome', list(['STICK', 'Hi-HAT', 'VOICE'])), word(26, 'metroLev', 'Level', 'Metronome', { min: 0, max: 100 }),
  { key: 'powerOn', label: 'Pattern', group: 'Power on', offset: 4 * 29, help: 'The pattern shown after power on', get: (d) => sysAt(d, 29) * 500 + sysAt(d, 30), set: (d, v) => { sysPut(d, 29, v >= 500 ? 1 : 0); sysPut(d, 30, v % 500); }, options: Array.from({ length: 1000 }, (_, v) => [v, `${S.refText(v)} ${D.PATTERN_NAMES[v] ?? ''}`.trim()]) },
  ...[0, 1, 2, 3].flatMap((k) => [word(10 + k, `sw${k}`, `Sw.${k + 1}`, 'Foot switches', list(D.FOOT)), word(14 + k, `swVel${k}`, `Sw.${k + 1} velocity`, 'Foot switches', { min: 1, max: 127, help: 'For a switch that plays a pad' })]),
];
export const sysAt = (d, i) => new DataView(d.buffer, d.byteOffset).getInt32(4 * i, true);
export const sysPut = (d, i, v) => new DataView(d.buffer, d.byteOffset).setInt32(4 * i, v, true);

// ---------------------------------------------------------------- records in the user places
const WORDS = { kits: ['kit', 'kit', 3, S.presetKit], tscs: ['tsc', 'total sound control', 2, S.presetTsc], gfxs: ['gfx', 'guitar effect', 2, S.presetGfx] };
const PRESET_NAMES = { kits: () => D.KIT_NAMES, tscs: () => Array.from({ length: 20 }, (_, i) => S.nameOf(S.presetTsc(i))), gfxs: () => Array.from({ length: 50 }, (_, i) => S.nameOf(S.presetGfx(i))) };
const bankOf = (b) => (b === 'U' ? 1 : 0);
async function record(api, kind, bank, i) {
  if (bank === 'U') return S.itemAt(await need(api, WORDS[kind][0]), kind, i);
  if (kind === 'kits') await S.loadPresets();
  return WORDS[kind][3](i);
}
const names = (kind, bank, st) => (bank === 'P' ? PRESET_NAMES[kind]() : st.copy[WORDS[kind][0]] ? Array.from({ length: S.COUNTS[kind] }, (_, i) => S.itemName(kind, S.itemAt(st, kind, i))) : null);
const slotsOf = (kind, extra = {}) => ({
  label: { kits: 'Kits', tscs: 'Total sound controls', gfxs: 'Guitar effects' }[kind],
  banks: [['P', 'Preset'], ['U', 'User']], count: S.COUNTS[kind],
  slotLabel: (b, i) => `${b}${S.pp(i + 1, WORDS[kind][2])}`,
  names: (b, ctx) => names(kind, b, stateOf(ctx)),
  note: () => `Load one here, change it, then put it in a user place. User ${WORDS[kind][1]}s show their names once they are read.`,
  writable: () => false,
  name: (d) => S.nameOf(d),
  fetch: async (api, b, i) => { const d = await record(api, kind, b, i); stateOf(api.g)[`${kind}Place`] = i; return d; },
  ...extra,
});
async function putInPlace(api, kind) {
  const [file, word1, w] = WORDS[kind], st = await need(api, file);
  const own = names(kind, 'U', st), at = st[`${kind}Place`] ?? 0;
  const r = await api.form(`Put in a user ${word1}`, [{ key: 'to', label: 'Place', type: 'select', value: String(at), options: own.map((n, i) => ({ value: String(i), label: `U${S.pp(i + 1, w)} ${n}` })) }], 'Put');
  if (!r) return;
  st[`${kind}Place`] = Number(r.to);
  S.keep(st, kind, Number(r.to), Uint8Array.from(api.data));
  redraw(api.g);
  api.toast(`In U${S.pp(Number(r.to) + 1, w)} here. Send changes puts it on the DR-880.`, 'good', 5000);
  api.refresh();
}
const recordObject = (kind, o) => ({
  notLive: true, fetchOnOpen: false, nameField: NAME, name: (d) => S.nameOf(d),
  fetch: async (api) => { const st = await readMemory(api, [WORDS[kind][0]]); return S.itemAt(st, kind, st[`${kind}Place`] ?? 0); },
  actions: [{ label: 'Put in a user place', title: `Keep it as one of the user ${WORDS[kind][1]}s; Send changes writes it`, run: (api) => putInPlace(api, kind) }, SEND],
  slots: slotsOf(kind),
  ...o,
});

// ---------------------------------------------------------------- the whole memory as one object: which files, then they
export function packMemory(files) {
  const have = M.FILES.filter((f) => files[f.key]);
  const out = new Uint8Array(1 + have.reduce((a, f) => a + M.bodySize(f.key), 0));
  let at = 1;
  for (const f of have) { out[0] |= 1 << M.FILES.indexOf(f); out.set(files[f.key], at); at += M.bodySize(f.key); }
  return out;
}
export function unpackMemory(d) {
  const files = {};
  let at = 1;
  M.FILES.forEach((f, i) => { if (d[0] & (1 << i)) { files[f.key] = d.slice(at, at + M.bodySize(f.key)); at += M.bodySize(f.key); } });
  if (at !== d.length) throw new Error('This is not a DR-880 memory.');
  return files;
}
const memoryTitle = (d) => { const have = Object.keys(unpackMemory(d)); return have.length === ALL.length ? 'Everything' : have.map((k) => M.fileOf(k).label).join(', ') || 'Nothing'; };
const facts = new WeakMap();
const factsOf = (d) => { if (!facts.has(d)) { const f = S.parsed(unpackMemory(d)); facts.set(d, { ...(f.useq ? { patterns: f.useq.patterns.filter((p) => !S.isEmptyPattern(p)).length, songs: f.useq.songs.filter((s) => !S.isEmptySong(s)).length, free: M.room(f.useq).free } : {}), files: Object.keys(f) }); } return facts.get(d); };
const fact = (k, label, get, help) => ({ key: k, label, help, group: 'Memory', readOnly: true, offset: 0, size: 1, get: () => 0, set: () => {}, options: [[0, '']], dynamic: (d) => { let t = '?'; try { t = get(factsOf(d)) ?? '-'; } catch { /* shown as ? */ } return { options: [[0, String(t)]] }; } });
const FACTS = [
  fact('files', 'Holds', (f) => f.files.map((k) => M.fileOf(k).label).join(', ') || 'nothing', 'The parts of the memory'),
  fact('patterns', 'Patterns', (f) => (f.patterns === undefined ? '-' : `${f.patterns} of 500`), 'User patterns that are not empty'),
  fact('songs', 'Songs', (f) => (f.songs === undefined ? '-' : `${f.songs} of 100`), 'Songs that are not empty'),
  fact('free', 'Free', (f) => (f.free === undefined ? '-' : `${f.free} of ${M.BLOCKS} blocks`), 'A block holds 21 notes or 64 song steps'),
];
async function replaceAll(api, files, title, text) {
  const keys = ALL.filter((k) => files[k]);
  if (!keys.length) { api.toast('Nothing to send: read the DR-880 or open a file first.', 'info', 4000); return; }
  const put = S.parsed(files);
  const r = await rewrite(api, { title, text, button: title, keys, change: () => put });
  if (r) api.toast(outcome(r)[0] ?? 'Sent and read back: the same.', r.diff.length ? 'warn' : 'good', 6000);
}
async function putBack(api) {
  const st = stateOf(api.g);
  if (!st.before) { api.toast('Nothing was sent to the DR-880 since it was connected.', 'info', 4000); return; }
  await replaceAll(api, S.bodies(st.before), 'Put back', 'Replaces the parts sent last with what the DR-880 had before.');
}

// ---------------------------------------------------------------- demo mode: a unit on its BULK LOAD page
function simulate() {
  const useq = M.parseUseq(M.blankUseq(S.emptyPattern().head, S.emptySong().head)), rep = (n, size, f) => { const d = new Uint8Array(n * size); for (let i = 0; i < n; i++) d.set(f(i), i * size); return d; };
  const demo = S.patternModel(S.emptyPattern(), stateOf({}));
  demo.name = 'Demo Groove';
  for (let k = 0; k < 8; k++) demo.events.push({ part: 'D', tick: 48 * k, note: 42, vel: k & 1 ? 70 : 100, gate: 24 });
  for (const [note, tick] of [[36, 0], [36, 240], [38, 96], [38, 288]]) demo.events.push({ part: 'D', tick, note, vel: 110, gate: 24 });
  for (const [note, tick] of [[36, 0], [36, 144], [43, 240]]) demo.events.push({ part: 'B', tick, note, vel: 100, gate: 60 });
  demo.events.push({ part: 'C', tick: 0, ctl: 'chord', value: S.chordNumber({ root: 0, on: 15, type: 0x13, octave: 0 }) });
  useq.patterns[0] = S.patternBytes(demo);
  useq.songs[0] = { ...S.emptySong(), head: S.putName(S.emptySong().head, 0, 14, 'Demo Song'), steps: [500, 0, 500, 1000] };
  const st = {
    device: 0x10, waiting: true, loads: 0, kit: [0, 0], playing: false, partial: null,
    files: { useq: M.buildUseq(useq), kit: rep(100, S.KIT_SIZE, () => S.firstKit()), tsc: rep(20, S.TSC_SIZE, S.firstTsc), gfx: rep(50, S.GFX_SIZE, S.firstGfx), sys: S.initSystem() },
  };
  return {
    state: st,
    handle(b) {
      const type = b[0] & 0xf0, ch = b[0] & 15;
      if (type === 0xb0 && b[1] === 0 && ch === sysAt(st.files.sys, 18)) { st.kit[0] = b[2] ? 1 : 0; return []; }
      if (type === 0xc0 && ch === sysAt(st.files.sys, 18)) { if (b[1] < 100) st.kit[1] = b[1]; return []; }
      if (b[0] === 0xfa || b[0] === 0xfb) { st.playing = sysAt(st.files.sys, 20) !== 0; return []; }
      if (b[0] === 0xfc) { st.playing = false; return []; }
      if (b[0] !== 0xf0) return null;
      if (!st.waiting) return [];
      if (b[1] === 0x7e && b[3] === 6 && b[4] === 1) return [[0xf0, 0x7e, st.device, 6, 2, 0x41, 2, 2, 0, 0, 0, 6, 0, 0, 0xf7]];
      if (!M.isUnit(b) || b[2] !== st.device) return [];
      if (b[6] === 0x11) { const f = M.FILES.find((x) => x.head === b[7]); return f ? M.dumpMessages({ [f.key]: st.files[f.key] }, st.device) : []; }
      if (M.isStart(b)) { st.partial = [b]; return []; }
      if (!st.partial) return [];
      st.partial.push(b);
      if (M.isEnd(b)) { Object.assign(st.files, M.filesOf(st.partial).files); st.partial = null; st.loads++; }
      return [];
    },
  };
}

// ---------------------------------------------------------------- monitor text, library
function describe(raw) {
  if (!M.isUnit(raw)) return null;
  if (raw[6] === 0x11) return `DR-880 request: ${M.FILES.find((f) => f.head === raw[7])?.label.toLowerCase() ?? '?'}`;
  const d = M.dataOf(raw);
  if (!d) return 'DR-880 data (damaged)';
  if (d.head === 0x70) return d.offset ? 'DR-880 dump: end' : 'DR-880 dump: start';
  return `DR-880 ${M.FILES.find((f) => f.head === d.head)?.label.toLowerCase() ?? '?'}, from ${d.offset}`;
}
function libraryItems(msgs) {
  const mine = msgs.filter(M.isUnit), { files } = M.filesOf(mine), items = [];
  const good = Object.fromEntries(Object.entries(files).filter(([k, b]) => !S.fault(k, b)));
  if (!Object.keys(good).length) return mine.length ? [{ key: 'x', label: 'DR-880 data (not complete)', name: '', object: null, msgs: mine }] : [];
  const data = packMemory(good);
  items.push({ key: 'memory', label: Object.keys(good).length === 1 ? M.fileOf(Object.keys(good)[0]).label : 'Whole memory', name: memoryTitle(data), object: 'memory', data, msgs: mine });
  for (const [kind, [k, size]] of Object.entries(S.RECORD)) {
    if (!good[k]) continue;
    for (let i = 0; i < S.COUNTS[kind]; i++) { const d = good[k].slice(size * i, size * (i + 1)); items.push({ key: `${k}${i}`, label: `User ${WORDS[kind][1]} U${S.pp(i + 1, WORDS[kind][2])}`, name: S.nameOf(d), object: k, data: d, msgs: [] }); }
  }
  return items;
}

// ---------------------------------------------------------------- the groove pages
const kitKey = (k) => [k[0] === 'U' ? 1 : 0, Number(k.slice(1)) || 0];
async function kits(kit, api) { // the drum grid's rows: "2-10 Cowbell"
  const st = stateOf(api?.g ?? {}), [bank, i] = kitKey(String(kit ?? 'P0'));
  if (!bank) await S.loadPresets();
  const d = bank ? S.itemAt(st, 'kits', i) : S.presetKit(i);
  return { key: String(kit), label: `Kit ${S.kitText(bank, i)}${d ? ` ${S.nameOf(d)}` : ''}`, map: S.SLOTS.map(({ note, pad }) => { const sound = d ? D.INSTS[S.instAt(d, note)] ?? '' : ''; return { note, pad, sound, label: padLabel(pad.replace(/^BANK(\d) PAD/, '$1-'), '', sound).label }; }) };
}
const selectKit = (st, kit) => { const c = S.channelOf(st, 'D'), [bank, i] = kitKey(kit ?? 'P0'); return c === null ? [] : [[0xb0 | c, 0, bank], [0xc0 | c, i]]; };
const kitPart = (p) => p.parts.find((x) => x.key === 'D')?.kit;
let shown = null; // the pickers' names: slotLabel gets no api, so the page's last opened device gives them
const openState = (api) => (shown = stateOf(api.g));
const patternName = (st, i) => { const p = st && S.itemAt(st, 'patterns', i); return !p ? '' : S.isEmptyPattern(p) ? 'empty' : S.itemName('patterns', p) || '(no name)'; };
const songName = (st, i) => { const s = st && S.itemAt(st, 'songs', i); return !s ? '' : S.isEmptySong(s) ? 'empty' : S.itemName('songs', s) || '(no name)'; };
const GRIDS = [[96, '1/4'], [64, '1/4T'], [48, '1/8'], [32, '1/8T'], [24, '1/16'], [16, '1/16T'], [12, '1/32'], [8, '1/32T']];
const groove = {
  pages: ['pattern', 'song'], ppq: S.PPQ, parts: S.PARTS, kits,
  patterns: {
    label: 'Pattern', banks: [['U', 'User'], ['P', 'Preset']], count: 500,
    slotLabel: (b, i) => `${b}${S.pp(i + 1)} ${b === 'P' ? D.PATTERN_NAMES[i] : patternName(shown, i)}`.trim(),
    empty: () => S.patternModel(S.emptyPattern(), stateOf({})),
    open: (api, b, i) => { const st = openState(api), p = b === 'P' ? S.presets()?.patterns[i] : S.itemAt(st, 'patterns', i); return p ? S.patternModel(p, st) : null; },
    read: async (api, b, i) => {
      const st = openState(api);
      if (b === 'P') return S.patternModel((await S.loadPresets()).patterns[i], st);
      await readMemory(api, ['useq']);
      st.patterns.delete(i); // Get: this pattern as the unit has it
      return S.patternModel(S.itemAt(st, 'patterns', i), st);
    },
    offline: (b) => b === 'P',
    writable: (b) => b === 'U',
    keep: (api, b, i, p) => { if (b === 'U') S.keep(stateOf(api.g), 'patterns', i, S.patternBytes(p)); },
    itemKey: (b, i) => (b === 'U' ? `patterns:${i}` : null),
    write: async (api, _b, i, p) => { S.keep(stateOf(api.g), 'patterns', i, S.patternBytes(p)); return (await sendChanges(api)) ?? []; },
    grids: GRIDS,
    lengths: (p) => { const now = Math.round(p.length / S.barTicks(Math.max(0, S.BEATS.findIndex((b) => b[0] === p.timeSig[0] && b[1] === p.timeSig[1])))); return [...new Set([...Array.from({ length: 32 }, (_, i) => i + 1), 48, 64, 96, 128, 999, now])].sort((a, b) => a - b).map((n) => [n, `${n} measure${n > 1 ? 's' : ''}`]); },
    window: { bars: 8 },
    limits: { grid: 1, velocity: [1, 127], maxGate: 65535 },
    getTitle: (b) => (b === 'P' ? 'Show the preset again' : 'Read the DR-880\'s patterns and songs again; this pattern as it is there'),
    note: (b) => (b === 'P' ? 'The 500 preset patterns (read only). Pattern list copies one to a user pattern.' : 'Drums, bass, and a third part with the chord names and fill-ins. Name, kit, key, chords and fill-ins: Pattern list page.'),
  },
  songs: {
    label: 'Song', count: 100, slotLabel: (i) => `U${S.pp(i + 1)} ${songName(shown, i)}`.trim(),
    read: async (api, i) => { const st = await readMemory(api, ['useq']); openState(api); st.songs.delete(i); await S.loadPresets(); return S.songModel(S.itemAt(st, 'songs', i)); },
    open: (api, i) => { const s = S.itemAt(openState(api), 'songs', i); return s ? S.songModel(s) : null; },
    keep: (api, i, s) => S.keep(stateOf(api.g), 'songs', i, S.songBytes(s)),
    itemKey: (i) => `songs:${i}`,
    write: async (api, i, s) => { S.keep(stateOf(api.g), 'songs', i, S.songBytes(s)); if (!(await sendChanges(api))) throw new Error('Not sent.'); },
    patternChoices: (ctx) => { const st = stateOf(ctx); return Array.from({ length: 1100 }, (_, v) => [v, `${S.refText(v)} ${S.refName(st, v)}`.trim()]); },
    pattern: async (api, v) => { const st = stateOf(api.g); if (v < 500 || v >= 1000) await S.loadPresets(); const p = S.refPattern(st, v); return p ? S.patternModel(p, st) : null; },
    tempo: (_api, _i, s) => s.tempo || null,
    setTempo: (api, i, bpm) => { const st = stateOf(api.g), s = S.itemAt(st, 'songs', i) ?? S.emptySong(), head = Uint8Array.from(s.head); head[22] = Math.round(bpm) & 255; head[23] = Math.round(bpm) >> 8; S.keep(st, 'songs', i, { head, steps: s.steps }); },
    note: 'A song plays its patterns in order. Name, tempo, kit, key shift and loop: Pattern list page.',
  },
  transport: {
    tempo: { min: 20, max: 260, step: 1 },
    ready: (api) => { const st = stateOf(api.g); if (st.previewing) return false; st.playing = true; return true; },
    start: () => [0xfa], cont: () => [0xfb],
    stop: (ctx) => { stateOf(ctx).playing = false; return [0xfc]; },
    clock: 'always',
    unitNote: 'The DR-880 plays the pattern or song chosen on its panel, as stored in it, at the tempo here. Sync Mode must be MIDI or AUTO.',
  },
  preview: {
    label: 'Editor plays', unitLabel: 'DR-880 plays',
    note: 'Editor plays: the pattern or song as it is here, sent as notes to the drum and bass parts, with the pattern\'s kit chosen on the DR-880. Fill-ins and key shifts are heard only when the DR-880 plays.',
    prepare: async (api, pattern) => {
      const st = stateOf(api.g);
      if (S.channelOf(st, 'D') === null) throw new Error('MIDI Ch.Drum is OFF: set a channel (System page, or EDIT > MIDI on the unit).');
      st.previewing = true;
      for (const m of selectKit(st, kitPart(pattern))) api.send(m);
      await sleep(60);
      return true;
    },
    preparing: 'Choosing the pattern\'s kit',
    finish: async (api) => { stateOf(api.g).previewing = false; },
    channel: (part) => (part.key === 'C' ? null : part.channel ?? 0),
    knob: (_part, ctl, value, ch) => (ctl === 'bend' ? [0xe0 | ch, value & 127, (value >> 7) & 127] : []),
    setup: (part, pat, _ch, prev) => (part.key !== 'D' || (prev && kitPart(prev) === kitPart(pat)) ? [] : selectKit(shown ?? stateOf({}), kitPart(pat))),
  },
  ctlLabel: (ctl, e) => (ctl === 'chord' ? `Chord ${S.chordText(e?.value ?? 0x0f1b08)}` : ctl === 'fill' ? `Fill-in ${(e?.value ?? 0) + 1}` : ctl === 'bend' ? 'Pitch bend' : 'Other'),
  ctlRange: (ctl) => (ctl === 'fill' ? { min: 0, max: 99 } : ctl === 'bend' ? { min: 0, max: 16383 } : { min: 0, max: 0xffffff }),
  batch: {
    pending, send: sendChanges, refresh: (api) => readMemory(api),
    age: (api) => { const st = stateOf(api.g); return st.at ? { text: `Read at ${new Date(st.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`, title: 'The DR-880 says nothing when its memory changes. Send reads it again first and keeps what changed there.' } : null; },
    empty: (api) => (Object.keys(stateOf(api.g).copy).length ? null : `Not read yet. ${PAGE} Then Get all (about ${about(seconds(ALL, isDin(api.g)))}).`),
    note: 'Reads the parts your changes are in, puts them in and sends those parts back. The DR-880 must wait on its BULK LOAD page.',
  },
};
const listsPage = {
  key: 'dr880-lists', label: 'Pattern list', icon: '☰',
  view: (root, g) => {
    let v = null, gone = false;
    import('./boss-dr880-lists.js').then((m) => { if (!gone) v = m.listsPage(root, g, def); }).catch((err) => g.error?.(err, 'Pattern list'));
    return { destroy: () => { gone = true; v?.destroy?.(); } };
  },
};
const own = (groups) => groups.map((group) => ({ group }));
const step = (k) => ({ label: M.fileOf(k).label, entry: M.fileOf(k).label, bytes: (ctx) => M.askFile(k, dev(ctx)), accept: (raw) => M.isStart(raw) || M.isEnd(raw) || M.dataOf(raw)?.head === M.fileOf(k).head, expect: (got) => got.length > 1 && M.isEnd(got[got.length - 1].raw ?? got[got.length - 1]), timeout: 5000, quiet: 3000, gap: 200, seconds: seconds([k], true) });

const def = {
  deviceIds: ['boss-dr880'],
  coverage: 'Every setting of the DR-880\'s kits (60 instruments, bass part, insert effects), total sound controls, guitar effects and system, its 500 user patterns (drums, bass, chords, fill-ins) and 100 songs. Shows the 100 preset kits, 500 preset patterns and the other presets, and plays patterns and songs from the editor. It reads and writes while the DR-880 waits on its BULK LOAD page. Checked against the DR-880\'s own OS 2.00 running in an emulator, not yet on a real DR-880.',
  sysex: { manufacturer: [0x41], model: [0x00, 0x00, 0x02], deviceIdDefault: 0x10 },
  identity: { family: [0x02, 0x02], model: [0x00, 0x00] },
  minGap: 25,
  gapAfter: (bytes, ctx) => (bytes?.[0] !== 0xf0 ? 0 : ctx?.link?.key === 'din' ? Math.ceil(bytes.length * 0.32) + 50 : 25),
  link: ({ output = '', input = '' } = {}) => (/DR-?880/i.test(output || input)
    ? { key: 'usb', label: 'USB (DR-880)', short: 'USB', can: ['sysex', 'notes', 'cc', 'pc', 'reply'], note: `USB: everything both ways, with USB Mode on MIDI (all data about ${about(seconds(ALL, false))})` }
    : { key: 'din', label: `MIDI ("${output || input}")`, short: 'DIN', can: ['sysex', 'notes', 'cc', 'pc', 'reply'], note: `MIDI IN / OUT: everything both ways at 31 250 baud (all data about ${about(seconds(ALL, true))})` }),
  unitSetup: [
    { name: 'BULK LOAD page', value: 'Waiting...', where: 'EDIT > MIDI > BULK LOAD', need: 'reading and sending.', when: 'each read and send', more: 'The DR-880 takes and sends data only on this page, and leaves it after a load.', required: true },
    { name: 'USB Mode', value: 'MIDI', where: 'EDIT > USB > MODE', need: 'the USB connection.', more: 'On STORAGE the DR-880 is a drive for the computer.' },
    { name: 'Device ID', value: '17', where: 'EDIT > MIDI > SETTING', need: 'reading and sending.', more: 'Another number works too: set it on the Connect page, counted from 0 (17 is 16).' },
    { name: 'Sync Mode', value: 'AUTO', where: 'EDIT > MIDI > SETTING', need: 'Start and Stop from the editor.' },
  ],
  describe,
  recognise: (raw) => M.isStart(raw) || M.isEnd(raw) || M.isData(raw),
  isOwn: M.isUnit,
  isRequest: (raw) => M.isUnit(raw) && raw[6] === 0x11,
  simulate, libraryItems,
  pages: [listsPage],
  groove,
  objects: [
    recordObject('kits', {
      key: 'kit', page: 'Kit', icon: '▦', label: 'Kit', size: S.KIT_SIZE, init: S.firstKit, params: KIT_PARAMS, kit: kitTable, groupInfo: { 'Bass part': { envelope: false } }, // its attack and decay amounts are no curve
      cols: 3,
      sections: [{ key: 'pads', label: 'Instruments' }, { key: 'bass', label: 'Bass and level' }, { key: 'fx', label: 'Insert effects' }],
      category: () => 'none', patchKinds: ['rhythm'], toCommon: T.kitToCommon, fromCommon: T.kitFromCommon,
      note: 'Not live: a kit goes to the DR-880 through a user place and Send changes.',
      slots: slotsOf('kits', {
        note: () => 'Load one here, change it, then put it in a user place. Play chooses the kit on the DR-880 as stored there (MIDI Ch.Drum). User kits show their names once they are read.',
        play: async (api, b, i) => { for (const m of selectKit(stateOf(api.g), `${b}${i}`)) api.send(m); },
      }),
    }),
    recordObject('tscs', {
      key: 'tsc', page: 'Sound control', icon: '≋', label: 'Total sound control', size: S.TSC_SIZE, init: S.firstTsc, cols: 3,
      params: D.TSC.map((r) => param(r, { group: r[0] < 0xa8 ? 'Stereo EQ' : 'Ambience / reverb' })), layout: own(['Stereo EQ', 'Ambience / reverb']),
      patchKinds: ['effect'], toCommon: T.tscToCommon, fromCommon: T.tscFromCommon,
      note: 'The EQ and reverb over everything. Not live: it goes to the DR-880 through a user place and Send changes.',
    }),
    recordObject('gfxs', {
      key: 'gfx', page: 'Guitar effects', icon: '♪', label: 'Guitar effect', size: S.GFX_SIZE, init: S.firstGfx, params: GFX_PARAMS, cols: 3,
      patchKinds: ['effect'], toCommon: T.gfxToCommon, fromCommon: T.gfxFromCommon,
      note: 'The effects of the guitar input. Not live: it goes to the DR-880 through a user place and Send changes.',
    }),
    {
      key: 'system', page: 'System', icon: '⚙', label: 'System', size: M.bodySize('sys'), init: S.initSystem, notLive: true, fetchOnOpen: false, cols: 3,
      fetch: async (api) => { api.g.loadedKeys?.delete?.('system'); return (await readMemory(api, ['sys'])).copy.sys; },
      params: SYSTEM_PARAMS, layout: own(['Output', 'MIDI', 'Panel', 'Metronome', 'Power on', 'Foot switches']), name: () => '',
      note: 'Read it first (Get): changes made before that are not kept. The 80 favorites are on the Pattern list page.',
      actions: [SEND],
    },
    {
      key: 'memory', page: 'Memory', icon: '▤', label: 'Whole memory', init: () => packMemory({}), params: FACTS, cols: 2, notLive: true, fetchOnOpen: false, name: () => '',
      fetch: async (api) => { const st = await readMemory(api); return packMemory(S.bodies(st.copy)); },
      note: 'All patterns, songs, kits, effects and settings, as read. Save it in the Branch Library before big changes.',
      actions: [
        { label: 'Replace everything on the DR-880', title: 'Send this memory: it replaces the parts it holds', run: (api) => replaceAll(api, unpackMemory(api.data), 'Replace everything', `Replaces on the DR-880: ${memoryTitle(api.data).toLowerCase()}.`) },
        { label: 'Put back', title: 'Send what the DR-880 had before the last send from here', run: putBack },
      ],
      toSyx: (d, ctx) => M.dumpMessages(unpackMemory(d), dev(ctx)),
      fromSyx: (msgs) => { const { files } = M.filesOf(msgs); return Object.keys(files).length ? packMemory(files) : null; },
      toCommon: (d) => T.memoryToCommon(d, memoryTitle(d)), fromCommon: (c, base) => T.memoryFromCommon(c, base, () => packMemory({})),
    },
  ],
  requests: M.FILES.map((f) => ({ label: f.label, bytes: (ctx) => M.askFile(f.key, dev(ctx)), needs: 'reply' })),
  fullDump: ALL.map(step),
  midiNotes: [
    'Notes 35-97 (not 43, 47, 88) on MIDI Ch.Drum play the kit\'s 60 instruments; notes on MIDI Ch.Bass play the bass tone.',
    'Bank Select 0 (preset) or 1 (user) and Program Change 0-99 on MIDI Ch.Drum choose the kit.',
    'Start, Stop, Continue and MIDI clock run it with Sync Mode on MIDI or AUTO; REMOTE takes Start and Stop only.',
    'SysEx is taken and sent only on the BULK LOAD page (and sent from BULK DUMP).',
  ],
};
export const firmware = S.firmware;
export default withFirmware(def, firmware, ['kit']);
export const _test = { KIT_PARAMS, GFX_PARAMS, SYSTEM_PARAMS, simulate, libraryItems, pending, take, record, selectKit, memoryTitle, seconds };
