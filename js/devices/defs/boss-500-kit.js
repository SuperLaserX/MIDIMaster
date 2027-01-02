// What the editors of the Boss DD-500, VE-500 and SL-2 share: settings from the units' own tables (boss-dd500-data.js, boss-ve500-data.js,
// written by tools/boss/dd500/gen.py), messages, assigns, complete dump and demo unit. docs/devices/boss-dd500.md, boss-ve500.md.

import { rq1, dt1, dt1Chunks, parseDt1, intToAddr, addrToInt, readBlock } from '../../core/midi/roland.js';
import { readParam, writeParam } from '../../core/model/memmap.js';

const U8 = (m) => Uint8Array.from(m), wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
export const range = (n) => Array.from({ length: n }, (_, i) => i);
export const A = (a, b = 0, c = 0, d = 0) => a * 2 ** 21 + b * 2 ** 14 + c * 128 + d;
/** Blocks one after the other as one object: [[address, bytes]...]. */
export function lay(list, move = () => 0) { let size = 0; const parts = list.map(([address, n]) => { const p = { address, size: n, offset: size }; size += n; return p; }); return { parts, size, move }; }

// ------------------------------------------------------------------ settings
export function settings({ MODEL, LISTS, FMTS }) {
  const lists = LISTS.map((s) => s.split('|').flatMap((t) => { const m = /^\{(\d+)~(\d+)\}(.*)$/.exec(t); return m ? range(m[2] - m[1] + 1).map((i) => `${Number(m[1]) + i}${m[3]}`) : [t]; }));
  const DROP = (names) => names.length <= 32 || /^(C1|A0|OFF|CC#\d+|DOWN|TAP\/CTL|PATCH CHG|PAT CNG|1)$/.test(names[0]) && !/^\d+$/.test(names[2]); // notes, controllers, sources, knob functions
  const plain = (t) => String(t).trim().toLowerCase().replace(/^bpm\s*/, '');
  /** Range and text of a row: options for a list to choose from, a text per value otherwise. */
  function values([, bytes, min, max, def, , spec]) {
    const p = { min, max, default: def, ...(bytes > 1 ? { nibbles: bytes } : {}) };
    if (typeof spec === 'number') {
      const names = lists[spec];
      if (DROP(names)) p.options = names.map((n, i) => [min + i, n]);
      else { const low = names.map(plain); p.format = (v) => names[v - min] ?? String(v); p.parse = (t) => { const k = low.indexOf(plain(t)); return k < 0 ? undefined : min + k; }; }
    } else if (spec === 'b') { p.format = (v) => (v / 10).toFixed(1); p.parse = (t) => { const v = Math.round(parseFloat(t) * 10); return Number.isFinite(v) ? v : undefined; }; }
    else if (spec) { const [pre, flag, post, add, mul] = FMTS[spec.slice(1)]; p.format = (v) => { const n = (v - min) * mul + add + min; return `${pre}${flag === '+' && n > 0 ? '+' : ''}${flag === '02' ? String(n).padStart(2, '0') : n}${post}`; }; }
    return p;
  }
  const textOf = (p, v) => (p.options ? p.options.find(([x]) => x === v)?.[1] ?? String(v) : p.format ? p.format(v) : String(v));
  /** Sends the bytes of one or more settings at their own addresses. */
  const sender = (L, places) => (_v, ctx, data) => {
    const msgs = places.map(([at, n]) => { const part = L.parts.findLast((q) => q.offset <= at); return dt1(MODEL, ctx.deviceId, intToAddr(part.address + L.move() + at - part.offset), Array.from(data.slice(at, at + n))); });
    return msgs.length === 1 ? msgs[0] : msgs;
  };
  const isSwitch = (o) => o?.length === 2 && o[0][1] === 'OFF' && o[1][1] === 'ON';
  function make(L, base, row, key, section, group, extra = {}) {
    const v = values(row), at = base + row[0], when = row[8];
    const shown = when && ((d) => when.every(([a, ...ok]) => ok.includes(d[base + a])));
    const own = extra.dynamic, dynamic = shown || own ? (d, ctx) => ({ ...own?.(d, ctx), ...(shown && !shown(d) ? { hidden: true } : {}) }) : undefined;
    return { key: `${key}_${row[0]}`, label: row[5], section, group: group ?? row[7], offset: at, ...v, ...(isSwitch(v.options) ? { control: 'switch' } : {}), send: sender(L, [[at, row[1]]]), ...extra, ...(dynamic ? { dynamic } : {}) };
  }
  /** All rows of a table; more(row) -> extra fields, null: left out. */
  function table(L, base, rows, key, section, group, more = () => ({})) {
    const asked = new Set(rows.flatMap((r) => (r[8] ?? []).map(([a]) => a)));
    return rows.flatMap((r) => { const x = more(r); return x === null ? [] : [make(L, base, r, key, section, group, { ...(asked.has(r[0]) ? { relayout: true } : {}), ...x })]; });
  }

  /** Two settings of a range whose end stays `gap` above its start, as the unit keeps them: a new start takes the end along. */
  function pair(L, lo, hi, gap = 0) {
    const at = (p) => [p.offset, p.nibbles || 1], start = { ...lo };
    Object.assign(lo, { relayout: true, send: sender(L, [at(lo), at(hi)]), get: (d) => readParam(d, start), set: (d, v) => { writeParam(d, start, v); if (readParam(d, hi) < v + gap) writeParam(d, hi, v + gap); } });
    const own = hi.dynamic; hi.dynamic = (d, ctx) => { const x = own?.(d, ctx) ?? {}, min = readParam(d, start) + gap, all = x.options ?? hi.options; return { ...x, min, ...(all ? { options: all.filter(([v]) => v >= min) } : {}) }; };
  }

  const NAMES = { on: 'On', src: 'Source', mode: 'Mode', target: 'Target', cc: 'Controller to send', min: 'Target min', max: 'Target max', lo: 'Active from', hi: 'Active to', rate: 'Wave rate', form: 'Wave shape', wtrig: 'Wave restarts at', itrig: 'Starts at', itime: 'Rise time', icurve: 'Rise curve' };
  const ONOFF = [0, 1, 0, 1, 1, '', lists.findIndex((l) => l.length === 2 && l[0] === 'OFF' && l[1] === 'ON')];
  /**
   * One assign: a source that moves any setting. fields: the names above in the order of the rows; T: { list: [{ category, label, row, start }], categories, cc: the target that sends a controller };
   * internal / wave: the numbers of the sources that move by themselves
   */
  function assign(L, base, rows, key, section, group, { fields, T, internal, wave, defaults = {} }) {
    const F = {}, rd = (d, f) => readParam(d, F[f]);
    fields.forEach((f, i) => { const r = [...rows[i]]; r[5] = NAMES[f]; if (r[0] in defaults) r[4] = defaults[r[0]]; F[f] = { ...make(L, base, r, key, section, group), key: `${key}_${f}` }; });
    const hide = (test) => ({ dynamic: (d) => (test(d) ? { hidden: true } : {}) }), at = (f) => [F[f].offset, F[f].nibbles || 1];
    const targetRow = (d) => T.list[rd(d, 'target')]?.row ?? ONOFF;
    const set = (d, t) => { const x = T.list[t], [, , lo, hi] = x?.row ?? ONOFF, [a, b] = x?.start ?? [lo, hi]; writeParam(d, F.target, t); writeParam(d, F.min, a); writeParam(d, F.max, b); };
    const send = sender(L, [at('target'), at('min'), at('max')]), cat = (d) => T.list[rd(d, 'target')]?.category ?? T.categories[0], first = (c) => T.list.findIndex((x) => x.category === c);
    const out = [];
    for (const f of fields) {
      const p = F[f];
      if (f === 'src') out.push({ ...p, relayout: true });
      else if (f === 'target') {
        const base_ = { ...p, format: undefined, parse: undefined, send, relayout: true, generator: false };
        if (T.categories.length > 1) out.push({ ...base_, key: `${key}_tcat`, label: 'Target group', options: T.categories.map((c, i) => [i, c]), get: (d) => T.categories.indexOf(cat(d)), set: (d, v) => { if (T.categories.indexOf(cat(d)) !== v) set(d, first(T.categories[v])); } });
        out.push({ ...base_, options: T.list.map((x, i) => [i, T.categories.length > 1 ? `${x.category}: ${x.label}` : x.label]), get: (d) => rd(d, 'target'), set, control: 'list',
          ...(T.categories.length > 1 ? { dynamic: (d) => { const c = cat(d); return { options: T.list.flatMap((x, i) => (x.category === c ? [[i, x.label]] : [])) }; } } : {}) });
      } else if (f === 'min' || f === 'max') out.push({ ...p, generator: false, dynamic: (d) => { const v = values(targetRow(d)); return { min: v.min, max: v.max, options: v.options, format: v.format, parse: v.parse }; } }); // the target's own texts
      else if (f === 'lo') { pair(L, F.lo, F.hi, 1); out.push(F.lo, F.hi); } else if (f === 'hi') continue;
      else if (f === 'cc') out.push({ ...p, ...hide((d) => rd(d, 'target') !== T.cc) });
      else if (['rate', 'form', 'wtrig'].includes(f)) out.push({ ...p, ...hide((d) => rd(d, 'src') !== wave) });
      else if (['itrig', 'itime', 'icurve'].includes(f)) out.push({ ...p, ...hide((d) => rd(d, 'src') !== internal) });
      else out.push(p);
    }
    return out;
  }
  const initial = (L, params) => { const d = new Uint8Array(L.size); for (const p of params) if (!p.get && p.default !== undefined) writeParam(d, p, p.default); return d; };
  const name = (L, text) => range(16).map((i) => ({ key: `name_${i}`, label: `Name ${i + 1}`, group: 'Name', offset: i, min: 32, max: 126, default: text.charCodeAt(i) || 32, hidden: true, send: sender(L, [[i, 1]]) }));
  return { values, textOf, sender, make, table, pair, assign, initial, name, lists };
}

export const nameOf = (d) => String.fromCharCode(...d.slice(0, 16)).trimEnd();
export function setName(d, name) { const s = String(name ?? ''); for (let i = 0; i < 16; i++) { const c = s.charCodeAt(i); d[i] = c >= 32 && c <= 126 ? c : 32; } return d; }

// ------------------------------------------------------------------ the unit
const FOLLOW = [0x7f, 0, 0, 1];
/**
 * spaces: what lies where: [{ key, object, L, shift, step, count, label(i), memory(i): kept in flash and slow to write, name: starts with a name }]
 * number: { address, digits, select(n) -> [address, bytes] if the unit is told at another place }: the playing memory
 * demo(space, i) -> bytes; selected(st, n): the demo unit's part of a selection; command(st, address, bytes) -> messages: what it does with an
 * address that holds no data; byBlock: one request for each block, never one over several
 */
export function unit({ id, name: UNIT, MODEL, family, spaces, number, demo, selected, command = () => [], byBlock = false }) {
  const first = (s) => s.L.parts[0].address + (s.shift ?? 0), CHUNK = 240, CMD = 3 + MODEL.length, addressIn = (raw, k = 0) => Array.from(raw.slice(CMD + 1 + 4 * k, CMD + 5 + 4 * k));
  /** What an address holds: { space, i, key, object, move, offset, left, label }; null: nothing of the unit's. */
  function place(a) {
    for (const s of spaces) {
      const i = s.count > 1 ? Math.floor((a - first(s)) / s.step) : 0; if (i < 0 || i >= s.count) continue;
      const move = (s.shift ?? 0) + i * (s.step ?? 0), part = s.L.parts.find((p) => a - move >= p.address && a - move < p.address + p.size);
      if (part) return { space: s, i, key: `${s.key}:${i}`, object: s.object, move, offset: part.offset + a - move - part.address, left: part.address + part.size + move - a, label: s.label(i) };
    }
    return null;
  }
  const own = (raw) => { const p = parseDt1(raw, MODEL); return p?.ok ? { ...p, at: place(addrToInt(p.addr)) } : null; };
  const messages = (L, data, dev, move = L.move()) => L.parts.flatMap((b) => dt1Chunks(MODEL, dev, intToAddr(b.address + move), Array.from(data.slice(b.offset, b.offset + b.size)), CHUNK));
  /** One request per stretch of blocks: the unit sends each block of it. */
  const spans = (L, move = 0) => { const out = []; for (const p of L.parts) { const last = out.at(-1), a = p.address + move; if (!byBlock && last && (a >> 14 === last.end >> 14 || a - last.end < A(0, 1))) { last.end = a + p.size; } else out.push({ at: a, end: a + p.size }); } return out; };
  const requests = (L, move = 0) => (ctx) => spans(L, move).map((s) => rq1(MODEL, ctx.deviceId, intToAddr(s.at), s.end - s.at));
  /** Puts the bytes of a message into an object's data (and their places into `have`); false: none of it is there. */
  function put(L, p, d, move, have) {
    const a = addrToInt(p.addr) - move; let hit = false;
    for (const b of L.parts) { const k = a - b.address; if (k < b.size && k + p.data.length > 0) for (let i = 0; i < p.data.length; i++) if (k + i >= 0 && k + i < b.size) { d[b.offset + k + i] = p.data[i]; if (have) have[b.offset + k + i] = 1; hit = true; } }
    return hit;
  }
  async function read(api, L, move = L.move()) {
    const d = new Uint8Array(L.size), have = new Uint8Array(L.size), { client } = api.g;
    for (let attempt = 0; attempt < 3; attempt++) {
      const ask = attempt ? L.parts.filter((b) => have.subarray(b.offset, b.offset + b.size).includes(0)).map((b) => ({ at: b.address + move, end: b.address + move + b.size })) : spans(L, move);
      for (const s of ask) {
        const mine = L.parts.filter((b) => b.address + move >= s.at && b.address + move < s.end);
        try {
          await client.request(U8(rq1(MODEL, api.ctx.deviceId, intToAddr(s.at), s.end - s.at)), { collect: (m, r) => { const p = parseDt1(r ?? m.raw, MODEL); return !!p?.ok && put(L, p, d, move, have); }, complete: () => mine.every((b) => !have.subarray(b.offset, b.offset + b.size).includes(0)), quiet: 800, resolveOnQuiet: true, timeout: 2500 });
        } catch (e) { if (e?.cancelled) throw e; if (attempt === 2 && !have.includes(1)) throw new Error('No reply to the data request.'); }
      }
      if (!have.includes(0)) return d;
    }
    throw new Error(`The ${UNIT} sent its data incompletely. Read again.`);
  }
  const receive = (L) => (raw, data) => { const p = parseDt1(raw, MODEL), d = U8(data); return p?.ok && put(L, p, d, L.move()) ? d : null; };
  /** The first object of a kind in messages; init(): what a file leaves out. */
  const fromSyx = (object, init) => (msgs) => {
    let key = null; const d = init();
    for (const raw of msgs) { const p = own(U8(raw)); if (p?.at?.object === object && (key === null || key === p.at.key) && put(p.at.space.L, p, d, p.at.move)) key = p.at.key; }
    return key === null ? null : d;
  };
  const toSyx = (L) => (d, ctx) => messages(L, d, ctx.deviceId, spaces.find((s) => s.L === L)?.shift ?? 0).flatMap((m) => Array.from(m));

  // ---- the memory being played
  const digits = (n) => range(number.digits).map((i) => (n >> (4 * (number.digits - 1 - i))) & 15);
  const choose = (dev, n) => { const [at, data] = number.select?.(n) ?? [number.address, digits(n)]; return dt1(MODEL, dev, intToAddr(at), data); };
  const playing = async (api) => (await readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(number.address), number.digits)).reduce((a, b) => a * 16 + b, 0);
  /** Selects a memory and waits until the unit says it is playing it. */
  async function select(api, n, label) {
    await api.g.client.send(U8(choose(api.ctx.deviceId, n)));
    for (let k = 0; k < 10; k++) { if (await playing(api) === n) return; await wait(50); }
    throw new Error(`The ${UNIT} did not select ${label}`);
  }

  // ---- following the panel
  const flag = `${id}Follow`, following = (g) => !!g?.ctx?.[flag];
  const follow = (on) => async (api) => {
    await api.g.client.send(U8(dt1(MODEL, api.ctx.deviceId, FOLLOW, [on ? 1 : 0]))); api.g.ctx[flag] = on;
    api.toast?.(on ? `Changes on the ${UNIT} now show here` : 'No longer following the panel'); api.refresh?.();
  };
  const actions = [
    { label: 'Follow the panel', title: `The ${UNIT} sends what you change on it`, run: follow(true), available: (g) => !following(g) },
    { label: 'Stop following', title: `The ${UNIT} stops sending what you change on it`, run: follow(false), available: following },
  ];

  // ---- complete dump, files
  const step = (label, key, L, move, more) => {
    const mine = (raw) => { const at = own(raw)?.at; return at && [].concat(key).includes(at.key) ? at : null; };
    const total = [].concat(L).reduce((n, l) => n + l.size, 0);
    return { label, accept: (raw) => !!mine(raw), expect: (got) => got.reduce((n, m) => n + (parseDt1(m, MODEL)?.data.length ?? 0), 0) >= total, timeout: 3000, quiet: 800, ...more };
  };
  function libraryItems(msgs) {
    const items = new Map();
    for (const raw of msgs) {
      const p = own(U8(raw)); if (!p) continue;
      const at = p.at, key = at?.key ?? 'other'; if (!items.has(key)) items.set(key, { key, label: at?.label ?? 'Other messages', object: at?.object ?? null, name: '', msgs: [] });
      const x = items.get(key); x.msgs.push(raw); if (at?.space.name && at.offset === 0 && p.data.length >= 16) x.name = nameOf(U8(p.data));
    }
    return [...items.values()];
  }
  const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && MODEL.every((b, i) => raw[3 + i] === b) && (raw[CMD] === 0x11 || raw[CMD] === 0x12), hex = (l) => Array.from(l, (x) => x.toString(16).padStart(2, '0')).join(' ');
  function describe(raw) {
    if (!isOwn(raw)) return null;
    const addr = addressIn(raw), what = place(addrToInt(addr))?.label ?? `data at ${hex(addr)}`;
    if (raw[CMD] === 0x11) return `${UNIT} request ${what}`;
    const p = parseDt1(raw, MODEL); return p?.ok ? `${UNIT} ${what}, ${p.data.length} bytes` : `${UNIT} message with a wrong checksum`;
  }
  /** The last message of a write into a memory. */
  const ends = (b) => { const p = b[0] === 0xf0 && b[1] === 0x41 && b[CMD] === 0x12 ? own(U8(b)) : null; return !!p?.at?.space.memory?.(p.at.i) && p.at.offset + p.data.length === p.at.space.L.size; };

  // ---- demo unit
  function simulate() {
    const mem = new Map(), at = (s, i) => { const k = `${s.key}:${i}`; if (!mem.has(k)) mem.set(k, U8(demo(s, i))); return mem.get(k); };
    const st = { mem, at, space: (key) => spaces.find((s) => s.key === key) };
    return {
      state: st,
      handle(d) {
        if (d[0] !== 0xf0) return [];
        if (d[1] === 0x7e && d[3] === 6 && d[4] === 1) return [U8([0xf0, 0x7e, 0x10, 6, 2, 0x41, ...family, 0, 0, 0, 0, 0, 0, 0xf7])];
        if (!isOwn(d) || (d[2] !== 0x10 && d[2] !== 0x7f)) return [];
        if (d[CMD] === 0x11) {
          const a = addrToInt(addressIn(d)), end = a + addrToInt(addressIn(d, 1)), out = [];
          for (let x = a; x < end;) { const p = place(x); if (!p) { x = (Math.floor(x / 128) + 1) * 128; continue; } const n = Math.min(CHUNK, p.left, end - x); out.push(U8(dt1(MODEL, d[2], intToAddr(x), Array.from(at(p.space, p.i).slice(p.offset, p.offset + n))))); x += n; }
          return out;
        }
        const p = own(d); if (!p) return []; if (!p.at) return command(st, addrToInt(p.addr), Array.from(p.data)).map((m) => U8(m));
        put(p.at.space.L, p, at(p.at.space, p.at.i), p.at.move);
        if (addrToInt(p.addr) === number.address) selected(st, p.data.reduce((a, b) => a * 16 + b, 0));
        return [];
      },
    };
  }
  const def = {
    identity: { family, model: [0, 0] }, sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0x10 }, keyboard: false, minGap: 20, gapAfter: (b) => (ends(b) ? 500 : 0),
    describe, libraryItems, simulate, isOwn, recognise: (raw) => !!own(raw)?.at, isRequest: (raw) => isOwn(raw) && raw[CMD] === 0x11,
  };
  return { def, place, own, messages, requests, read, receive, fromSyx, toSyx, select, choose, playing, actions, step };
}
