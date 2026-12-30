// Yamaha RY30 (1991): 96 voices of two waves and 32 of a voice card, 16 pad banks, 100 patterns, 20 songs. Made from its OS 1.10, which
// answers the editor in an emulator (tools/yamaha/ry30_emu.mjs, tests/yamaha-ry30-emu.test.js); docs/devices/yamaha-ry30.md.
//
// One voice at a time is read and stored over MIDI, and a stored one is heard at the next hit: the Voice page is live. All else goes only
// as the whole memory: the editor reads it, puts the changes in, sends it back and reads it again. While it plays, the unit takes neither.
import * as F from './yamaha-ry30-format.js';
import * as S from './yamaha-ry30-model.js';
import * as TR from './yamaha-ry30-translate.js';
import { WAVES, CUTOFF, MACRO_KEYS } from './yamaha-ry30-data.js';
import { ry30Simulator } from './yamaha-ry30-sim.js';
import { withFirmware } from './firmware-presets.js';
import { padLabel } from './drum-pads.js';
import { byteName, charRange } from '../generic/namefield.js';
import { memoryReads } from '../generic/groove/keep.js';

const NAME = 'RY30', each = (n, f) => Array.from({ length: n }, (_, i) => f(i)), { stateOf } = S;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const wireMs = (n) => n * 0.32; // DIN MIDI: 320 us a byte
const opts = (list) => list.map((t, i) => [i, t]);
const sign = (v) => (v > 0 ? `+${v}` : String(v));
const LETTERS = charRange(32, 125).replace(/\\/g, '');
const nameBox = ({ length, offset, ...more }) => ({ chars: LETTERS, help: 'Letters, digits and signs, without the backslash', ...byteName({ at: offset, length }), ...more });

// ------------------------------------------------------------------ the whole memory: read, change, send, read back
async function requestMemory(api) {
  try {
    const r = await api.g.client.request(Uint8Array.from(F.askMemory(api.ctx)), { match: (_m, raw) => F.isMemory(raw), timeout: 24000 });
    return F.memoryBytes(r.raw ?? r);
  } catch (err) {
    if (err?.cancelled) throw err;
    throw new Error(`The ${NAME} did not send its memory. Stop it, and check its device number (UTILITY, MIDI, page 11) and that MIDI goes both ways.`);
  }
}
const pageOf = (g) => (key) => (g.loadedKeys?.has(key) ? g.objectData?.[key] : null) ?? null;
const redraw = (g) => g.emit?.('groove-batch', { reload: true });
/** The pages show memory m, or the changes on top of it. */
function show(g, m, bytes) {
  for (const [key, p] of Object.entries(S.PAGES)) g.setObjectData?.(key, p.from(m.head));
  g.setObjectData?.('memory', bytes);
  redraw(g);
}
/** Read the memory; the changes not sent stay on top. */
export async function readMemory(api) {
  const g = api.g, st = stateOf(g), bytes = await requestMemory(api), copy = F.parseMemory(bytes);
  const next = st.copy ? S.merged(st, pageOf(g), copy) : copy;
  st.copy = copy; st.at = Date.now();
  for (const kind of ['patterns', 'songs']) for (const [i, x] of [...st[kind]]) S.keep(st, kind, i, x);
  show(g, next, bytes);
  return st;
}
const needCopy = async (api) => { const st = stateOf(api.g); return st.copy ? st : readMemory(api); };
/**
 * The one way the memory is written: read (nothing is written when that fails), put in what changed, send, read back.
 * change(memory read) -> memory. -> { diff } or null when it was cancelled.
 */
export async function rewrite(api, { title, text, button, change }) {
  const g = api.g, st = stateOf(g);
  if (st.playing || st.previewing) throw new Error(`Stop playing first: the ${NAME} takes its memory only while it is stopped.`);
  if (!(await api.confirm(title, `${text} The ${NAME} is read first and takes its whole memory: up to a minute. Keep it stopped meanwhile.`, button))) return null;
  try {
    g.setBusy?.(1, `Reading the ${NAME}`);
    const now = F.parseMemory(await requestMemory(api)), next = change(now), bytes = F.buildMemory(next);
    st.before = now;
    g.setBusy?.(1, `Sending to the ${NAME}`);
    const message = F.memoryMessage(api.ctx, bytes);
    await g.client.send(Uint8Array.from(message));
    await sleep(wireMs(message.length) + 400);
    g.setBusy?.(1, 'Reading back');
    const got = await requestMemory(api), back = F.parseMemory(got), diff = S.differences(next, back);
    st.copy = back; st.at = Date.now();
    if (!diff.length) S.clearEdits(st);
    if (!diff.length) show(g, back, got); else redraw(g);
    return { diff };
  } finally { g.setBusy?.(0); }
}
const outcome = (r) => (r.diff.length ? [`Read back different: ${r.diff.slice(0, 8).join(', ')}${r.diff.length > 8 ? ` and ${r.diff.length - 8} more` : ''}. The changes are kept here.`] : []);
const pending = (api) => S.pendingItems(stateOf(api.g), pageOf(api.g), (key, d) => api.g.setObjectData(key, d));
async function sendChanges(api) {
  const list = pending(api), g = api.g, st = stateOf(g);
  if (!st.copy) { api.toast(`Read the ${NAME} first: Get all.`, 'info', 4000); return null; }
  if (!list.length) { api.toast('No changes to send.', 'info', 2500); return null; }
  const r = await rewrite(api, {
    title: `Send to the ${NAME}`, button: 'Send', change: (now) => S.merged(st, pageOf(g), now),
    text: `${list.length} change${list.length === 1 ? '' : 's'}: ${list.slice(0, 6).map((x) => x.label).join(', ')}${list.length > 6 ? '...' : ''}. Everything else on it stays.`,
  });
  if (!r) return null;
  if (!r.diff.length) api.toast('Sent and read back: the same.', 'good', 3000);
  return outcome(r);
}
const sendAction = { label: 'Send changes', sends: true, title: `Read the ${NAME}, put in every change made here and on the other pages, send it back`, run: async (api) => { const lines = await sendChanges(api); if (lines?.length) api.toast(lines[0], 'warn', 9000); api.refresh(); return !!lines && !lines.length; } };
const WAITS = `Changes wait here until Send changes: the ${NAME} takes these only with its whole memory.`;
/** An object page that shows a part of the memory. */
const memoryPage = (key, o) => ({
  key, label: S.PAGES[key].label, page: S.PAGES[key].label, size: S.PAGES[key].size, notLive: true, mainlib: false, init: () => S.PAGES[key].from(S.plainHead()),
  fetch: async (api) => { api.g.loadedKeys?.delete?.(key); await readMemory(api); return api.g.objectData[key]; },
  name: () => '', actions: [sendAction], note: WAITS, ...o,
});

