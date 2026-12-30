// Roger Linn AdrenaLinn, AdrenaLinn II and III: what the three have in common. Messages F0 00 01 37 <product> 01 <id> <data> F7 (docs/devices/linn-adrenalinn.md).
//
//   01 area address low high     one value of the preset (0), drumbeat (1) or system (2) in use; no answer
//   02 / 03 data                 a preset / a drumbeat: stored to the one in use, then 11 "saved"
//   05 / 06 number               ask for a stored one -> 02 / 03; 08 / 09 number: choose a drumbeat / a preset
//   0A -> 0B, 0C -> 0D, 0E -> 0F the preset and the drumbeat in use, the system settings; also taken (II from OS 2.1, III)
//   07 -> 04                     everything in one message (the first model, which has none of 09-11)
import { programChoices } from '../generic/program-list.js';
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes, tidy, effectKind } from './translate-helpers.js';
import { ask } from './akai-sampler-common.js';

export const clamp = (v, a, b) => Math.max(a, Math.min(b, Math.round(v))), upTo = (n) => Array.from({ length: n }, (_, i) => i), isNum = Number.isFinite;

// ------------------------------------------------------------------ bytes: seven at a time behind a byte with their high bits, the first in bit 0
export const pack = (d) => { const o = []; for (let i = 0; i < d.length; i += 7) { const g = Array.from(d.slice(i, i + 7)); o.push(g.reduce((a, x, t) => a | ((x >> 7) << t), 0), ...g.map((x) => x & 127)); } return o; };
export const unpack = (h, size) => { const o = []; for (let i = 0; i < h.length; i += 8) for (let t = 1; t < 8 && i + t < h.length; t++) o.push(h[i + t] | (((h[i] >> (t - 1)) & 1) << 7)); return o.length === size ? Uint8Array.from(o) : null; };
export const nibbles = (n) => [n & 15, n >> 4];

export const ID = { one: 1, preset: 2, beat: 3, all: 4, askPreset: 5, askBeat: 6, askAll: 7, pickBeat: 8, pickPreset: 9, askEdit: 10, edit: 11, askEditBeat: 12, editBeat: 13, askSystem: 14, system: 15, saved: 17 };
/** The messages of one model: M = { product, sizes: { preset, beat, system }, number(n) -> data bytes }. */
export function messages(M) {
  const head = [0xf0, 0x00, 0x01, 0x37, M.product, 0x01], msg = (id, data = []) => Uint8Array.from([...head, id, ...data, 0xf7]);
  const isUnit = (b) => b?.length > 7 && b[b.length - 1] === 0xf7 && head.every((x, i) => b[i] === x), id = (b) => (isUnit(b) ? b[6] : null);
  const KIND = { [ID.preset]: 'preset', [ID.edit]: 'preset', [ID.beat]: 'beat', [ID.editBeat]: 'beat', [ID.system]: 'system' };
  /** { kind, data } of a message with a whole preset, drumbeat or system; null for others and damaged ones. */
  const whole = (b) => {
    if (M.all && id(b) === ID.all) { const a = b.length > 10000 && unpack(b.slice(7, 17), 8), c = a && unpack(b.slice(17, 22), 4); return c ? { kind: 'system', data: Uint8Array.from([...a, ...c]), id: ID.all } : null; } // (its first 15 bytes)
    const kind = M.sizes[KIND[id(b)]] && KIND[id(b)], data = kind && unpack(b.slice(7, -1), M.sizes[kind]); if (!data) return null;
    const empty = data.every((x) => x === 255); return { kind, data: !empty ? data : kind === 'beat' ? startBeat(M) : Uint8Array.from(M.startPreset), id: b[6], ...(empty ? { empty } : {}) }; // (erased memory)
  };
  return { msg, isUnit, id, whole, one: (area, at, v) => msg(ID.one, [area, at, ...nibbles(v)]), pick: (what, n) => msg(what, M.number(n)), all: (what, d) => msg(what, pack(d)) };
}

