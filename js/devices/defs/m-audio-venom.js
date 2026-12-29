// M-Audio Venom: Single and Multi Programs, the arpeggiator patterns and the global settings, all by System Exclusive.
// From the maker's user guide alone: the licence of its firmware forbids reading the program (docs/devices/m-audio-venom.md): fromDocs.
import * as F from './m-audio-venom-data.js';
import * as T from './m-audio-venom-translate.js';
import { groove, orderOf } from './m-audio-venom-pattern.js';
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { requestObject } from '../generic/objects.js';
import { hashBytes } from './translate-helpers.js';

const { NAME, CMD, msg, upTo } = F, u8 = (l) => Uint8Array.from(l), FAMILY = 'm-audio-venom', chOf = (ctx) => (ctx?.channel ?? 0) & 15;
const LETTER = ' ABCD', WHAT = { single: 'Single', multi: 'Multi', header: 'Pattern settings', notes: 'Pattern notes', global: 'Global settings', effects: 'Effects' };
/** Bank and number of a stored item, as the unit shows them: C 15. */
const place = (b, n) => `${LETTER[b] ?? b} ${n}`, USER = { single: [3, 4], multi: [2], header: [2], notes: [2] };
/** target: 0 the Single Program, 1-4 the parts of the Multi; undo: what the last stores replaced; word: which byte says "received". */
const unit = { target: 0, undo: [], good: CMD.ack, last: null };

// ------------------------------------------------------------------ the two words of the handshake
// The guide's list of commands gives 7E for "received" and 7F for "not received", its section on the handshake gives them the other way
// round, more than once. So 7F counts as "received" until the unit sends a dump again after it: then the two change places.
const bad = () => (unit.good === CMD.ack ? CMD.nak : CMD.ack), sameAs = (a, b) => !!a && a.length === b.length && a.every((x, i) => x === b[i]);
function answer(r) {
  if (!F.isDump(r)) return null; const now = Date.now(); if (!F.sound(r)) return msg.word(bad());
  if (sameAs(unit.last?.raw, r) && now - unit.last.at < 300) unit.good = bad(); unit.last = { raw: u8(r), at: now }; return msg.word(unit.good);
}
const isWord = (r) => [CMD.ack, CMD.nak, CMD.cancel].includes(F.cmdOf(r)), waits = (b) => (F.cmdOf(b) === CMD.write && b[7] < 8) || [CMD.recall, CMD.store].includes(F.cmdOf(b));
const refusal = (r) => (F.cmdOf(r) === CMD.cancel ? `The ${NAME} stopped the transfer.` : F.cmdOf(r) === bad() ? `The ${NAME} did not take the data.` : null);
const awaitOnSend = (b) => (waits(b) ? { answer: isWord, ok: (r) => F.cmdOf(r) === unit.good, timeout: 3000 } : null);
/** A question and its answer; the api of the Pattern page has no request of its own. */
const ask1 = (api, ...x) => (api.request ? api.request(...x) : requestObject(api.g, ...x));
const put = (api, m) => ask1(api, m, isWord, (r) => { const no = refusal(r); if (no) throw new Error(no); return true; });