// ------------------------------------------------------------------ voices: live, one at a time
const same = S.same, LIVE = new WeakMap(); // ctx.loaded -> { no, held }: the voice the page stands for and what it holds there
let shown = null; // (obj.target.value has no context of its own)
function place(ctx) {
  const key = ctx?.loaded;
  if (!key) return { no: 0, held: null };
  if (!LIVE.has(key)) LIVE.set(key, { no: 0, held: null });
  return LIVE.get(key);
}
const holds = (ctx, no, d) => Object.assign(place(ctx), { no, held: d ? Uint8Array.from(d) : null });
/** Voice no is stored as d: the copy knows. */
function stored(ctx, no, d) { const st = stateOf(ctx); if (st.copy) F.putVoice(st.copy.head, no, d); }
async function readVoice(api, no) {
  const r = await api.g.client.request(Uint8Array.from(F.askVoice(api.ctx, no)), { match: (_m, raw) => F.parseVoice(raw)?.from === no, timeout: 3000 });
  const d = F.parseVoice(r.raw ?? r).data;
  stored(api.ctx, no, d);
  return d;
}
const sendVoice = (ctx, no, d) => { stored(ctx, no, d); return [F.voiceMessage(ctx, no, d)]; };
/** A change of the bytes given goes out only while the rest of the page is what the voice holds. */
function live(ctx, d, bytes) {
  const m = place(ctx);
  if (!m.held || !d.every((b, i) => b === m.held[i] || bytes.includes(i))) return null;
  m.held = Uint8Array.from(d);
  return sendVoice(ctx, m.no, d);
}
const bias = (i, mid, lo = -mid, hi = mid) => ({ offset: i, min: lo, max: hi, format: sign, get: (d) => d[i] - mid, set: (d, v) => { d[i] = v + mid; } });
const sensitivity = (i) => ({ offset: i, min: -7, max: 7, format: sign, get: (d) => (d[i] & 8 ? -(d[i] & 7) || 0 : d[i] & 7), set: (d, v) => { d[i] = v < 0 ? 8 | -v : v; } });
const cents = (v) => `${v > 0 ? '+' : v < 0 ? '-' : ''}${Math.floor(Math.abs(v) / 100)}.${String(Math.abs(v) % 100).padStart(2, '0')}`;
const WAVE_OPTIONS = [...opts(WAVES), ...each(32, (i) => [WAVES.length + i, `Card ${F.pad2(i)}`])];
const hz = (t) => (t.endsWith('k') ? `${t.slice(0, -1)} kHz` : `${t} Hz`);
const VOICE_PARAMS = [
  { key: 'level', label: 'Level', group: 'Voice', offset: 0, min: 0, max: 63 },
  { key: 'poly', label: 'Poly', group: 'Voice', offset: 3, shift: 7, bits: 1, options: opts(['OFF', 'ON']), help: 'ON: hits ring over each other. OFF: a new hit stops the last one' },
  { key: 'alt', label: 'Alternate group', group: 'Voice', offset: 3, shift: 4, bits: 3, options: opts(['OFF', ...each(7, (i) => String(i + 1))]), help: 'Voices of one group stop each other, as an open and a closed hi-hat' },
  { key: 'out', label: 'Output', group: 'Voice', offset: 3, shift: 0, bits: 3, options: opts(['STEREO', 'ST&INDV1', 'ST&INDV2', 'INDV1', 'INDV2', 'INDV1&2']) },
  { key: 'indv', label: 'Individual level', group: 'Voice', offset: 4, min: 0, max: 63, help: 'The level at the individual outputs' },
  { key: 'pegLevel', label: 'Pitch EG level', group: 'Pitch envelope', ...bias(1, 72), help: 'Where the pitch starts, in semitones; it goes from there to the pitch of the waves' },
  { key: 'pegRate', label: 'Pitch EG rate', group: 'Pitch envelope', offset: 2, min: 0, max: 63 },
  ...F.WAVE.flatMap((a, n) => {
    const p = (key, label, group, x) => ({ key: `w${n + 1}.${key}`, label, group: `${group} ${n + 1}`, ...x });
    return [
      p('wave', 'Wave', 'Wave', { offset: a, options: n ? [[255, 'off'], ...WAVE_OPTIONS] : WAVE_OPTIONS, help: 'R: played backwards. Card: only with a wave card in its slot' }),
      p('level', 'Level', 'Wave', { offset: a + 1, min: 0, max: 63 }),
      p('pan', 'Pan', 'Wave', { ...bias(a + 2, 16), format: (v) => (v ? `${v < 0 ? 'L' : 'R'}${Math.abs(v)}` : 'C') }),
      p('pitch', 'Pitch', 'Wave', { offset: a + 3, covers: [a + 3, a + 4], min: -3600, max: 3600, format: cents, parse: (t) => { const v = Math.round(parseFloat(t) * 100); return Number.isFinite(v) ? v : null; }, get: (d) => 100 * d[a + 3] + d[a + 4] - 3600, set: (d, v) => { d[a + 3] = Math.floor((v + 3600) / 100); d[a + 4] = (v + 3600) % 100; }, help: 'Semitones and cents' }),
      p('decay', 'Decay', 'Wave', { offset: a + 5, min: 0, max: 63 }),
      p('ftype', 'Type', 'Filter', { offset: a + 6, options: opts(['THRU', 'LPF12', 'LPF24', 'HPF12', 'HPF24']) }),
      p('cutoff', 'Cutoff', 'Filter', { offset: a + 7, min: 0, max: 127, format: (v) => hz(CUTOFF[v] ?? String(v)) }),
      p('reso', 'Resonance', 'Filter', { offset: a + 8, min: 0, max: 99 }),
      p('fegLevel', 'Filter EG level', 'Filter', { ...bias(a + 9, 63), help: 'Where the filter starts, above or below the cutoff' }),
      p('fegRate', 'Filter EG rate', 'Filter', { offset: a + 10, min: 0, max: 63 }),
      p('sLevel', 'Level', 'Velocity', sensitivity(a + 11)), p('sPitch', 'Pitch', 'Velocity', sensitivity(a + 12)), p('sEg', 'EG', 'Velocity', sensitivity(a + 13)), p('sFilter', 'Filter', 'Velocity', sensitivity(a + 14)),
    ];
  }),
];
const covers = (p) => p.covers ?? [p.offset];
const VOICE_NAME = nameBox({ length: 8, offset: 5, label: 'Voice name', send: (d, ctx) => live(ctx, d, each(8, (i) => 5 + i)) });
const where = (ctx) => F.placeName(place(ctx).no);
const VOICE = {
  key: 'voice', page: 'Voice', icon: '♪', label: 'Voice', size: F.VOICE_SIZE, autoLoad: true, cols: 3, init: () => S.plainVoice(0),
  params: VOICE_PARAMS, sendParam: (p, _v, d, ctx) => { const out = live(ctx, d, covers(p)); if (out) out.sendKey = 'voice'; return out; },
  name: F.nameIn, nameField: VOICE_NAME,
  fetch: async (api) => { const m = place(api.ctx), no = m.no, d = await readVoice(api, no); holds(api.ctx, no, no < F.VOICES ? d : null); return d; },
  target: {
    label: 'Voice', title: 'The voice this page reads and changes', options: (ctx) => { shown = place(ctx); const st = stateOf(ctx); return each(F.VOICES, (n) => [n, S.voiceText(st, n)]); },
    value: () => shown?.no ?? 0, set: (v) => { if (shown) Object.assign(shown, { no: Number(v), held: null }); },
  },
  warning: (ctx) => { const m = place(ctx), d = ctx?.data?.voice; return !m.held ? `Changes are sent once ${where(ctx)} has been read, or this page sent.` : d && !same(d, m.held) ? `This page is not what ${where(ctx)} holds, so changes are not sent. Send puts it into ${where(ctx)}, Store into another voice.` : null; },
  layout: ['Voice', 'Pitch envelope', 'Wave 1', 'Filter 1', 'Velocity 1', 'Wave 2', 'Filter 2', 'Velocity 2'].map((group) => ({ group })),
  groupInfo: { 'Pitch envelope': { envelope: false }, 'Filter 1': { envelope: false }, 'Filter 2': { envelope: false }, 'Velocity 1': { note: 'What a harder hit does to wave 1.' }, 'Velocity 2': { note: 'What a harder hit does to wave 2.' } },
  note: `A change is stored in the voice at once and heard at the next hit: the ${NAME} has no edit buffer. It takes changes only while it is stopped.`,
  sendAll: { label: 'Send', title: 'Put this page into the voice selected on it', question: (_d, ctx) => `Put this page into ${where(ctx)} ${S.voiceName(stateOf(ctx), place(ctx).no)}? This replaces what is there.`, build: (d, ctx) => { const m = place(ctx); m.held = Uint8Array.from(d); return sendVoice(ctx, m.no, d); } },
  toSyx: (d, ctx) => F.voiceMessage(ctx, place(ctx).no, d),
  fromSyx: (msgs) => { for (const m of msgs) { const v = F.parseVoice(m); if (v) return v.data; if (isRaw(m)) return F.voiceIn(F.memoryBytes(m), 0); } return null; },
  receive: (raw) => F.parseVoice(raw)?.data ?? null,
  slots: {
    label: 'Voices', banks: [['I', 'Internal I00-I95'], ['C', 'Voice card C00-C31']], count: (b) => (b === 'I' ? F.VOICES : F.ALL_VOICES - F.VOICES), slotLabel: (b, i) => F.placeName(b === 'I' ? i : F.VOICES + i), writable: (b) => b === 'I',
    names: (b, ctx) => { const st = stateOf(ctx); return st.copy ? each(b === 'I' ? 96 : 32, (i) => S.voiceName(st, (b === 'I' ? 0 : 96) + i)) : null; },
    scanBank: async (api, b, onName) => { const st = await readMemory(api); each(b === 'I' ? 96 : 32, (i) => onName(i, S.voiceName(st, (b === 'I' ? 0 : 96) + i))); }, namesOnOpen: () => false,
    name: F.nameIn, note: (b) => (b === 'I' ? 'Edit reads a voice into this page; its changes then go there.' : `The voices a voice card brought. Edit reads one into this page, Store keeps it in I00-I95.`),
    fetch: async (api, b, i) => { const n = b === 'I' ? i : F.VOICES + i, d = await readVoice(api, n); if (b === 'I') holds(api.ctx, n, d); return d; },
    store: (_b, i, ctx, d) => { if (ctx?.data?.voice && same(ctx.data.voice, d)) holds(ctx, i, d); else if (place(ctx).no === i) place(ctx).held = Uint8Array.from(d); return sendVoice(ctx, i, d); },
    stored: async (api, _b, i, d) => same(await readVoice(api, i), d),
  },
  toCommon: TR.voiceToCommon, fromCommon: TR.voiceFromCommon,
};

