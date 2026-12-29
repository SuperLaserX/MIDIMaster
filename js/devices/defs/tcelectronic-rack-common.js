// TC Electronic M-One and D-Two: the messages that TC's MIDI specifications describe, reading, storing with a copy, files, and the parts of
// a simulator. From documents only; no unit and no program of them was at hand (docs/devices/tcelectronic-mone.md, -dtwo.md).
import { partsDump } from '../generic/partsdump.js';

export const range = (n, from = 0) => Array.from({ length: n }, (_, i) => from + i), clampTo = (v, a, b) => Math.max(a, Math.min(b, Math.round(v))), opts = (l, from = 0) => l.map((t, i) => [from + i, t]), num = (v) => typeof v === 'number' && Number.isFinite(v);
export const equal = (a, b) => a?.length === b?.length && Array.prototype.every.call(a, (v, i) => v === b[i]), flat = (msgs) => Uint8Array.from(msgs.flatMap((m) => Array.from(m))), signed = (v) => (v > 0 ? `+${v}` : String(v)), number = (t) => Number.parseFloat(String(t).replace(',', '.'));
export const NAME = 20, EMPTY = '(empty)';
const charOf = (c) => (c < 32 || c > 126 ? 32 : c);
export const nameOf = (d) => String.fromCharCode(...Array.from(d.slice(0, NAME), charOf)).trim(), setName = (d, t) => { d.set(Array.from(String(t ?? '').padEnd(NAME).slice(0, NAME), (c) => charOf(c.charCodeAt(0))), 0); return d; };
/** Word i after the name, a signed number of 14 bits kept in two bytes. */
export const word = (d, i) => { const v = d[NAME + 2 * i] << 8 | d[NAME + 2 * i + 1]; return v > 32767 ? v - 65536 : v; }, setWord = (d, i, v) => { d[NAME + 2 * i] = v >> 8 & 255; d[NAME + 2 * i + 1] = v & 255; return d; };

// ------------------------------------------------------------------ texts that more than one unit uses
const few = (v) => (v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2)), hzText = (v) => (v >= 999.5 ? `${(v / 1000).toFixed(v >= 9995 ? 1 : 2)} kHz` : `${few(v)} Hz`), hzTyped = (t) => number(t) * (/k/i.test(t) ? 1000 : 1);
/** Times of the dynamics in ms: step 0 is 0.3 ms, step 26 is 7 s. */
export const TIMES = [0.3, 0.5, 0.7, 1, 1.4, 2, 3, 5, 7, 10, 14, 20, 30, 50, 70, 100, 140, 200, 300, 500, 700, 1000, 1400, 2000, 3000, 5000, 7000], timeText = (v) => (TIMES[v] >= 1000 ? `${TIMES[v] / 1000} s` : `${TIMES[v]} ms`);
export const RATIOS = ['Off', '1.12:1', '1.25:1', '1.40:1', '1.60:1', '1.80:1', '2.0:1', '2.5:1', '3.2:1', '4.0:1', '5.6:1', '8.0:1', '16:1', '32:1', '64:1', 'Inf:1'];
export const NOTES = ['1', '1/2D', '1/2', '1/2T', '1/4D', '1/4', '1/4T', '1/8D', '1/8', '1/8T', '1/16D', '1/16', '1/16T', '1/32D', '1/32', '1/32T'];
export const nearest = (list, v) => list.reduce((best, x, i) => (Math.abs(Math.log(x / v)) < Math.abs(Math.log(list[best] / v)) ? i : best), 0);
/** Steps to Hz: n steps for ten times the frequency. */
const curve = (first, n) => ({ to: (v) => first * 10 ** (v / n), from: (hz) => Math.round(n * Math.log10(hz / first)) + 0 });
export const speed = curve(10 ** (-104 / 80), 80), freq80 = curve(10 ** 1.3, 80), freq20 = curve(10 ** 1.3, 20);
/** Decay: 0.02 s a step up to 1 s, then 0.1 s a step. */
export const decay = { to: (v) => (v <= 50 ? v * 0.02 : 1 + (v - 50) / 10), from: (s) => (s <= 1 ? Math.round(s * 50) : 50 + Math.round((s - 1) * 10)) };
const typedHz = (c) => (t) => { const v = hzTyped(t); return v > 0 ? c.from(v) : NaN; };
/** Kinds of values: how they are shown and typed. */
export const KIND = {
  num: {}, plus: { format: signed }, pct: { format: (v) => `${v}%` }, db: { format: (v) => `${v} dB` }, gain: { format: (v) => `${signed(v)} dB` }, db10: { format: (v) => `${v > 0 ? '+' : ''}${(v / 10).toFixed(1)} dB`, parse: (t) => Math.round(10 * number(t)) }, ms: { format: (v) => `${v} ms` }, ms10: { format: (v) => `${(v / 10).toFixed(1)} ms`, parse: (t) => Math.round(10 * number(t)) }, dbs: { format: (v) => `${v} dB/s` }, cent: { format: (v) => `${signed(v)} cent` },
  pan: { format: (v) => (v ? `${Math.abs(v)}${v < 0 ? 'L' : 'R'}` : 'Center'), parse: (t) => (/^c/i.test(t) ? 0 : number(String(t).replace(/[lr]/gi, '')) * (/l/i.test(t) ? -1 : 1)) },
  offset: { format: (v) => `${signed(v - 200)} ms`, parse: (t) => 200 + number(t) },
  speed: { format: (v) => `${speed.to(v).toFixed(speed.to(v) < 1 ? 3 : 2)} Hz`, parse: typedHz(speed) }, hz80: { format: (v) => hzText(freq80.to(v)), parse: typedHz(freq80) }, hz20: { format: (v) => hzText(freq20.to(v)), parse: typedHz(freq20) }, sec: { format: (v) => `${decay.to(v).toFixed(v <= 50 ? 2 : 1)} s`, parse: (t) => { const s = number(t); return Number.isFinite(s) ? decay.from(s) : NaN; } },
};
/** The number of a controller for a value and back: 0-127 spread over the range. */
export const fromCc = (c, a, b) => clampTo(a + (b - a > 127 ? Math.trunc(c * (b - a) / 127) : Math.trunc((b - a + 1) * c / 128)), a, b), toCc = (v, a, b) => { const all = range(128).filter((c) => fromCc(c, a, b) === v); return all.length ? v === b ? 127 : v === a ? 0 : all[all.length >> 1] : clampTo((v - a) * 127 / (b - a), 0, 127); };