// ------------------------------------------------------------------ parameters
export const inText = (t = '') => (t[1] === ' ' ? t : t.slice(0, 1).toLowerCase() + t.slice(1));
export const list = (l, from = 0) => l.map((t, i) => [i + from, t]);
/** One byte (or some bits of it: shift, bits); `at`: its address, sent whole. */
export const value = (at, key, label, group, more = {}) => ({ key, label, group, at, offset: at, size: 1, min: 0, max: more.options ? more.options.at(-1)[0] : 99, ...(more.options ? { control: more.options.length === 2 && more.options[0][1] === 'Off' ? 'switch' : 'list' } : {}), ...more });
export const signed = { max: 198, format: (v) => (v > 99 ? `+${v - 99}` : String(v - 99)), parse: (t) => { const n = Number(/[-+]?\d+/.exec(t)?.[0]); return isNum(n) ? clamp(n, -99, 99) + 99 : null; } };
const tens = { max: 9, format: (v) => String(10 * v), parse: (t) => { const n = Number(/\d+/.exec(t)?.[0]); return isNum(n) ? clamp(n / 10, 0, 9) : null; } };
export const inTens = (more = {}) => ({ ...tens, ...more });
/** 0-99, then a list of names (the tempo synced times). */
export const thenNames = (names, first = String, typed = null) => ({ max: 99 + names.length, format: (v) => (v < 100 ? first(v) : names[v - 100]), parse: (t) => { const s = String(t).trim().toLowerCase(), i = names.findIndex((n) => n.toLowerCase() === s); if (i >= 0) return 100 + i; if (typed) return typed(s); const n = Number(/^\d+$/.exec(s)?.[0] ?? NaN); return isNum(n) ? clamp(n, 0, 99 + names.length) : null; } });
/** Times that follow the tempo, for the LFO and the delay (II and III). */
export const RATES = ['8 bars', '4 bars', '2 bars', '2 bars, triplet', '1 bar', '1 bar, triplet', '1/2', '1/2 triplet', '1/4', '1/4 triplet', '1/8', '1/8 triplet', '1/16', '1/16 triplet', '1/32', '1/32 triplet'];
export const TIMES = ['2 bars', '2 bars, triplet', '1 bar, dotted', '1 bar', '1 bar, triplet', '1/2 dotted', '1/2', '1/2 triplet', '1/4 dotted', '1/4', '1/4 triplet', '1/8 dotted', '1/8', '1/8 triplet', '1/16 dotted', '1/16', '1/16 triplet', '1/32', '1/32 triplet'];
/** The delay time of a value below 100 in ms (II and III): 0-100 in tens, then to 2.8 s. */
export const delayMs = (v) => (v <= 10 ? 10 * v : 10 * (10 + Math.floor(((v - 10) * 270) / 89)));
export const delayOf = (ms, msOf = delayMs) => upTo(100).reduce((a, v) => (Math.abs(msOf(v) - ms) < Math.abs(msOf(a) - ms) ? v : a), 0);
export const delayTime = (names, msOf = delayMs) => thenNames(names, (v) => `${msOf(v)} ms`, (t) => { const n = Number(/^\d+(\.\d+)?/.exec(t)?.[0] ?? NaN); return isNum(n) ? delayOf(/\ds$|\d s/.test(t) && !/ms/.test(t) ? n * 1000 : n, msOf) : null; });
/** The attack (first digit) or decay of a byte with both. */
export const digit = (at, hi) => ({ max: 9, get: (d) => { const v = clamp(d[at], 0, 99); return hi ? Math.floor(v / 10) : v % 10; }, set: (d, v) => { const w = clamp(d[at], 0, 99); d[at] = hi ? 10 * v + (w % 10) : 10 * Math.floor(w / 10) + v; } });
/** The balance of the input and the drums. */
export const balance = { max: 101, format: (v) => (v === 101 ? 'Separate' : v === 50 ? 'Equal' : v < 50 ? `Input ${50 - v}` : `Drums ${v - 50}`), parse: (t) => { const x = String(t).toLowerCase(), n = Number(/\d+/.exec(x)?.[0] ?? 0); return /^s/.test(x) ? 101 : /^e/.test(x) ? 50 : /^i/.test(x) ? 50 - clamp(n, 0, 50) : /^d/.test(x) ? 50 + clamp(n, 0, 50) : null; }, help: 'The input against the drums. Separate, the last value: input left, drums right' };
/** Factory (0-99) and user (100-199) numbers of the first two models, in one list. */
export const TWO_BANKS = [[0, 'User'], [1, 'Factory']], bankSlot = (b, i) => `${b ? 'F' : 'U'}${String(i).padStart(2, '0')}`;
export const bankList = (at, key, label, group, object, help) => { const o = { object, values: upTo(200), label: (v) => bankSlot(v < 100, v % 100), slot: (v) => [v < 100 ? 1 : 0, v % 100] }; return value(at, key, label, group, { max: 199, options: programChoices(null, o), control: 'list', dynamic: (_d, ctx) => ({ options: programChoices(ctx, o) }), help }); };
/** 32 steps: a level, and an envelope that starts at the step. */
export const sequence = (first) => upTo(32).flatMap((i) => [
  value(first + i, `step${i + 1}`, `Step ${i + 1} level`, 'Sequence', { bits: 7, max: 99, step: i, get: (d) => Math.min(99, d[first + i] & 127), set: (d, v) => { d[first + i] = (d[first + i] & 128) | v; } }),
  value(first + i, `env${i + 1}`, `Step ${i + 1} envelope`, 'Sequence', { shift: 7, bits: 1, options: list(['Off', 'On']), step: i }),
]);

