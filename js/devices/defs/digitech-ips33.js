// DigiTech IPS-33 SmartShift (OS 1.06), a pitch shifter that adds two harmony voices: the editor from its own OS; see docs/devices/digitech-ips33.md.
// Messages, memory and simulator: digitech-ips33-common.js; the controls: digitech-ips33-program.js.
import * as X from './digitech-ips33-common.js';
import { onlyOwn } from './digitech-foreign.js';
import * as P from './digitech-ips33-program.js';
import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { startTransfer } from '../generic/dumpjob.js';

const { UNIT, N, F, T, KIND, STORE, ZERO, unit, chOf, parse } = X;
const range = (n) => Array.from({ length: n }, (_, i) => i), clampTo = (v, a, b) => Math.max(a, Math.min(b, Math.round(v)));
const nameIn = (ctx, n) => (unit.preset ? P.title(unit.preset[n]) : ctx?.names?.preset?.get?.(`0:${n}`)) || '', numbered = (ctx, n) => `${n + 1} ${nameIn(ctx, n)}`.trim();
const WORD = { preset: ['Preset', 'preset', 'presets'], harmony: ['User harmony', 'user harmony', 'user harmonies'] };

// ------------------------------------------------------------------ translator
// The two voices become effects.harmonizer: semitones for a chromatic preset, cents for Detune. The exact preset goes into extra.
const FAMILY = 'digitech-ips33';
export function toCommon(d) {
  const t = d[F.type], k = X.kindOf(t), v = (q) => d[F.shift + q] - ZERO;
  return { model: 1, kind: 'effect', name: P.title(d), effects: { harmonizer: { type: P.typeName(t), voices: range(k === KIND.bypass ? 0 : 2).map((q) => (k === KIND.chromatic ? { semitones: v(q) } : k === KIND.detune ? { semitones: 0, detune: v(q) * (t - T.detune + 1) } : {})) } },
    extra: { family: FAMILY, model: FAMILY, data: Array.from(d), match: hashBytes(X.clean(d)) } };
}
export function fromCommon(c, base) {
  const r = emptyReport(), x = c?.extra; if (x?.family === FAMILY && Array.isArray(x.data) && X.wellFormed(x.data)) { r.mapped.push('Preset (exact)'); return { data: X.clean(x.data), report: tidy(r) }; }
  const d = Uint8Array.from(base || P.initPreset()), all = (Array.isArray(c?.effects?.harmonizer?.voices) ? c.effects.harmonizer.voices : []).filter((q) => typeof q.semitones === 'number' && q.level !== 0);
  if (all.length) {
    const two = [all[0], all[1] || all[0]], cents = two.map((q) => 100 * q.semitones + (q.detune || 0)), most = Math.max(...cents.map(Math.abs)), out = (v, lim) => ZERO + (clampTo(v, -lim, lim) || 1);
    if (most <= 60) { const m = Math.max(1, Math.ceil(most / 15)); P.setType(d, T.detune + m - 1); d.set(cents.map((v) => out(v / m, 15)), F.shift); r.mapped.push(`Effect harmonizer, as Detune ${m}`); }
    else { P.setType(d, 0); d.set(two.map((q) => out(q.semitones, 12)), F.shift); r.mapped.push('Effect harmonizer, as a Chromatic preset'); if (two.some((q) => q.detune)) r.dropped.push('Detune of the voices: a Chromatic preset has none'); if (two.some((q) => Math.abs(q.semitones) > 12)) r.dropped.push('Voices beyond an octave: moved to an octave'); if (two.some((q) => !Math.round(q.semitones))) r.dropped.push('Unison voice: a Chromatic preset has none, so it plays +1 semitone'); }
    if (all.length > 2) r.dropped.push(`Harmony voices 3-${all.length}: the unit has two`);
  } else r.dropped.push('No harmony voices in the source sound: the preset keeps its own');
  for (const k of Object.keys(c?.effects || {})) if (k !== 'harmonizer') r.dropped.push(`Effect ${k}`);
  return { data: X.clean(d), report: tidy(r) };
}