/** One unit. o: UNIT, MODEL, FACTORY, USERS, MORE (places that only the larger model has), WORDS (after the name), PAGES (names of the pages), SYSTEM (page of the settings), SET (settings: id, key, lowest, highest, first value, controller), ITEMS (highest item of a sound page), isTime(item) (a time up to 10000: not signed), labelOf(page, item). */
export function rack(o) {
  const { UNIT, MODEL, FACTORY, USERS, MORE = 0, WORDS, SYSTEM, SET, ZERO = false } = o, SIZE = NAME + 2 * WORDS, ALL = FACTORY + USERS + MORE, HEAD = [0xf0, 0x00, 0x20, 0x1f];
  const two = (v) => [v >> 7 & 127, v & 127], from2 = (h, l) => { const v = h << 7 | l; return v > 8191 ? v - 16384 : v; }, idOf = (ctx) => (ctx?.deviceId ?? 0) & 0x7f, chOf = (ctx) => (ctx?.channel ?? 0) & 15, msg = (id, ...a) => Uint8Array.from([...HEAD, id, MODEL, ...a, 0xf7]);
  const askPreset = (id, n) => msg(id, 0x45, ...two(n)), askValue = (id, page, i) => msg(id, 0x47, page, i), setValue = (id, page, i, v) => msg(id, 0x22, page, i, ...two(v));
  /** How a preset is packed. The documents say: the sum of all bytes; the next unit of this family (Triple-C) counts words. The editor takes the way of the messages that the unit sends. */
  const form = { zero: ZERO, sum: 'bytes', known: false }, session = { loaded: undefined, undo: [], target: 0, g: null };
  const sumOf = (w, how) => -(how === 'words' ? w.reduce((a, v) => a + v, 0) : w.flatMap(two).reduce((a, v) => a + v, 0)) & 16383;
  /** A preset for place n; 0 is what plays. */
  function presetMessage(id, n, d, f = form) { const w = [n, ...Array.from(d.slice(0, NAME)), ...range(WORDS).map((i) => word(d, i))]; return msg(id, 0x20, ...(f.zero ? [0] : []), ...two(n), ...w.flatMap(two), ...two(sumOf(w, f.sum ?? 'bytes'))); }
  const isOurs = (b) => b?.length > 7 && HEAD.every((v, i) => b[i] === v) && b[5] === MODEL && b[b.length - 1] === 0xf7 && Array.prototype.every.call(b.slice(1, -1), (v) => v < 128);
  const known = (page, i) => (page === SYSTEM ? i <= 30 : page < SYSTEM && i <= o.ITEMS);
  /** {what: ask, askValue, value, preset, askRhythm, rhythm, other, broken; id, n, page, at, v, data, sum (null: not understood)}. */
  function parse(raw) {
    if (!isOurs(raw)) return null; const op = raw[6], a = Array.from(raw.slice(7, -1)), id = raw[4], broken = { what: 'broken', id };
    if (op === 0x45) return a.length === 2 ? { what: 'ask', id, n: a[0] << 7 | a[1] } : broken; if (op === 0x47) return a.length === 2 ? { what: 'askValue', id, page: a[0], at: a[1] } : broken;
    if (op === 0x22) return a.length === 4 && known(a[0], a[1]) ? { what: 'value', id, page: a[0], at: a[1], v: a[0] !== SYSTEM && o.isTime?.(a[1]) ? a[2] << 7 | a[3] : from2(a[2], a[3]) } : broken;
    if (o.RHYTHM && op === 0x46) return a.length ? broken : { what: 'askRhythm', id }; if (o.RHYTHM && op === 0x21) return a.length === 44 || a.length === 46 ? { what: 'rhythm', id } : broken;
    if (op !== 0x20) return { what: 'other', id, op }; const zero = a.length % 2 === 1, b = zero ? a.slice(1) : a; if (b.length !== 2 * (23 + WORDS) || (zero && a[0])) return broken;
    const n = b[0] << 7 | b[1], w = range(21 + WORDS).map((i) => from2(b[2 + 2 * i], b[3 + 2 * i])), c = b[b.length - 2] << 7 | b[b.length - 1], sum = ['bytes', 'words'].filter((s) => sumOf(w, s) === c); if (n > ALL) return broken;
    const data = new Uint8Array(SIZE); w.slice(1, 1 + NAME).forEach((v, i) => { data[i] = v & 127; }); range(WORDS).forEach((i) => { const v = w[1 + NAME + i]; setWord(data, i, v < 0 && o.isTime?.(i - 1) ? v + 16384 : v); }); return { what: 'preset', id, n, data, zero, sum: sum.length ? (sum.includes(form.sum) ? form.sum : sum[0]) : null, both: sum.length > 1 };
  }
  const learn = (m) => { form.zero = m.zero; if (!m.both) { form.sum = m.sum; form.known = true; } }, sameForm = (m) => m.zero === form.zero && (m.both || m.sum === form.sum);

  // ------------------------------------------------------------------ the settings
  const S_SIZE = SET.length * 2 + 1, at = (k) => SET.findIndex((s) => s.key === k), byId = (i) => SET.find((s) => s.id === i);
  const sGet = (d, k) => { const i = at(k), v = d[2 * i + 1] << 8 | d[2 * i + 2]; return clampTo(v > 32767 ? v - 65536 : v, SET[i].min, SET[i].max); }, sSet = (d, k, v) => { const i = at(k); d[2 * i + 1] = v >> 8 & 255; d[2 * i + 2] = v & 255; return d; };
  const initSettings = (x = {}) => { const d = new Uint8Array(S_SIZE); for (const s of SET) sSet(d, s.key, x[s.key] ?? s.first); d[0] = x.levels ?? 1; return d; };
  const ccOf = (s, d, ctx) => Uint8Array.from([0xb0 | chOf(ctx), s.cc, toCc(sGet(d, s.key), s.min, s.max)]);
  /** What goes out for one setting: its value message, or the controller where the document gives no clear number. */
  const settingMessage = (s, d, ctx) => (s.cc ? ccOf(s, d, ctx) : setValue(idOf(ctx), SYSTEM, s.id, sGet(d, s.key)));
  /** All settings, the SysEx ID last. Levels that the unit did not tell stay out. */
  const settingMessages = (d, ctx) => SET.filter((s) => !s.cc || d[0]).map((s) => settingMessage(s, d, ctx)), settingsFile = (d, ctx) => SET.filter((s) => !s.cc || d[0]).map((s) => setValue(idOf(ctx), SYSTEM, s.id, sGet(d, s.key)));
  /** The settings among value messages, or null when they are not all there. */
  function settingsFrom(list) { const got = new Map(list.map(parse).filter((m) => m?.what === 'value' && m.page === SYSTEM).map((m) => [m.at, m.v])); if (!SET.every((s) => s.cc || got.has(s.id))) return null; return initSettings({ ...Object.fromEntries(SET.filter((s) => got.has(s.id)).map((s) => [s.key, clampTo(got.get(s.id), s.min, s.max)])), levels: +SET.every((s) => got.has(s.id)) }); }

  // ------------------------------------------------------------------ reading
  const same = (api) => { if (api?.g) session.g = api.g; if (api?.ctx && api.ctx.loaded !== session.loaded) { session.loaded = api.ctx.loaded; session.undo = []; form.known = false; } }, liveId = (api) => (api.g?.ctx?.deviceId ?? api.ctx?.deviceId ?? 0) & 127, useId = (api, id) => { if (api.g && api.g.deviceId !== id) api.g.deviceId = id; if (api.ctx) api.ctx.deviceId = id; };
  const NO_ANSWER = `No answer. Connect both MIDI cables. On the ${UNIT}, compare the SysEx ID with the device ID here.`, placeText = (n) => (!n ? 'What plays' : n <= FACTORY ? `Factory ${n}` : n <= FACTORY + USERS ? `User ${n - FACTORY}` : `XL user ${n - FACTORY - USERS}`), isRefusal = (raw) => raw?.length === 6 && raw[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 0x7e;
  async function ask(api, message, good, tries = 2, timeout = 900) { same(api); for (let k = 0; k < tries; k++) { try { const r = await api.g.client.request(message, { match: (_m, raw) => (good(raw) ?? null) !== null, timeout }); return good(r.raw ?? r); } catch (err) { if (err?.cancelled) throw err; } } throw new Error(NO_ANSWER); }
  /** Preset n, or null: the unit says that there is none. */
  async function readPreset(api, n, tries = 2) {
    const get = () => ask(api, askPreset(liveId(api), n), (raw) => { if (n && isRefusal(raw)) return { empty: true }; const m = parse(raw); return m?.what === 'preset' && m.n === n ? m : null; }, tries); let m = await get(); if (m.empty) return null; if (!m.sum) m = await get(); if (m.empty) return null; learn(m); return m.data;
  }
  async function readSettings(api) {
    const x = { levels: 1 }; for (const s of SET) { try { const v = await ask(api, askValue(liveId(api), SYSTEM, s.id), (raw) => { const m = parse(raw); return m?.what === 'value' && m.page === SYSTEM && m.at === s.id ? m.v : null; }, s.cc ? 1 : 2, s.cc ? 500 : 900); if (s.cc && (v < s.min || v > s.max)) x.levels = 0; else x[s.key] = clampTo(v, s.min, s.max); } catch (err) { if (err?.cancelled || !s.cc) throw err; x.levels = 0; } } return initSettings(x);
  }
  async function open(api, n) { const d = await readPreset(api, n); if (!d) throw new Error(`${placeText(n)} is empty.`); await api.g.client.send(presetMessage(liveId(api), 0, d)); return d; }

  // ------------------------------------------------------------------ storing, the copy, Put back
  /** What messages change for good: the user presets [{n, data}] and the settings [{at, v}]. */
  function writes(msgs) { const presets = new Map(), settings = new Map(); for (const raw of msgs) { const m = parse(raw); if (m?.what === 'preset' && m.n > FACTORY) presets.set(m.n, m.data); if (m?.what === 'value' && m.page === SYSTEM && byId(m.at)) settings.set(m.at, m.v); } return { presets: [...presets].map(([n, data]) => ({ n, data })), settings: [...settings].map(([i, v]) => ({ at: i, v })) }; }
  const textFor = ({ presets: p, settings: s }) => [p.length === 1 ? placeText(p[0].n).replace(/^U/, 'u') : p.length ? `${p.length} user presets` : '', s.length ? 'the settings' : ''].filter(Boolean).join(' and ');
  async function keep(api, undo, what) { if (!api.g.host?.library?.put) return; await api.g.host.library.put({ device: api.g.entry.id, name: `Before a store: ${what}`, bytes: flat(undo), kind: 'sysex', notes: `${UNIT}, ${new Date().toLocaleString()}: what a store replaced. Send it to put it back.` }); api.g.emit?.('library'); }
  /** Before a write: learn how the unit packs a preset, read what is replaced, keep it in the Branch Library and for "Put back". */
  async function beforeWrite(api, msgs) {
    same(api); const w = writes(msgs), undo = []; let empty = 0; if (!w.presets.length && !w.settings.length) return true;
    if (w.presets.length && !form.known) await readPreset(api, 0); for (const { n } of w.presets) { const d = await readPreset(api, n); if (d) undo.push(presetMessage(liveId(api), n, d)); else empty++; }
    if (w.presets.length && !form.sum) { api.toast?.(`The check sum of this ${UNIT} is not known. Nothing is stored.`, 'warn', 10000); return false; }
    if (msgs.some((raw) => { const m = parse(raw); return m?.what === 'preset' && !sameForm(m); })) { api.toast?.('The unit packs its presets in another way. The editor knows it now: send again.', 'warn', 10000); return false; }
    if (w.settings.length) undo.push(...settingsFile(await readSettings(api), { deviceId: liveId(api) })); if (undo.length) { await keep(api, undo, textFor(w)); session.undo.push({ msgs: undo, empty }); if (session.undo.length > 20) session.undo.shift(); } return true;
  }
  /** Read back what was stored; a preset that is different is stored once more. */
  async function afterSend(api, msgs) {
    same(api); const w = writes(msgs), lost = [], unread = [], next = w.settings.find((s) => s.at === SET[at('id')].id)?.v; if (next !== undefined) useId(api, next);
    for (const q of w.presets) { try { if (equal(await readPreset(api, q.n), q.data)) continue; await api.g.client.send(presetMessage(liveId(api), q.n, q.data)); if (!equal(await readPreset(api, q.n), q.data)) lost.push(placeText(q.n)); } catch (err) { if (err?.cancelled) throw err; unread.push(placeText(q.n)); break; } }
    if (w.settings.length && !unread.length) { try { const now = await readSettings(api); if (w.settings.some(({ at: i, v }) => { const s = byId(i); return (!s.cc || now[0]) && sGet(now, s.key) !== v; })) lost.push('Settings'); } catch (err) { if (err?.cancelled) throw err; unread.push('Settings'); } } return { lost, unread };
  }
  /** A message of a file as it goes out: with the ID of the unit, in the way that the unit packs presets, levels as controllers. */
  function rewriteOnSend(raw, ctx) {
    const m = parse(raw); if (!m || !ctx || !['preset', 'value', 'ask', 'askValue', 'rhythm', 'askRhythm'].includes(m.what)) return null; const s = m.what === 'value' && m.page === SYSTEM ? byId(m.at) : null; if (s?.cc) return [Uint8Array.from([0xb0 | chOf(ctx), s.cc, toCc(clampTo(m.v, s.min, s.max), s.min, s.max)])];
    if (m.what === 'preset' && m.sum && form.sum && !sameForm(m)) return [presetMessage(idOf(ctx), m.n, m.data)]; if (m.id === idOf(ctx)) return null; const c = Uint8Array.from(raw); c[4] = idOf(ctx); return [c];
  }
  const putBack = {
    label: 'Put back', title: 'Undo the last store: write what it replaced', available: () => session.undo.length > 0,
    run: async (api) => {
      const last = session.undo.at(-1); if (!last || !(await api.confirm('Put back', `Write back what the last store replaced: ${textFor(writes(last.msgs))}?`, 'Put back'))) return false; const ctx = { deviceId: liveId(api), channel: api.g.ctx?.channel ?? 0 };
      for (const m of last.msgs) for (const x of rewriteOnSend(m, ctx) ?? [m]) await api.g.client.send(x); session.undo.splice(session.undo.indexOf(last), 1); const r = await afterSend(api, last.msgs), bad = [...r.lost, ...r.unread];
      if (bad.length) api.toast(`Not put back: ${bad.join(', ')}.`, 'warn', 10000); else api.toast(`The last store is undone.${last.empty ? ' Places that were empty stay full.' : ''}`, 'good'); api.g.emit?.('refresh'); return true;
    },
  };

  // ------------------------------------------------------------------ following the unit
  let due = new Map(), timer = null;
  /** The unit moved a value and told it with a controller, which is coarse: ask for the exact one. */
  function askExactly(page, i) { if (!session.g?.client) return; due.set(`${page}:${i}`, [page, i]); clearTimeout(timer); timer = setTimeout(() => { const list = [...due.values()], g = session.g; due = new Map(); for (const [p, k] of list) Promise.resolve(g?.connected === false ? null : g.client.send(askValue(liveId({ g }), p, k))).catch(() => {}); }, 200); timer.unref?.(); }

  // ------------------------------------------------------------------ pages
  const BANKS = [[0, `Factory 1-${FACTORY}`], [1, o.USER_LABEL ?? `User 1-${USERS}`], ...(MORE ? [[2, o.MORE_LABEL]] : [])], first = (b) => [0, FACTORY, FACTORY + USERS][b], count = (b) => [FACTORY, USERS, MORE][b], nameIn = (ctx, b, i) => String(ctx?.names?.preset?.get?.(`${b}:${i}`) || '').trim(), store = (b, i, ctx, d) => [presetMessage(idOf(ctx), first(b) + i + 1, d)];
  const presetPart = {
    name: nameOf, setName, nameField: { length: NAME, get: (d) => nameOf(d), set: setName, help: 'Up to 20 characters. It goes to the unit when you store' },
    target: { label: 'Preset', title: 'The user preset for Send as a file', options: (ctx) => range(USERS).map((i) => { const t = nameIn(ctx, 1, i); return [i, `${i + 1}${t && t !== EMPTY ? ` ${t}` : ''}`]; }), value: () => session.target, set: (v) => { session.target = Number(v); } },
    fetch: (api) => readPreset(api, 0), toSyx: (d, ctx) => presetMessage(idOf(ctx), FACTORY + 1 + session.target, d), fromSyx: (msgs) => msgs.map(parse).find((m) => m?.what === 'preset')?.data ?? null,
    sendAll: { label: 'Send', title: 'Send the whole preset: heard, not stored', memory: false, build: (d, ctx) => [presetMessage(idOf(ctx), 0, d)] }, actions: [putBack],
    slots: {
      label: 'Presets', banks: BANKS, count, slotLabel: (_b, i) => String(i + 1), name: nameOf, writable: (b) => b > 0, scanNote: () => 'The sound does not change.', note: (b) => (b === 2 ? 'Only the M-One XL has these places. Edit opens a preset here and plays it.' : b ? 'Edit opens a preset here and plays it.' : 'Edit opens a preset here and plays it. The unit cannot store factory presets.'),
      fetch: (api, b, i) => { if (b === 1) session.target = i; return open(api, first(b) + i + 1); }, play: async (api, b, i) => { await open(api, first(b) + i + 1); }, fetchName: async (api, b, i) => { const d = await readPreset(api, first(b) + i + 1); return d ? nameOf(d) : EMPTY; },
      scanBank: async (api, b, onName, stop) => { let silent = 0; for (const i of range(count(b))) { if (stop?.()) return; let t; try { const d = await readPreset(api, first(b) + i + 1, 1); t = d ? nameOf(d) : EMPTY; silent = 0; } catch (err) { if (err?.cancelled || ++silent > 2) throw err; t = EMPTY; } onName(i, t); } },
      store: (b, i, ctx, d) => { if (!b) throw new Error('The factory presets cannot be replaced.'); return store(b, i, ctx, d); }, stored: async (api, b, i, d) => { const r = await afterSend(api, store(b, i, { deviceId: liveId(api) }, d)); if (r.unread.length) throw new Error('No answer.'); return !r.lost.length; },
      storeQuestion: (b, i, ctx, d) => { const was = nameIn(ctx, b, i); return `Store "${nameOf(d)}" as ${placeText(first(b) + i + 1).replace(/^U/, 'u')}?${was === EMPTY ? ' The place is empty.' : ` It replaces ${was ? `"${was}"` : 'what is there'}.`}`; },
    },
  };
  const setting = (key, label, group, help, more = {}) => { const s = SET[at(key)]; return { key, label, group, offset: 2 * at(key) + 2, get: (d) => sGet(d, key), set: (d, v) => { sSet(d, key, v); if (s.cc) d[0] = 1; }, ...(more.options ? {} : { min: s.min, max: s.max }), help, ...more }; };
  /** The input level has two ranges, 12 dB apart: -6 to +6 dB and +6 to +18 dB. */
  const inputLevel = { key: 'inputLevel', label: 'Input level', group: 'Input', offset: 2 * at('inLevel') + 2, min: -6, max: 18, get: (d) => sGet(d, 'inLevel') + (sGet(d, 'inRange') ? -1 : 11), set: (d, v) => { const low = v <= 6; sSet(d, 'inRange', +low); sSet(d, 'inLevel', low ? v + 1 : v - 11); }, format: KIND.gain.format, help: 'Gain of the analog input. The unit has two ranges and changes them at +6 dB' };
  const channelOptions = [[0, 'Off'], ...range(16, 1).map((n) => [n, String(n)]), [17, 'All']], BANK = { options: [[1, 'Factory presets'], [2, 'User presets'], [0, 'By bank select']] };
  const settingsPart = {
    key: 'settings', mainlib: false, page: 'Settings', icon: '⚙', label: 'Settings', size: S_SIZE, init: () => initSettings(), cols: 4, fetch: readSettings,
    sendParam: (p, _v, d, ctx) => {
      if (p.key === 'inputLevel') return Object.assign(['inRange', 'inLevel'].map((k) => settingMessage(SET[at(k)], d, ctx)), { sendKey: 'set:in' });
      if (p.key === 'id' && session.g) { const g = session.g, next = sGet(d, 'id'); setTimeout(() => { g.deviceId = next; }, 0); } return Object.assign([settingMessage(SET[at(p.key)], d, ctx)], { sendKey: `set:${p.key}` });
    },
    receive: (raw, d, ctx) => {
      const m = parse(raw), s = m?.what === 'value' && m.page === SYSTEM ? byId(m.at) : null, c = raw?.length === 3 && raw[0] === (0xb0 | chOf(ctx)) ? o.CONTROLLERS?.find((x) => x[0] === raw[1]) : null, out = Uint8Array.from(d);
      if (s) { if (m.v < s.min || m.v > s.max) return null; sSet(out, s.key, m.v); } else if (c) { const q = SET[at(c[1])]; sSet(out, q.key, fromCc(raw[2], q.min, q.max)); askExactly(SYSTEM, q.id); } else return null; return equal(out, d) ? null : out;
    },
    sendAll: { label: 'Send', title: 'Send all settings to the unit', memory: true, question: (d) => `Replace the settings of the unit?${sGet(d, 'channel') ? '' : ' Its MIDI channel is Off: program changes and controllers stop.'}${sGet(d, 'clock') === 2 ? ' The clock is Digital: without a digital signal there is no sound.' : ''}`, build: (d, ctx) => settingMessages(d, ctx) }, actions: [putBack],
    toSyx: (d, ctx) => flat(settingsFile(d, ctx)), fromSyx: settingsFrom,
  };

  // ------------------------------------------------------------------ files and the definition
  const labelOf = (page, i) => (page === SYSTEM ? byId(i)?.label ?? `setting ${i}` : o.labelOf(page, i));
  function describe(raw) {
    const m = parse(raw); if (!m) return null;
    return { ask: () => `${UNIT} request: ${placeText(m.n)}`, askValue: () => `${UNIT} request: ${labelOf(m.page, m.at)}`, value: () => `${UNIT} ${labelOf(m.page, m.at)} = ${m.v}`, preset: () => `${UNIT} ${placeText(m.n)} "${nameOf(m.data)}"`, askRhythm: () => `${UNIT} request: rhythm`, rhythm: () => `${UNIT} rhythm`, broken: () => `${UNIT}: damaged message`, other: () => `${UNIT} message ${m.op.toString(16)}h` }[m.what]();
  }
  function libraryItems(msgs) {
    const items = [], isSetting = (raw) => { const m = parse(raw); return m?.what === 'value' && m.page === SYSTEM; }, all = msgs.filter(isSetting), data = settingsFrom(all); if (data) items.push({ key: 'settings', label: 'Settings', name: '', object: 'settings', data, msgs: all.map((r) => Uint8Array.from(r)) });
    msgs.forEach((raw, i) => { if (data && isSetting(raw)) return; const m = parse(raw), bytes = [Uint8Array.from(raw)]; items.push(m?.what === 'preset' ? { key: `p${m.n}-${i}`, label: placeText(m.n), name: nameOf(m.data), object: 'preset', data: m.data, msgs: bytes } : { key: `x${i}`, label: describe(raw) || 'Other message', name: '', object: null, msgs: bytes }); }); return items;
  }
  const sendQuestion = (msgs) => { const t = textFor(writes(msgs)); return t ? { title: 'Store', ok: 'Send', text: `This replaces ${t}.`, more: 'The editor reads what is replaced first and keeps it in the Branch Library.' } : null; };
  const dumpSpec = (g) => { const api = { g, get ctx() { return g.ctx; }, toast() {} }; let xl = true; return {
    text: `The settings, ${FACTORY} factory presets and all user presets. The sound does not change.`, name: 'Everything', what: 'the settings and all presets', notes: `${UNIT}: settings and all presets. Send it to put the settings and the user presets back; the unit does not store factory presets.`,
    plan: () => [{ label: 'Settings', read: async () => { const d = await readSettings(api); g.setObjectData?.('settings', d); return flat(settingsFile(d, { deviceId: liveId(api) })); } }, ...range(ALL).map((k) => ({ label: placeText(k + 1), read: async () => {
      const b = k < FACTORY ? 0 : k < FACTORY + USERS ? 1 : 2, i = k - first(b); if (b === 2 && !xl) return null; let d; try { d = await readPreset(api, k + 1, b === 2 && !i ? 1 : 2); } catch (err) { if (err?.cancelled || b !== 2 || i) throw err; xl = false; return null; } g.setSlotName?.('preset', b, i, d ? nameOf(d) : EMPTY); return d && presetMessage(liveId(api), k + 1, d); } }))],
  }; };
  const skipOnSend = (raw) => { if (raw?.[0] === 0xff) return 'a reset message'; const m = parse(raw); if (!m || ['ask', 'askValue', 'value', 'askRhythm', 'rhythm'].includes(m.what)) return m?.what === 'value' && m.page === SYSTEM && !byId(m.at) ? 'value(s) that belong to no setting' : null; if (m.what === 'preset') return !m.sum ? 'message(s) that are damaged' : m.n && m.n <= FACTORY ? 'factory preset(s), which the unit does not store' : null; return m.what === 'broken' ? 'message(s) that are damaged' : 'message(s) of an unknown kind'; };
  /** Pauses in ms after a message. The documents give none: as the Triple-C, the next unit of this family, needs them. */
  const gapAfter = (b) => { const m = b[0] === 0xf0 ? parse(b) : null; return m?.what === 'preset' ? (m.n ? 500 : 60) : m?.what === 'value' ? (m.page === SYSTEM ? (m.at === 0 || m.at === SET[at('clock')].id ? 400 : 20) : 4) : 0; };

  // ------------------------------------------------------------------ simulator
  /** A unit for demo mode and the tests, made from the documents. x: init, demo(n), change(d, page, item, v), read(d, page, item), controller(st, cc, v). The first ten user places are full. */
  function simulator({ demo, change, read, controller }, how = {}) {
    const st = { settings: initSettings(), factory: range(FACTORY).map(demo), user: range(USERS + (how.xl ? MORE : 0)).map((i) => (i < 10 ? setName(demo(9 - i), `My Preset ${i + 1}`) : null)), edit: demo(0), number: 1, bank: 0 }, f = { zero: how.zero ?? ZERO, sum: how.sum ?? 'bytes' }, last = FACTORY + st.user.length;
    const held = (n) => (n === 0 ? st.edit : n <= FACTORY ? st.factory[n - 1] : st.user[n - FACTORY - 1] ?? null), listens = (c) => sGet(st.settings, 'channel') === 17 || sGet(st.settings, 'channel') === c + 1, load = (n) => { const d = held(n); if (d) { st.edit = Uint8Array.from(d); st.number = n; } };
    return { state: st, handle(b) {
      const id = sGet(st.settings, 'id'); if ((b[0] & 0xf0) === 0xc0 && listens(b[0] & 15)) { const mode = sGet(st.settings, 'bank'), user = mode ? mode === 2 : st.bank; if (b[1] < (user ? USERS : FACTORY)) load(b[1] + 1 + (user ? FACTORY : 0)); return []; }
      if ((b[0] & 0xf0) === 0xb0 && listens(b[0] & 15)) { if (b[1] === 32 || b[1] === 0) st.bank = +(b[2] > 0); else if (sGet(st.settings, 'cc')) { const c = o.CONTROLLERS.find((x) => x[0] === b[1]); if (c) { const q = SET[at(c[1])]; sSet(st.settings, q.key, fromCc(b[2], q.min, q.max)); } else controller(st, b[1], b[2]); } return []; }
      const m = b[0] === 0xf0 ? parse(b) : null; if (!m || m.id !== id) return []; const s = m.page === SYSTEM ? byId(m.at) : null;
      if (m.what === 'ask') { const d = m.n <= last && held(m.n); return [d ? presetMessage(id, m.n, d, f) : Uint8Array.from([0xf0, 0x7e, id, 0x7e, 0, 0xf7])]; }
      if (m.what === 'askValue') { if (m.page === SYSTEM) return [setValue(id, SYSTEM, m.at, s ? (how.levels === false && s.cc ? 999 : sGet(st.settings, s.key)) : 0)]; const v = read(st.edit, m.page, m.at); return v === undefined ? [] : [setValue(id, m.page, m.at, v)]; }
      if (m.what === 'value') { if (s && !s.cc) sSet(st.settings, s.key, clampTo(m.v, s.min, s.max)); else if (m.page !== SYSTEM) change(st.edit, m.page, m.at, m.v); return []; }
      if (m.what === 'preset' && m.sum && (m.both || m.sum === f.sum) && m.zero === f.zero) { if (!m.n) st.edit = m.data; else if (m.n > FACTORY && m.n <= last) st.user[m.n - FACTORY - 1] = m.data; } return [];
    } };
  }
  return {
    SIZE, form, session, idOf, chOf, msg, askPreset, askValue, setValue, presetMessage, isOurs, parse, sGet, sSet, initSettings, settingMessage, settingMessages, settingsFile, settingsFrom, readPreset, readSettings, writes, beforeWrite, afterSend, putBack, askExactly, presetPart, settingsPart, setting, inputLevel, channelOptions, BANK, dumpSpec, simulator,
    defPart: {
      fromDocs: true, sysex: { manufacturer: [0x00, 0x20, 0x1f], model: MODEL, deviceIdDefault: 0 }, identity: false, keyboard: false, minGap: 2, gapAfter, describe, recognise: (raw) => ['preset', 'value'].includes(parse(raw)?.what), isOwn: isOurs, isRequest: (raw) => ['ask', 'askValue', 'askRhythm'].includes(parse(raw)?.what),
      completeDump: (g) => partsDump(g, dumpSpec(g)), missingParts: (g, entry) => partsDump(g, dumpSpec(g), entry), completeDumpTitle: 'Read the settings and all presets and save them in the Branch Library', skipOnSend, rewriteOnSend, libraryItems, sendQuestion, beforeWrite, afterSend,
      unitSetup: [
        { name: 'MIDI cables', value: 'Both, IN and OUT', where: 'On the back', need: 'reading.', required: true },
        { name: 'MIDI Sys-Ex ID', value: 'The device ID of this page', where: o.MENU, need: 'everything.', required: true },
        { name: 'MIDI Channel', value: 'The MIDI channel here, or Omni', where: o.MENU, need: o.CHANNEL_NEED }, { name: 'MIDI CC', value: 'On', where: o.MENU, need: o.CHANNEL_NEED },
      ],
    },
  };
}