// ------------------------------------------------------------------ pad banks, notes, pattern select, macros, setup, channels
const voiceOptions = () => ({ dynamic: (_d, ctx) => ({ options: S.voiceChoices(stateOf(ctx)) }), options: each(F.ALL_VOICES, (n) => [n, F.placeName(n)]) });
const byKey = (list) => new Map(list.map((p) => [p.key, p]));
const bankName = (d, b) => String.fromCharCode(...d.slice(192 + 10 * b, 202 + 10 * b)).trim();
const PAD_PARAMS = each(16, (b) => S.PADS.map((pad, p) => ({ key: `b${b}.${p}`, label: `Bank ${F.pad2(b)} ${pad}`, group: `Bank ${F.pad2(b)}`, section: 'banks', offset: 12 * b + p, ...voiceOptions() }))).flat(), padParam = byKey(PAD_PARAMS);
const PAGE_PADS = memoryPage('pads', {
  icon: '▦', params: PAD_PARAMS, sections: [{ key: 'banks', label: 'Banks' }, { key: 'names', label: 'Names' }], sectionLabel: 'Page',
  nameField: each(16, (b) => nameBox({ length: 10, offset: 192 + 10 * b, label: `Bank ${F.pad2(b)}`, section: 'names', card: 'Bank names' })),
  kit: {
    section: 'banks', label: 'Pad bank', places: true, keepOrder: true, columns: [{ key: 'voice', label: 'Voice', help: 'What the pad plays' }],
    maps: (d, ctx) => each(16, (b) => ({ key: String(b), label: `${F.pad2(b)} ${bankName(d, b)}`, kit: { label: '', notes: S.PADS.map((pad, p) => ({ note: p, label: padLabel(pad, '', S.voiceName(stateOf(ctx), d[12 * b + p])).label })) } })),
    param: (map, _c, note) => padParam.get(`b${map}.${note}`), channel: () => null,
  },
});
const NOTE_OPTIONS = [[255, 'off'], ...each(128, (n) => [n, `${['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][n % 12]}${Math.floor(n / 12) - 2} (${n})`])], CHANNELS = each(16, (i) => [i, String(i + 1)]);
const NOTE_PARAMS = [...each(4, (t) => each(F.ALL_VOICES, (v) => ({ key: `n${t}.${v}`, label: `${F.placeName(v)} note`, group: `NOTE${t}`, offset: 128 * t + v, options: NOTE_OPTIONS }))).flat(), ...each(F.ALL_VOICES, (v) => ({ key: `tx.${v}`, label: `${F.placeName(v)} transmit channel`, group: 'Transmit channel', offset: 512 + v, options: CHANNELS }))], noteParam = byKey(NOTE_PARAMS);
const PAGE_NOTES = memoryPage('notes', {
  icon: '♫', params: NOTE_PARAMS,
  kit: {
    label: 'Voices', places: 'Voice', keepOrder: true, columns: [{ key: 'note', label: 'Note', help: 'The note that plays the voice, and that it sends' }, { key: 'tx', label: 'Transmit channel', help: 'The channel the voice sends on, with every note table' }],
    maps: (_d, ctx) => each(4, (t) => ({ key: String(t), label: `NOTE${t}`, kit: { label: '', notes: each(F.ALL_VOICES, (v) => ({ note: v, label: S.voiceText(stateOf(ctx), v) })) } })),
    param: (map, c, v) => noteParam.get(c === 'tx' ? `tx.${v}` : `n${map}.${v}`), channel: () => null,
  },
  note: `Four note tables; Setup chooses the one in use. ${WAITS}`,
});
const patternOptions = { options: each(200, (n) => [n, F.pad3(n)]), dynamic: (_d, ctx) => ({ options: S.patternChoices(stateOf(ctx)) }) };
const SELECT_PARAMS = [['n', 'Note'], ['p', 'Program']].flatMap(([k, word], t) => each(128, (i) => ({ key: `${k}.${i}`, label: t ? `${word} ${i}` : NOTE_OPTIONS[i + 1][1], group: `By ${word.toLowerCase()}`, offset: 128 * t + i, ...patternOptions }))), selectParam = byKey(SELECT_PARAMS);
const PAGE_SELECT = memoryPage('select', {
  icon: '⇄', params: SELECT_PARAMS,
  kit: {
    label: 'Patterns', places: 'Note or program', keepOrder: true, columns: [{ key: 'pattern', label: 'Pattern', help: 'The pattern it starts' }],
    maps: () => [['n', 'By note'], ['p', 'By program change']].map(([key, label], t) => ({ key, label, kit: { label: '', notes: each(128, (i) => ({ note: i, label: t ? `Program ${i}` : NOTE_OPTIONS[i + 1][1] })) } })),
    param: (map, _c, i) => selectParam.get(`${map}.${i}`), channel: () => null,
  },
  note: `What a note or a program change starts on a channel that receives PTN (MIDI channels page). Setup chooses which of the two. ${WAITS}`,
});
const KEY_OPTIONS = [[255, 'End'], ...opts(MACRO_KEYS)];
const PAGE_MACROS = memoryPage('macros', {
  icon: '⌨', sections: each(10, (m) => ({ key: `m${m}`, label: `Macro ${m}` })), sectionLabel: 'Macro',
  params: each(10, (m) => each(50, (i) => ({ key: `m${m}.${i}`, label: `Key ${i + 1}`, group: 'Keys', section: `m${m}`, offset: 100 + 50 * m + i, options: KEY_OPTIONS }))).flat(),
  nameField: each(10, (m) => nameBox({ length: 10, offset: 10 * m, label: 'Name', section: `m${m}`, card: `Macro ${m}` })), layout: [{ group: 'Keys', wide: true }], groupInfo: { Keys: { note: 'The keys the macro presses, in order, up to End.' } },
  note: `MACRO and a number key play one of these. ${WAITS}`,
});
const RANGE = [[2, 'x1'], [1, 'x2'], [0, 'x4']], ON = opts(['OFF', 'ON']), at = (key, x) => ({ key, offset: S.SETUP[key], ...x });
const PAGE_SETUP = memoryPage('setup', {
  icon: '⚙', cols: 3,
  params: [
    at('sync', { label: 'SYNC CLOCK', group: 'MIDI', options: opts(['INTERNAL', 'MIDI']), help: 'MIDI: it follows MIDI clock, Start, Stop and Continue' }),
    at('channelMsg', { label: 'CHANNEL MESSAGE', group: 'MIDI', options: ON, help: 'OFF: it neither sends nor takes notes and controllers' }),
    at('option', { label: 'OPTION PARAMETER', group: 'MIDI', options: ON, help: 'ON: it takes and sends level (controller 7), balance (8), pan (10), filter (16), decay (17) and pitch bend. All but the level count for the next note only' }),
    at('table', { label: 'NOTE TABLE', group: 'MIDI', options: opts(['NOTE0', 'NOTE1', 'NOTE2', 'NOTE3']), help: 'Which table of the Voice notes page is in use' }),
    at('ptnType', { label: 'PATTERN NOTE TYPE', group: 'MIDI', options: opts(['NOTE', 'PRG']), help: 'What starts a pattern on a channel that receives PTN: a note or a program change' }),
    at('tempo', { label: 'Tempo', group: 'Playing', min: 40, max: 250, control: 'number', help: 'The song selected on the unit sets it when that song has its own tempo' }),
    at('bank', { label: 'Pad bank', group: 'Playing', options: opts([...each(16, (b) => F.pad2(b)), '16m Pitch Bank']), dynamic: (_d, ctx) => { const p = ctx?.data?.pads; return p?.length === S.PAGES.pads.size ? { options: [...each(16, (b) => [b, `${F.pad2(b)} ${bankName(p, b)}`]), [16, '16m Pitch Bank']] } : {}; } }),
    at('pitchVoice', { label: 'Pitch Bank voice', group: 'Playing', ...voiceOptions(), help: 'The voice all pads play in the Pitch Bank' }),
    at('pitchLow', { label: 'Pitch Bank from', group: 'Playing', min: 0, max: 109, control: 'number', format: (v) => `${sign(v - 60)} to ${sign(v - 49)}`, parse: (t) => { const v = parseInt(t, 10); return Number.isFinite(v) ? v + 60 : null; }, help: 'Semitones: the pitch of pad A, and of pad L' }),
    at('curve', { label: 'PAD VEL CURVE', group: 'Pads and wheel', options: opts(['0 NORMAL', '1 EASY', '2 WIDE']) }),
    at('sens', { label: 'SENS', group: 'Pads and wheel', options: ON, help: 'ON: the pads feel how hard they are hit. OFF: every hit has the fixed velocity' }),
    at('fixed', { label: 'FIXED VELOCITY', group: 'Pads and wheel', min: 1, max: 127 }),
    ...[['rPitch', 'Pitch'], ['rDecay', 'Decay'], ['rPan', 'Pan'], ['rFilter', 'Filter'], ['rBalance', 'Balance']].map(([k, t]) => at(k, { label: `WHEEL ${t}`, group: 'Pads and wheel', options: RANGE, help: 'How far the wheel moves it' })),
  ],
  layout: [{ group: 'MIDI' }, { group: 'Playing' }, { group: 'Pads and wheel' }],
  actions: [sendAction, { label: 'Set SYNC CLOCK now', sends: false, title: `Send only the SYNC CLOCK shown here: the ${NAME} takes it at once`, run: async (api) => { const v = api.data[S.SETUP.sync]; api.send([F.syncMessage(api.ctx, v)]); const st = stateOf(api.g); if (st.copy) { const p = S.PAGES.setup, d = p.from(st.copy.head); d[S.SETUP.sync] = v; p.into(st.copy.head, d); redraw(api.g); } } }],
});
const PAGE_CHANNELS = memoryPage('channels', {
  icon: '≡', sections: each(16, (i) => ({ key: `c${i}`, label: String(i + 1) })), sectionLabel: 'Channel',
  params: each(16, (i) => [
    { key: `rx${i}`, label: 'Receives', group: `Channel ${i + 1}`, section: `c${i}`, offset: i, options: opts(['OFF', 'VOICE', 'PITCH', 'PTN']) },
    { key: `pv${i}`, label: 'Pitch voice', group: `Channel ${i + 1}`, section: `c${i}`, offset: 16 + i, ...voiceOptions() },
  ]).flat(),
  page: 'Channel setup',
  multi: { label: 'Channels', count: 16, on: (i, d) => d[i] !== 0, section: (i) => `c${i}`, partLabel: (i) => `Channel ${i + 1}`, columns: [{ label: 'Receives', params: ['Receives'] }, { label: 'Pitch voice', params: ['Pitch voice'], role: 'patch' }], note: 'VOICE: each note plays its own voice (Voice notes page). PITCH: the notes play the pitch voice as a melody. PTN: notes or program changes start patterns.' },
});