// ------------------------------------------------------------------ storing, the backup, Put back
function storeMessages(k, n, ctx, d) {
  X.same(ctx); if (!X.GOOD[k](d)) throw new Error(`This ${WORD[k][1]} has values the unit does not have.`);
  return [X.storeOne(chOf(ctx), k, n, d), ...(k === 'preset' ? X.loadMessages(chOf(ctx), n) : [])];
}
const LOAD = 'The display must show LoAd.';
const storeText = (k, n, ctx) => { X.same(ctx); const was = k === 'preset' && nameIn(ctx, n); return `Store this ${WORD[k][1]} as ${WORD[k][1]} ${n + 1}? It replaces ${was ? `"${was}"` : `that ${WORD[k][1]}`}. ${LOAD}`; };
/** The whole memory into the Branch Library: two messages. */
async function saveAll(g, name) {
  const bytes = Uint8Array.from(X.memoryMessages(chOf(g.ctx), unit).flatMap((m) => Array.from(m)));
  if (g.host?.library?.put) { await g.host.library.put({ device: g.entry.id, name, bytes, kind: 'sysex', notes: `${UNIT}, ${new Date().toLocaleString()}: all ${N} presets and 16 user harmonies. Send it to put everything back.` }); g.emit?.('library'); }
  unit.saved = true; return bytes.length;
}
/** Before a write: the whole memory once into the Branch Library, and what this write replaces for "Put back". The list read here completes msgs. */
async function beforeWrite(api, msgs) {
  X.same(api.ctx); if (!msgs.some((m) => ['one', 'all'].includes(parse(m)?.what))) return true;
  // always read again: it shows that the unit is on its LoAd page, and its panel can have changed the memory
  for (const k of X.KINDS) if (!unit.saved || msgs.some((m) => parse(m)?.kind === k)) await X.readList(api, k); if (!unit.saved) await saveAll(api.g, 'Backup of the memory before a store');
  const back = X.undoMessages(chOf(api.ctx), msgs); if (back.length) { unit.undo.push(back); if (unit.undo.length > 20) unit.undo.shift(); }
  msgs.splice(0, msgs.length, ...X.merge(chOf(api.ctx), msgs)); return true;
}
const label = (k, n) => `${WORD[k][1]} ${n + 1}`, afterSend = (api, msgs) => X.verify(api, msgs, label);
const putBack = {
  label: 'Put back', title: 'Undo the last store: write what it replaced', available: () => unit.undo.length > 0,
  run: async (api) => {
    const last = unit.undo.at(-1); if (!last || !(await api.confirm('Put back', `Write what the last store replaced back into the unit? ${LOAD}`, 'Put back'))) return false;
    for (const m of last) await api.g.client.send(m); unit.undo.splice(unit.undo.indexOf(last), 1); const back = await afterSend(api, last);
    if (back.lost.length || back.unread.length) { api.toast(`Not put back: ${[...back.lost, ...back.unread].join(', ')}.`, 'warn', 10000); return true; } api.toast('The last store is undone.', 'good'); api.g.emit?.('refresh'); return true;
  },
};
/** What presets and harmonies share: reading, storing, files. */
const stored = (k, size) => ({
  key: k, size, notLive: true, fetchOnOpen: false, autoLoad: false, generator: false, actions: [putBack],
  target: { label: WORD[k][0], title: `The ${WORD[k][1]} that Read reads and Send replaces`, options: (ctx) => range(STORE[k].n).map((i) => [i, k === 'preset' ? numbered(ctx, i) : `${i + 1}`]), value: () => unit.target[k], set: (v) => { unit.target[k] = Number(v); } },
  fetch: (api) => { X.same(api.ctx); return X.read(api, k, unit.target[k]); }, receive: (raw) => { const m = parse(raw); return m?.what === 'one' && m.kind === k ? m.data : null; },
  toSyx: (d, ctx) => X.oneMessage(chOf(ctx), k, unit.target[k], d), fromSyx: (msgs) => { const m = msgs.map(parse).find((q) => q?.what === 'one' && q.kind === k && X.GOOD[k](q.data)); return m ? m.data : null; },
  sendAll: { label: 'Send', title: `Store this ${WORD[k][1]} in the chosen place`, question: (_d, ctx) => storeText(k, unit.target[k], ctx), build: (d, ctx) => storeMessages(k, unit.target[k], ctx, d) },
});
const store = (k) => ({ store: (_b, i, ctx, d) => { const out = storeMessages(k, i, ctx, d); unit.target[k] = i; return out; }, storeQuestion: (_b, i, ctx) => storeText(k, i, ctx), fetch: (api, _b, i) => X.read(api, k, i), stored: async (api, _b, i, d) => { const r = await X.verify(api, [X.oneMessage(chOf(api.ctx), k, i, d)], label); if (r.unread.length) throw new Error('No answer.'); return !r.lost.length; }, slotLabel: (_b, i) => String(i + 1), count: () => STORE[k].n, namesOnOpen: false });

