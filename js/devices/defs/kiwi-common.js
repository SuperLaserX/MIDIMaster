// Kiwi Technics upgrades: one engine for the KiwiSix, Kiwi-3P, Kiwi-8P and Kiwi-1000, from the SysEx pages of their user manuals
// (tables: kiwi-models.js; notes: docs/devices/kiwi-technics.md).
//
//   F0 00 21 16 60 <model> <device ID> <command> <data> F7      no device ID on the Kiwi-1000; on the KiwiSix each data byte is two nibbles
//   01/02 globals   03/04 tone being played   05/06 stored tone   07/08 pattern   09/0A sequence   0B/0C tone name
//   0D/0E one setting of the tone   0F/10 one global setting   11/12 pattern being played   13/14 sequence being played
//   A request for something stored also loads it, over the sound being played.
import { toast } from '../../core/ui/dom.js';
import { noteName } from '../../core/music.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { paramIO, adsr, clamp, tidy, hashBytes } from './translate-helpers.js';

export const SIZE = 128, MAKER = [0x00, 0x21, 0x16], KIWI = 0x60, PATTERN = 29, HALF = 64;
const range = (n, from = 0) => Array.from({ length: n }, (_, i) => i + from), signed = (v) => (v > 0 ? `+${v}` : String(v));
const ascii = (d, at, n) => String.fromCharCode(...Array.from(d.slice(at, at + n), (c) => (c > 31 && c < 127 ? c : 32))).trimEnd();
const putText = (d, at, n, t) => { const s = String(t).padEnd(n).slice(0, n); for (let i = 0; i < n; i++) { const c = s.charCodeAt(i); d[at + i] = c > 31 && c < 127 ? c : 32; } return d; };
const chOf = (ctx) => (ctx?.channel ?? 0) & 15, idOf = (ctx) => (ctx?.deviceId ?? 0) & 15;
const bpm = (v) => Math.round(5 + (v * 295) / 255);

// ------------------------------------------------------------------ messages
export const frame = (m, ctx, op, data = []) => [0xf0, ...MAKER, KIWI, m.code, ...(m.noDevice ? [] : [idOf(ctx)]), op, ...(m.nibbles ? Array.from(data).flatMap((x) => [x >> 4, x & 15]) : data), 0xf7];
export function parse(m, raw) {
  const n = raw?.length ?? 0, at = m.noDevice ? 6 : 7;
  if (n < at + 2 || raw[0] !== 0xf0 || raw[n - 1] !== 0xf7 || MAKER.some((x, i) => raw[1 + i] !== x) || raw[4] !== KIWI || raw[5] !== m.code) return null;
  let data = Array.from(raw.slice(at + 1, n - 1));
  if (m.nibbles) { if (data.length & 1 || data.some((x) => x > 15)) return null; data = range(data.length / 2).map((i) => (data[2 * i] << 4) | data[2 * i + 1]); }
  return { dev: m.noDevice ? null : raw[6], op: raw[at], data };
}

// ------------------------------------------------------------------ parameters
const WIDE = { get: (at) => (d) => ((d[at] & 31) << 7) | (d[at + 1] & 127), set: (at) => (d, v) => { d[at] = v >> 7; d[at + 1] = v & 127; } };
function param([offset, key, label, how = {}], group, section) {
  const h = typeof how === 'string' ? { how } : how, p = { key, label, group, section, offset, size: 1, min: 0, max: h.max ?? 127, ...(h.help ? { help: h.help } : {}) };
  if (h.ro) Object.assign(p, { readOnly: true, help: h.ro });
  if (h.channel) return { ...p, options: [...range(16).map((v) => [v, String(v + 1)]), [16, 'Omni']], get: (d) => (d[offset] & 16 ? 16 : d[offset] & 15), set: (d, v) => { d[offset] = v; } };
  if (h.of) { const options = h.of.map((x, i) => (Array.isArray(x) ? x : [i, x])); return { ...p, options, max: Math.max(...options.map(([v]) => v)), ...(h.bits < 7 ? { shift: h.at, bits: h.bits } : {}) }; }
  switch (h.how) {
    case 'split': return { ...p, bias: 63, min: -63, max: 64, format: signed };
    case 'cents': return { ...p, bias: 64, min: -64, max: 63, format: signed };
    case 'half': return { ...p, max: 48, format: (v) => signed((v - 24) / 2), help: h.help ?? 'Semitones, in half steps.' };
    case 'wide': return { ...p, size: 2, max: 4095, wide: true, get: WIDE.get(offset), set: WIDE.set(offset) };
    case 'wideSplit': return { ...p, size: 2, min: -2048, max: 2047, wide: true, format: signed, get: (d) => WIDE.get(offset)(d) - 2048, set: (d, v) => WIDE.set(offset)(d, v + 2048) };
    case 'tempo': return { ...p, size: undefined, nibbles: 2, max: 255, tempo: true, format: (v) => (h.none && !v ? h.none : `${bpm(v)} BPM`) };
    default: return p;
  }
}
const cards = (list, section) => list.flatMap(([group, rows]) => rows.map((r) => param(r, group, section)));
/** The bytes of a changed setting, as one message; a tempo (two nibbles) has none of its own. */
const oneSetting = (m, ctx, op, lead, p, d) => frame(m, ctx, op, [...lead, p.offset, ...(p.wide ? [d[p.offset], d[p.offset + 1]] : m.wideParam && (op === 0x0e || !m.nibbles) ? [0, d[p.offset]] : [d[p.offset]])]);
/** A setting the unit sent: [byte, its data], or null. */
function takeSetting(x, op, lead, params, d) {
  if (x?.op !== op) return null;
  const [n, ...v] = x.data.slice(lead), p = params.find((q) => q.offset === n); if (n === undefined || !v.length || n >= d.length) return null;
  const out = Uint8Array.from(d); if (p?.wide && v.length > 1) { out[n] = v[0] & 31; out[n + 1] = v[1] & 127; } else out[n] = v.at(-1) & 127;
  return out;
}