// ------------------------------------------------------------------ the groove pages
const choicesOf = (ctx) => stateOf(ctx);
const QUANTIZE = [[12, '1/8'], [6, '1/16'], [3, '1/32'], [8, '1/12'], [4, '1/24'], [2, '1/48'], [1, '1/96']];
const NO_ROM = 'The preset patterns are in the unit only. Load from firmware (Memory page) opens your copy of its program ROM.';
let openG = null; // the pickers' names: slotLabel gets no api, one device is open at a time
const open = (api) => (openG = api.g, stateOf(api.g));
const labelState = () => (openG ? stateOf(openG) : null);
const nameOfPattern = (i) => S.patternName(labelState() ?? stateOf({}), i);
const presetModel = (st, i) => { const x = S.presetPattern(i); if (!x) throw Object.assign(new Error(NO_ROM), { quiet: true }); return S.patternModel(x, st, i); };
/** A song's marks and presets without their ROM last as long as the unit plays them, silent. */
const silent = (st, length) => ({ ...S.patternModel(null, st), length, events: [] });
let heard = null; // the notes that play a voice, while the editor plays with OPTION PARAMETER on
/** The Pattern and Song pages read the memory by themselves, once. */
const WHOLE = { read: readMemory, unread: (api) => !stateOf(api.g).copy };
const groove = {
  pages: ['pattern', 'song'], ppq: F.PPQ, noteOctave: -2, kitsLocal: true,
  parts: [{ key: 'D', label: 'Drums', kind: 'drum' }],
  kits: (_kit, api) => { const st = api?.g ? stateOf(api.g) : stateOf({}), notes = S.voiceNotes(st); return { key: 'voices', label: 'Voices', map: each(F.ALL_VOICES, (v) => ({ note: notes[v], pad: F.placeName(v), sound: S.voiceName(st, v), label: S.voiceText(st, v) })) }; },
  patterns: memoryReads({
    label: 'Pattern', banks: [['U', 'User 000-099'], ['P', 'Preset 100-199']], count: 100,
    slotLabel: (b, i) => { const n = b === 'P' ? 100 + i : i; return `${F.pad3(n)} ${nameOfPattern(n)}`; },
    empty: () => S.patternModel(null, stateOf({})),
    open: (api, b, i) => { const st = open(api); if (b !== 'P') return S.patternModel(S.itemAt(st, 'patterns', i), st); const x = S.presetPattern(100 + i); return x ? S.patternModel(x, st, 100 + i) : null; },
    read: async (api, b, i) => { const st = open(api); if (b === 'P') return presetModel(st, 100 + i); await readMemory(api); st.patterns.delete(i); return S.patternModel(S.itemAt(st, 'patterns', i), st); },
    offline: (b) => b === 'P', writable: (b) => b === 'U',
    keep: (api, b, i, p) => { const st = open(api); if (p.tempo) st.tempo = p.tempo; if (b === 'U') S.keep(st, 'patterns', i, S.patternOf(p, st, S.itemAt(st, 'patterns', i))); },
    itemKey: (b, i) => (b === 'U' ? `patterns:${i}` : null),
    write: async (api, _b, i, p) => { const st = open(api); S.keep(st, 'patterns', i, S.patternOf(p, st, S.itemAt(st, 'patterns', i))); return (await sendChanges(api)) ?? []; },
    grids: QUANTIZE, lengths: each(4, (i) => [i + 1, `${i + 1} bar${i ? 's' : ''}`]), limits: { grid: 1, length: 4 * 192, velocity: [1, 127] }, noteFields: S.NOTE_FIELDS,
    getTitle: (b) => (b === 'P' ? 'Show the preset pattern' : `Read the ${NAME}'s memory again; this pattern as it is there`),
    note: (b) => (b === 'P' ? NO_ROM : `A hit keeps its velocity (64 steps) and its own pitch, decay, pan, filter and balance (Event list). A step of the grid sets the voice of its row to play there. Meter, name, copy: Pattern list page.`),
  }, WHOLE),
  songs: memoryReads({
    label: 'Song', count: F.SONGS, slotLabel: (i) => `${F.pad2(i)} ${S.songName(labelState() ?? stateOf({}), i)}`,
    read: async (api, i) => { const st = await readMemory(api); openG = api.g; st.songs.delete(i); return S.songModel(S.itemAt(st, 'songs', i), i); },
    open: (api, i) => S.songModel(S.itemAt(open(api), 'songs', i), i),
    keep: (api, i, s) => S.keep(stateOf(api.g), 'songs', i, S.songOf(s)), itemKey: (i) => `songs:${i}`,
    write: async (api, i, s) => { S.keep(stateOf(api.g), 'songs', i, S.songOf(s)); if (!(await sendChanges(api))) throw new Error('Not sent.'); },
    patternChoices: (ctx) => [...S.patternChoices(choicesOf(ctx)), ...S.MARKS.map(([v, t]) => [v, `[${t}]`])],
    pattern: (api, v) => { const st = stateOf(api.g); if (v >= 200) return silent(st, 0); const x = S.patternItem(st, v); return x ? S.patternModel(x, st, v) : silent(st, F.patternTicks(S.presetInfo(v))); },
    maxSteps: F.SONG_ROOM - 1,
    columns: [{ key: 'a', label: 'Times / amount', min: 0, max: 99 }, { key: 'b', label: 'Over beats', min: 0, max: 99 }, { key: 'end', label: 'Last time ends with', options: [[S.PLAIN_END, '-'], ...each(200, (n) => [n, F.pad3(n)])], initial: S.PLAIN_END }],
    slotNote: (_api, _i, s) => { const order = S.playOrder(s.steps, 60); return s.steps.some((x) => x.pattern === 0xf0) ? { text: `Plays rows: ${order.slice(0, 24).map((k) => k + 1).join(' ')}${order.length > 24 ? ' ...' : ''}`, title: 'The order with its repeats, as the unit plays it' } : null; },
    tempo: (_api, _i, s) => (s.own ? s.tempo : null),
    setTempo: (api, i, bpm) => { const st = stateOf(api.g); S.keep(st, 'songs', i, S.songOf({ ...S.songModel(S.itemAt(st, 'songs', i), i), own: 1, tempo: bpm })); },
    note: 'A row is a pattern or a mark. Repeat to here: goes back to Repeat from here that many more times; its last time can end with another pattern. Tempo and velocity marks change by the amount, over the beats given. The editor plays each row once. Name and copy: Pattern list page.',
  }, WHOLE),
  transport: {
    tempo: { min: 40, max: 250, step: 1 },
    ready: (api) => { const st = stateOf(api.g); if (st.previewing) return false; st.playing = true; return true; },
    start: () => [0xfa], cont: () => [0xfb], stop: (ctx) => { stateOf(ctx).playing = false; return [0xfc]; }, clock: 'always',
    unitNote: `The ${NAME} plays the pattern or song selected on its panel, as stored in it. It needs SYNC CLOCK on MIDI (Setup page).`,
  },
  preview: {
    label: 'Editor plays', unitLabel: `${NAME} plays`, note: `Editor plays: the notes go to the ${NAME}'s voices through its note table. The pitch, decay, pan, filter and balance of a hit go with it when OPTION PARAMETER is ON (Setup page).`,
    prepare: async (api, p) => {
      const st = await needCopy(api);
      if (S.voiceChannel(st) == null) throw new Error('No MIDI channel receives VOICE: set one on the Channel setup page.');
      const events = p.events ?? [], option = st.copy.head[0x1bf9 - F.BASE] === 1;
      if (!option && events.some((e) => S.hitMessages(e, 0).length)) api.toast('OPTION PARAMETER is OFF: the pitch, decay, pan, filter and balance of single hits are not heard.', 'warn', 6000);
      const notes = S.voiceNotes(st), lost = S.silentVoices(st, events.map((e) => notes.indexOf(e.note)).filter((v) => v >= 0));
      if (lost.length) api.toast(`No note in the note table in use, so not heard: ${lost.slice(0, 5).map((v) => S.voiceText(st, v)).join(', ')}${lost.length > 5 ? '...' : ''}`, 'warn', 6000);
      st.previewing = true;
      heard = option ? new Set(notes.filter((_n, v) => !S.silentVoices(st, [v]).length)) : null;
      return true;
    },
    finish: async (api) => { stateOf(api.g).previewing = false; }, channel: (part) => part.channel ?? 0,
    beforeNote: (_part, e, ch) => (heard?.has(e.note & 127) ? S.hitMessages(e, ch) : []), // a voice without a note would leave them for the next one
  },
  batch: {
    pending, send: sendChanges, refresh: readMemory,
    age: (api) => { const st = stateOf(api.g); return st.copy ? { text: `Read at ${new Date(st.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`, title: `The ${NAME} says nothing when its memory changes. Send reads it again first and keeps what changed there` } : null; },
    empty: (api) => (stateOf(api.g).copy ? null : `Not read yet: Get all reads the ${NAME} (3 to 16 seconds).`),
    note: `Reads the ${NAME}, puts your changes in and sends its whole memory back.`,
  },
};
const listsPage = {
  key: 'ry30-lists', label: 'Pattern list', icon: '☰',
  view: (root, g) => {
    let v = null, gone = false;
    import('./yamaha-ry30-lists.js').then((m) => { if (!gone) v = m.listsPage(root, g, def); }).catch((err) => g.error?.(err, 'Pattern list'));
    return { destroy: () => { gone = true; v?.destroy?.(); } };
  },
};