// ------------------------------------------------------------------ reading and storing
const whole = (m) => { if (m.short) throw new Error(`The ${NAME} sent ${m.short} bytes, its guide lists ${m.size}. Nothing was read.`); return m.data; };
const readStored = (api, kind, bank, n) => ask1(api, msg.askStored(kind, bank, n), (r) => { const m = F.parse(r); return m?.form === 'stored' && m.kind === kind && m.bank === bank && m.n === n; }, (r) => whole(F.parse(r)));
/** Bytes that say where a program is stored change with the place, so they do not count. */
const PLACE = { single: [2, 3], multi: [7, 8] }, same = (kind, a, b) => a.length === b.length && a.every((x, i) => x === b[i] || PLACE[kind]?.includes(i));
const storesOf = (l) => l.map((r) => F.parse(r)).filter((m) => m?.form === 'stored' && m.data);
/** Before a store: what it replaces is read and kept for Put back. */
async function beforeWrite(api, msgs) {
  const old = []; for (const m of storesOf(msgs)) old.push(msg.stored(m.kind, m.bank, m.n, await readStored(api, m.kind, m.bank, m.n)));
  if (old.length) { unit.undo.push(old); if (unit.undo.length > 10) unit.undo.shift(); } return true;
}
const putBack = {
  label: 'Put back', title: 'Undo the last store: write what it replaced', available: () => unit.undo.length > 0,
  run: async (api) => {
    const last = unit.undo.at(-1); if (!last || !(await api.confirm('Put back', `Write what the last store replaced back into the ${NAME}?`, 'Put back'))) return false;
    for (const m of last) await put(api, m); unit.undo.pop(); api.toast('The last store is undone.', 'good'); api.g?.emit?.('refresh'); return true;
  },
};
const FACTORY = { single: 'Banks A and B are the factory programs.', multi: 'Bank A has the factory programs.', header: 'Bank A has the factory patterns.' };
function slots(kind, banks, nameOf, target) {
  return {
    label: kind === 'header' ? 'Patterns' : 'Programs', banks, count: 128, slotLabel: (_b, i) => String(i), name: nameOf, writable: (b) => USER[kind].includes(Number(b)), note: () => `${FACTORY[kind]} They cannot be replaced.`,
    fetch: async (api, b, i) => { const d = await readStored(api, kind, Number(b), i); api.send(msg.buffer(kind, d, target())); return d; }, fetchName: async (api, b, i) => nameOf(await readStored(api, kind, Number(b), i)),
    ...(kind === 'header' ? {} : { recall: (b, i) => msg.recall(kind, Number(b), i) }),
    store: (b, i, _ctx, d) => [msg.stored(kind, Number(b), i, d)], storeQuestion: (b, i, _ctx, d) => `Store "${nameOf(d)}" as ${place(b, i)}? It replaces that ${kind === 'header' ? "pattern's settings" : 'program'}.`,
    stored: async (api, b, i, d) => same(kind, await readStored(api, kind, Number(b), i), d),
  };
}
/** An object that lives in an edit buffer. */
function buffered(kind, target, x) {
  const nameAt = { single: 188, multi: 163, header: 10 }[kind], name = (d) => F.nameAt(d, nameAt), send = (p, d, t = target()) => upTo(10).map((i) => msg.param(kind, nameAt + i, d[nameAt + i], t));
  return {
    size: { single: F.SINGLE, multi: F.MULTI, header: F.HEADER }[kind], cols: 4, needs: 'sysex', name,
    request: () => msg.askBuffer(kind, target()), match: (r) => { const m = F.parse(r); return m?.form === 'buffer' && m.kind === kind && m.target === target(); }, decode: (r) => whole(F.parse(r)),
    receive: (r, d, ctx) => {
      const m = F.parse(r); if (m?.kind === kind && m.target === target()) { if (m.form === 'buffer' && m.data) return m.data; if (m.form === 'param' && m.at < d.length) { const o = u8(d); o[m.at] = m.value & 255; return o; } }
      if (kind !== 'single' || target() || (r[0] & 0xf0) !== 0xb0 || (r[0] & 15) !== chOf(ctx)) return null; const at = F.CCS[r[1]]; if (at === undefined || d[at] === r[2]) return null; const o = u8(d); o[at] = r[2]; return o;
    },
    sendParam: (p, _v, d) => msg.param(kind, p.offset, d[p.offset], target()),
    nameField: { length: 10, get: name, set: (d, s) => { F.putName(d, nameAt, s); return d; }, send: (d) => send(null, d), allow: (c) => c > 31 && c < 127, help: '10 characters' },
    sendAll: { label: 'Send', title: 'Send everything on this page to be played. Nothing is stored', memory: false, build: (d) => [msg.buffer(kind, d, target())] },
    toSyx: (d) => [msg.buffer(kind, d, target())], fromSyx: (l) => l.map((r) => F.parse(r)).find((m) => m?.kind === kind && m.data)?.data ?? null, ...x,
  };
}
const target = {
  label: 'Edit', title: 'The Single Program, or a part of the Multi that plays now',
  options: (ctx) => [[0, 'Single'], ...upTo(F.PARTS).map((p) => { const m = ctx?.data?.multi, o = 13 + 20 * p, n = m && ctx?.names?.single?.get?.(`${m[o] + 1}:${m[o + 1]}`); return [p + 1, `Part ${p + 1}${n ? `: ${n}` : ''}`]; })],
  value: () => unit.target, set: (v) => { unit.target = Number(v); },
};