const presetObject = {
  ...stored('preset', X.SIZE), page: 'Presets', icon: '♫', label: 'Preset', init: P.initPreset, cols: 4, params: P.presetParams, layout: P.presetLayout, namesFrom: ['preset'], name: P.title,
  note: `Reading and storing work only while the display shows LoAd. A stored preset is heard after you leave that page. The ${UNIT} has no names for presets: the lists show what each one does.`,
  category: () => 'none', patchKinds: ['effect'], toCommon, fromCommon,
  slots: {
    ...store('preset'), label: 'Presets', banks: [[0, `Presets 1-${N}`]], name: P.title,
    scanBank: async (api, _b, onName, stop) => { await X.readList(api, 'preset'); if (!stop?.()) unit.preset.forEach((d, i) => onName(i, P.title(d))); }, scanNote: () => `The unit sends all presets for this. ${LOAD}`,
    recall: (_b, i, ctx) => X.loadMessages(chOf(ctx), i), play: async (api, _b, i) => { X.same(api.ctx); api.send(X.loadMessages(chOf(api.ctx), i)); unit.target.preset = i; },
  },
};
const harmonyObject = {
  ...stored('harmony', 24), page: 'Harmonies', icon: '≡', label: 'User harmony', init: P.initHarmony, params: P.harmonyParams, layout: P.harmonyLayout, cols: 4, mainlib: false, name: () => '',
  groupInfo: { Notes: { wide: true, note: 'What the two voices play for each played note, counted from the key of the preset. The interval is from the played note. The panel of the unit has no unison: it changes it to +1 st when you look at that note there.' } },
  note: 'Presets of the type User harmony use one of these 16. A change is heard after Store, in every preset that uses the harmony. Reading and storing work only while the display shows LoAd.',
  slots: { ...store('harmony'), scannable: () => false, label: 'Harmonies', banks: [[0, 'User harmonies 1-16']], name: () => '' },
};