/** The whole editor of one model. */
export function buildKiwi(m) {
  const NAME = m.name, lead = m.lead ?? [], L = lead.length, B = m.bank, S = m.seq;
  const NO_ANSWER = `No answer from the ${NAME}. Check that its SysEx is on${m.noDevice ? '' : ' and that the Device ID here is the same'}.`;
  const msg = (ctx, op, data) => frame(m, ctx, op, data), read = (raw) => parse(m, raw);
  async function ask(api, bytes, match, timeout) {
    try { const r = await api.g.client.request(Uint8Array.from(bytes), { match: (_m, raw) => match(read(raw)), timeout: timeout ?? api.g.client.s.timeout + 1000 }); return read(r.raw ?? r); } catch (e) { if (/^No reply from/.test(e?.message ?? '')) throw new Error(NO_ANSWER); throw e; }
  }

  // ---------------------------------------------------------------- tones
  const TONE = m.sections.flatMap(([key]) => cards(m.tone[key], key)), IO = paramIO(TONE), hasKey = new Set(TONE.map((p) => p.key));
  const nameOf = (d) => ascii(d, 0, m.nameLength), setName = (d, t) => putText(d, 0, m.nameLength, t);
  const place = (n) => B.slot(Math.floor(n / B.size), n % B.size), at7 = (n) => [n >> 7, n & 127];
  function blank() {
    const d = setName(new Uint8Array(SIZE), 'INIT'), set = (k, v) => { if (hasKey.has(k)) IO.set(d, k, v); }, top = (k) => (hasKey.has(k) ? IO.param(k).max : 0);
    for (const p of TONE) if (p.bias || p.format?.(24) === '0' || p.min < 0) writeParam(d, p, p.max === 48 ? 24 : 0);
    if (m.layoutByte) d[m.layoutByte[0]] |= m.layoutByte[1];
    const oct = Object.entries(m.syn.osc[0].range).find(([, v]) => v === 0)[0];
    for (const o of m.syn.osc) { IO.set(d, o.rangeKey, +oct); if (o.saw && o === m.syn.osc[0]) set(o.saw, 1); }
    for (const k of ['cutoff', 'level', 'e1s', 'e2s', 'e3s', 'o1mix', 'linear', 'bend']) set(k, k === 'bend' && top(k) < 127 ? 0 : top(k));
    if (m.syn.ampBy) set(m.syn.ampBy, m.syn.gateValue === 0 ? m.syn.ampEnv : m.syn.ampEnv - 1);
    return d;
  }
  const editMsg = (ctx, d) => msg(ctx, 0x04, [...lead, 0, 0, ...d]), askEdit = (ctx) => msg(ctx, 0x03, [...lead, ...(m.askNulls ? [0, 0] : [])]);
  const editIn = (x) => (x?.op === 0x04 && x.data.length === L + 2 + SIZE ? Uint8Array.from(x.data.slice(L + 2)) : null);
  // The manuals of the Kiwi-8P and Kiwi-1000 give a stored tone 256 bytes "in the same format" as the 128 of the edit buffer: both are read, and the form read last is written
  let form = null;
  const storedIn = (x) => {
    if (x?.op !== 0x06) return null; const head = x.data.slice(L, L + 2), b = x.data.slice(L + 2), n = head[0] * 128 + head[1]; let data = null;
    if (b.length === SIZE) { form = 'plain'; data = b; } else if (b.length === 2 * SIZE && m.longTone) { const pairs = b.every((v) => v < 16); form = pairs ? 'pairs' : 'long'; data = pairs ? range(SIZE).map((i) => (b[2 * i] << 4) | b[2 * i + 1]) : b.slice(0, SIZE); }
    return data ? { n, data: Uint8Array.from(data) } : null;
  };
  const storeMsg = (ctx, n, d) => msg(ctx, 0x06, [...lead, ...at7(n), ...(form === 'pairs' ? Array.from(d).flatMap((x) => [x >> 4, x & 15]) : form === 'long' ? [...d, ...new Array(SIZE).fill(0)] : d)]);
  const askStored = (ctx, n) => msg(ctx, 0x05, [...lead, ...at7(n)]);
  const readEdit = async (api) => editIn(await ask(api, askEdit(api.ctx), (x) => !!editIn(x)));
  const readStored = async (api, n) => storedIn(await ask(api, askStored(api.ctx, n), (x) => storedIn(x)?.n === n)).data;
  async function scanBank(api, b, onName, shouldStop) {
    const held = await readEdit(api);
    try {
      for (let i = 0; i < B.size && !shouldStop?.(); i++) {
        const n = b * B.size + i;
        if (m.nameRequest) onName(i, ascii((await ask(api, msg(api.ctx, 0x0b, at7(n)), (x) => x?.op === 0x0c && x.data[0] * 128 + x.data[1] === n && x.data.length >= 2 + m.nameLength)).data, 2, m.nameLength)); else onName(i, nameOf(await readStored(api, n)));
      }
    } finally { api.send(editMsg(api.ctx, held)); }
  }
  /** What the panel sends as controllers, on the units that send them. */
  function takeController(raw, d, ctx) {
    if ((raw[0] & 0xf0) !== 0xb0 || (raw[0] & 15) !== chOf(ctx)) return null;
    const [, c, v] = raw, key = m.cc[c], band = m.bands[c]; let p, x;
    if (key) { p = IO.param(key); x = p.wide ? (v << 5) + p.min : v - (p.bias ?? 0); } else if (band) { p = IO.param(band[0]); x = band[2][Math.min(band[2].length - 1, Math.floor(v / band[1]))]; } else return null;
    const out = Uint8Array.from(d); writeParam(out, p, x); return out;
  }
  const tone = {
    key: 'tone', page: 'Tone', icon: '◆', label: 'Tone', size: SIZE, init: blank, params: TONE, cols: 3, autoLoad: true, name: nameOf, setName,
    sections: m.sections.map(([key, label]) => ({ key, label })), layout: [...new Set(TONE.map((p) => p.group))].map((group) => ({ group })), groupInfo: Object.fromEntries(range(3, 1).filter((n) => hasKey.has(`e${n}a`)).map((n) => [`Envelope ${n}`, { envelope: { keys: { attack: `e${n}a`, decay: `e${n}d`, sustain: `e${n}s`, release: `e${n}r` } } }])),
    generator: { exclude: ['arpOn', 'seqOn', 'hold', 'loadSeq', 'loadPat', 'quick', 'tempo'].filter((k) => hasKey.has(k)) },
    nameField: { length: m.nameLength, get: nameOf, set: (d, t) => setName(Uint8Array.from(d), t), send: (d, ctx) => [editMsg(ctx, d)], help: 'Sent with the whole tone.' },
    note: 'Changes play at once. Store keeps the tone in the unit.',
    fetch: readEdit,
    sendParam: (p, _v, d, ctx) => (p.tempo ? editMsg(ctx, d) : oneSetting(m, ctx, 0x0e, lead, p, d)),
    receive: (raw, d, ctx) => { const x = read(raw); return editIn(x) ?? storedIn(x)?.data ?? takeSetting(x, 0x0e, L, TONE, d) ?? takeController(raw, d, ctx); },
    sendAll: { memory: false, label: 'Send to edit buffer', title: 'Send the whole tone. It is not stored.', build: (d, ctx) => editMsg(ctx, d) },
    actions: [{ label: 'Init', title: 'A plain tone, not sent until you press Send', run: (api) => api.setData(blank()) }],
    slots: {
      label: 'Tones', banks: range(B.count).map((b) => [b, B.label(b)]), count: B.size, slotLabel: (b, i) => B.slot(b, i), name: nameOf, writable: () => true,
      note: () => `Edit and Play load the tone into the edit buffer of the unit.${m.noDevice ? ' These are the 1000 tones of the set the unit is on.' : ''}`,
      scanBank, scanNote: () => 'The unit loads every tone of this bank, one after another, to give its name. The tone being played is read first and put back after it.', namesOnOpen: false,
      recall: (b, i, ctx) => askStored(ctx, b * B.size + i), fetch: (api, b, i) => readStored(api, b * B.size + i),
      store: (b, i, ctx, d) => storeMsg(ctx, b * B.size + i, d),
      stored: async (api, b, i, d) => { const now = await readStored(api, b * B.size + i); return now.every((x, k) => x === d[k]); },
    },
    toSyx: (d, ctx) => editMsg(ctx, d), fromSyx: (msgs) => { for (const raw of msgs) { const x = read(raw), d = editIn(x) ?? storedIn(x)?.data; if (d) return d; } return null; },
    ...translator(m, { TONE, blank, nameOf, setName, hasKey }),
  };

  // ---------------------------------------------------------------- sequences: 6 notes, their ties and (not on the Kiwi-3P) their levels a step
  const STEPS = 124, V = range(6), base = (s) => S.first + s * S.width, levels = S.width > 7, seqParams = [{ key: 'length', label: 'Length', group: 'Sequence', offset: S.length, size: 1, min: 0, max: STEPS, relayout: true, format: (v) => (v ? String(v) : 'empty'), help: 'Steps in use. 0: nothing is recorded.' }];
  const noteText = (v) => (v ? noteName(v) : '—');
  for (const s of range(STEPS)) for (const k of V) {
    const o = base(s), n = k + 1, st = `Step ${s + 1}`;
    seqParams.push({ key: `n${n}s${s + 1}`, label: `${st} Note ${n}`, group: 'Notes', offset: o + k, size: 1, min: 0, max: 96, format: noteText, get: (d) => d[o + k] & 127, set: (d, v) => { d[o + k] = v < 16 ? 0 : Math.max(32, v); } });
    seqParams.push({ key: `t${n}s${s + 1}`, label: `${st} Tie ${n}`, group: 'Ties', offset: o + 6, size: 1, shift: 5 - k, bits: 1, options: [[0, 'off'], [1, 'tie']] });
    if (levels) seqParams.push({ key: `l${n}s${s + 1}`, label: `${st} Level ${n}`, group: 'Levels', offset: o + 7 + k, size: 1, min: 0, max: 127 });
  }
  const lanes = (letter, label, extra) => ({ wide: true, pattern: ({ data, params }) => { const by = new Map(params.map((p) => [p.key, p])); return { length: STEPS, end: data[S.length], stepLabel: (i) => String(i + 1), lanes: V.map((k) => ({ label: `${label} ${k + 1}`, kind: 'bar', ...extra, steps: range(STEPS).map((s) => by.get(`${letter}${k + 1}s${s + 1}`)) })) }; } });
  const seqName = (d) => ascii(d, S.name, 20), isSeq = (x, op, head) => x?.op === op && x.data.length === head + S.size;
  const askSeq = (ctx, i) => msg(ctx, 0x09, [...lead, i]), seqMsg = (ctx, i, d) => msg(ctx, 0x0a, [...lead, i, ...d]), seqEdit = (ctx, d) => msg(ctx, 0x14, [...lead, 0, ...d]);
  const seqIn = (x) => (isSeq(x, 0x0a, L + 1) || isSeq(x, 0x14, L + 1) ? Uint8Array.from(x.data.slice(L + 1)) : null);
  const SEQ_TIME = 5000, readSeq = async (api, i) => seqIn(await ask(api, askSeq(api.ctx, i), (x) => isSeq(x, 0x0a, L + 1) && x.data[L] === i, SEQ_TIME));
  const readSeqEdit = async (api) => seqIn(await ask(api, msg(api.ctx, 0x13, lead), (x) => isSeq(x, 0x14, L + 1), SEQ_TIME));
  const emptySeq = () => putText(new Uint8Array(S.size), S.name, 20, 'INIT');
  const sequence = {
    key: 'sequence', page: 'Sequencer', icon: '▦', label: 'Sequence', size: S.size, init: emptySeq, params: seqParams, cols: 1, mainlib: false, notLive: true, name: seqName, setName: (d, t) => putText(d, S.name, 20, t),
    layout: [{ group: 'Sequence' }, { group: 'Notes', wide: true }, { group: 'Ties', wide: true }, ...(levels ? [{ group: 'Levels', wide: true }] : [])],
    groupInfo: {
      Notes: { ...lanes('n', 'Note', { min: 0, max: 96, zero: 0, input: 'note', height: 34 }), note: 'Up to six notes a step, from G#1 (32) to C7 (96). Empty: no note. The steps after Length are dimmed.' },
      Ties: { ...lanes('t', 'Tie', { min: 0, max: 1, zero: 0, names: { 1: 'Tie' }, height: 20 }), note: 'A tie holds the note of the step before.' },
      ...(levels ? { Levels: { ...lanes('l', 'Level', { min: 0, max: 127, zero: 0, height: 34 }), note: 'How loud each of the six notes of a step is.' } } : {}),
    },
    nameField: { length: 20, get: seqName, set: (d, t) => putText(Uint8Array.from(d), S.name, 20, t), help: 'Up to 20 characters. Sent with the whole sequence.' },
    note: S.noEdit ? 'Changes go to the unit when you store the sequence.' : 'Changes go to the unit when you press Send or Store.',
    ...(S.noEdit ? {} : { fetch: readSeqEdit, sendAll: { memory: false, label: 'Send to edit buffer', title: 'Send the whole sequence. It is not stored.', build: (d, ctx) => seqEdit(ctx, d) } }),
    receive: (raw) => seqIn(read(raw)),
    slots: {
      label: 'Sequences', banks: [[0, 'Sequences']], count: S.count, slotLabel: (_b, i) => String(i + 1), name: seqName, writable: () => true, note: () => 'Edit and Play load the sequence on the unit.', namesOnOpen: false,
      scanNote: () => `The unit loads its ${S.count} sequences, one after another, to give their names.${S.noEdit ? '' : ' The sequence being played is read first and put back after it.'}`,
      scanBank: async (api, _b, onName, stop) => { const held = S.noEdit ? null : await readSeqEdit(api); try { for (let i = 0; i < S.count && !stop?.(); i++) onName(i, seqName(await readSeq(api, i))); } finally { if (held) api.send(seqEdit(api.ctx, held)); } },
      recall: (_b, i, ctx) => askSeq(ctx, i), fetch: (api, _b, i) => readSeq(api, i), store: (_b, i, ctx, d) => seqMsg(ctx, i, d),
      stored: async (api, _b, i, d) => { const now = await readSeq(api, i); return now.every((x, k) => x === d[k]); },
    },
    toSyx: (d, ctx) => (S.noEdit ? seqMsg(ctx, 0, d) : seqEdit(ctx, d)), fromSyx: (msgs) => msgs.map((raw) => seqIn(read(raw))).find(Boolean) ?? null,
  };

  // ---------------------------------------------------------------- patterns (Kiwi-3P): sixteen steps on or off
  const patParams = [{ key: 'length', label: 'Length', group: 'Pattern', offset: 28, size: 1, min: 1, max: 15, relayout: true, format: (v) => String(v + 1) }, ...range(16, 1).map((s) => ({ key: `p${s}`, label: `Step ${s}`, group: 'Steps', offset: 23 - ((s - 1) >> 2), size: 1, shift: (s - 1) & 3, bits: 1, options: [[0, 'off'], [1, 'on']] }))];
  const patName = (d) => ascii(d, 0, 20), patIn = (x) => ((x?.op === 0x08 || x?.op === 0x12) && x.data.length === 1 + PATTERN ? Uint8Array.from(x.data.slice(1)) : null), patEdit = (ctx, d) => msg(ctx, 0x12, [0, ...d]);
  const readPat = async (api, i) => patIn(await ask(api, msg(api.ctx, 0x07, [i]), (x) => x?.op === 0x08 && x.data[0] === i && !!patIn(x))), readPatEdit = async (api) => patIn(await ask(api, msg(api.ctx, 0x11), (x) => x?.op === 0x12 && !!patIn(x)));
  const emptyPat = () => { const d = putText(new Uint8Array(PATTERN), 0, 20, 'INIT'); d[28] = 15; return d; };
  const pattern = {
    key: 'pattern', page: 'Pattern', icon: '▤', label: 'Pattern', size: PATTERN, init: emptyPat, params: patParams, cols: 2, mainlib: false, name: patName, setName: (d, t) => putText(d, 0, 20, t),
    groupInfo: { Steps: { note: 'The steps on which the pattern opens the filter or the amplifier.', steps: { lanes: { '': 'On' }, end: 'length' } } },
    nameField: { length: 20, get: patName, set: (d, t) => putText(Uint8Array.from(d), 0, 20, t), send: (d, ctx) => [patEdit(ctx, d)], help: 'Up to 20 characters. Sent with the whole pattern.' },
    note: 'Changes play at once: each sends the whole pattern. Its clock, level and targets are on the Settings page.',
    fetch: readPatEdit, sendParam: (_p, _v, d, ctx) => patEdit(ctx, d), receive: (raw) => patIn(read(raw)),
    sendAll: { memory: false, label: 'Send to edit buffer', title: 'Send the pattern. It is not stored.', build: (d, ctx) => patEdit(ctx, d) },
    slots: {
      label: 'Patterns', banks: [[0, 'Patterns']], count: 16, slotLabel: (_b, i) => String(i + 1), name: patName, writable: () => true, note: () => 'Edit and Play load the pattern on the unit.', namesOnOpen: false,
      scanNote: () => 'The unit loads its 16 patterns, one after another, to give their names. The pattern being played is read first and put back after it.',
      scanBank: async (api, _b, onName, stop) => { const held = await readPatEdit(api); try { for (let i = 0; i < 16 && !stop?.(); i++) onName(i, patName(await readPat(api, i))); } finally { api.send(patEdit(api.ctx, held)); } },
      recall: (_b, i, ctx) => msg(ctx, 0x07, [i]), fetch: (api, _b, i) => readPat(api, i), store: (_b, i, ctx, d) => msg(ctx, 0x08, [i, ...d]),
      stored: async (api, _b, i, d) => { const now = await readPat(api, i); return now.every((x, k) => x === d[k]); },
    },
    toSyx: (d, ctx) => patEdit(ctx, d), fromSyx: (msgs) => msgs.map((raw) => patIn(read(raw))).find(Boolean) ?? null,
  };

  // ---------------------------------------------------------------- settings of the unit
  const GLOBAL = cards(m.global, 'main'), used = Math.max(...GLOBAL.map((p) => p.offset + (p.nibbles ?? 1)));
  const globalIn = (x) => { if (x?.op !== 0x02 || x.data.length < used) return null; const d = new Uint8Array(m.globalSize); d.set(x.data.slice(0, m.globalSize)); return d; };
  // the length the unit itself sent goes back to it: the manuals count the unused bytes at the end in more than one way
  let globalLength = m.globalSize;
  const globalMsg = (ctx, d) => msg(ctx, 0x02, range(globalLength).map((i) => d[i] ?? 0)), readGlobal = async (api) => { const x = await ask(api, msg(api.ctx, 0x01), (y) => !!globalIn(y)); globalLength = x.data.length; return globalIn(x); };
  const global = {
    key: 'global', page: 'Settings', icon: '⚙', label: 'Settings', size: m.globalSize, params: GLOBAL, cols: 3, mainlib: false, autoLoad: true,
    init: () => { const d = new Uint8Array(m.globalSize); for (const p of GLOBAL) if (p.bias) d[p.offset] = p.bias; for (const k of ['sysex', 'local']) { const p = GLOBAL.find((q) => q.key === k); if (p) writeParam(d, p, p.options.at(-1)[0]); } for (const p of GLOBAL) if (p.tempo) writeParam(d, p, 99); return d; },
    note: 'Each change is sent as you make it.', fetch: readGlobal,
    sendParam: (p, _v, d, ctx) => {
      if (!p.tempo) return oneSetting(m, ctx, 0x10, [], p, d);
      if (ctx?.loaded?.has && !ctx.loaded.has('global')) { toast(`Read the settings of the ${NAME} first: the tempo travels with all of them.`, 'warn', 6000); return []; }
      return globalMsg(ctx, d);
    },
    receive: (raw, d) => { const x = read(raw); return globalIn(x) ?? takeSetting(x, 0x10, 0, GLOBAL, d); },
    toSyx: (d, ctx) => globalMsg(ctx, d), fromSyx: (msgs) => msgs.map((raw) => globalIn(read(raw))).find(Boolean) ?? null,
  };

  // ---------------------------------------------------------------- files, dumps, monitor
  const HEADS = { 0x06: (x) => `tone ${place(x.data[L] * 128 + x.data[L + 1])}`, 0x05: (x) => `tone ${place(x.data[L] * 128 + x.data[L + 1])}`, 0x0b: (x) => `name of tone ${place(x.data[0] * 128 + x.data[1])}`, 0x0c: (x) => `name of tone ${place(x.data[0] * 128 + x.data[1])}`, 0x07: (x) => `pattern ${x.data[0] + 1}`, 0x08: (x) => `pattern ${x.data[0] + 1}`, 0x09: (x) => `sequence ${x.data[L] + 1}`, 0x0a: (x) => `sequence ${x.data[L] + 1}` };
  const FIXED = { 1: 'settings', 3: 'tone being played', 0x0d: 'a setting of the tone', 0x0f: 'a setting', 0x11: 'pattern being played', 0x13: 'sequence being played' };
  function describe(raw) {
    const x = read(raw); if (!x) return null; const asked = x.op & 1, what = HEADS[x.op]?.(x) ?? FIXED[asked ? x.op : x.op - 1]; if (!what) return `${NAME} message ${x.op}`;
    if (!asked && (x.op === 0x0e || x.op === 0x10)) { const [n, ...v] = x.data.slice(x.op === 0x0e ? L : 0), p = (x.op === 0x0e ? TONE : GLOBAL).filter((q) => q.offset === n); return `${NAME} ${p.length === 1 ? `${p[0].group} ${p[0].label}` : `${p[0]?.group ?? (x.op === 0x0e ? 'tone' : 'settings')}, byte ${n}`} = ${v.length > 1 && p[0]?.wide ? (v[0] << 7) | v[1] : v.at(-1)}`; }
    return `${NAME} ${asked ? 'request: ' : ''}${what}`;
  }
  function libraryItems(msgs) {
    return msgs.map((raw, k) => {
      const x = read(raw), t = storedIn(x), e = editIn(x), s = seqIn(x), p = m.patterns ? patIn(x) : null, make = (o, data, label, msgsOf) => ({ key: `i${k}`, label, name: o.name?.(data) ?? '', object: o.key, data, msgs: msgsOf });
      const u8 = (b) => [Uint8Array.from(b)], ctx = { deviceId: x?.dev ?? 0 };
      if (t) return make(tone, t.data, `${place(t.n)} ${nameOf(t.data)}`, u8(editMsg(ctx, t.data))); if (e) return make(tone, e, `Tone "${nameOf(e)}"`, [raw]);
      if (s) return make(sequence, s, x.op === 0x0a ? `Sequence ${x.data[L] + 1} ${seqName(s)}` : `Sequence "${seqName(s)}"`, [raw]); if (p) return make(pattern, p, x.op === 0x08 ? `Pattern ${x.data[0] + 1} ${patName(p)}` : `Pattern "${patName(p)}"`, [raw]);
      if (globalIn(x)) return make(global, globalIn(x), 'Settings', [raw]);
      return { key: `m${k}`, label: describe(raw) ?? `Message ${k + 1}`, name: '', msgs: [raw] };
    });
  }
  /** Nothing is stored while the memory is protected (Kiwi-8P: the switch can be read), and a stored tone's form is learned first. */
  async function beforeWrite(api, msgs) {
    const list = (typeof msgs[0] === 'number' ? [msgs] : msgs).map((b) => read(b)).filter((x) => [0x06, 0x08, 0x0a].includes(x?.op)); if (!list.length) return true;
    if (m.protectAt && !((await readGlobal(api))[m.protectAt] & 1)) { toast(`Memory protect is on. Set the switch on the rear of the ${NAME} to off, then store again.`, 'warn', 9000); return false; }
    const first = list.find((x) => x.op === 0x06);
    if (first && m.longTone && !form) {
      await readStored(api, first.data[L] * 128 + first.data[L + 1]);
      if (form !== 'plain') { toast(`The ${NAME} keeps its tones in a longer form, known only now. Store once more.`, 'info', 8000); return false; }
    }
    return true;
  }
  const T = 2500, stepTone = (n) => ({ label: `Tone ${place(n)}`, group: 'the tones', entry: B.label(Math.floor(n / B.size)), seconds: 0.15, timeout: T, expect: 1, bytes: (ctx) => askStored(ctx, n), accept: (raw) => storedIn(read(raw))?.n === n });
  const one = (label, entry, seconds, bytes, accept) => ({ label, entry, group: 'sequences and settings', seconds, timeout: SEQ_TIME, expect: 1, bytes, accept: (raw) => accept(read(raw)) });
  const EDIT = 'Tone being played', fullDump = [
    one(EDIT, 'Edit buffer', 0.2, askEdit, (x) => !!editIn(x)), ...range(m.tones).map(stepTone),
    ...range(S.count).map((i) => one(`Sequence ${i + 1}`, 'Sequences', m.nibbles ? 1.1 : 0.6, (ctx) => askSeq(ctx, i), (x) => isSeq(x, 0x0a, L + 1) && x.data[L] === i)),
    ...range(m.patterns ?? 0).map((i) => one(`Pattern ${i + 1}`, 'Patterns', 0.1, (ctx) => msg(ctx, 0x07, [i]), (x) => x?.op === 0x08 && x.data[0] === i)),
    one('Settings', 'Settings', 0.1, (ctx) => msg(ctx, 0x01), (x) => !!globalIn(x)),
  ];
  /** Every request loaded its tone: the one played before goes back. */
  const afterFullDump = ({ results, send }) => { const raw = results.find((r) => r.step?.label === EDIT)?.messages?.[0]; if (raw) send?.(raw); };
  const objects = [tone, sequence, ...(m.patterns ? [pattern] : []), global];
  const def = {
    fromDocs: true, sysex: { manufacturer: MAKER, ...(m.noDevice ? {} : { deviceIdDefault: 0 }) }, ...(m.noDevice ? { deviceId: false } : {}), ...(m.identity ? {} : { identity: false }), minGap: 20,
    /** The manuals give no times: a pause of our own after what is written to the memory. */
    gapAfter: (raw) => { const op = read(raw)?.op; return [0x06, 0x08, 0x0a].includes(op) ? 200 : op === 0x02 ? 100 : 0; },
    coverage: `Edits every setting of the tones of the ${NAME}, its ${S.count} sequences${m.patterns ? ', its 16 patterns' : ''} and its settings. Reads and stores all ${m.tones} tones${m.noDevice ? ' of the set in use' : ''}. Made from its manual. Not checked on hardware.`,
    unitSetup: m.unitSetup, objects, isOwn: (raw) => !!read(raw), recognise: (raw) => { const x = read(raw); return !!(editIn(x) || storedIn(x) || seqIn(x) || (m.patterns && patIn(x)) || globalIn(x)); }, describe, libraryItems, beforeWrite, fullDump, afterFullDump,
    ...(m.identity ? { describeIdentity: (raw) => (raw?.length >= 18 && raw[3] === 6 && raw[4] === 2 && MAKER.every((x, i) => raw[5 + i] === x) && raw[8] === KIWI && raw[9] === m.code ? `${NAME} (program ${raw[11]}.${String(raw[12]).padStart(2, '0')})` : null) } : {}),
    ...(m.noDevice ? {} : { rewriteOnSend: (raw, ctx) => { const x = read(raw); if (!x || x.dev === idOf(ctx)) return null; const o = Uint8Array.from(raw); o[6] = idOf(ctx); return [o]; } }),
    requests: [{ label: 'Tone being played', bytes: askEdit, timeout: T }, { label: 'Settings', bytes: (ctx) => msg(ctx, 0x01), timeout: T }, ...(S.noEdit ? [] : [{ label: 'Sequence being played', bytes: (ctx) => msg(ctx, 0x13, lead), timeout: SEQ_TIME }]), ...(m.patterns ? [{ label: 'Pattern being played', bytes: (ctx) => msg(ctx, 0x11), timeout: T }] : [])],
    midiNotes: [
      `The editor works with SysEx: F0 00 21 16 60 ${hex(m.code)}${m.noDevice ? '' : ' <Device ID>'} <command> <data> F7.${m.nibbles ? ' Each data byte goes as two: the high four bits, then the low four.' : ''}`,
      `Bank select and program change: controller 0 = 0, controller 32 = the group of 128 tones, then the program change. ${m.patterns ? 'Controller 0 = 1 selects a pattern, 2 a sequence.' : m.nibbles ? '' : 'Controller 0 = 2 selects a sequence.'}`.trim(),
      m.patterns ? 'Every setting has a controller too (p. 40-43 of the manual). The unit receives them and does not send them.' : 'Every setting of the panel has a controller too (see the manual). Set Controllers on the Settings page to send, and this page follows the panel.',
      ...(m.nibbles ? ['NRPN: controller 99 = 96, controller 98 = the number of the controller, then 6 and 38 for a value of 12 bits.'] : []),
      ...(m.longTone ? ['The manual gives a stored tone (command 06) 256 bytes in one place and the 128 of command 04 in another. The editor reads both and stores in the form that it read.'] : []),
    ],
    simulate: () => simulate(m, { blank, setName, emptySeq, emptyPat, global }),
  };
  return Object.assign(def, { _test: { m, msg, read, tone, sequence, pattern, global, place, blank, TONE, GLOBAL, storedIn, editMsg, storeMsg, askStored } });
}
const hex = (x) => x.toString(16).toUpperCase().padStart(2, '0');

