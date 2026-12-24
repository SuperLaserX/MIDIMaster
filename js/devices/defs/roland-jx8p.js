// Roland JX-8P: tones and the patch being played. From the unit's own operating system (3.1 and 2.1), run in an emulator;
// docs/devices/roland-jx8p.md. The tone itself is in roland-jx-tone.js.
//
// - Each setting has its own message (IPR), the whole tone another (APR); a third stores the tone being played.
// - The unit answers no request and has no bulk dump. A tone chosen on its panel is sent, with its place before it: that is how
//   its memory is read. A patch can only be stored on the panel.
import { compatibleIds } from '../../core/mainlib/compatible.js';
import { firmwarePresets, withFirmware } from './firmware-presets.js';
import { programList } from '../generic/program-list.js';
import * as T from './roland-jx-tone.js';

const { G, upTo, TONE } = T, NAME = 'JX-8P';
const PATCH = 9, TONES = 32, CTONE = 0x20, CPATCH = 0x30;
const PG = { tone: 'Tone', key: 'Key mode', porta: 'Portamento', bend: 'Bender', after: 'Aftertouch' };
const BANKS = [[0, 'Internal'], [1, 'Cartridge'], [2, 'Preset 1-32'], [3, 'Preset 33-64']];
/** The unit's own number of a bank (patch setting 8), by its place in the program changes; and back. */
const UNIT = [1, 0, 2, 3];
const BUTTON = ['I (internal)', 'C (cartridge)', 'P (preset)', 'P (preset) until P has a - before it'];
const label = (b, i) => `${['I', 'C', 'P', '-P'][b]}${i + 1}`;
const chOf = (ctx) => (ctx?.channel ?? 0) & 15;

// ------------------------------------------------------------------ messages
const head = (op, ch, level) => [0xf0, 0x41, op, ch & 15, 0x21, level, 1];
export const iprMsg = (ch, level, ...pairs) => [...head(0x36, ch, level), ...pairs, 0xf7];
export const aprMsg = (ch, d) => [...head(0x35, ch, d.length === TONE ? CTONE : CPATCH), ...d, 0xf7];
/** Store the tone being played: 0-31 internal, 32-63 cartridge. */
export const writeMsg = (ch, n) => [...head(0x34, ch, CTONE), 0, n, 2, 0xf7];
/** Twice: once in about a hundred times the unit reads the old tone back instead of storing the new one. */
export const storeMsgs = (ch, n, d) => [aprMsg(ch, T.tidyTone(d)), writeMsg(ch, n), aprMsg(ch, T.tidyTone(d)), writeMsg(ch, n)];
export const isOwn = (b) => b?.[0] === 0xf0 && b[1] === 0x41 && b[4] === 0x21 && b.length > 7;
/** {op: 'apr', kind, data} | {op: 'ipr', kind, changes: [[n, v]]} | {op: 'write', to} | null */
export function parse(b) {
  if (!isOwn(b) || b.at?.(-1) !== 0xf7 || b[6] !== 1) return null;
  const body = Array.from(b.slice(7, -1)), kind = { [CTONE]: 'tone', [CPATCH]: 'patch' }[b[5]];
  if (!kind || body.some((v) => v > 127)) return null;
  if (b[2] === 0x35) return body.length === (kind === 'tone' ? TONE : PATCH) ? { op: 'apr', kind, data: kind === 'tone' ? T.tidyTone(body) : tidyPatch(body) } : null;
  if (b[2] === 0x36) return body.length && body.length % 2 === 0 ? { op: 'ipr', kind, changes: upTo(body.length / 2).map((i) => [body[2 * i], body[2 * i + 1]]) } : null;
  if (b[2] === 0x34 && kind === 'tone' && body.length === 3 && body[0] === 0 && body[2] === 2 && body[1] < 64) return { op: 'write', to: body[1] };
  return null;
}