// ------------------------------------------------------------------ Single Program
const readParam = (api, kind, at, t) => ask1(api, msg.askParam(kind, at, t), (r) => { const m = F.parse(r); return m?.form === 'param' && m.kind === kind && m.target === t && m.at === at; }, (r) => F.parse(r).value);
async function switches(api) {
  if (unit.target) { api.toast('Choose Edit: Single first. These switches go by the MIDI channel, which parts can share.', 'warn'); return false; }
  if (!api.needsConnection({ both: true, what: 'Switches' })) return false;
  const v = await api.form('Switches', F.SWITCHES.map(([key, label]) => ({ key, label, type: 'select', value: '', options: [['', 'As it is'], ['1', 'On'], ['0', 'Off']] })), 'Send'); if (!v) return false;
  const out = F.SWITCHES.filter(([key]) => v[key] === '1' || v[key] === '0').flatMap(([key, , n, on, off]) => F.switchMessages(n, v[key] === '1' ? on : off, chOf(api.ctx))); if (!out.length) return false;
  api.send(out); const d = u8(api.data); for (const at of [0, 24]) d[at] = (await readParam(api, 'single', at, 0)) & 255; api.setData(d); return true;
}
const mode = (kind, title) => ({ label: `${WHAT[kind]} mode`, title, run: (api) => api.send(msg.recall(kind, 0, 0)) });
const single = buffered('single', () => unit.target, {
  key: 'single', page: 'Single', icon: '◆', label: 'Single Program', target, init: F.initSingle, params: F.singleParams(), sections: F.SINGLE_SECTIONS, category: (d) => T.toCommon(d).category, namesFrom: ['header'],
  layout: ['Oscillator 1', 'Oscillator 2', 'Oscillator 3', 'Oscillators', 'Mix', 'Filter', 'Envelope 1', 'Envelope 2', 'Envelope 3', 'Voice', 'Pitch', 'LFO 1', 'LFO 2', 'LFO 3', 'A-Mod', 'Insert FX', 'EQ', 'Channel', 'Mod matrix', 'Aux FX 1', 'Aux FX 2', 'Master', 'Arpeggiator'].map((group) => ({ group, ...(group === 'Mod matrix' ? { wide: true } : {}) })),
  groupInfo: {
    'Envelope 1': { note: 'Always works on the level.' }, 'Envelope 2': { note: 'For the filter, by the Mod matrix.' }, 'LFO 3': { note: 'One for all voices.' }, 'Mod matrix': { wide: true, note: 'A source that is different for each voice cannot move something that all voices share, such as the rate of LFO 3.' },
    Oscillators: { note: 'Sync, keytrack, waveshape and glide on or off: the button Switches.' }, 'Insert FX': { note: 'Choose the effect under Channel.' },
  },
  note: `The program being played. Each change is heard at once. Edit a part when the ${NAME} is in Multi mode.`, toCommon: T.toCommon, fromCommon: T.fromCommon,
  actions: [{ label: 'Switches...', title: 'Sync, keytrack, waveshape and glide', run: switches }, mode('single', 'Go to Single mode, without loading a program'), { label: 'Init', title: 'A simple start sound. Nothing is sent before you change something or press Send', run: (api) => api.setData(F.initSingle()) }, putBack],
  slots: slots('single', [[1, 'A (factory)'], [2, 'B (factory)'], [3, 'C'], [4, 'D']], (d) => F.nameAt(d, 188), () => unit.target),
});