// ------------------------------------------------------------------ drumbeats: the same 44 bytes in the three
const LOUD = ['Off', 'Low', 'Mid', 'Max'], VOICES = [['bass', 'Bass', 0], ['snare', 'Snare', 2], ['hihat', 'Hi-hat', 4], ['perc', 'Percussion', 6]];
export const STEPS_AT = 12, TIMEBASES = ['1/8 notes', '1/8 triplets', '1/16 notes', '1/16 half swing', '1/16 swing'];
const BEAT = 44, plays = (base, i) => (base === 0 ? i % 2 === 0 : base === 1 ? i % 4 !== 3 : true);
/** The steps that sound at a timebase, and how many of them make a quarter note. */
export const heard = (base) => upTo(32).filter((i) => plays(base, i)), PER_QUARTER = [2, 3, 4, 4, 4];
export const startBeat = (M) => { const d = new Uint8Array(BEAT); d.set([60, ...M.startSend, 2, 15, 15, 15, 15, 120]); return d; };
const sameBeat = (a, b) => a.length === b.length && a.every((x, i) => (i >= 9 && i < 12) || x === b[i]); // (bytes 9-11 are not used: the unit writes its own values there)
export function beatParams(M) {
  const S = M.sounds, bank = (at) => ({ get: (d) => clamp(Math.floor(d[at] / 10), 1, 9), set: (d, v) => { d[at] = 10 * v + (d[at] % 10); } }), level = (at) => ({ get: (d) => d[at] % 10, set: (d, v) => { d[at] = 10 * clamp(Math.floor(d[at] / 10), 1, 9) + v; } });
  return [
    value(0, 'volume', 'Volume', 'Drumbeat'), ...M.beatMore,
    value(3, 'timebase', 'Timebase', 'Drumbeat', { options: list(TIMEBASES), relayout: true, help: '1/8 notes play every second step, 1/8 triplets leave out each fourth. The sequence of a preset follows this too' }),
    value(8, 'tempo', 'Tempo', 'Drumbeat', { min: 30, max: 250, unit: 'BPM', help: M.beatTempoHelp }),
    ...VOICES.flatMap(([key, label], k) => [
      value(4 + k, `${key}_sound`, `${label} sound`, 'Sounds', { min: 1, max: S[key].length, options: list(S[key], 1), ...bank(4 + k), relayout: key === 'perc' }),
      value(4 + k, `${key}_level`, `${label} volume`, 'Sounds', { max: 9, ...level(4 + k) }),
    ]),
    ...VOICES.flatMap(([key, label, shift]) => upTo(32).map((i) => value(STEPS_AT + i, `${key}${i + 1}`, `${label} step ${i + 1}`, 'Steps', { shift, bits: 2, options: list(key === 'perc' ? ['Off', '1', '2', '3'] : LOUD), ...(M.stepsHidden ? {} : { dynamic: (d) => ({ hidden: !plays(d[3], i) }) }) }))),
  ];
}
export const beatTitle = (d) => (d.length === BEAT ? `${TIMEBASES[d[3]] ?? ''}, ${d[8]} BPM` : '');

const PART = 'drums', NOTES = { bass: 36, snare: 38, hihat: 40, perc: [41, 43, 45] }, HIT = [0, 30, 64, 110], loud = (v) => (v < 43 ? 1 : v < 85 ? 2 : 3); // (the unit's own notes and limits)
export function beatModel(d) {
  const at = heard(d[3]), events = [];
  at.forEach((s, tick) => VOICES.forEach(([key, , shift]) => { const v = (d[STEPS_AT + s] >> shift) & 3; if (v) events.push({ part: PART, tick, gate: 1, note: key === 'perc' ? NOTES.perc[v - 1] : NOTES[key], vel: key === 'perc' ? 100 : HIT[v] }); }));
  return { name: '', ppq: PER_QUARTER[d[3]] ?? 4, timeSig: [4, 4], tempo: d[8], swing: 0.5, length: at.length, parts: [{ key: PART, label: 'Drums', kind: 'drum', channel: 9, kit: 'drums' }], events };
}
/** The pattern put into the bytes `base`: the steps that the timebase leaves out stay as they are. */
export function beatBytes(p, base) {
  const d = Uint8Array.from(base), at = heard(d[3]); at.forEach((s) => { d[STEPS_AT + s] = 0; }); if (p.tempo) d[8] = clamp(p.tempo, 30, 250);
  for (const e of p.events) {
    const s = at[Math.round(e.tick)]; if (s === undefined || e.ctl !== undefined) continue; const i = STEPS_AT + s, k = NOTES.perc.indexOf(e.note);
    if (k >= 0) d[i] = (d[i] & 63) | ((k + 1) << 6); else for (const [key, , shift] of VOICES) if (NOTES[key] === e.note) d[i] = (d[i] & ~(3 << shift)) | (Math.max((d[i] >> shift) & 3, loud(e.vel ?? 100)) << shift);
  }
  return d;
}
export const kitOf = (d, S) => ({ key: 'drums', label: 'Drums', note: 'Bass, snare and hi-hat have three levels: velocity 1-42, 43-84 and 85-127. A step plays one of the three percussion sounds, at one level.', map: [
  ...VOICES.slice(0, 3).map(([key, label], k) => ({ note: NOTES[key], sound: S[key][clamp(Math.floor(d[4 + k] / 10), 1, 9) - 1], label })),
  ...NOTES.perc.map((note, i) => ({ note, sound: S.perc3[clamp(Math.floor(d[7] / 10), 1, S.perc3.length) - 1][i], label: `Percussion ${i + 1}` })),
] });