// ------------------------------------------------------------------ the memory page, files
const isRaw = (raw) => { if (!F.isMemory(raw)) return false; try { F.parseMemory(F.memoryBytes(raw)); return true; } catch { return false; } };
const fact = (key, label, get, help) => ({ key, label, help, group: 'Memory', readOnly: true, offset: 0, size: 1, get: () => 0, set: () => {}, options: [[0, '']], dynamic: (d) => { let t = '?'; try { t = get(F.parseMemory(d)); } catch { /* shown as ? */ } return { options: [[0, t]] }; } });
async function replaceWith(api, m, title, text) {
  const r = await rewrite(api, { title, text, button: title, change: () => m });
  if (r) api.toast(outcome(r)[0] ?? 'Sent and read back: the same.', r.diff.length ? 'warn' : 'good', 6000);
  return !!r && !r.diff.length;
}
const MEMORY = {
  key: 'memory', page: 'Memory', icon: '▤', label: 'Whole memory', init: () => F.buildMemory(S.emptyMemory()), cols: 3, notLive: true, name: () => '',
  params: [
    fact('patterns', 'Patterns', (m) => `${m.patterns.filter((p) => p.data).length} of 100`, 'Patterns that are not empty'),
    fact('patternRoom', 'Free for patterns', (m) => `${F.PATTERN_ROOM - F.patternBytes(m)} bytes`, 'A hit takes 3 bytes, one more for each of its own settings'),
    fact('songs', 'Songs', (m) => `${m.songs.filter((s) => s.data).length} of 20`, 'Songs that are not empty'),
    fact('songRoom', 'Free for songs', (m) => `${F.SONG_ROOM - F.songBytes(m)} bytes`, 'A pattern takes 1 byte, a repeat or a change 4 more'),
  ],
  fetch: async (api) => { await readMemory(api); return api.g.objectData.memory; },
  note: 'All voices, patterns, songs and settings, as read. Save it in the Branch Library before big changes.',
  actions: [
    { label: `Replace everything on the ${NAME}`, sends: true, title: 'Send this whole memory: it replaces all voices, patterns, songs and settings', run: (api) => { const m = F.parseMemory(api.data); return replaceWith(api, m, 'Replace everything', `Replaces all voices, patterns, songs and settings on the ${NAME} with this memory (${TR.memoryTitle(api.data)}).`); } },
    { label: 'Put back', sends: false, title: `Send the memory the ${NAME} had before the last send from here`, run: async (api) => { const m = stateOf(api.g).before; if (!m) { api.toast(`Nothing was sent to the ${NAME} since it was connected.`, 'info', 4000); return; } await replaceWith(api, m, 'Put back', `Replaces everything on the ${NAME} with the memory it had before the last send.`); } },
  ],
  toSyx: (d, ctx) => F.memoryMessage(ctx, d), fromSyx: (msgs) => { const m = msgs.find(isRaw); return m ? F.memoryBytes(m) : null; },
  toCommon: TR.memoryToCommon, fromCommon: TR.memoryFromCommon,
};
function libraryItems(msgs, ctx) {
  return msgs.flatMap((raw, i) => {
    const v = F.parseVoice(raw);
    if (v) return [{ key: `v${i}`, label: `Voice ${F.placeName(v.from)}`, name: F.nameIn(v.data), object: 'voice', data: v.data, msgs: [raw], ...(v.from < F.VOICES ? { bank: 'I', slot: v.from } : {}) }];
    if (!isRaw(raw)) return [{ key: `x${i}`, label: describe(raw) ?? 'Other message', name: '', object: null, msgs: [raw] }];
    const data = F.memoryBytes(raw);
    return [{ key: `m${i}`, label: 'Whole memory', name: TR.memoryTitle(data), object: 'memory', data, msgs: [raw] },
      ...each(F.VOICES, (n) => { const d = F.voiceIn(data, n); return { key: `m${i}v${n}`, label: `Voice ${F.placeName(n)}`, name: F.nameIn(d), object: 'voice', data: d, msgs: [Uint8Array.from(F.voiceMessage(ctx ?? { deviceId: raw[2] & 15 }, n, d))], bank: 'I', slot: n }; })];
  });
}
function describe(raw) {
  if (raw[0] !== 0xf0 || raw[1] !== F.YAMAHA) return null;
  if (raw[2] >> 4 === 1 && raw[3] === 0x30 && raw.length === 11) return `${NAME} sync clock ${raw[6] ? 'MIDI' : 'internal'}`;
  if (!F.isRy30(raw)) return null;
  const ask = raw[2] >> 4 === 2, v = ask ? null : F.parseVoice(raw);
  if (raw[3] === 0x7a) return ask ? `${NAME} request: voice ${F.placeName(raw[28] & 127)}` : v ? `${NAME} voice ${F.placeName(v.to)} ${F.nameIn(v.data)}` : `${NAME} voice (damaged)`;
  return ask ? `${NAME} request: whole memory` : isRaw(raw) ? `${NAME} whole memory` : `${NAME} whole memory (damaged or cut short)`;
}