// ------------------------------------------------------------------ translation
function translator(m, { TONE, blank, nameOf, setName, hasKey }) {
  const Y = m.syn, FAMILY = 'kiwi-technics', p = Object.fromEntries(TONE.map((x) => [x.key, x])), centred = (k) => p[k].min < 0;
  const wave = (n, waves) => waves?.[n], top = (k) => p[k].max;
  const toCommon = (d) => {
    const g = (k) => readParam(d, p[k]), u = (k) => (k && hasKey.has(k) ? Math.max(-1, Math.min(1, g(k) / (centred(k) ? 63 * (p[k].wide ? 32.5 : 1) : top(k)))) : 0), envOf = (n) => adsr(u(`e${n}a`), u(`e${n}d`), u(`e${n}s`), u(`e${n}r`));
    const osc = [], bal = Y.balance ? (centred(Y.balance) ? u(Y.balance) : 2 * u(Y.balance) - 1) : 0;
    Y.osc.forEach((o, i) => {
      const semis = o.tune ? (o.half ? (g(o.tune) - 24) / 2 : g(o.tune) * o.tuneOf) : 0, coarse = Math.round(semis), fine = Math.round(100 * (semis - coarse) + (o.fine ? g(o.fine) * o.fineOf : 0));
      const level = o.level ? u(o.level) : Y.balance ? Math.min(1, i ? 1 + bal : 1 - bal) : 1, at = { coarse: o.range[g(o.rangeKey)] + coarse, ...(fine ? { fine } : {}), level };
      const w = o.waveKey ? [wave(g(o.waveKey), o.waves)] : [g(o.saw) && (u(o.shape) > 0.5 ? 'triangle' : 'saw'), g(o.pulse) && 'square', o.noise && g(o.noise) && 'noise'];
      for (const x of w.filter(Boolean)) {
        const square = x === 'square' || x === 'pulse', moves = o.pwm ? u(o.pwm) : o.pw && g(o.waveKey) === o.pwmWhen ? u(o.pw) : 0, width = o.pw && !(o.pwmWhen && moves) ? 0.5 - 0.45 * u(o.pw) : x === 'pulse' ? 0.25 : 0.5;
        osc.push({ ...at, wave: square ? 'square' : x, ...(square ? { pulseWidth: width, ...(moves ? { pwmDepth: moves } : {}) } : {}), ...(i && Y.xmod && g(Y.xmod) && g(Y.xmod) !== Y.cross ? { sync: true } : {}) });
      }
      if (o.sub && g(o.sub)) osc.push({ wave: 'square', coarse: at.coarse - 12 * g(o.sub), level: 0.7 });
    });
    const byEnv = (k, usual) => (k ? g(k) + 1 : usual), o0 = Y.osc[0], mg = Y.mg ? u('l1level') : 0, gated = g(Y.gate) === Y.gateValue, ampEnv = Y.ampBy ? (Y.gateValue === 0 ? g(Y.ampBy) : g(Y.ampBy) + 1) : Y.ampEnv;
    const mode = g(Y.voiceKey), lfoOf = (k, by) => (k ? { [`lfo${byEnv(by, 1)}`]: u(k) } : {}), sign = (k) => (k && g(k) ? -1 : 1);
    const c = {
      model: COMMON_MODEL, kind: 'patch', name: nameOf(d), osc,
      voice: { mode: mode === Y.voice.unison || (m.patterns && mode === 3) ? 'unison' : Y.voice.mono !== undefined && mode >= Y.voice.mono ? 'mono' : 'poly', ...(Y.porta ? { portamento: { on: g(Y.porta) > 0, time: u(Y.porta) } } : {}) },
      pitch: { ...(Y.mg ? { lfo1: g('mgVco') ? mg : 0 } : { ...lfoOf(o0.lfo, o0.lfoBy), envDepth: sign(o0.envPol) * u(o0.env) }), target: 'osc1+2' },
      mix: { balance: bal, crossMod: Y.xmod && g(Y.xmod) === Y.cross ? 0.5 : 0 },
      filter: { type: 'lpf', slope: 24, cutoff: u(Y.cutoff), resonance: u(Y.reso), keyTrack: u(Y.fkey), envDepth: sign(Y.fenvPol) * u(Y.fenv), env: envOf(Y.envs > 1 ? byEnv(Y.fenvBy, 1) : 1), ...(Y.mg ? { lfo1: g('mgVcf') ? mg : 0 } : lfoOf(Y.flfo, Y.flfoBy)) },
      amp: { level: u(Y.level), env: gated ? adsr(0, 0, 1, 0) : envOf(Math.max(1, ampEnv)), ...(Y.mg ? { lfo1: g('mgVca') ? mg : 0 } : lfoOf(Y.alfo, Y.alfoBy)) },
      lfo: Y.lfos.map((l) => ({ wave: l.wave ? ['sine', 'triangle', 'square', 'saw', 'saw', 'sample-hold', 'sample-hold'][g(l.wave)] : 'triangle', rate: u(l.rate), fade: u(l.fade) })),
      extra: { family: FAMILY, model: m.id, tone: toBase64(Uint8Array.from(d)), match: hashBytes(Uint8Array.from(d)) },
    };
    if (Y.fdyn) c.velocity = { on: true, depths: { 'amp level': u(Y.adyn), 'filter envelope': u(Y.fdyn) } };
    if (Y.chorusKey) c.effects = { modulation: { type: 'Chorus', level: g(Y.chorusKey) ? 1 : 0, ...(Y.chorusRate ? { rate: u(Y.chorusRate) } : {}) } };
    return c;
  };
  const fromCommon = (c, from) => {
    const r = emptyReport();
    if (c?.extra?.family === FAMILY && c.extra.model === m.id && c.extra.tone) { const data = fromBase64(c.extra.tone); if (data.length === SIZE) { r.mapped.push('the whole tone'); return { data, report: r }; } }
    const d = from?.length === SIZE ? Uint8Array.from(from) : blank(), num = Number.isFinite;
    const put = (k, v, what) => { if (!k || !hasKey.has(k) || !num(v)) return false; writeParam(d, p[k], v); if (what) r.mapped.push(what); return true; }, u = (k, v, what) => num(v) && k && hasKey.has(k) && put(k, clamp(v * (centred(k) ? 63 * (p[k].wide ? 32.5 : 1) : top(k)), p[k].min, top(k)), what);
    if (c?.name) setName(d, c.name);
    const list = (c?.osc || []).filter((o) => o?.wave && o.level !== 0), noise = list.find((o) => o.wave === 'noise'), tones = list.filter((o) => o.wave !== 'noise'), pitchOf = (o) => ({ 'wide-': -24, 'wide+': 24 }[o.coarse] ?? (Number(o.coarse) || 0)) + 12 * (c.voice?.octave || 0);
    if (list.length) {
      const slots = tones.slice(0, Y.osc.length), one = Y.osc.length === 1, low = one && tones[1] && pitchOf(tones[0]) - pitchOf(tones[1]) >= 12 ? tones[1] : null;
      if (one) { put(Y.osc[0].sub, low ? Math.min(2, Math.round((pitchOf(tones[0]) - pitchOf(low)) / 12)) : 0, low && 'sub oscillator'); }
      if (tones.length > slots.length + (low ? 1 : 0)) r.dropped.push('more oscillators than the unit has');
      slots.forEach((o, i) => {
        const y = Y.osc[i], semis = pitchOf(o), ranges = Object.entries(y.range), [v, near] = ranges.reduce((a, b) => (Math.abs(b[1] - semis) < Math.abs(a[1] - semis) ? b : a)), left = semis - near;
        put(y.rangeKey, +v, `oscillator ${i + 1} octave`); if (y.tune) { put(y.tune, y.half ? clamp(24 + 2 * left, 0, 48) : clamp(left / y.tuneOf, -63, 63)); if (Math.abs(left) > 12) r.approximated.push(`oscillator ${i + 1} pitch to the nearest it reaches`); } else if (left) r.approximated.push('oscillator pitch to the octave');
        if (o.fine) { if (y.fine) put(y.fine, clamp(o.fine / y.fineOf, -63, 63), `oscillator ${i + 1} fine tune`); else r.dropped.push(`oscillator ${i + 1} fine tune`); } else if (y.fine) put(y.fine, 0);
        const square = /^(square|pulse)$/.test(o.wave), bright = !/triangle|sine/.test(o.wave), w = num(o.pulseWidth) ? Math.min(o.pulseWidth, 1 - o.pulseWidth) : 0.5, moves = Math.abs(o.pwmDepth || 0);
        if (y.saw) { put(y.saw, square ? 0 : 1); put(y.pulse, square ? 1 : 0); u(y.shape, bright ? 0 : 1); if (square) { u(y.pw, (0.5 - w) / 0.45); u(y.pwm, moves); } } else {
          const names = Object.entries(y.waves), want = square ? (y.pw ? null : w < 0.4 ? 'pulse' : 'square') : 'saw';
          put(y.waveKey, y.pw && square ? (moves ? y.pwmWhen : 1) : +(names.find(([, n]) => n === want) ?? names.find(([, n]) => n === 'square') ?? names[0])[0]); if (y.pw && square) u(y.pw, moves || (0.5 - w) / 0.45); if (square && !y.pw && moves) r.dropped.push('pulse width modulation');
        }
        (square || o.wave === 'saw' || (y.saw && o.wave === 'triangle') ? r.mapped : r.approximated).push(square || o.wave === 'saw' || (y.saw && o.wave === 'triangle') ? `oscillator ${i + 1} wave` : `oscillator ${i + 1} wave ${o.wave} as ${y.saw && !bright ? 'a triangle' : 'a sawtooth'}`);
        if (y.level) u(y.level, o.level ?? 1, `oscillator ${i + 1} level`);
      });
      const last = Y.osc.at(-1), second = slots[1], free = !second && Y.osc.length > 1;
      if (Y.balance) { const a = slots[0]?.level ?? (slots[0] ? 1 : 0), b = second ? second.level ?? 1 : 0, t = a + b ? (b - a) / Math.max(a, b) : 0; if (centred(Y.balance)) u(Y.balance, t); else u(Y.balance, (t + 1) / 2); }
      if (last.level && free) put(last.level, 0);
      if (last.noise) put(last.noise, noise ? 1 : 0); else if (noise && free && last.waves) { const k = Object.entries(last.waves).find(([, n]) => n === 'noise'); if (k) { put(last.waveKey, +k[0]); if (last.level) u(last.level, noise.level ?? 0.5); else if (Y.balance) u(Y.balance, ((noise.level ?? 0.5) - 1)); } }
      if (noise) { if (last.noise || (free && last.waves)) r.mapped.push('noise'); else r.dropped.push('noise'); }
      if (last.noise && noise && free) { put(last.saw, 0); put(last.pulse, 0); u(Y.balance, (noise.level ?? 0.5) / 2); }
      const sync = slots.some((o) => o.sync), cross = (c.mix?.crossMod || 0) > 0; if (Y.xmod) put(Y.xmod, sync ? Y.sync : cross ? Y.cross : 0, (sync || cross) && (sync ? 'oscillator sync' : 'cross modulation')); else if (sync || cross) r.dropped.push('sync and cross modulation');
      if (c.mix?.ring) r.dropped.push('ring modulation');
    }
    const putEnv = (n, e, what) => { if (!e) return; u(`e${n}a`, e.attack, what); u(`e${n}d`, e.decay); u(`e${n}s`, e.sustain ?? 0); u(`e${n}r`, e.release ?? 0); }, f = c?.filter, a = c?.amp;
    if (f) { u(Y.cutoff, f.cutoff, 'filter cutoff'); u(Y.reso, f.resonance, 'resonance'); u(Y.fkey, f.keyTrack, 'filter key follow'); if (num(f.envDepth)) { if (Y.fenvPol) put(Y.fenvPol, f.envDepth < 0 ? 1 : 0); u(Y.fenv, Y.fenvPol ? Math.abs(f.envDepth) : f.envDepth, 'filter envelope depth'); } if (f.type && f.type !== 'lpf') r.approximated.push(`filter type ${f.type} as low-pass`); }
    u(Y.level, a?.level, 'level');
    if (Y.envs === 1) { putEnv(1, a?.env ?? f?.env, 'envelope'); put(Y.gate, 0); if (a?.env && f?.env && ['attack', 'decay', 'sustain', 'release'].some((k) => Math.abs((a.env[k] || 0) - (f.env[k] || 0)) > 0.05)) r.approximated.push('two envelopes as one: the amplifier\'s'); } else {
      if (f?.env) { putEnv(1, f.env, 'filter envelope'); put(Y.fenvBy, 0); } if (a?.env) { putEnv(2, a.env, 'amplifier envelope'); if (Y.gateValue === 0) put(Y.ampBy, 2); else { put(Y.gate, 0); put(Y.ampBy, 1); } }
    }
    const lfoTo = (x, k, by, what) => { if (!x || !k) return; const second = Math.abs(x.lfo2 || 0) > Math.abs(x.lfo1 || 0); if (!num(x.lfo1) && !num(x.lfo2)) return; const v = (second ? x.lfo2 : x.lfo1) || 0; u(k, centred(k) ? v : Math.abs(v), v && what); put(by, second ? 1 : 0); };
    if (Y.mg) { const depth = [['mgVco', c?.pitch?.lfo1], ['mgVcf', f?.lfo1], ['mgVca', a?.lfo1]].map(([k, v]) => [k, Math.abs(v || 0)]), most = Math.max(...depth.map(([, v]) => v)); if (c?.pitch || f || a) { u('l1level', most, most && 'LFO depth'); for (const [k, v] of depth) put(k, v > 0.02 ? 1 : 0); if (depth.filter(([, v]) => v > 0.02 && v < most - 0.05).length) r.approximated.push('the LFO has one level for pitch, filter and amplifier'); } if (c?.pitch?.envDepth) r.dropped.push('the pitch envelope'); } else {
      for (const o of Y.osc) { lfoTo(c?.pitch, o.lfo, o.lfoBy, 'LFO to the pitch'); if (num(c?.pitch?.envDepth)) { if (o.envPol) put(o.envPol, c.pitch.envDepth < 0 ? 1 : 0); u(o.env, centred(o.env) ? c.pitch.envDepth : Math.abs(c.pitch.envDepth), c.pitch.envDepth && 'envelope to the pitch'); } }
      lfoTo(f, Y.flfo, Y.flfoBy, 'LFO to the filter'); lfoTo(a, Y.alfo, Y.alfoBy, 'LFO to the amplifier');
    }
    (c?.lfo || []).forEach((l, i) => {
      const y = Y.lfos[i]; if (!l) return; if (!y) { if (l.rate) r.dropped.push(`LFO ${i + 1}`); return; }
      u(y.rate, l.rate, `LFO ${i + 1} speed`); u(y.fade, l.fade); if (!l.wave) return;
      if (y.wave) put(y.wave, { sine: 0, triangle: 1, square: 2, saw: 3, 'sample-hold': 5 }[l.wave] ?? 1, `LFO ${i + 1} wave`); else if (l.wave !== 'triangle') r.approximated.push(`LFO ${l.wave} as its own wave`);
    });
    const v = c?.voice; if (v?.mode) { const kind = /mono|legato/.test(v.mode) ? 'mono' : v.mode === 'unison' ? 'unison' : 'poly', to = Y.voice[kind]; if (to === undefined) r.approximated.push(`${v.mode} as poly`); put(Y.voiceKey, to ?? Y.voice.poly, 'voice mode'); }
    if (v?.portamento) { if (Y.porta) u(Y.porta, v.portamento.on ? v.portamento.time : 0, v.portamento.on && 'portamento'); else if (v.portamento.on) r.dropped.push('portamento'); }
    const deep = c?.velocity && c.velocity.on !== false ? Object.entries(c.velocity.depths || {}).filter(([, x]) => x) : [], vel = (re) => Math.abs(deep.find(([k]) => re.test(k))?.[1] ?? 0);
    if (Y.fdyn) { if (c?.velocity) { u(Y.adyn, vel(/amp|level|volume/i), deep.length && 'velocity'); u(Y.fdyn, vel(/filter|cutoff/i)); } } else if (deep.length) r.dropped.push('velocity');
    for (const [k, x] of Object.entries(c?.effects || {})) { const chorus = k === 'modulation' && Y.chorusKey; if (!x?.level) { if (chorus) put(Y.chorusKey, 0); continue; } if (chorus && /chorus|ensemble/i.test(x.type || '')) { put(Y.chorusKey, 1, 'chorus'); u(Y.chorusRate, x.rate); } else r.dropped.push(x.type ? `${k}: ${x.type}` : k); }
    return { data: d, report: tidy(r) };
  };
  return { toCommon, fromCommon };
}