// ------------------------------------------------------------------ the patch being played
const toneOf = (d) => 32 * UNIT.indexOf(d[8] & 3) + (d[7] & 31);
/** Portamento on takes the two-voice POLY, off the other one, as the panel does. */
const ASSIGN = [[0, 'Poly 1'], [4, 'Poly 2'], [1, 'Unison 1'], [5, 'Unison 2'], [2, 'Solo 1'], [6, 'Solo 2']];
function tidyPatch(d) {
  const o = Uint8Array.from({ length: PATCH }, (_, i) => (d[i] ?? 0) & 127);
  o[0] &= 0x60; o[2] = o[2] ? 127 : 0; if (!ASSIGN.some(([v]) => v === o[3])) o[3] = 0; if (![0, 1, 2, 4].includes(o[4])) o[4] = 0; o[7] &= 31; o[8] &= 3;
  return o;
}
const initPatch = () => Uint8Array.from([0, 20, 0, 0, 0, 0, 70, 0, 1]);
const fader = (key, text, group, offset, help, more = {}) => ({ key, label: text, group, offset, size: 1, min: 0, max: 127, control: 'fader', help, ...more });
const PATCH_PARAMS = [
  { key: 'tone', label: 'TONE', group: PG.tone, offset: 7, size: 1, ...programList({ object: 'tone', count: 128, label: (v) => `${label(v >> 5, v & 31)}${v > 63 ? ` ${T.PRESET_NAMES[v - 64]}` : ''}`, slot: (v) => (v > 63 ? null : [v >> 5, v & 31]) }), get: toneOf, set: (d, v) => { d[7] = v & 31; d[8] = UNIT[v >> 5 & 3]; }, help: 'I internal, C cartridge, P presets 1-32, -P presets 33-64. Choosing one loads it on the JX-8P.' },
  { key: 'assign', label: 'KEY MODE', group: PG.key, offset: 3, size: 1, options: ASSIGN, help: 'Unison 2: the second voice an octave lower. Solo 1: one voice. Solo 2: all six voices on one key.' },
  fader('detune', 'UNISON DETUNE', PG.key, 6, 'How far the voices of a unison are apart.', { format: T.fineText }),
  { key: 'porta', label: 'PORTAMENTO', group: PG.porta, offset: 2, size: 1, options: [[0, 'OFF'], [1, 'ON']], get: (d) => (d[2] ? 1 : 0), set: (d, v) => { d[2] = v ? 127 : 0; if (v && d[3] === 0) d[3] = 4; else if (!v && d[3] === 4) d[3] = 0; }, help: 'Switching it on takes Poly 2 in place of Poly 1, as on the panel.' },
  fader('portaTime', 'TIME', PG.porta, 1, 'The portamento time.'),
  { key: 'bend', label: 'BEND RANGE', group: PG.bend, offset: 0, size: 1, shift: 5, bits: 2, options: [[0, '2'], [1, '3'], [2, '4'], [3, '7']], help: 'In semitones.' },
  fader('bendLfo', 'LFO DEPTH', PG.bend, 5, 'How much LFO the bender pushed away from you, or the modulation controller, adds. BEND LFO on the display.'),
  { key: 'after', label: 'AFTERTOUCH', group: PG.after, offset: 4, size: 1, options: [[0, 'OFF'], [1, 'Vibrato'], [2, 'Brilliance'], [4, 'Volume']], help: 'What pressing harder on a held key does.' },
];

// ------------------------------------------------------------------ reading: a tone chosen on the panel is sent
const states = new WeakMap();
/** copies: the tones the unit sent (or got from here), by bank, with holes. */
const stateOf = (x) => { const key = x?.loadedKeys ?? x?.loaded ?? x; if (!states.has(key)) states.set(key, { copies: new Map(), waiting: null }); return states.get(key); };
const copyOf = (x, b) => stateOf(x).copies.get(b);
const keep = (x, b, i, d) => { const s = stateOf(x); if (!s.copies.has(b)) s.copies.set(b, new Array(TONES).fill(null)); s.copies.get(b)[i] = d; };