// ------------------------------------------------------------------ Multi, patterns, global settings
const ownOnly = (kind, init, nameOf) => ({
  toCommon: (d) => ({ model: COMMON_MODEL, kind, name: nameOf(d), extra: { family: FAMILY, [kind]: toBase64(d), match: hashBytes(d) } }),
  fromCommon: (c) => { const r = emptyReport(), d = c?.extra?.family === FAMILY && c.extra[kind] ? fromBase64(c.extra[kind]) : null; if (d?.length === init().length) { r.mapped.push('everything'); return { data: d, report: r, choices: [] }; } r.dropped.push(`This is not from a ${NAME}`); return { data: init(), report: r, choices: [] }; },
});
const none = () => 0;
const multi = buffered('multi', none, {
  key: 'multi', page: 'Multi', icon: '▦', label: 'Multi Program', init: F.initMulti, params: F.multiParams(), sections: F.MULTI_SECTIONS, namesFrom: ['single', 'header'],
  multi: { label: 'Parts', count: F.PARTS, section: (i) => `p${i}`, partLabel: (i) => `Part ${i + 1}`, columns: [{ label: 'On', params: ['Enable'], role: 'on' }, { label: 'Program', params: ['Bank', 'Program'], role: 'patch' }, { label: 'Channel', params: ['MIDI channel'], role: 'channel' }, { label: 'Volume', params: ['Volume'], role: 'level' }, { label: 'Pan', params: ['Pan'], role: 'pan' }], channels: upTo(16).map((i) => [i + 1, String(i + 1)]) },
  layout: ['Part', 'Range', 'Control', 'Voice', 'Channel', 'Arpeggiator', 'Aux FX 1', 'Aux FX 2', 'Master'].map((group) => ({ group })),
  groupInfo: { Voice: { note: 'With "Single", the part uses the settings kept in its program.' }, Channel: { note: 'With "Single", the part uses the settings kept in its program.' }, Arpeggiator: { note: 'With "Single", the part uses the settings kept in its program.' } },
  note: 'Four parts, each with a Single Program. Edit the sound of a part on the Single page.', ...ownOnly('multi', F.initMulti, (d) => F.nameAt(d, 163)),
  actions: [mode('multi', 'Go to Multi mode, without loading a program'), { label: 'Init', title: 'One part on, the others off. Nothing is sent before you change something or press Send', run: (api) => api.setData(F.initMulti()) }, putBack],
  slots: slots('multi', [[1, 'A (factory)'], [2, 'B']], (d) => F.nameAt(d, 163), none),
});
const header = buffered('header', () => unit.target, {
  key: 'header', page: 'Pattern settings', icon: '♫', label: 'Pattern settings', target, init: F.initHeader, params: F.arpRows(0, 'header', 'Arpeggiator', '', 'pattern'), sections: [{ key: 'header', label: 'Arpeggiator' }], layout: [{ group: 'Arpeggiator' }], mainlib: false, generator: false,
  note: 'The settings that a pattern keeps. Its notes are on the Pattern page.', actions: [putBack], slots: slots('header', [[1, 'A (factory)'], [2, 'B']], (d) => F.nameAt(d, 10), () => unit.target),
});
const word = (d, i) => d[2 * i] | (d[2 * i + 1] << 8);
const globals = {
  key: 'global', page: 'Global', icon: '⚙', label: 'Global settings', size: 2 * F.GLOBALS, cols: 4, needs: 'sysex', init: F.initGlobals, params: F.globalParams(), layout: ['Keyboard', 'Tuning and tempo', 'MIDI', 'Pedals and wheel', 'Audio'].map((group) => ({ group })), name: () => '', mainlib: false, generator: false,
  fetch: async (api) => { const d = new Uint8Array(2 * F.GLOBALS); for (let i = 0; i < F.GLOBALS; i++) { const v = await readParam(api, 'global', i, 0); d[2 * i] = v & 255; d[2 * i + 1] = v >> 8; } return d; },
  receive: (r, d) => { const m = F.parse(r); if (m?.form !== 'param' || m.kind !== 'global' || m.at >= F.GLOBALS) return null; const o = u8(d); o[2 * m.at] = m.value & 255; o[2 * m.at + 1] = m.value >> 8; return o; },
  sendParam: (p, _v, d) => msg.param('global', p.offset / 2, word(d, p.offset / 2)), toSyx: (d) => upTo(F.GLOBALS).map((i) => msg.param('global', i, word(d, i))),
  fromSyx: (l) => { const got = l.map((r) => F.parse(r)).filter((m) => m?.form === 'param' && m.kind === 'global' && m.at < F.GLOBALS); if (got.length < F.GLOBALS) return null; const d = F.initGlobals(); for (const m of got) { d[2 * m.at] = m.value & 255; d[2 * m.at + 1] = m.value >> 8; } return d; },
  note: 'Each change goes to the unit at once.', sendAll: { label: 'Send all', title: 'All global settings', memory: true, build: (d) => upTo(F.GLOBALS).map((i) => msg.param('global', i, word(d, i))) },
};