// ------------------------------------------------------------------ the editor of one model
const states = new WeakMap(), stateOf = (ctx) => { const k = ctx?.ctx?.data ?? ctx?.data ?? ctx; if (!states.has(k)) states.set(k, { beats: new Map(), shown: 0 }); return states.get(k); };
export function makeAdrenalinn(M) {
  const X = messages(M), N = M.name, { msg, isUnit, id, whole, one, pick, all } = X, S = M.sounds, start = () => startBeat(M), numberOf = (v) => (v >= M.user && v < M.user + M.count ? v - M.user : null);
  const readWhole = async (api, bytes, ok, what, ms = 2500) => { const b = await ask(api, bytes, (r) => whole(r)?.id === ok, ms), w = b && whole(b); if (!w) throw new Error(`The ${N} did not send ${what}.${M.askNote ?? ''}`); return w; }, read = async (...a) => (await readWhole(...a)).data;
  const kept = (ctx, key, i) => (ctx?.data?.[key] && ctx.loaded?.has?.(key) !== false ? ctx.data[key][i] : undefined);
  /** To a stored one, by the message for it or by its number in the system settings (the only way to a factory one). */
  const go = (kind, bank, i) => (bank || (kind === 'preset' && !M.edit) ? one(2, M.sys[kind], i + (bank ? 0 : M.user)) : pick(kind === 'preset' ? ID.pickPreset : ID.pickBeat, i));
  /** The unit stores to the place in use, with the tempo in use: choose the place, set the tempo, store, and put the tempo back where it is the system's own. */
  const storeAs = (kind, tempoAt, n, d, ctx) => { const data = all(ID[kind], d), back = kept(ctx, 'system', M.sys.source) === 0 ? kept(ctx, 'system', M.sys.tempo) : undefined; return tempoAt === undefined ? [go(kind, 0, n), data] : [go(kind, 0, n), one(2, M.sys.tempo, d[tempoAt]), data, ...(back === undefined ? [] : [one(2, M.sys.tempo, back)])]; };
  /** The settings of the first model come only with everything else (8 s): kept a while for the pages that open together. */
  const readAll = async (api) => { const st = stateOf(api.g); if (!st.main || Date.now() - st.at > 15000) { st.main = await read(api, msg(ID.askAll), ID.all, 'its memory', 20000); st.at = Date.now(); for (const k of ['preset', 'beat']) st[k] = numberOf(st.main[M.sys[k]]) ?? undefined; } return Uint8Array.from(st.main); };
  /** The first model does not send the preset in use: the stored one of the number in use, or null for a factory one. */
  const inUse = async (api, kind) => { const st = stateOf(api.g), n = st[kind] ?? numberOf((await readAll(api))[M.sys[kind]]); if (n === null) throw new Error(`The ${N} plays a factory ${kind === 'beat' ? 'drumbeat' : 'preset'} and cannot send it. Choose one of the user numbers.`); st[kind] = n; return n; };
  const slotNumbers = { label: 'Number', banks: M.banks, count: M.count, slotLabel: M.slotLabel };
  const slots = (kind, o) => ({
    ...slotNumbers, label: o.many, name: o.title, writable: (b) => !b, ...(M.banks.length > 1 ? { scannable: (b) => !b } : {}), note: (b) => (b ? 'Factory: the unit goes to it, and Load reads it.' : `The ${N} has no names: Read names shows what each ${o.one} is.`),
    scanBank: async (api, _b, onName) => { for (let i = 0; i < M.count; i++) { const w = await readWhole(api, pick(o.askStored, i), ID[kind], `${o.one} ${M.slotLabel(0, i)}`); onName(i, w.empty ? 'Empty' : o.title(w.data)); } },
    recall: (b, i) => [go(kind, b, i)],
    fetch: async (api, b, i) => { await api.g.client.send(go(kind, b, i)); if (M.edit) return read(api, msg(o.askNow), o.now, `the ${o.one}`); stateOf(api.g)[kind] = i; return read(api, pick(o.askStored, i), ID[kind], `the ${o.one}`); },
    storeQuestion: (_b, i) => `Store in ${o.one} ${M.slotLabel(0, i)}? It replaces what is there, and the ${N} goes to that ${o.one}.`,
    store: (b, i, ctx, d) => { if (b) return []; if (!M.edit) stateOf(ctx)[kind] = i; return storeAs(kind, o.tempo, i, d, ctx); }, stored: async (api, _b, i, d) => o.same(await read(api, pick(o.askStored, i), ID[kind], `the stored ${o.one}`), d),
  });
  /** What a page sends and reads: the one in use as a whole, or (first model) each byte by itself and the stored one. */
  const whereabouts = (kind, askNow, now) => (M.edit ? {
    request: () => msg(askNow), match: (b) => whole(b)?.id === now, decode: (b) => whole(b)?.data ?? null, receive: (b) => { const w = whole(b); return w?.id === now ? w.data : null; }, toSyx: (d) => all(now, d),
  } : { fetch: async (api) => read(api, pick(kind === 'preset' ? ID.askPreset : ID.askBeat, await inUse(api, kind)), ID[kind], `the ${kind === 'beat' ? 'drumbeat' : 'preset'}`), toSyx: (d) => all(ID[kind], d) }), play = (area, now, used) => (d) => (M.edit ? [all(now, d)] : used.map((i) => one(area, i, d[i])));
  const USED = { preset: upTo(M.sizes.preset).filter((i) => !M.unused?.includes(i)), beat: upTo(BEAT).filter((i) => i < 9 || i >= STEPS_AT) }, playPreset = play(0, ID.edit, USED.preset), playBeat = play(1, ID.editBeat, USED.beat);
  const live = (area, ask, again, extra) => (q, _v, d) => { const l = [one(area, q.at, d[q.at]), ...(extra?.(q, d) ?? []).map(([at, v]) => one(area, at, v))]; return M.edit && again(q, d) ? [...l, msg(ask)] : l; };

  const preset = {
    key: 'preset', page: 'Preset', icon: '◆', label: 'Preset', autoLoad: true, cols: 3, size: M.sizes.preset, init: () => Uint8Array.from(M.startPreset), patchKinds: ['effect'],
    params: M.presetParams, sections: M.presetSections, layout: M.presetLayout, groupInfo: { Sequence: { note: M.sequenceNote, steps: { lanes: { level: 'Level', envelope: 'Envelope' }, hints: { level: 'Volume, filter frequency or pitch of the step, 0-99', envelope: 'On: the step rises and falls with Attack and Decay. Off: its level stays for the whole step' } } } },
    name: M.presetTitle, note: `The preset that the unit plays. Changes are heard at once. Store keeps them.${M.pageNote ?? ''}`,
    ...whereabouts('preset', ID.askEdit, ID.edit),
    sendParam: live(0, ID.askEdit, M.presetAgain, M.presetExtra),
    sendAll: { memory: false, label: 'Send', title: 'Send this preset to the unit, which plays it. It is not stored', build: playPreset },
    slots: slots('preset', { one: 'preset', many: 'Presets', title: M.presetTitle, askStored: ID.askPreset, askNow: ID.askEdit, now: ID.edit, tempo: M.presetTempo, same: (a, b) => String(a) === String(b) }),
    fromSyx: (msgs) => msgs.map(whole).find((w) => w?.kind === 'preset')?.data ?? null, toCommon: (d) => toCommon(M, d), fromCommon: (c, base) => fromCommon(M, c, base),
  };
  const beat = {
    key: 'beat', page: 'Drumbeat', icon: '▤', label: 'Drumbeat', autoLoad: true, cols: 3, size: BEAT, init: start, params: beatParams(M),
    sections: [{ key: 'sound', label: 'Sound' }, { key: 'steps', label: 'Steps' }], layout: [{ group: 'Drumbeat', section: 'sound' }, { group: 'Sounds', section: 'sound' }, { group: 'Steps', section: 'steps', wide: true }],
    groupInfo: { Steps: { note: 'Two bars. Each step sets how loud a drum is, or which percussion sound plays. Steps that the timebase leaves out are empty.', steps: { lanes: Object.fromEntries(VOICES.map(([, l]) => [l, l])), height: 34 } } },
    name: beatTitle, note: 'The drumbeat that the unit plays. Changes are heard at once. Store keeps them.',
    ...whereabouts('beat', ID.askEditBeat, ID.editBeat),
    sendParam: live(1, ID.askEditBeat, () => false),
    sendAll: { memory: false, label: 'Send', title: 'Send this drumbeat to the unit, which plays it. It is not stored', build: playBeat },
    slots: slots('beat', { one: 'drumbeat', many: 'Drumbeats', title: beatTitle, askStored: ID.askBeat, askNow: ID.askEditBeat, now: ID.editBeat, tempo: 8, same: sameBeat }),
    fromSyx: (msgs) => msgs.map(whole).find((w) => w?.kind === 'beat')?.data ?? null,
    toCommon: (d) => ({ model: COMMON_MODEL, kind: 'sequence', name: beatTitle(d), extra: { family: 'linn-adrenalinn-beat', model: N, memory: toBase64(d), match: hashBytes(d) } }),
    fromCommon: (c, base) => { const r = emptyReport(), d = c?.extra?.family === 'linn-adrenalinn-beat' && c.extra.memory ? fromBase64(c.extra.memory) : null; if (d?.length === BEAT) { if (c.extra.model === N) r.mapped.push('All of it'); else { d.set(M.startSend, 1); r.approximated.push('Drum sounds: the numbers stay, the sounds of this model differ'); r.dropped.push('Pan, send and tone'); } return { data: Uint8Array.from(d), report: tidy(r) }; } r.dropped.push('Patterns of another model (they do not translate)'); return { data: Uint8Array.from(base?.length === BEAT ? base : start()), report: tidy(r) }; },
  };
  const systemOne = (at, v) => (M.edit || at < 8 ? one(2, at, v) : one(3, at - 8, v)), systemAll = (d) => (M.edit ? [all(ID.system, d)] : upTo(M.sizes.system).map((i) => systemOne(i, d[i]))); // (the first model has its MIDI settings in a part of their own)
  const system = {
    key: 'system', page: 'System', icon: '⚙', label: 'System', autoLoad: true, mainlib: false, cols: 3, size: M.sizes.system, init: () => Uint8Array.from(M.startSystem), params: M.systemParams, layout: M.systemLayout, name: () => '', note: 'The unit keeps each change at once.', namesFrom: ['preset', 'beat'],
    ...(M.edit ? { request: () => msg(ID.askSystem), match: (b) => whole(b)?.id === ID.system, decode: (b) => whole(b)?.data ?? null, receive: (b) => { const w = whole(b); return w?.id === ID.system ? w.data : null; } } : { fetch: async (api) => { const d = await readAll(api); stateOf(api.g).main = null; return d; } }),
    sendParam: (q, v, d, ctx) => { if (!M.edit) stateOf(ctx).main = null; if (!M.edit) for (const k of ['preset', 'beat']) if (q.at === M.sys[k]) stateOf(ctx)[k] = numberOf(d[q.at]) ?? undefined; const l = [systemOne(q.at, d[q.at])]; return M.edit && M.systemAgain(q) ? [...l, msg(ID.askSystem)] : l; },
    sendAll: { memory: true, label: 'Send all', title: 'Write all settings of this page into the unit', build: (d, ctx) => { if (!M.edit && ctx) stateOf(ctx).main = null; return systemAll(d); } },
    toSyx: (d) => (M.edit ? all(ID.system, d) : Uint8Array.from(systemAll(d).flatMap((m) => [...m]))), fromSyx: (msgs) => { const w = msgs.map(whole).find((x) => x?.kind === 'system'); if (w || M.edit) return w?.data ?? null; const l = msgs.filter((b) => id(b) === ID.one && b[7] > 1), d = Uint8Array.from(M.startSystem); for (const b of l) d[b[8] + (b[7] === 3 ? 8 : 0)] = b[9] | (b[10] << 4); return l.length ? d : null; },
  };

  // ---------------------------------------------------------------- the pattern page: the stored drumbeats
  const readBeat = async (api, i) => { const d = await read(api, pick(ID.askBeat, i), ID.beat, `drumbeat ${M.slotLabel(0, i)}`); stateOf(api.g).beats.set(i, d); return d; };
  const beatOf = (g, i) => stateOf(g).beats.get(i) ?? null;
  const groove = {
    pages: ['pattern'], ppq: 4, noteOctave: -2, parts: [{ key: PART, label: 'Drums', kind: 'drum', channel: 9, kit: 'drums' }], kitsLocal: true, kits: (_k, { g }) => kitOf(beatOf(g, stateOf(g).shown) ?? start(), S),
    patterns: {
      label: 'Drumbeat', banks: M.banks.slice(0, 1), count: M.count, slotLabel: M.slotLabel, empty: () => beatModel(start()), autoRead: 'groove-read', autoKey: (_b, i) => i,
      open: ({ g }, _b, i) => { stateOf(g).shown = i; const d = beatOf(g, i); return d ? beatModel(d) : null; }, unread: ({ g }, _b, i) => !beatOf(g, i), read: async (api, _b, i) => beatModel(await readBeat(api, i)),
      current: async (api) => { if (!M.edit) { const n = stateOf(api.g).beat; return n === undefined ? null : { bank: 0, index: n }; } const b = await ask(api, msg(ID.askSystem), (r) => whole(r)?.id === ID.system, 1500), n = b ? numberOf(whole(b).data[M.sys.beat]) : null; return n === null ? null : { bank: 0, index: n }; },
      play: async (api, _b, i) => { await api.g.client.send(pick(ID.pickBeat, i)); if (!M.edit) stateOf(api.g).beat = i; return true; },
      writable: () => true, note: () => 'Two bars. The steps and the tempo are here; timebase, sounds and volume are on the Drumbeat page. The unit has no swing in the grid: its timebase does it.',
      write: async (api, _b, i, p) => {
        if (!M.edit) stateOf(api.g).beat = i; const d = beatBytes(p, beatOf(api.g, i) ?? await readBeat(api, i)); for (const m of storeAs('beat', 8, i, d, api.ctx)) if (id(m) === ID.beat && M.edit) { if (!await ask(api, m, (r) => id(r) === ID.saved, 4000)) throw new Error(`The ${N} did not say that it kept the drumbeat.`); } else await api.g.client.send(m);
        if (!sameBeat(await readBeat(api, i), d)) throw new Error(`The ${N} did not keep the drumbeat. Send it again.`); return [];
      },
      grids: [[1, 'Step']], lengthTicks: true, lengths: (p) => [[p.length, '2 bars']], limits: { grid: 1, velocity: [1, 127] },
    },
    audition: (_p, note, vel, ctx) => { if (!M.midiDrums) return []; const c = ctx?.channel ?? 0; return [[0x90 | c, note, vel], [0x80 | c, note, 0]]; },
    transport: { tempo: { min: 30, max: 250, step: 1 }, start: () => [[0xfa]], cont: () => [[0xfb]], stop: () => [[0xfc]], clock: 'always', unitNote: M.startNote },
  };

  // ---------------------------------------------------------------- files, dumps, words
  const WORD = { [ID.preset]: 'preset', [ID.beat]: 'drumbeat', ...(M.all ? { [ID.all]: 'everything', [ID.askAll]: 'ask for everything' } : {}), [ID.askPreset]: 'ask for a preset', [ID.askBeat]: 'ask for a drumbeat', [ID.pickBeat]: 'choose a drumbeat', ...(M.edit ? { [ID.pickPreset]: 'choose a preset', [ID.askEdit]: 'ask for the preset in use', [ID.edit]: 'preset in use', [ID.askEditBeat]: 'ask for the drumbeat in use', [ID.editBeat]: 'drumbeat in use', [ID.askSystem]: 'ask for the system settings', [ID.system]: 'system settings', [ID.saved]: 'saved' } : {}) };
  const describe = (b) => { if (!isUnit(b)) return null; if (id(b) === ID.one) { const o = [preset, beat, system, system][b[7]], l = o?.params.filter((q) => q.at === b[8] + (b[7] === 3 ? 8 : 0)); return `${N}: ${l?.length ? `${o.label}, ${l.map((q) => q.label).slice(0, 2).join(' / ')}` : 'one value'} = ${b[9] | (b[10] << 4)}`; } return `${N}: ${WORD[id(b)] ?? `message ${id(b)}`}`; };
  const libraryItems = (msgs) => { const count = { preset: 0, beat: 0 }; return msgs.flatMap((b, i) => { const w = whole(b); if (!w) return []; const o = { preset, beat, system }[w.kind], stored = w.id === ID.preset || w.id === ID.beat, n = stored ? count[w.kind]++ : null; if (w.empty) return []; return [{ key: `${w.kind}${i}`, label: w.id === ID.all ? 'Whole memory' : stored ? `${o.label} ${n < M.count ? M.slotLabel(0, n) : ''}`.trim() : o.label, name: o.name(w.data), object: w.kind, data: w.data, msgs: w.kind === 'preset' ? playPreset(w.data) : w.kind === 'beat' ? playBeat(w.data) : [b] }]; }); };
  const step = (entry, label, bytes, ok) => ({ entry, group: entry, label, bytes, accept: (b) => whole(b)?.id === ok, expect: 1, timeout: 2500, retry: 1, seconds: 0.05 });
  return {
    X, preset, beat, system, storeAs, stateOf,
    def: {
      coverage: M.coverage, ...(M.fromDocs ? { fromDocs: true } : {}), sysex: { manufacturer: [0x00, 0x01, 0x37] }, deviceId: false, defaultChannel: 0, minGap: 5, ...M.identity,
      gapAfter: (b) => { const i = id(b); return i === ID.preset || i === ID.beat ? 1100 : i === ID.all ? 5000 : i === ID.pickPreset || i === ID.pickBeat || (i === ID.one && b[7] === 2 && b[8] < 2) ? 100 : [ID.edit, ID.editBeat, ID.system].includes(i) ? 60 : 0; },
      awaitOnSend: (b) => (M.edit && [ID.preset, ID.beat].includes(id(b)) ? { answer: (r) => id(r) === ID.saved, ok: (r) => id(r) === ID.saved, timeout: 4000 } : null),
      isOwn: isUnit, isRequest: (b) => [ID.askPreset, ID.askBeat, ID.askAll, ID.askEdit, ID.askEditBeat, ID.askSystem].includes(id(b)), recognise: (b) => !!whole(b), describe, libraryItems, sendItems: true,
      skipOnSend: (b) => { if (!isUnit(b)) return null; const i = id(b); if (i === ID.one) return b.length !== 12 || b[7] > (M.edit ? 2 : 3) ? 'a message to the inside of the unit' : null; if (i === ID.saved) return 'a message that holds no data'; if (!WORD[i]) return 'the factory start, an update or a message the unit does not document'; return whole(b) || ![ID.preset, ID.beat, ID.all, ID.edit, ID.editBeat, ID.system].includes(i) ? null : 'a damaged message'; },
      sendQuestion: (msgs) => { const l = msgs.map(id), p = l.filter((i) => i === ID.preset || i === ID.beat).length; if (l.includes(ID.all)) return { title: `Replace the memory of the ${N}`, text: `This file replaces all user presets, all user drumbeats and the settings. Do not switch the ${N} off while it stores.`, ok: 'Replace all', dumpFirst: true }; return p ? { title: `Store on the ${N}`, text: `The ${N} stores a preset or drumbeat of a file to the one in use, whatever number it had. ${p > 1 ? `The file has ${p}: only the last of each stays. Send them one by one from the Branch Library, or load them and use Store.` : 'It replaces what is there.'}`, ok: 'Store' } : null; },
      fullDump: [...upTo(M.count).map((n) => step('Presets', `Preset ${M.slotLabel(0, n)}`, pick(ID.askPreset, n), ID.preset)), ...upTo(M.count).map((n) => step('Drumbeats', `Drumbeat ${M.slotLabel(0, n)}`, pick(ID.askBeat, n), ID.beat)), M.edit ? step('System', 'System', msg(ID.askSystem), ID.system) : { ...step('Whole memory', 'Whole memory', msg(ID.askAll), ID.all), timeout: 20000, seconds: 8 }],
      unitSetup: M.unitSetup, objects: [preset, beat, system], groove, simulate: () => simulate(M, X), midiNotes: M.midiNotes,
    },
  };
}