/** Follows the unit's messages: gives (bank, number, tone) for each tone it sends; bank or number null while unknown. */
function follower(onTone) {
  let bank = null, at = null;
  return (raw) => {
    const x = parse(raw);
    if (x?.op === 'ipr' && x.kind === 'patch') for (const [n, v] of x.changes) { if (n === 8) { bank = UNIT.indexOf(v & 3); at = null; } else if (n === 7) at = v & 31; }
    else if (x?.op === 'apr' && x.kind === 'tone') { onTone(bank, at, x.data); at = null; }
  };
}
/** One listener at a time; done(got) ends it. */
function hear(api, { say, demo, first, next, none, onTone }) {
  const tr = api.g?.transport, s = stateOf(api.g);
  if (!tr?.on) return Promise.reject(new Error('No MIDI input is open.'));
  if (s.waiting) return Promise.reject(new Error(`Already listening to the ${NAME}. ${s.waiting}`));
  s.waiting = say; api.toast?.(say, 'info', 20000);
  return new Promise((resolve, reject) => {
    let off = null, timer = null, some = false;
    const end = (f, v) => { clearTimeout(timer); off?.(); s.waiting = null; f(v); };
    const wait = (ms) => { clearTimeout(timer); timer = setTimeout(() => (some ? end(resolve) : end(reject, new Error(none))), ms); timer.unref?.(); };
    const follow = follower((b, i, d) => { const r = onTone(b, i, d); if (r === null) return; some = true; if (r) end(resolve); else wait(next); });
    wait(first); off = tr.on('sysex', follow);
    if (tr.sim?.panel && typeof tr._reply === 'function') tr.sim.panel(...demo).forEach((m) => tr._reply(m, 40)); // demo mode: as if the buttons were pressed
  });
}
const SILENT = `Nothing arrived. EXCLUSIVE and P. CHANGE must be ON in the ${NAME}'s MIDI settings.`;
/** The bank button sends the tone chosen now, a tone button only another one: so all 32 come. */
const readSteps = (b) => `press ${BUTTON[b]}, then the tone buttons 1 to 32 one after another`;
async function scan(api, b, onName) {
  const got = new Set();
  await hear(api, {
    say: `On the ${NAME}: ${readSteps(b)}.`, demo: [b], first: 120000, next: 15000, none: SILENT,
    onTone: (bank, i, d) => { if (i === null || (bank ?? b) !== b) return null; keep(api.g, b, i, d); got.add(i); onName?.(i, T.getName(d)); return got.size === TONES; },
  });
  if (got.size < TONES) api.toast?.(`${got.size} of ${TONES} tones arrived. The others were not pressed.`, 'warn', 8000);
}
async function fetchTone(api, b, i) {
  const have = copyOf(api.g, b)?.[i];
  if (have) return Uint8Array.from(have);
  let out = null;
  await hear(api, {
    say: `On the ${NAME}: press ${BUTTON[b]}, then tone ${i + 1}.`, demo: [b, i], first: 60000, next: 60000, none: SILENT,
    onTone: (bank, n, d) => { if (n !== i || (bank ?? b) !== b) return null; keep(api.g, b, i, d); out = d; return true; },
  });
  return Uint8Array.from(out);
}
async function fetchPlaying(api, kind) {
  if (kind === 'tone') {
    let out = null;
    await hear(api, { say: `Choose a tone on the ${NAME} now: it sends it.`, demo: ['now'], first: 60000, next: 60000, none: SILENT, onTone: (_b, _i, d) => { out = d; return true; } });
    return out;
  }
  const tr = api.g?.transport;
  if (!tr?.on) throw new Error('No MIDI input is open.');
  api.toast?.(`Choose a patch on the ${NAME} now: it sends it.`, 'info', 15000);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { off(); reject(new Error(SILENT)); }, 60000); timer.unref?.();
    const off = tr.on('sysex', (raw) => { const x = parse(raw); if (x?.op === 'apr' && x.kind === 'patch') { clearTimeout(timer); off(); resolve(x.data); } });
    if (tr.sim?.panelPatch && typeof tr._reply === 'function') tr._reply(tr.sim.panelPatch(), 100);
  });
}

// ------------------------------------------------------------------ pages
const fw = firmwarePresets({ id: 'roland-jx8p', unit: NAME, what: 'preset tones', why: `The ${NAME} sends a preset only when it is chosen on its panel.`, file: `the ${NAME}'s program EPROM (ROM A, 16 KB)`, size: T.PRESETS * TONE, find: T.findPresets });
const preset = (n) => { const t = fw.tables(); return t ? T.tidyTone(t.subarray(TONE * n, TONE * n + TONE)) : null; };
const receive = (kind, size, tidy) => (raw, d) => {
  const x = parse(raw);
  if (!x || x.kind !== kind) return null;
  if (x.op === 'apr') return x.data;
  const mine = x.op === 'ipr' ? x.changes.filter(([n]) => n < size) : [];
  if (!mine.length) return null;
  const out = Uint8Array.from(d);
  for (const [n, v] of mine) out[n] = v;
  return tidy(out);
};
const fromSyx = (kind) => (msgs) => { for (const m of msgs) { const x = parse(m); if (x?.op === 'apr' && x.kind === kind) return x.data; } return null; };
const whole = (d, ctx) => aprMsg(chOf(ctx), d);