// ------------------------------------------------------------------ messages
const nameOf = (m) => ({ single: 188, multi: 163, header: 10 }[m.kind] === undefined ? '' : F.nameAt(m.data, { single: 188, multi: 163, header: 10 }[m.kind]));
const where = (m) => (m.kind === 'global' || m.kind === 'multi' || m.kind === 'effects' ? '' : m.target ? `, part ${m.target}` : ', Single');
function describe(r) {
  if (!F.isOwn(r)) return null; const c = F.cmdOf(r), m = F.parse(r);
  if (m?.form === 'param') return `${NAME} ${WHAT[m.kind]}${where(m)}: setting ${m.at} = ${m.value}`; if (m?.form === 'name') return `${NAME} name of ${WHAT[m.kind]} ${place(m.bank, m.n)}`;
  if (m) { const n = m.data ? nameOf(m) : ''; return `${NAME} ${WHAT[m.kind]}${m.form === 'stored' ? ` ${place(m.bank, m.n)}` : ` being played${where(m)}`}${n ? ` "${n}"` : ''}`; }
  return `${NAME} ${{ [CMD.ask]: 'request', [CMD.recall]: 'load a program', [CMD.store]: 'store', [CMD.cancel]: 'transfer stopped', [CMD.ack]: unit.good === CMD.ack ? 'received' : 'not received', [CMD.nak]: unit.good === CMD.nak ? 'received' : 'not received' }[c] ?? 'message'}`;
}
const items = (l) => l.flatMap((r, i) => {
  const m = F.parse(r); if (!m?.data || !['single', 'multi', 'header'].includes(m.kind)) return [];
  return [{ key: `${m.kind}-${m.bank ?? 'e'}-${m.n ?? m.target}-${i}`, label: m.form === 'stored' ? `${WHAT[m.kind]} ${place(m.bank, m.n)}` : WHAT[m.kind], name: nameOf(m), object: m.kind, data: m.data, msgs: [msg.buffer(m.kind, m.data, 0)] }];
});
function skipOnSend(b) {
  if (b[0] !== 0xf0) return null; const m = F.parse(b); if (!m || m.form === 'name' || (m.form !== 'param' && !m.data)) return `not data that the ${NAME} takes`;
  return m.form === 'stored' && !USER[m.kind].includes(m.bank) ? 'a factory bank, which cannot be replaced' : null;
}
function sendQuestion(l) {
  const s = storesOf(l), part = (k, w) => { const n = s.filter((m) => m.kind === k).length; return n ? [`${n} ${w}${n > 1 ? 's' : ''}`] : []; }; if (!s.length) return null;
  return { title: 'Replace what is stored', text: `Replace ${[...part('single', 'Single'), ...part('multi', 'Multi'), ...part('header', 'pattern setting'), ...part('notes', 'pattern')].join(', ')} on the ${NAME}? The editor reads them first, so Put back can undo it.`, ok: 'Replace' };
}
const ask = (kind, bank, label, entry) => upTo(128).map((n) => ({ label: `${label} ${place(bank, n)}`, entry, bytes: () => msg.askStored(kind, bank, n), timeout: 3000 }));