// ------------------------------------------------------------------ files and the definition
function libraryItems(msgs) {
  const items = [];
  msgs.forEach((raw, i) => {
    const m = parse(raw), add = (n, data, key) => items.push({ key, label: `${WORD[m.kind][0]}${n === null ? '' : ` ${n + 1}`}`, name: m.kind === 'preset' ? P.title(data) : '', object: m.kind, data, msgs: [n === null ? Uint8Array.from(raw) : X.oneMessage(m.ch, m.kind, n, data)] });
    if (m?.what === 'one') add(m.n, m.data, `${m.kind}${m.n}-${i}`); else if (m?.what === 'all') m.list.forEach((d, n) => add(n, d, `${m.kind}${n}-${i}a`)); else items.push({ key: `x${i}`, label: describe(raw) || 'Other message', name: '', object: null, msgs: [Uint8Array.from(raw)] });
  });
  return items;
}
function describe(raw) {
  if (!X.isOurs(raw)) return null; const m = parse(raw), w = WORD[m.kind];
  return { askAll: `${UNIT} request: all ${w?.[2]}`, ask: `${UNIT} request: ${w?.[1]} ${m.n + 1}`, all: `${UNIT}: all ${STORE[m.kind]?.n} ${w?.[2]}`, one: `${UNIT} ${w?.[1]}${m.n === null ? '' : ` ${m.n + 1}`}`, broken: `${UNIT}: incomplete message` }[m.what] || `${UNIT} message ${m.op?.toString(16)}h`;
}
function sendQuestion(msgs) {
  const list = msgs.map(parse).filter(Boolean), text = [];
  for (const k of X.KINDS) { const w = WORD[k], one = new Set(list.filter((m) => m.what === 'one' && m.kind === k).map((m) => m.n)); if (list.some((m) => m.what === 'all' && m.kind === k)) text.push(`all ${STORE[k].n} ${w[2]}`); else if (one.size) text.push(one.size === 1 ? `${w[1]} ${[...one][0] + 1}` : `${one.size} ${w[2]}`); }
  return text.length ? { title: 'Store', ok: 'Send', text: `This replaces ${text.join(' and ')}. ${LOAD}`, more: 'The unit has no message for its edit buffer: everything goes into its memory. The editor saves the whole memory first, once for each connection.' } : null;
}
const completeDump = (g) => startTransfer(g, {
  title: 'Complete dump', text: `All presets and user harmonies. ${LOAD}`, direction: 'read', exclusive: false, hold: false,
  run: async (io) => { const api = { g, ctx: g.ctx }; X.same(g.ctx); await X.readAll(api, (i, t) => { if (io.signal.aborted) throw new Error('Stopped.'); io.progress(i, 2, t); }); const n = await saveAll(g, `Whole memory ${new Date().toLocaleString()}`); io.tally(n); unit.preset.forEach((d, i) => g.setSlotName?.('preset', 0, i, P.title(d))); io.progress(2, 2, 'Saved'); return n; },
  done: (t) => `${UNIT} read (${t}): the whole memory is in the Branch Library.`,
});
/** A file from a unit on another channel gets this one's. */
const rewriteOnSend = (raw, ctx) => { if (!X.isOurs(raw) || raw[4] === chOf(ctx)) return null; const m = Uint8Array.from(raw); m[4] = chOf(ctx); return [m]; };
export const def = {
  unitSetup: [
    { name: 'MIDI channel', value: 'The editor\'s MIDI channel', where: 'Hold the function select button that goes from Preset to Scale until the display shows CH', need: 'everything: SysEx and program changes use it.', required: true, more: 'That takes some seconds. It is 1 when the unit is new. CH o takes every channel, CH n takes nothing.' },
    { name: 'LoAd page', value: 'LoAd on the display', where: 'From the CH page, press the other function select button four times', need: 'reading and storing.', required: true, when: 'Every time', more: 'The unit takes SysEx only while the display shows LoAd, and it plays no harmonies then. Any function select button leaves the page.' },
  ],
  coverage: 'Edits all 99 presets (chromatic, 58 scales, detune, user harmonies, bypass) and the 16 user harmonies, reads and stores them, and loads presets. The unit takes only whole lists, and only on its LoAd page. OS 1.06. Checked with the unit\'s own OS in an emulator, not on hardware.',
  sysex: { manufacturer: [0x00, 0x00, 0x10], model: X.PRODUCT }, deviceId: false, identity: false, keyboard: false, minGap: 20, gapAfter: X.gapAfter, describe, recognise: X.isOurs, isOwn: X.isOurs, isRequest: (raw) => ['ask', 'askAll'].includes(parse(raw)?.what),
  completeDump, completeDumpTitle: 'Read the whole memory and save it in the Branch Library',
  skipOnSend: (raw) => X.refused(raw), rewriteOnSend, tidySend: (msgs, ctx) => { X.same(ctx); return X.merge(chOf(ctx), msgs); },
  simulate: () => X.simulate(DEMO), libraryItems, sendQuestion, beforeWrite, afterSend, objects: [presetObject, harmonyObject],
  midiNotes: [
    'SysEx F0 00 00 10 <channel - 1> 02 <command> <data> F7, only while the display shows LoAd. The data are plain 7-bit values, without a checksum.',
    'Commands 00 and 02 ask for all presets and all user harmonies. The unit answers with 41h and 43h and stores the same messages.',
    'Program changes 1-99 load presets. While the display shows LoAd, the unit keeps the last one and loads it when you leave the page.',
    'Notes, controllers and pitch bend do nothing.',
  ],
};
const DEMO = {
  preset: (n) => { const d = P.initPreset(); P.setType(d, [1, 0, T.detune, T.user, 7, 26][n % 6]); if (P.usesKey(d[F.type])) d[F.key] = n % 15; return d; },
  harmony: (n) => { const d = P.initHarmony(); range(12).forEach((i) => { d[2 * i] = ZERO + 3 + ((n + i) % 2); }); return d; },
};
Object.assign(def, onlyOwn(def, X.isOurs, X.UNIT));
export default def;
export const M = { def, X, P, toCommon, fromCommon, libraryItems, describe, sendQuestion, beforeWrite, putBack };