const tone = {
  key: 'tone', page: 'Tone', icon: '◆', label: 'Tone', size: TONE, init: T.initTone, name: T.getName, params: T.PARAMS, cols: 3, layout: T.PG800, autoLoad: false, fetchOnOpen: false, generator: true,
  groupInfo: T.GROUP_INFO,
  note: 'Every change is heard at once and stays out of the memory until you store it.',
  fetch: (api) => fetchPlaying(api, 'tone'),
  sendParam: (p, _v, d, ctx) => iprMsg(chOf(ctx), CTONE, p.offset, d[p.offset]),
  sendAll: { label: 'Send', title: `Play it on the ${NAME} without storing it`, build: whole },
  receive: receive('tone', TONE, T.tidyTone), toSyx: whole, fromSyx: fromSyx('tone'),
  nameField: { length: T.NAME, chars: T.CHARS, get: (d) => T.getName(d), set: (d, t) => T.setName(d, t), send: whole, help: 'Up to 10 capital letters, numbers, spaces and - . * / \\' },
  slots: {
    label: 'Tones', count: TONES, banks: BANKS, slotLabel: label, name: T.getName, namesOnOpen: false, needs: 'reply', storeNeeds: 'sysex', recallNeeds: 'channel',
    writable: (b) => b < 2,
    names: (b, ctx) => (b > 1 ? T.PRESET_NAMES.slice(32 * (b - 2), 32 * (b - 1)) : copyOf(ctx, b)?.map((d) => (d ? T.getName(d) : '')) ?? null),
    scanBank: (api, b, onName) => (b > 1 ? T.PRESET_NAMES.slice(32 * (b - 2), 32 * (b - 1)).forEach((n, i) => onName(i, n)) : scan(api, b, onName)),
    scanNote: (b) => (b > 1 ? 'The names of the presets are known.' : `After this, on the ${NAME}: ${readSteps(b)}.`),
    fetch: async (api, b, i) => (b > 1 && preset(32 * (b - 2) + i)) || fetchTone(api, b, i),
    recall: (b, i, ctx) => [0xc0 | chOf(ctx), 32 * b + i],
    store: (b, i, ctx, d) => { if (b > 1) return null; keep(ctx, b, i, T.tidyTone(d)); return storeMsgs(chOf(ctx), 32 * b + i, d); },
    storeQuestion: (b, i) => `This replaces tone ${label(b, i)} on the ${NAME}. ${b ? 'The PROTECT switch of the cartridge' : 'The memory protect switch on its back'} must be OFF, or nothing is stored. The display shows WRITTEN TONE.`,
    note: (b) => (b > 1 ? 'Edit: from Load from firmware, or choose the preset on the panel.' : `Read names: ${readSteps(b)}. Each one is kept here with all its settings.`),
  },
  toCommon: T.toCommon, fromCommon: T.fromCommon,
};
const { rows } = T;
const patch = {
  key: 'patch', page: 'Patch', icon: '▤', label: 'Patch', size: PATCH, init: initPatch, name: () => '', params: PATCH_PARAMS, cols: 2, autoLoad: false, fetchOnOpen: false, generator: false, mainlib: false, namesFrom: ['tone'],
  layout: [rows(PG.tone, ['tone']), rows(PG.key, ['assign'], ['detune']), rows(PG.porta, ['porta'], ['portaTime']), rows(PG.bend, ['bend'], ['bendLfo']), rows(PG.after, ['after'])],
  note: `How the tone is played. To keep it, press the patch WRITE button on the ${NAME} and a patch button: it cannot be stored from here.`,
  fetch: (api) => fetchPlaying(api, 'patch'),
  sendParam: (p, _v, d, ctx) => iprMsg(chOf(ctx), CPATCH, ...({ tone: [8, d[8], 7, d[7]], porta: [2, d[2], 3, d[3]] }[p.key] ?? [p.offset, d[p.offset]])),
  sendAll: { label: 'Send', title: `Play it on the ${NAME}; it is not stored`, build: whole },
  receive: receive('patch', PATCH, tidyPatch), toSyx: whole, fromSyx: fromSyx('patch'),
};