// ------------------------------------------------------------------ demo mode
/** A unit that answers as the guide says. o.swapped: 7E and 7F the other way round; o.order: the byte order of its patterns. */
export function simulate(o = {}) {
  const good = o.swapped ? CMD.nak : CMD.ack, no = o.swapped ? CMD.ack : CMD.nak, names = { single: 'DEMO', multi: 'MULTI', header: 'PATT' };
  const start = { single: F.initSingle, multi: F.initMulti, header: F.initHeader, notes: () => { const d = new Uint8Array(F.PATTERN_MAX); [[0, 100, 60], [40, 0, 60], [48, 90, 64], [80, 0, 64], [96, 100, 67], [140, 0, 67], [192, 0, 0x81]].forEach(([t, x, y], i) => d.set(o.order === 'le' ? [y, x, t & 255, t >> 8] : [t >> 8, t & 255, x, y], 4 * i)); return d; } }, at = { single: 188, multi: 163, header: 10 };
  const st = { mode: 'single', global: F.initGlobals(), effects: new Uint8Array(30), notesOn: [], stored: {}, buffers: {}, refused: 0, last: null };
  const slot = (kind, b, n) => { const k = `${kind}${b}:${n}`; if (!st.stored[k]) { const d = start[kind](); if (at[kind]) F.putName(d, at[kind], `${names[kind]} ${LETTER[b]}${n}`); st.stored[k] = d; } return st.stored[k]; };
  const buf = (kind, t = 0) => (kind === 'effects' ? st.effects : (st.buffers[`${kind}${t}`] ??= u8(slot(kind, 1, t)))), exists = (kind, b, n) => b >= 1 && b <= (kind === 'single' ? 4 : 2) && n < 128, say = (m) => { st.last = m; return [m]; };
  function own(b) {
    const c = b[6], [a, x, y] = b.slice(7, 10);
    if (c === no) return st.last && st.refused++ < 3 ? [st.last] : [msg.word(CMD.cancel)]; if (c === good || c === CMD.cancel) { st.refused = 0; return []; }
    if (c === CMD.ask) {
      if (a >= 8) { const m = F.parse(u8([...b.slice(0, 6), CMD.write, a, x, y, 0, 0, 0xf7])); if (!m) return []; const i = m.at; return [msg.param(m.kind, i, m.kind === 'global' ? word(st.global, i) : buf(m.kind, m.target)[i] ?? 0, m.target)]; }
      if (a === 0) { const t = BUFS[x]; return t ? say(msg.buffer(t[0], buf(...t), t[1])) : []; }
      const k = F.KINDS[a]?.[0]; return k && exists(k, x, y) ? say(msg.stored(k, x, y, slot(k, x, y))) : [];
    }
    if (c === CMD.recall) { const k = F.KINDS[a]?.[0]; if (k !== 'single' && k !== 'multi') return [msg.word(no)]; st.mode = k; if (x && exists(k, x, y)) st.buffers[`${k}0`] = u8(slot(k, x, y)); return [msg.word(good)]; }
    if (c === CMD.store) { const k = F.KINDS[a]?.[0]; if (!k || !exists(k, x, y) || !USER[k].includes(x)) return [msg.word(no)]; st.stored[`${k}${x}:${y}`] = u8(buf(k)); return [msg.word(good)]; }
    const m = F.parse(b); if (!m || m.short) return c === CMD.write ? [msg.word(no)] : [];
    if (m.form === 'param') { if (m.kind === 'global') { st.global[2 * m.at] = m.value & 255; st.global[2 * m.at + 1] = m.value >> 8; } else buf(m.kind, m.target)[m.at] = m.value & 255; return []; }
    if (m.form === 'buffer') st.buffers[`${m.kind}${m.target}`] = u8(m.data); else if (!USER[m.kind]?.includes(m.bank)) return [msg.word(no)]; else st.stored[`${m.kind}${m.bank}:${m.n}`] = u8(m.data); return [msg.word(good)];
  }
  let nrpn = 0; // (which bit is which switch is made up here: the guide does not say)
  function cc(c, v) { const d = buf('single'); if (c === 99) nrpn = v << 7 | nrpn & 127; else if (c === 98) nrpn = nrpn & ~127 | v; else if (c === 6) { const i = F.SWITCHES.findIndex((s) => s[2] === nrpn); if (i >= 0 && i < 6) d[24] = v > 63 ? d[24] | 1 << i : d[24] & ~(1 << i); } else if (c === 65) d[0] = v; else if (F.CCS[c] !== undefined) d[F.CCS[c]] = v; }
  return { state: st, slot, buf, handle(b) { if (b[0] === 0xf0) return F.isOwn(b) ? own(u8(b)) : []; const ch = o.channel ?? 0; if ((b[0] & 15) !== ch) return []; if ((b[0] & 0xf0) === 0xb0) cc(b[1], b[2]); if ((b[0] & 0xf0) === 0x90 && b[2]) st.notesOn.push([b[1], b[2]]); return []; } };
}
const BUFS = { 1: ['single', 0], 2: ['multi', 0], 3: ['single', 1], 4: ['single', 2], 5: ['single', 3], 6: ['single', 4], 7: ['effects', 0], ...Object.fromEntries(upTo(5).flatMap((t) => [[8 + t, ['header', t]], [13 + t, ['notes', t]]])) };

