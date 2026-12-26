// The parts that the editors of the Roland VR-760, VK-88, VK-8 and VK-8M share: blocks of parameters from the tables of their operating
// systems (roland-ckp-fw.js), the stored registrations with addresses of their own, files, dumps and the simulator. docs/devices/roland-vr760.md
import { rq1, dt1, readBlock, intToAddr, addrToInt, parseDt1 } from '../../core/midi/roland.js';
import { ROWS } from './roland-ckp-fw.js';

export const A = (s) => addrToInt(s.split(' ').map((x) => parseInt(x, 16)));
export const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
export const split = (s) => s.split('|');
const NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = (n) => `${NOTE[n % 12]}${Math.floor(n / 12) - 1}`;
export const signed = (v, dec = 0) => (v > 0 ? '+' : '') + v.toFixed(dec);
export const listed = (s, from = 0) => ({ options: split(s).map((x, i) => [from + i, x]) });
export const around = (zero) => ({ format: (v) => signed(v - zero) });
export const OFF_ON = listed('Off|On'), CHANNEL = { options: range(16, (i) => [i, String(i + 1)]) };
export const FEET = split("16'|5-1/3'|8'|4'|2-2/3'|2'|1-3/5'|1-1/3'|1'");
export const drawbar = (label) => ({ control: 'drawbar', help: `Harmonic bar ${label}: 0 is pushed in, 8 is pulled out.` });
export const TUNE = { format: (v) => `${(440 * 2 ** ((v - 1024) / 12000)).toFixed(1)} Hz`, help: 'In steps of 0.1 cent.' };
export const SPEAKER = [['spread', 'Spread'], ['level', 'Level'], ['rise time', 'Rise time'], ['fall time', 'Fall time'], ['slow speed', 'Slow speed'], ['fast speed', 'Fast speed']];
/** A bank or program byte pair for external instruments: 128 is off. */
export const orOff = (from = 0) => ({ options: [[128, 'Off'], ...range(128, (i) => [i, String(i + from)])] });

const TEMP = A('10 00 00 00');
export const regLabel = (i) => `${(i >> 3) + 1}${(i & 7) + 1}`;
/** The value of a parameter in the bytes, and its bytes for a value. */
const digits = (v, n) => (n > 1 ? range(n, (i) => (v >> (4 * (n - 1 - i))) & 15) : [v]);
const valueAt = (d, at, n) => { let v = d[at]; if (n > 1) { v = 0; for (let i = 0; i < n; i++) v = v * 16 + (d[at + i] & 15); } return v; };

/**
 * unit: {N, id (of ROWS), model, blocks: {registration, system: [{row, key, at, section(card)}]}, looks: {row: {byte: [card, label, more]}},
 * custom: {row: {byte: (add, base, block) => ...}} for bytes with parameters of their own, first(kind, data): changes a new object,
 * check(data, parts): more rules for valid values, name: [offset, length] of the name of a registration, channel(ctx): the control channel, gap,
 * stored: {word: what the unit calls a registration, banks, perBank, label(i)}, family: the family number of the identity reply}.
 */
