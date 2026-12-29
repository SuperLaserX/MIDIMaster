// Roland Lucina AX-09 (2010). Everything here is from its own program (OS 1.10, SH-2A), run in an emulator (tools/roland/sn/ax09.mjs): the MIDI messages it
// takes, the backup it writes and loads, the names, ranges and texts of its values (roland-ax09-data.js); docs/devices/roland-ax09.md.
// The tone names, the bank of the special tones and the places on the panel are from the Owner's Manual.
//
// It takes MIDI on its USB socket only (the MIDI socket sends). Its OS has a whole set of SysEx messages, but the switch that lets them in is never set: it
// answers nothing. So tones and their controls go out as program and control changes; favorites and settings are in its backup on a USB memory.
import { downloadBlob, pickFiles } from '../../core/ui/dom.js';
import { FAVORITE, SYSTEM } from './roland-ax09-data.js';
import * as F from './roland-ax09-file.js';

const upTo = (n) => Array.from({ length: n }, (_, i) => i), ch = (ctx) => (ctx?.channel ?? 0) & 15, plus = (v) => (v > 0 ? `+${v}` : String(v));
const groups = (list) => list.map((group) => ({ group })), NO_CURVE = { envelope: false };
const ONOFF = [[0, 'OFF'], [1, 'ON']], PEDAL = [[0, 'Off'], [127, 'On']];
const TONE_LIST = upTo(F.TONES).map((n) => [n, F.toneName(n)]), REGULAR_LIST = TONE_LIST.slice(0, F.REGULAR);

// ---------------------------------------------------------------- the tone that plays: what the AX-09 takes on its channel
const TONE_AT = 0, CCS = [
  ['level', 'Level', 'Level', 7, 100], ['pan', 'Pan', 'Level', 10, 64], ['expr', 'Expression', 'Level', 11, 127], ['reverb', 'Reverb', 'Level', 91, 64], ['chorus', 'Chorus', 'Level', 93, 0],
  ['cutoff', 'Cutoff', 'Sound', 74, 64], ['reso', 'Resonance', 'Sound', 71, 64], ['attack', 'Attack time', 'Sound', 73, 64], ['decay', 'Decay time', 'Sound', 75, 64], ['release', 'Release time', 'Sound', 72, 64],
  ['porta', 'Portamento', 'Portamento', 65, 0, PEDAL], ['ptime', 'Portamento time', 'Portamento', 5, 50], ['legato', 'Legato', 'Portamento', 68, 0, PEDAL],
  ['mod', 'Modulation', 'Controllers', 1, 0], ['cc2', 'CC 2 (breath)', 'Controllers', 2, 0], ['cc4', 'CC 4 (foot)', 'Controllers', 4, 0], ['cc16', 'CC 16', 'Controllers', 16, 0],
  ['hold', 'Hold', 'Pedals', 64, 0, PEDAL], ['sost', 'Sostenuto', 'Pedals', 66, 0, PEDAL], ['soft', 'Soft', 'Pedals', 67, 0, PEDAL], ['hold2', 'Hold 2', 'Pedals', 69, 0, PEDAL],
];
const OFFSET = new Set(['cutoff', 'reso', 'attack', 'decay', 'release', 'pan']), TONE_SIZE = 1 + CCS.length, toneMsgs = (n, c) => { const [msb, lsb, pc] = F.bankOf(n); return [[0xb0 | c, 0, msb], [0xb0 | c, 32, lsb], [0xc0 | c, pc]]; };
const CC_HELP = { mod: 'Vibrato. For Violin and Trombone it is the expression.', cc2: 'What it changes depends on the tone.', cc4: 'What it changes depends on the tone.', cc16: 'What it changes depends on the tone.' };
const TONE = [
  { key: 'tone', label: 'Tone', group: 'Tone', offset: TONE_AT, min: 0, max: F.TONES - 1, options: TONE_LIST, control: 'list', help: 'The number is the one the AX-09 shows.' },
  ...CCS.map(([key, label, group, cc, , options], i) => ({ key, label, group, cc, offset: 1 + i, min: 0, max: 127, ...(options ? { options } : { control: 'knob' }), ...(OFFSET.has(key) ? { bias: 64, min: -64, max: 63, format: plus } : {}), help: `${CC_HELP[key] ? `${CC_HELP[key]} ` : ''}CC ${cc}.` })),
];
const ccAt = Object.fromEntries(CCS.map(([key], i) => [key, 1 + i])), initTone = () => Uint8Array.from([0, ...CCS.map((x) => x[4])]);
const sendTone = (d, ctx) => [...toneMsgs(d[TONE_AT], ch(ctx)), ...CCS.map(([, , , cc], i) => [0xb0 | ch(ctx), cc, d[1 + i] & 127])];
// what a favorite holds beside its tone, and the control that sets the same while a tone plays
const SAME = [['porta', 3], ['ptime', 4], ['level', 5], ['reverb', 6], ['release', 7], ['attack', 8], ['cutoff', 9], ['reso', 10]];