// ------------------------------------------------------------------ Head Library: effect, amp, delay, reverb
function toCommon(M, d) {
  const x = M.effectsOf(d), effects = {}; if (x.mod) effects.modulation = { type: x.mod.type, level: x.mod.level, ...(isNum(x.mod.depth) ? { depth: x.mod.depth } : {}) };
  if (x.drive) effects.drive = { type: x.drive.type, level: x.drive.level }; if (x.delay) effects.delay = { type: 'DELAY', ...x.delay }; if (x.reverb) effects.reverb = { type: 'REVERB', ...x.reverb };
  if (!Object.keys(effects).length) effects.modulation = { type: 'EFFECT', level: 0 };
  return { model: COMMON_MODEL, kind: 'effect', name: M.presetTitle(d), effects, extra: { family: M.family, model: M.name, memory: toBase64(d), match: hashBytes(d) } };
}
function fromCommon(M, c, base) {
  const r = emptyReport(), own = c?.extra?.family === M.family && c.extra.memory ? fromBase64(c.extra.memory) : null;
  if (own?.length === M.sizes.preset) { r.mapped.push('Preset (exact)'); return { data: Uint8Array.from(own), report: tidy(r) }; }
  const d = Uint8Array.from(base?.length === M.sizes.preset ? base : M.startPreset), fx = c?.effects ?? {}, on = (k) => fx[k] && (fx[k].level ?? 1) > 0, mod = ['modulation', 'chorus'].find(on);
  M.setEffects(d, { mod: mod ? { kind: effectKind(fx[mod].type), level: fx[mod].level } : null, drive: on('drive') ? fx.drive : null, delay: on('delay') ? fx.delay : null, reverb: on('reverb') ? fx.reverb : null }, r);
  for (const k of Object.keys(fx)) if (on(k) && ![mod, 'drive', 'delay', 'reverb'].includes(k)) r.dropped.push(`Effect ${k}`); return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ demo mode: a unit with settings of our own
export function simulate(M, X) {
  const { id, whole, all } = X, st = { presets: new Map(), beats: new Map(), system: Uint8Array.from(M.startSystem), edit: Uint8Array.from(M.startPreset), beat: startBeat(M), saves: 0 }, S = M.sys, places = M.user + M.count;
  const presetAt = (v) => st.presets.get(v) ?? M.demoPreset(v), beatAt = (n) => { const d = st.beats.get(n); if (d) return d; const x = startBeat(M), hop = 2 + (n % 3) * 2; for (let i = 0; i < 32; i++) x[STEPS_AT + i] = (i % 8 === 0 ? 3 : i % 8 === 6 && n % 2 ? 2 : 0) | (i % 8 === 4 ? 12 : 0) | (i % hop === 0 ? 32 : 0) | (i % 16 === 14 && n % 4 === 3 ? 64 : 0); x[8] = 90 + ((n * 7) % 60); return x; };
  const tempo = (from, v) => { if (v && st.system[S.source] === from) st.system[S.tempo] = v; }, PT = M.presetTempo, LINK = M.linkAt;
  const takeBeat = (v) => { st.system[S.beat] = v; st.beat = Uint8Array.from(beatAt(v)); tempo(1, st.beat[8]); }, takePreset = (v) => { st.system[S.preset] = v; st.edit = Uint8Array.from(presetAt(v)); tempo(2, st.edit[PT]); if (LINK && st.system[S.setsBeat]) takeBeat(st.edit[LINK] % places); };
  const image = () => { const mem = new Uint8Array(12288), out = []; for (let n = 0; n < 100; n++) { mem.set(presetAt(M.user + n), n < 60 ? 64 * n : 4096 + 64 * (n - 60)); mem.set(beatAt(M.user + n), n < 25 ? 4096 + 2560 + 51 * n : 8192 + 51 * (n - 25)); } for (let i = 0; i < 12288; i += 16) { if (i && i % 4096 === 0) out.push(...new Uint8Array(4500), 0x7f); out.push(...pack(mem.subarray(i, i + 16))); } return out; };
  takeBeat(M.user); takePreset(M.user);
  return { state: st, handle(b) {
    const w = whole(b), n = [5, 6, 8, 9].includes(id(b)) ? M.numberIn(b.slice(7, -1)) : null, u = n + M.user; if (n !== null && n >= M.count) return [];
    if (!M.edit && [9, 10, 11, 12, 13, 14, 15].includes(id(b))) return [];
    switch (id(b)) {
      case ID.one: { const area = b[7], d = [st.edit, st.beat, st.system, M.edit ? null : st.system.subarray(8)][area], v = b[9] | (b[10] << 4), i = b[8]; if (!d || i >= d.length) return []; if (area === 2 && i === S.preset) takePreset(v); else if (area === 2 && i === S.beat) takeBeat(v); else { d[i] = v; if (area === 0 && i === 0 && M.edit) d[1] = 0; if (area === 0 && LINK && i === LINK) takeBeat(v % places); if (area === 1 && i === 8) tempo(1, v); if (area === 0 && PT && i === PT) tempo(2, v); } return []; }
      case ID.askPreset: return [all(ID.preset, presetAt(u))]; case ID.askBeat: return [all(ID.beat, beatAt(u))]; case ID.pickPreset: takePreset(u); return []; case ID.pickBeat: takeBeat(u); return [];
      case ID.askAll: return M.all ? [X.msg(ID.all, [...pack(st.system.subarray(0, 8)), ...pack(st.system.subarray(8)), ...image()])] : [];
      case ID.askEdit: return [all(ID.edit, st.edit)]; case ID.askEditBeat: return [all(ID.editBeat, st.beat)]; case ID.askSystem: return [all(ID.system, st.system)];
      case ID.edit: if (w) { st.edit = Uint8Array.from(w.data); tempo(2, w.data[PT]); } return []; case ID.editBeat: if (w) { st.beat = Uint8Array.from(w.data); tempo(1, w.data[8]); } return []; case ID.system: if (w) st.system = Uint8Array.from(w.data); return [];
      case ID.preset: case ID.beat: { const p = id(b) === ID.preset, v = st.system[p ? S.preset : S.beat]; if (!w || v < M.user) return []; const d = Uint8Array.from(w.data); if (p) { if (PT) d[PT] = st.system[S.tempo]; st.edit = d; st.presets.set(v, Uint8Array.from(d)); } else { d[8] = st.system[S.tempo]; st.beat = d; st.beats.set(v, Uint8Array.from(d)); } st.saves++; return M.edit ? [X.msg(ID.saved)] : []; }
      default: return [];
    }
  } };
}