// ------------------------------------------------------------------ the unit's side of the messages, for demo mode
function simulate() {
  const WORDS = ['SOFT', 'WIDE', 'SLOW', 'GLASS', 'WARM', 'DEEP', 'THIN', 'DARK'], NOUNS = ['PAD', 'BASS', 'HORN', 'LEAD'];
  const vary = (i) => T.makeTone({ range1: i % 3, wave1: 1 + (i % 3), wave2: 1 + (i >> 1) % 3, fine2: 60 + (i * 5) % 9, mix2: (i * 31) % 128, xmod: i % 7 === 3 ? 1 : 0, cutoff: 30 + (i * 11) % 90, reso: (i * 9) % 80, vcfEnv: (i * 17) % 100, vcfMode: i & 1 ? 3 : 1, env1a: (i % 5) * 12, env1d: 30 + i % 40, env1s: (i * 13) % 100, env2a: (i % 4) * 15, env2r: 10 + (i * 5) % 60, chorus: i % 3 }, `${WORDS[i & 7]} ${NOUNS[i >> 3 & 3]}`);
  const st = { ch: 0, tones: upTo(64).map(vary), tone: vary(0), patch: initPatch() };
  const at = (n) => (n < 64 ? st.tones[n] : preset(n - 64) ?? T.setName(vary(n), T.PRESET_NAMES[n - 64])).slice();
  const load = () => { st.tone = at(toneOf(st.patch)); };
  const pick = (n) => { const first = UNIT[n >> 5] !== st.patch[8]; st.patch[8] = UNIT[n >> 5]; st.patch[7] = n & 31; load(); return [...(first ? [iprMsg(st.ch, CPATCH, 8, st.patch[8])] : []), iprMsg(st.ch, CPATCH, 7, st.patch[7]), aprMsg(st.ch, st.tone)]; };
  const out = (list) => list.map((m) => Uint8Array.from(m));
  return {
    state: st,
    /** ('now'): the tone being played; (bank, number): a tone chosen; (bank): all of a bank. */
    panel: (b, i) => { if (b === 'now') return out([aprMsg(st.ch, st.tone)]); st.patch[8] = UNIT[(b + 1) % 4]; return out(i === undefined ? upTo(TONES).flatMap((n) => pick(32 * b + n)) : pick(32 * b + i)); },
    panelPatch: () => Uint8Array.from(aprMsg(st.ch, st.patch)),
    handle(b) {
      if (b[0] === (0xc0 | st.ch)) { pick(b[1]); return null; }
      const x = parse(b);
      if (!x || b[3] !== st.ch) return null;
      if (x.op === 'write') st.tones[x.to] = st.tone.slice();
      else if (x.op === 'apr') { st[x.kind] = x.data; if (x.kind === 'patch') load(); } else {
        for (const [n, v] of x.changes) if (n < st[x.kind].length) st[x.kind][n] = v;
        st[x.kind] = x.kind === 'tone' ? T.tidyTone(st.tone) : tidyPatch(st.patch);
        if (x.kind === 'patch' && x.changes.some(([n]) => n > 6)) load();
      }
      return null;
    },
  };
}

// ------------------------------------------------------------------ monitor text, library
const place = (n) => label(n >> 5, n & 31);
function describe(raw) {
  if (!isOwn(raw)) return null;
  const x = parse(raw), ch = ` (channel ${(raw[3] & 15) + 1})`;
  if (x?.op === 'apr') return `${NAME} ${x.kind}${x.kind === 'tone' ? ` "${T.getName(x.data).trim()}"` : ''}${ch}`;
  if (x?.op === 'write') return `${NAME}: store the tone in ${place(x.to)}${ch}`;
  if (x) return `${NAME} ${x.changes.map(([n, v]) => { const p = x.kind === 'tone' ? T.PARAMS.find((q) => q.offset === n) : PATCH_PARAMS.find((q) => q.offset === n); return `${x.kind === 'tone' && n < T.NAME ? `name character ${n + 1}` : x.kind === 'patch' && n === 8 ? 'tone bank' : x.kind === 'tone' ? p?.shown ?? `setting ${n}` : p?.label ?? `patch setting ${n}`} ${v}`; }).join(', ')}${ch}`;
  return `${NAME} message${ch}`;
}
/** The tones of a recording with their places; one of a memory goes back with the message that stores it. */
function libraryItems(msgs) {
  const out = [], where = new Map();
  let raw = null, k = 0;
  const follow = follower((b, i, data) => {
    const n = b === null || i === null ? null : 32 * b + i, item = { key: String(k), label: n === null ? 'Tone' : `Tone ${place(n)}`, name: T.getName(data).trim(), object: 'tone', data, msgs: n !== null && n < 64 ? storeMsgs(raw[3] & 15, n, data) : [raw] };
    if (n !== null && where.has(n)) out[where.get(n)] = item; else { if (n !== null) where.set(n, out.length); out.push(item); } // chosen twice: the later one
  });
  for (raw of msgs) {
    const x = parse(raw);
    // a saved store: the tone, then its place
    if (x?.op === 'write') { const last = out.at(-1); if (last?.object === 'tone' && !last.stored) { const data = last.data; out.pop(); if (where.has(x.to)) continue; where.set(x.to, out.length); out.push({ key: String(k), label: `Tone ${place(x.to)}`, name: last.name, object: 'tone', data, msgs: storeMsgs(raw[3] & 15, x.to, data), stored: true }); } } else if (x?.op === 'apr' && x.kind === 'patch') out.push({ key: String(k), label: 'Patch', name: '', object: 'patch', data: x.data, msgs: [raw] }); else follow(raw);
    k++;
  }
  return out;
}
const writes = (msgs) => msgs.map(parse).filter((x) => x?.op === 'write').map((x) => x.to);