const def = {
  coverage: `Edits the ${NAME}'s 96 voices live, and its pad banks, note tables, channels, key macros, settings, 100 patterns and 20 songs through its whole memory. Plays patterns and songs. The preset patterns need a copy of the program ROM. Checked with its own OS 1.10 in an emulator, not on hardware.`,
  sysex: { manufacturer: [F.YAMAHA], deviceIdDefault: 0 }, identity: false, sds: false,
  unitSetup: [
    { name: 'DEVICE NUMBER', value: 'this editor\'s device number, or ALL', where: 'UTILITY, MIDI, page 11', need: 'everything this editor does.', required: true, more: 'Number 01 is SysEx device ID 0 here. OFF: it neither sends nor takes dumps.' },
    { name: 'SYNC CLOCK', value: 'MIDI', where: 'UTILITY, SYSTEM, page 1 (or the Setup page here)', need: 'Start and Stop from the editor.' },
  ],
  describe, recognise: (raw) => !!F.parseVoice(raw) || isRaw(raw), isOwn: (raw) => F.isRy30(raw, null, 0), isRequest: (raw) => F.isRy30(raw, null, 2),
  simulate: () => ry30Simulator(), libraryItems, pages: [listsPage], groove,
  objects: [VOICE, PAGE_PADS, PAGE_NOTES, PAGE_CHANNELS, PAGE_SELECT, PAGE_MACROS, PAGE_SETUP, MEMORY],
  requests: [{ label: 'Whole memory', bytes: (ctx) => F.askMemory(ctx), needs: 'reply' }, { label: 'Voice I00', bytes: (ctx) => F.askVoice(ctx, 0), needs: 'reply' }],
  fullDump: [{ label: 'Whole memory', entry: 'Whole memory', bytes: (ctx) => F.askMemory(ctx), accept: (r) => F.isMemory(r), expect: 1, timeout: 24000, retry: 1, seconds: 7 }],
  midiNotes: [
    'On a channel that receives VOICE a note plays its voice (Voice notes page); on one that receives PITCH the notes play one voice as a melody.',
    'With OPTION PARAMETER on: pitch bend = pitch, controller 17 = decay, 10 = pan, 16 = filter, 8 = balance, for the next note on the channel only. Controller 7 = level, until it changes.',
    'Start, Stop, Continue and MIDI clock run it with SYNC CLOCK on MIDI.',
  ],
};
export default withFirmware(def, S.firmware, ['memory']);
export const _test = { VOICE_PARAMS, readMemory, sendChanges, pending, rewrite, isRaw };