// ------------------------------------------------------------------ demo mode: what the manual says of the unit
export function simulate(m, { blank, setName, emptySeq, emptyPat, global }) {
  const L = m.lead?.length ?? 0, S = m.seq, WORDS = ['Brass', 'Strings', 'Bass', 'Lead', 'Pad', 'Organ', 'Bells', 'Sweep'], cut = m.tone.sound.flatMap(([, rows]) => rows).find(([, k]) => k === 'cutoff');
  const make = (n) => { const d = setName(blank(), `${WORDS[n % 8]} ${n + 1}`); d[cut[0]] = cut[3] === 'wide' ? 8 + ((n * 7) % 24) : 40 + ((n * 11) % 80); return d; };
  const seqOf = (i) => { const d = putText(emptySeq(), S.name, 20, i < 2 ? `Demo ${i + 1}` : 'Empty'); if (i < 2) { d[S.length] = 16; for (const s of range(16)) { const o = S.first + s * S.width; d[o] = 48 + [0, 3, 7, 12][s & 3] + 5 * i; if (s % 4 === 3) d[o + 6] = 0x20; if (S.width > 7) d[o + 7] = 100; } } return d; };
  const patOf = (i) => { const d = putText(emptyPat(), 0, 20, `Pattern ${i + 1}`); d.set([1 + i, 5, 9, 5].map((x) => x & 15), 20); return d; };
  const u = { id: 0, tones: new Map(), get(n) { if (!this.tones.has(n)) this.tones.set(n, make(n)); return this.tones.get(n); }, edit: make(0), seqs: range(S.count).map(seqOf), pats: range(m.patterns ?? 0).map(patOf), global: global.init(), sent: [] };
  u.seq = Uint8Array.from(u.seqs[0]); u.pat = u.pats[0] && Uint8Array.from(u.pats[0]); if (m.protectAt) u.global[m.protectAt] = 1;
  return {
    unit: u,
    handle(raw) {
      if (m.identity && raw[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 6 && raw[4] === 1) return [[0xf0, 0x7e, 0, 6, 2, ...MAKER, KIWI, m.code, 0, 1, 40, 1, 0, 12, 0, 0xf7]];
      const x = parse(m, raw); if (!x || (x.dev !== null && x.dev !== u.id)) return []; u.sent.push(x);
      const ctx = { deviceId: u.id }, back = (op, data) => [frame(m, ctx, op, data)], lead = m.lead ?? [], b = x.data.slice(x.op === 1 || x.op === 2 || x.op === 0x0f || x.op === 0x10 ? 0 : L), n = b[0] * 128 + b[1], open = !m.protectAt || u.global[m.protectAt];
      const loadTone = () => { u.edit = Uint8Array.from(u.get(n)); };
      switch (x.op) {
        case 0x01: return back(0x02, u.global); case 0x02: u.global = Uint8Array.from(b); return [];
        case 0x03: return back(0x04, [...lead, 0, 0, ...u.edit]); case 0x04: u.edit = Uint8Array.from(b.slice(2)); return [];
        case 0x05: loadTone(); return back(0x06, [...lead, ...b, ...u.edit]); case 0x06: if (open && n < m.tones) { u.tones.set(n, Uint8Array.from(b.slice(2, 2 + SIZE))); loadTone(); } return [];
        case 0x07: u.pat = Uint8Array.from(u.pats[b[0]]); return back(0x08, [b[0], ...u.pat]); case 0x08: u.pats[b[0]] = Uint8Array.from(b.slice(1)); u.pat = Uint8Array.from(b.slice(1)); return [];
        case 0x09: u.seq = Uint8Array.from(u.seqs[b[0]]); return back(0x0a, [...lead, b[0], ...u.seq]); case 0x0a: if (open) { u.seqs[b[0]] = Uint8Array.from(b.slice(1)); u.seq = Uint8Array.from(b.slice(1)); } return [];
        case 0x0b: loadTone(); return back(0x0c, [...b, ...u.edit.slice(0, m.nameLength)]);
        case 0x0d: return back(0x0e, [...lead, b[0], ...(m.wideParam ? [0] : []), u.edit[b[0]]]);
        case 0x0e: { const w = cards(m.sections.flatMap(([k]) => m.tone[k])).find((p) => p.wide && p.offset === b[0]); if (w) u.edit.set(b.slice(1, 3), b[0]); else u.edit[b[0]] = b.at(-1); return []; }
        case 0x10: u.global[b[0]] = b.at(-1); return [];
        case 0x11: return back(0x12, [0, ...u.pat]); case 0x12: u.pat = Uint8Array.from(b.slice(1)); return [];
        case 0x13: return S.noEdit ? [] : back(0x14, [...lead, 0, ...u.seq]); case 0x14: u.seq = Uint8Array.from(b.slice(1)); return [];
        default: return [];
      }
    },
  };
}