const def = {
  simulate,
  coverage: `Edits all 44 settings of a tone, its name and the patch being played, live, and stores tones. The ${NAME} answers no requests: it sends a tone when you choose it on the panel, and the editor listens. From its own operating system (3.1 and 2.1); checked against that running in an emulator, not on a real ${NAME}.`,
  sysex: { manufacturer: [0x41] },
  deviceId: false, identity: false, // the messages carry the MIDI channel; no answer to an identity request or a data request
  deviceIds: compatibleIds('roland-jx8p'),
  gapAfter: (b) => (b[0] === 0xf0 && b[2] === 0x34 ? 800 : b[0] === 0xf0 && b[2] === 0x35 ? 40 : b[0] === 0xf0 ? 10 : (b[0] & 0xf0) === 0xc0 ? 20 : 0),
  unitSetup: [
    { name: 'MIDI CH', value: 'the channel chosen here', where: 'MIDI button, tone button 1 twice (function 11), EDIT knob', required: true, need: 'everything this editor does.' },
    { name: 'EXCLUSIVE', value: 'ON', where: 'MIDI button, tone buttons 2 and 6 (function 26), EDIT knob', required: true, need: 'editing from here, and reading the tones.', more: 'To keep the MIDI settings past switching off: memory protect OFF, then press WRITE. The display shows WRITTEN MIDI.' },
    { name: 'P. CHANGE', value: 'ON', where: 'MIDI button, tone buttons 1 and 2 (function 12), EDIT knob', need: 'choosing tones from here, and reading them.' },
    { name: 'Memory protect', value: 'OFF', where: 'The switch on the back', need: 'storing.' },
  ],
  recognise: (raw) => !!parse(raw), isOwn, isRequest: () => false,
  panelDump: { text: `${readSteps(0)}; for a cartridge, then C and 1 to 32 again`, quiet: 15000 },
  sendItems: true, describe, libraryItems,
  rewriteOnSend: (raw, ctx) => (parse(raw) ? [Uint8Array.from(raw, (v, i) => (i === 3 ? chOf(ctx) : v))] : null),
  /** With tones to store, only these go: the messages that chose them on the panel would load the old ones again. */
  tidySend: (msgs) => (writes(msgs).length ? msgs.filter((m, i) => parse(m)?.op === 'write' || (parse(m)?.op === 'apr' && msgs[i + 1] && parse(msgs[i + 1])?.op === 'write')) : msgs),
  sendQuestion: (msgs, ctx) => {
    const to = [...new Set(writes(msgs))];
    if (!to.length) return null;
    for (const m of to) { const c = copyOf(ctx, m >> 5); if (c) c[m & 31] = null; } // no longer what the unit holds
    return `This replaces ${to.length} tone${to.length > 1 ? 's' : ''} in the memory of the ${NAME}. Its memory protect switch must be OFF. It takes 2 seconds each. Go on?`;
  },
  objects: [tone, patch],
  midiNotes: [
    'Program change 1-32 chooses the internal tones, 33-64 the cartridge, 65-128 the presets 1-64.',
    'Controllers 1 modulation, 5 portamento time, 7 volume, 64 hold, 65 portamento; pitch bend, channel pressure; 122, 123-127 local, all notes off, omni, mono, poly.',
    'Each of these can be switched off with the MIDI button.',
  ],
  _test: { stateOf, fw, tidyPatch, PATCH_PARAMS },
};
withFirmware(def, fw, ['tone']);
export default def;