// ---------------------------------------------------------------- favorites and settings: the values of the OS's own table
const LABELS = {
  'Favorite Portament Switch': 'Portamento', 'Favorite Portament Time': 'Portamento time', 'Favorite Level': 'Level', 'Favorite Reverb Send Level': 'Reverb send', 'Favorite Release Time Offset': 'Release time',
  'Favorite Attack Time Offset': 'Attack time', 'Favorite Cutoff': 'Cutoff', 'Favorite Resonance': 'Resonance',
};
/** One row of the table as a parameter. more: what the editor adds (group, section, label, texts). */
function param(row, key, base, more = {}) {
  const [name, , , , zero, min, max, , look] = row, p = { key, label: LABELS[name] ?? name, ...F.placeOf(row, base) };
  if (Array.isArray(look)) return { ...p, min, max, ...(look.length > 100 ? { control: 'knob', format: (v) => look[v - min] ?? '', parse: (t) => { const i = look.findIndex((x) => x.toLowerCase() === t.trim().toLowerCase()); return i < 0 ? null : min + i; } } : { control: look.length > 4 ? 'list' : undefined, options: look.map((t, i) => [min + i, t]) }), ...more };
  if (look === 'cent') return { ...p, bias: zero, min: min - zero, max: max - zero, control: 'knob', format: (v) => `${(v / 10).toFixed(1)} cent`, parse: (t) => { const v = parseFloat(t); return Number.isFinite(v) ? Math.round(v * 10) : null; }, ...more };
  return { ...p, ...(zero ? { bias: zero, format: plus } : {}), min: min - zero, max: max - zero, control: 'knob', ...more };
}
const favTitle = (i) => `Favorite ${i + 1}`;
const FAVS = upTo(F.FAVORITES).flatMap((i) => [
  { key: `f${i}.tone`, label: 'Tone', group: favTitle(i), section: `f${i}`, offset: F.FAV * i, min: 0, max: F.ELSE + 2 ** 21 - 1, control: 'list', options: REGULAR_LIST, get: (d) => F.favoriteTone(d, i), set: (d, v) => F.setFavoriteTone(d, i, v),
    dynamic: (d) => { const n = F.favoriteTone(d, i); return { options: n < F.REGULAR ? REGULAR_LIST : [...REGULAR_LIST, [n, n < F.TONES ? F.toneName(n) : F.elseName(n)]] }; }, help: 'The number is the one the AX-09 shows. A favorite holds a regular tone, not a special one.' },
  ...FAVORITE.slice(3).map((row, k) => param(row, `f${i}.${SAME[k][0]}`, F.FAV * i, { group: favTitle(i), section: `f${i}` })),
]);