const CAN = ['sysex', 'reply', 'cc', 'nrpn', 'pc', 'notes', 'clock'];
/** By USB the unit shows two ports: its synthesizer and its MIDI sockets. */
const link = ({ output = '' } = {}) => (/venom.*midi|venom.*2$/i.test(output)
  ? { key: 'socket', label: 'USB, MIDI OUT socket', short: 'Socket', can: [], note: `This port is the MIDI OUT socket at the back of the ${NAME}, not its sounds. Choose the port Venom Synth.` }
  : { key: 'midi', label: 'USB or MIDI IN', short: 'MIDI', can: CAN, note: `By USB, choose the port Venom Synth. The other port is the MIDI sockets of the ${NAME}.` });

const def = {
  simulate, fromDocs: true, link, answer,
  linkNeeds: { sysex: 'the port of its synthesizer (Venom Synth)' },
  unitSetup: [
    { name: 'USB port', value: 'Venom Synth, in and out', where: 'On the Connect page', need: 'everything here.', required: true, more: 'The second USB port is the MIDI sockets at the back.' },
    { name: 'MIDI Out', value: 'KEY', where: 'Press Edit, then the key marked MIDI Out', need: 'answers by the MIDI sockets.', more: 'With USB, the MIDI OUT socket carries what the computer sends. Not needed when this editor uses the USB port.' },
    { name: 'MIDI channel', value: 'The channel chosen here', where: 'Press Edit, then a key marked Ch 1 to Ch 16', need: 'notes, the knobs and the button Switches.' },
  ],
  coverage: `Reads, edits live and stores Single and Multi Programs, the sound of each part, the settings and notes of the arpeggiator patterns, and the global settings. Not here: names of the waves, which the guide does not list. Made from the maker's user guide, not checked on hardware.`,
  midiNotes: [
    'F0 00 01 05 21 id cmd a1 a2 a3 ... F7. cmd 01 asks, 02 writes, 05 loads, 06 stores. Dumps are packed, seven bytes in eight, with a checksum. Single settings go without one.',
    'a1 = 00: what is played now (a2 = which part). 01 Single, 02 Multi, 03 pattern settings, 04 pattern notes: a2 = bank (1 = A), a3 = number.',
    'The guide contradicts itself on which of 7E and 7F means "received". The editor starts with 7F and changes over when the unit repeats a dump.',
    'Never sent: 09, which restores the factory data.',
  ],
  sysex: { manufacturer: [0, 1, 5] }, identity: false, deviceId: false, sds: false, minGap: 10, awaitOnSend, refusal, beforeWrite,
  get requests() { return [...ask('single', 3, 'Single', 'Singles C'), ...ask('single', 4, 'Single', 'Singles D'), ...ask('multi', 2, 'Multi', 'Multis B'), ...upTo(128).flatMap((n) => [ask('header', 2, 'Pattern settings', 'Patterns B')[n], ask('notes', 2, 'Pattern notes', 'Patterns B')[n]]), ...upTo(F.GLOBALS).map((i) => ({ label: `Global setting ${i + 1}`, entry: 'Global', bytes: () => msg.askParam('global', i), timeout: 2000 }))]; },
  isOwn: F.isOwn, isRequest: (r) => F.cmdOf(r) === CMD.ask, recognise: (r) => !!F.parse(r), describe, libraryItems: items, skipOnSend, sendQuestion,
  groove: groove({ readStored, put, keepOld: beforeWrite }), deviceIds: ['m-audio-venom'], objects: [single, multi, header, globals],
};
export default def;
export const _test = { unit, single, multi, header, globals, answer, switches, beforeWrite, putBack, readStored, orderOf };