export function ckp(unit) {
  const { N, model: MODEL, looks, custom = {} } = unit, rows = ROWS[unit.id];
  // stored registrations: numbered from 0 in the editor; the unit counts eight to a bank, also when it has fewer buttons
  const { word: WORD = 'Registration', banks: BANKS = 8, perBank: PER_BANK = 8, label = regLabel } = unit.stored ?? {}, COUNT = BANKS * PER_BANK;
  const number = (i) => 8 * Math.floor(i / PER_BANK) + (i % PER_BANK), user = (i) => A('20 00 00 00') + (number(i) << 14);
  const slotAt = (n) => (n % 8 < PER_BANK && n >> 3 < BANKS ? (n >> 3) * PER_BANK + (n % 8) : null);

  function build(blocks) {
    const params = [], parts = [];
    let size = 0;
    for (const b of blocks) {
      const base = size, table = rows[b.row], length = table.at(-1)[0] + table.at(-1)[1], own = custom[b.row] ?? {}, taken = new Set();
      const add = (p) => {
        const q = { section: b.section(p.group), ...p, key: `${b.key}_${p.at}`, offset: base + p.at, address: b.at + p.at, block: b.row }, n = q.nibbles || q.size || 1;
        q.send ??= (_v, ctx, d) => dt1(MODEL, ctx.deviceId, intToAddr(q.address), Array.from(d.slice(q.offset, q.offset + n)));
        params.push(q);
      };
      for (const [at, fn] of Object.entries(own)) for (const x of fn(add, base, { ...b, table })) taken.add(x);
      for (const [at, n, min, top, first] of table) {
        if (taken.has(at)) continue;
        const [group, label, extra = {}] = looks[b.row][at] ?? ['Not shown', `Reserved ${at}`, { hidden: true, help: "Reserved in the maker's map. Kept as it is." }];
        add({ at, min, max: top, default: first, ...(n > 1 ? { nibbles: n } : {}), group, label, ...extra, ...(extra.dynamic ? { dynamic: (d) => extra.dynamic(d, base + at, extra) } : {}) });
      }
      parts.push({ row: b.row, key: b.key, address: b.at, offset: base, size: length });
      size += length;
    }
    params.sort((a, b) => a.offset - b.offset);
    return { size, params, parts };
  }
  const BUILT = { registration: build(unit.blocks.registration), system: build(unit.blocks.system) }, REG = BUILT.registration;
  const part = Object.fromEntries([...REG.parts, ...BUILT.system.parts].map((p) => [p.row, p]));

  /** Only valid values: the unit replaces a value that does not fit its bits by the first value, but it keeps every other wrong value. */
  function safe(kind, data) {
    const d = Uint8Array.from(data);
    for (const p of BUILT[kind].params) {
      if (p.get || p.fxParam !== undefined) continue;
      const n = p.nibbles || 1, v = valueAt(d, p.offset, n);
      if (v < p.min || v > p.max || (p.options && p.gaps && !p.options.some(([x]) => x === v))) d.set(digits(p.default, n), p.offset);
    }
    unit.check?.(kind, d, part);
    return d;
  }
  function defaults(kind) {
    const d = new Uint8Array(BUILT[kind].size);
    for (const p of BUILT[kind].params) if (p.get) p.set(d, p.default); else if (p.fxParam === undefined) d.set(digits(p.default, p.nibbles || 1), p.offset);
    unit.first?.(kind, d, part);
    return d;
  }

  // ---------------------------------------------------------------- reading and writing; at: the number of a registration, null for the one that plays
  const place = (kind, p, at) => (kind === 'registration' && at !== null ? user(at) + p.address - TEMP : p.address);
  async function fetch(api, kind, at = null) {
    const out = defaults(kind);
    for (const p of BUILT[kind].parts) out.set(await readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(place(kind, p, at)), p.size), p.offset);
    return out;
  }
  const write = (kind, data, dev, at = null) => { const d = safe(kind, data); return BUILT[kind].parts.map((p) => dt1(MODEL, dev, intToAddr(place(kind, p, at)), Array.from(d.slice(p.offset, p.offset + p.size)))); };
  /** Where an address belongs: {kind, at, a: the address as the registration that plays has it}. */
  function whereIs(a) {
    const at = a >= user(0) && a < user(0) + (64 << 14) ? slotAt((a - user(0)) >> 14) : null, b = at === null ? a : a - user(at) + TEMP;
    const kind = Object.keys(BUILT).find((k) => BUILT[k].parts.some((p) => b >= p.address && b < p.address + p.size));
    return kind ? { kind, at, a: b } : null;
  }
  function lay(kind, d, raw, only) {
    const p = parseDt1(raw, MODEL), w = p?.ok ? whereIs(addrToInt(p.addr)) : null;
    if (w?.kind !== kind || (only !== undefined && w.at !== only)) return false;
    for (const x of BUILT[kind].parts) for (let i = Math.max(0, x.address - w.a); i < p.data.length && w.a + i < x.address + x.size; i++) d[x.offset + w.a + i - x.address] = p.data[i];
    return true;
  }
  /** The first object of a kind in the messages of a file. */
  const fromSyx = (kind) => (msgs) => {
    const d = defaults(kind);
    let first;
    for (const m of msgs) { const p = parseDt1(m, MODEL), w = p?.ok ? whereIs(addrToInt(p.addr)) : null; if (w?.kind === kind) { first ??= w.at; if (w.at === first) lay(kind, d, m); } }
    return first === undefined ? null : safe(kind, d);
  };
  const recall = (ctx, i) => { const ch = unit.channel(ctx); return [[0xb0 | ch, 0, 85], [0xb0 | ch, 32, 0], [0xc0 | ch, number(i)]]; };
  const [nameAt, nameSize] = unit.name ?? [0, 0];
  let tones = null; // the sounds behind the tones (roland-ckp-tone.js)
  const nameOf = (d) => (nameSize ? String.fromCharCode(...d.slice(nameAt, nameAt + nameSize)).replace(/\s+$/, '') : '');

  // ---------------------------------------------------------------- simulator (demo mode, tests)
  function simulate() {
    const mem = new Map(), lie = (kind, d, at) => { for (const p of BUILT[kind].parts) for (let i = 0; i < p.size; i++) mem.set(place(kind, p, at) + i, d[p.offset + i]); };
    lie('system', defaults('system'), null);
    range(COUNT, (i) => lie('registration', unit.demo(defaults('registration'), i, part), i));
    const load = (i) => { for (const p of REG.parts) for (let k = 0; k < p.size; k++) mem.set(p.address + k, mem.get(place('registration', p, i) + k)); };
    load(0);
    const refresh = tones?.simulate(mem) ?? (() => {});
    refresh();
    let bank = 85;
    const control = () => unit.channel({ loaded: new Set(['system']), data: { system: Uint8Array.from(BUILT.system.parts.flatMap((p) => range(p.size, (i) => mem.get(p.address + i)))) } });
    return {
      mem,
      handle(d) {
        const s = d[0] & 0xf0;
        if (s === 0xb0) { if (d[1] === 0 && (d[0] & 15) === control()) bank = d[2]; return []; }
        if (s === 0xc0) { if (bank === 85 && (d[0] & 15) === control() && slotAt(d[1]) !== null) { load(slotAt(d[1])); refresh(); } return []; }
        if (d[0] !== 0xf0) return null;
        if (d[1] === 0x7e && d[3] === 0x06 && d[4] === 0x01) return [[0xf0, 0x7e, 0x10, 0x06, 0x02, 0x41, MODEL[1], 0x01, 0, unit.family ?? 0, 0, 1, 0, 0, 0xf7]];
        if (!isOurs(d)) return null;
        const p = parseDt1(d, MODEL);
        if (p) { if (p.ok) p.data.forEach((v, i) => { const a = addrToInt(p.addr) + i; if (mem.has(a)) mem.set(a, v); }); refresh(); return []; }
        if (d[5] !== 0x11) return [];
        const [a, size, out] = [addrToInt(Array.from(d.slice(6, 10))), addrToInt(Array.from(d.slice(10, 14))), []];
        for (let i = 0; i < size;) { const run = []; while (i < size && mem.has(a + i)) run.push(mem.get(a + i++)); if (run.length) out.push(dt1(MODEL, d[2], intToAddr(a + i - run.length), run)); else i++; }
        return out;
      },
    };
  }

  const isOurs = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && MODEL.every((b, i) => raw[3 + i] === b);
  const isData = (raw) => !!parseDt1(raw, MODEL);
  const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(' ');
  const LABEL = { registration: WORD, system: 'System' };
  function describe(raw) {
    const p = parseDt1(raw, MODEL);
    if (p) {
      const a = addrToInt(p.addr), w = whereIs(a);
      return `${N} DT1 ${hex(p.addr)} (${p.data.length} bytes)${w ? `: ${LABEL[w.kind]}${w.at === null ? '' : ` ${label(w.at)}`}` : tones?.place(a) ? `: ${tones.place(a).label}` : p.addr[0] === 0x7f ? ': end of a bulk dump' : ''}${p.ok ? '' : ' checksum error'}`;
    }
    return isOurs(raw) && raw[5] === 0x11 ? `${N} RQ1 ${hex(raw.slice(6, 10))} size ${addrToInt(Array.from(raw.slice(10, 14)))}` : null;
  }
  /** A SysEx file split into the objects it holds. The message that ends the unit's own dumps is left out. */
  function libraryItems(msgs) {
    const items = new Map();
    for (const m of msgs) {
      const p = parseDt1(m, MODEL), w = p?.ok ? whereIs(addrToInt(p.addr)) : null;
      if (p?.addr[0] === 0x7f) continue;
      const t = p?.ok && !w ? tones?.place(addrToInt(p.addr)) : null;
      if (t) {
        if (!items.has(t.key)) items.set(t.key, { key: t.key, label: t.label, object: t.object, name: '', msgs: [] });
        items.get(t.key).msgs.push(m);
        if (addrToInt(p.addr) === t.base) items.get(t.key).name = tones.nameOf(Uint8Array.from(p.data));
        continue;
      }
      const key = !w ? 'other' : w.at === null ? w.kind : `registration ${label(w.at)}`;
      if (!items.has(key)) items.set(key, { key, label: !w ? 'Other messages' : w.at === null ? (w.kind === 'system' ? 'System' : `${WORD} that plays`) : `${WORD} ${label(w.at)}`, object: w?.kind ?? null, name: '', msgs: [] });
      const it = items.get(key);
      it.msgs.push(m);
      if (w?.kind === 'registration' && nameSize) it.name = nameOf(fromSyx('registration')(it.msgs));
    }
    return [...items.values()];
  }

  const ask = (kind, at = null) => (ctx) => BUILT[kind].parts.map((p) => rq1(MODEL, ctx.deviceId, intToAddr(place(kind, p, at)), p.size));
  const step = (kind) => ({ accept: isData, expect: BUILT[kind].parts.length });
  const object = (kind) => ({
    init: () => defaults(kind), params: BUILT[kind].params, size: BUILT[kind].size, cols: 3,
    receive: (raw, data) => { const d = Uint8Array.from(data); return lay(kind, d, raw, null) ? d : null; },
    toSyx: (d, ctx) => write(kind, d, ctx.deviceId).flat(), fromSyx: fromSyx(kind), fetch: (api) => fetch(api, kind),
  });
  const slots = {
    label: `${WORD}s`, banks: () => range(COUNT / PER_BANK, (b) => [b, `Bank ${b + 1}`]), count: () => PER_BANK, slotLabel: (bank, i) => label(PER_BANK * bank + i), name: nameOf,
    recall: (bank, i, ctx) => recall(ctx, PER_BANK * bank + i),
    fetch: (api, bank, i) => fetch(api, 'registration', PER_BANK * bank + i),
    ...(nameSize ? { fetchName: async (api, bank, i) => { const b = await readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(user(PER_BANK * bank + i) + nameAt), nameSize); return String.fromCharCode(...b).trimEnd(); } } : { scannable: () => false }),
    writable: () => true, store: (bank, i, ctx, d) => write('registration', d, ctx.deviceId, PER_BANK * bank + i),
  };
  const def = {
    sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0x10 },
    minGap: 40,
    gapAfter: (raw) => ((raw[0] & 0xf0) === 0xc0 ? 300 : 0),
    speedTest: { target: { object: 'registration', label: WORD } },
    describe, simulate, libraryItems,
    identity: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 0x06 && raw[4] === 0x02 && raw[5] === 0x41 && raw[6] === MODEL[1] && raw[7] === 0x01 && (unit.family === undefined || raw[9] === unit.family),
    recognise: (raw) => !!parseDt1(raw, MODEL)?.ok, isOwn: isOurs, isRequest: (raw) => isOurs(raw) && raw[5] === 0x11,
    fullDump: [
      { request: `${WORD} that plays`, ...step('registration') }, { request: 'System', ...step('system') },
      ...range(COUNT, (i) => ({ label: `${WORD} ${label(i)}`, entry: `${WORD}s, bank ${Math.floor(i / PER_BANK) + 1}`, group: `${WORD}s`, bytes: ask('registration', i), ...step('registration') })),
    ],
    requests: [{ label: `${WORD} that plays`, bytes: ask('registration') }, { label: 'System', bytes: ask('system') }],
  };
  return { BUILT, part, safe, defaults, fetch, write, whereIs, recall, nameOf, object, slots, def, MODEL, user, withTones: (t) => { tones = t; return t; } };
}
/** Bars of a drawbar row: the keys of n parameters from byte `first` of the block `key`. */
export const barRow = (label, key, first, n) => ({ label, keys: range(n, (i) => `${key}_${first + i}`) });