const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
// [name in the table, its number among those of the same name, group, label, more]
const PAGE = [
  ['Master Tune', 0, 'Tuning', 'Master tune'], ['Master Key Shift', 0, 'Tuning', 'Master key shift', { unit: 'st' }], ['Master Level', 0, 'Output', 'Master level'], ['Output Gain', 0, 'Output', 'Output gain', { control: 'knob', options: undefined, format: (v) => plus(v - 12), parse: (t) => { const v = Number.parseInt(t, 10); return Number.isFinite(v) ? v + 12 : null; } }],
  ['Scale Tune Switch', 0, 'Scale', 'Scale tune'], ['Patch Scale Tune Type', 0, 'Scale', 'Type'], ...NOTES.map((n) => [`Patch Scale Tune for ${n}`, 0, 'Scale', n, { unit: 'cent' }]),
  ['Keyboard Velocity', 0, 'Keyboard', 'Velocity', { help: 'REAL: as hard as you play. A number: always this velocity.' }], ['Keyboard Velocity Sens', 0, 'Keyboard', 'Velocity sensitivity'], ['Bender Range (System)', 0, 'Keyboard', 'Bender range', { unit: 'st' }],
  ['Modulation Bar Asgn', 0, 'Controllers', 'Modulation bar'], ['Hold Pedal Polarity', 0, 'Controllers', 'Pedal polarity'],
  ['Beam Assign', 0, 'D Beam', 'Assign'], ['Beam Sens', 0, 'D Beam', 'Sensitivity'], ['Beam Range Lower', 0, 'D Beam', 'Range lower'], ['Beam Range Upper', 0, 'D Beam', 'Range upper'],
  ['Kbd Patch Rx/Tx Channel', 0, 'MIDI', 'Channel', { help: 'It plays what comes on this channel. Select the same one in the editor.' }],
  ['Patch Transmit Channel', 0, 'MIDI', 'Transmit channel', { help: 'RX-CH: the channel above.' }],
  ['Local Switch', 0, 'MIDI', 'Local', { help: 'The AX-09 sets this to ON when you switch it on.' }], ['Receive Program Change', 0, 'MIDI', 'Receive program change'], ['Receive Bank Select', 0, 'MIDI', 'Receive bank select'],
  ['Transmit Program Change Switch', 0, 'MIDI', 'Transmit program change'], ['Transmit Bank Select Switch', 0, 'MIDI', 'Transmit bank select'], ['Transmit Active Sensing', 0, 'MIDI', 'Transmit active sensing'],
  ['USB-MIDI Driver Type', 0, 'MIDI', 'USB driver', { help: 'VENDER: the computer needs the driver from Roland.' }],
  ['Receive Exclusive', 0, 'MIDI', 'Receive exclusive', { help: 'Without effect in OS 1.10: it takes no SysEx either way.' }], ['Device ID', 0, 'MIDI', 'Device ID', { help: 'Only for SysEx, which OS 1.10 does not take.' }],
  ['Player Style', 0, 'Audio player', 'Play'], ['Count Mode', 1, 'Count', 'Mode'], ['Count Mode', 0, 'Count', 'Tempo'], ['Count Beat', 0, 'Count', 'Beat'], ['Count Mode', 2, 'Count', 'Sound', { help: '1 Electronic metronome, 2 Mechanical metronome, 3 Pulse, 4 Beep, 5 Cowbell, 6 Stick.' }], ['Count Volume Level', 0, 'Count', 'Level'],
];
const TABS = [['sound', 'Sound', ['Tuning', 'Output', 'Scale']], ['play', 'Playing', ['Keyboard', 'Controllers', 'D Beam', 'Audio player', 'Count']], ['midi', 'MIDI', ['MIDI']]];
const SETTINGS = PAGE.map(([name, nth, group, label, more = {}]) => {
  const at = SYSTEM.map((r, i) => [r, i]).filter(([r]) => r[0] === name)[nth]; return param(at[0], `s${at[1]}`, 0, { label, group, section: TABS.find((t) => t[2].includes(group))[0], ...more });
});

// ---------------------------------------------------------------- the backup in use, one for each open editor
const inUse = new WeakMap(), baseOf = (g) => inUse.get(g) ?? null;
function openBytes(g, bytes) {
  const d = Uint8Array.from(bytes); if (!F.isFile(d)) throw new Error('This is not a backup of the AX-09 (AX09.SVD, 476 bytes).');
  inUse.set(g, d); g.setObjectData('favorites', F.favoritesOf(d)); g.setObjectData('setup', F.systemOf(d)); return d;
}
const OPENED = 'The backup is open: 12 favorites and the settings.';
const openFile = async (api) => { const [f] = await (api.pickFiles ?? pickFiles)('.svd', false) ?? []; if (!f) return; openBytes(api.g, new Uint8Array(await f.arrayBuffer())); api.toast(OPENED, 'good', 3000); };
const NONE = 'Open a backup of your AX-09 first. The new file keeps what the editor does not know.';
function saveFile(api) {
  const g = api.g, base = baseOf(g); if (!base) { api.toast(NONE, 'warn', 6000); return null; }
  const now = (k, was) => g.objectData?.[k] ?? was, d = F.withParts(base, { favorites: now('favorites', F.favoritesOf(base)), system: now('setup', F.systemOf(base)) });
  (api.download ?? downloadBlob)(d, F.NAME); inUse.set(g, d); api.toast(`Copy it to ${F.PATH} on the USB memory. Then load it in the utility mode of the AX-09 with TONE [4].`, 'info', 9000); return d;
}
const FILE_ACTIONS = [
  { label: 'Open backup', title: `${F.PATH} on the USB memory: favorites and settings together`, run: openFile },
  { label: 'Save backup', title: 'One new AX09.SVD with the favorites and the settings as they are here', run: saveFile },
];
const favorites = (g) => { const d = g.objectData?.favorites; return d ? Uint8Array.from(d) : F.makeFavorites(); };
const pick = async (api, title, ok) => { const d = favorites(api.g), r = await api.form(title, [{ key: 'n', label: 'Favorite', type: 'select', value: '0', options: upTo(F.FAVORITES).map((i) => { const n = F.favoriteTone(d, i); return { value: String(i), label: `${i + 1}: ${n < F.TONES ? F.toneName(n) : F.elseName(n)}` }; }) }], ok); return r ? { d, i: Number(r.n) } : null; };
/** The values of a favorite as the Tone page has them. */
export function toTone(d, i, was = initTone()) { const t = Uint8Array.from(was); t[TONE_AT] = Math.min(F.favoriteTone(d, i), F.TONES - 1); for (const [key, k] of SAME) { const v = F.read(d, FAVORITE[k], F.FAV * i); t[ccAt[key]] = key === 'porta' ? (v ? 127 : 0) : v; } return t; }
export function fromTone(t, d, i) { F.setFavoriteTone(d, i, t[TONE_AT]); for (const [key, k] of SAME) F.write(d, FAVORITE[k], key === 'porta' ? (t[ccAt.porta] >= 64 ? 1 : 0) : t[ccAt[key]], F.FAV * i); return d; }
async function fromFavorite(api) {
  const x = await pick(api, 'Play a favorite', 'Play'); if (!x) return; if (F.favoriteTone(x.d, x.i) >= F.TONES) { api.toast('Its tone is not in the list.', 'warn'); return; }
  const t = toTone(x.d, x.i, api.data); api.setData(t); for (const m of sendTone(t, api.ctx)) await api.send(m);
}
async function toFavorite(api) {
  if (api.data[TONE_AT] >= F.REGULAR) { api.toast('A favorite cannot hold a special tone. Select a regular tone first.', 'warn', 5000); return; }
  const x = await pick(api, 'Put into a favorite', 'Put in'); if (!x) return; api.g.setObjectData('favorites', fromTone(api.data, x.d, x.i));
  api.toast(`${favTitle(x.i)} has this tone and its values. It is on the Favorites page: save the backup there.`, 'good', 5000);
}

// ---------------------------------------------------------------- pages
const tone = {
  key: 'tone', page: 'Tone', icon: '♪', label: 'Tone', size: TONE_SIZE, init: initTone, params: TONE, cols: 4, mainlib: false, name: (d) => F.toneName(d[TONE_AT]),
  layout: groups(['Tone', 'Level', 'Sound', 'Portamento', 'Controllers', 'Pedals']), groupInfo: { Sound: NO_CURVE },
  sendParam: (p, v, d, ctx) => (p.key === 'tone' ? toneMsgs(d[TONE_AT], ch(ctx)) : [0xb0 | ch(ctx), p.cc, d[p.offset] & 127]),
  sendAll: { label: 'Send all', title: 'The tone and all values of this page', memory: false, build: sendTone },
  note: 'What the AX-09 plays now. It sends nothing back, so this page shows what the editor sent last.',
  actions: [
    { label: 'Play a favorite', title: 'One of the Favorites page, with its values', run: fromFavorite },
    { label: 'Put into a favorite', title: 'This tone, its level, reverb, portamento, cutoff, resonance, attack and release', run: toFavorite },
  ],
};
const favs = {
  key: 'favorites', page: 'Favorites', icon: '★', label: 'Favorites', size: F.FAV * F.FAVORITES, init: () => F.makeFavorites(), notLive: true, params: FAVS, cols: 3, mainlib: false, generator: false, name: () => '',
  sections: upTo(F.FAVORITES).map((i) => ({ key: `f${i}`, label: String(i + 1), title: favTitle(i) })), layout: groups(upTo(F.FAVORITES).map(favTitle)), groupInfo: Object.fromEntries(upTo(F.FAVORITES).map((i) => [favTitle(i), NO_CURVE])),
  note: 'The AX-09 takes favorites only from a backup on a USB memory. A restore replaces all 12 favorites and the settings.', actions: FILE_ACTIONS,
};
const setup = {
  key: 'setup', page: 'System', icon: '⚙', label: 'System', size: F.SYS, init: F.makeSystem, notLive: true, params: SETTINGS, cols: 4, mainlib: false, generator: false, name: () => '',
  sections: TABS.map(([key, label]) => ({ key, label })), layout: groups([...new Set(TABS.flatMap((t) => t[2]))]).map((l) => (l.group === 'Scale' ? { ...l, wide: true } : l)), note: 'In the same backup as the favorites. A restore replaces both.', actions: FILE_ACTIONS,
};

/** Demo mode: an AX-09 as its OS takes the messages. It answers nothing. */
export function simulate(o = {}) {
  const st = { channel: o.channel ?? 0, bank: [F.BANK, 0], tone: 0, cc: {}, bend: 0, held: new Set() };
  return { state: st, handle(b) {
    const s = b[0] & 0xf0; if (b[0] >= 0xf0 || (b[0] & 15) !== st.channel) return null;
    if (s === 0xb0) { if (b[1] === 0) st.bank[0] = b[2]; else if (b[1] === 32) st.bank[1] = b[2]; else if (CCS.some((c) => c[3] === b[1])) st.cc[b[1]] = b[2]; else if (b[1] >= 120) st.held.clear(); }
    else if (s === 0xc0) { const n = F.toneOf(...st.bank, b[1]); if (n < F.TONES) st.tone = n; }
    else if (s === 0x90 && b[2]) st.held.add(b[1]); else if (s === 0x80 || s === 0x90) st.held.delete(b[1]); else if (s === 0xe0) st.bend = b[1] + b[2] * 128 - 8192;
    return null;
  } };
}
const demoFile = () => F.makeFile({ system: F.makeSystem(), favorites: F.makeFavorites((i) => (i * 13) % F.TONES) });
function describe(raw) {
  if (!raw?.length) return null; const s = raw[0] & 0xf0, c = s === 0xb0 && CCS.find((x) => x[3] === raw[1]);
  return c ? `AX-09 ${c[1]} ${raw[2]}` : null;
}
const link = ({ output = '' } = {}) => ({ key: 'usb', label: `USB ("${output}")`, short: 'USB', can: ['cc', 'pc', 'notes', 'bend'], note: 'The AX-09 takes notes, tones and control changes, and answers nothing.' });

const def = {
  coverage: 'Plays all 150 tones and 21 of their controls over USB. Edits the 12 favorites and every system setting in the backup that the AX-09 writes to a USB memory: it takes none of them over MIDI. Checked with its OS 1.10 in an emulator, not on a unit.',
  deviceId: false, minGap: 5, simulate, link, describe, linkNeeds: { reply: 'an answer, which the AX-09 never gives', sysex: 'SysEx, which the AX-09 does not take' }, ports: { output: /AX-?09|lucina/i },
  unitSetup: [
    { name: 'USB COMPUTER', value: 'connected to this computer', where: 'the socket of the AX-09', need: 'playing its tones from here.', more: 'Its MIDI socket only sends.' },
    { name: 'Backup', value: 'to a USB memory', where: 'hold FAVORITE [A], [B] and [WRITE] while you switch it on, then TONE [3]', need: 'its favorites and settings here.', more: `Then move the USB memory to this computer and open ${F.PATH}. TONE [4] loads the new file. Do not press TONE [5]: it is the factory reset.` },
  ],
  isOwn: () => false, isRequest: () => false, recognise: () => false, libraryItems: () => [],
  files: [{
    kind: 'roland-ax09-backup', label: 'AX-09 backup', accept: '.svd', ext: '.SVD',
    identify: (bytes) => (F.isFile(Uint8Array.from(bytes)) ? { name: 'AX-09 backup', notes: '12 favorites and the system settings' } : null), patches: () => [],
    actions: [{ label: 'Open', title: 'On the pages Favorites and System', run: async (api, e) => { openBytes(api.g, e.bytes); api.toast(OPENED, 'good', 3000); } }],
  }],
  objects: [tone, favs, setup],
  midiNotes: ['MIDI IN is the USB socket only. The MIDI OUT socket sends notes and controllers, and V-LINK.', 'One channel for everything (System, MIDI).', 'Regular tones: bank select 87 / 0, programs 1 to 128, and 87 / 1, programs 1 to 16. Special tones: 87 / 64, programs 1 to 6.', 'It takes no SysEx and answers no request.'],
};
export default def;
export const _test = { TONE, CCS, FAVS, SETTINGS, SAME, toneMsgs, sendTone, initTone, openBytes, openFile, saveFile, fromFavorite, toFavorite, baseOf, demoFile, simulate, link };
