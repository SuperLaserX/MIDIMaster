// The Yamaha stage keyboards CP88 / CP73 and CK88 / CK61 from their manuals (docs/devices/yamaha-cp88.md, yamaha-ck61.md): messages, Live Set
// Sounds, the system settings, and what both editors share. The message format is that of the reface line (yamaha-reface-common.js).
import { byteName, charRange } from '../generic/namefield.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import * as R from './yamaha-reface-common.js';

export const EDIT = [0x7f, 0], HEAD = 0x0e, FOOT = 0x0f, PAGES = 20, PER_PAGE = 8;
const range = (n) => Array.from({ length: n }, (_, i) => i);

/**
 * The messages of one unit. The manuals say two things about the sum of a block (with or without the byte count and the model), and give the byte
 * count of the data alone. The editor starts with the form of the reface line and then writes blocks the way the unit does.
 */
export function stageFormat(model) {
  const FORMS = [];
  for (const count of [4, 0]) for (const sum of ['m', 'c', 'cm']) FORMS.push({ count, sum });
  let form = FORMS[0];
  const sumOver = (f, n, at, data) => R.sumOf([...(f.sum.includes('c') ? [n >> 7, n & 127] : []), ...(f.sum.includes('m') ? [model] : []), ...at, ...data]);
  const F = {
    model, form: () => form, forget: () => { form = FORMS[0]; },
    change: (at, values, ctx) => R.change(model, at, values, ctx), ask: (at, ctx) => R.bulkRequest(model, at, ctx),
    bulk(at, data, ctx) { const n = data.length + form.count; return [0xf0, R.YAMAHA, (ctx?.deviceId ?? 0) & 15, ...R.GROUP, n >> 7, n & 127, model, ...at, ...data, sumOver(form, n, at, data), 0xf7]; },
    parse(raw) {
      const m = Array.from(raw ?? []), end = m.length - 1;
      if ((m[2] >> 4) !== 0) { const p = R.parse(m); return p?.model === model ? p : null; }
      if (m[0] !== 0xf0 || m[1] !== R.YAMAHA || m[3] !== R.GROUP[0] || m[4] !== R.GROUP[1] || m[end] !== 0xf7 || end < 12 || m[7] !== model) return null;
      const n = m[5] * 128 + m[6], at = m.slice(8, 11), data = m.slice(11, end - 1), fits = (f) => n === data.length + f.count && sumOver(f, n, at, data) === m[end - 1], hit = fits(form) ? form : FORMS.find(fits);
      return { kind: 'bulk', model, at, data, ok: !!hit, form: hit };
    },
    learn: (m) => { if (m?.ok && m.form) form = m.form; },
    wrap: (place, blocks, ctx) => [F.bulk([HEAD, ...place], [], ctx), ...blocks.map(([at, data]) => F.bulk(at, data, ctx)), F.bulk([FOOT, ...place], [], ctx)],
  };
  return F;
}

/** Where the blocks stand in the bytes of an object. rows: [name, address, length, { optional, text }]; text: only its used bytes are sent. */
export function layoutOf(rows) {
  let size = 0;
  const blocks = rows.map(([name, at, len, more]) => { const b = { name, at, len, start: size, ...more }; size += len; return b; }), by = new Map(blocks.map((b) => [b.name, b]));
  return {
    size, blocks, at: (name, off = 0) => by.get(name).start + off,
    offsetOf: (m) => { const b = blocks.find((x) => x.at[0] === m.at[0] && x.at[1] === m.at[1] && m.at[2] >= x.at[2] && m.at[2] < x.at[2] + x.len); return b ? b.start + m.at[2] - b.at[2] : null; },
    addressOf: (o) => { const b = blocks.find((x) => o >= x.start && o < x.start + x.len); return [b.at[0], b.at[1], b.at[2] + o - b.start]; },
    dataOf: (b, d) => { const x = Array.from(d.subarray(b.start, b.start + b.len)); if (b.text) while (x.length && !x.at(-1)) x.pop(); return x; },
  };
}

/** Parameters from rows: add(block, offset, label, more). */
export function paramList(L) {
  const params = [];
  const add = (block, off, label, more = {}) => { const p = { key: `${block}_${off.toString(16).padStart(2, '0')}${more.id ?? ''}`, offset: L.at(block, off), label, min: 0, max: 127, ...more }; params.push(p); return p; };
  return { params, add };
}

// ------------------------------------------------------------------ value texts both units share
export const choices = (texts, from = 0) => texts.map((t, i) => [from + i, t]);
export const OFF_ON = [[0, 'off'], [1, 'on']], SWITCH = { min: 0, max: 1, options: OFF_ON, control: 'switch' };
const plus = (v) => (v > 0 ? `+${v}` : String(v)), whole = (t) => { const v = parseInt(t, 10); return Number.isFinite(v) ? v : undefined; };
export const about64 = (min, max, unit = '') => ({ min: 64 + min, max: 64 + max, format: (v) => `${plus(v - 64)}${unit}`, parse: (t) => { const v = whole(t); return v === undefined ? undefined : v + 64; } });
export const PAN = { min: 0, max: 127, format: (v) => (v === 64 ? 'C' : v < 64 ? `L${64 - v}` : `R${v - 64}`), parse: (t) => { const m = /^\s*([lrc])?\s*(\d*)/i.exec(t), n = Number(m?.[2] || 0); return !m || (!m[1] && !m[2]) ? undefined : /l/i.test(m[1] ?? '') ? 64 - n : /r/i.test(m[1] ?? '') ? 64 + n : m[1] ? 64 : n; } };
const HZ = [20, 22, 25, 28, 32, 36, 40, 45, 50, 56, 63, 70, 80, 90, 100, 110, 125, 140, 160, 180, 200, 225, 250, 280, 315, 355, 400, 450, 500, 560, 630, 700, 800, 900, 1000, 1100, 1200, 1400, 1600, 1800, 2000, 2200, 2500, 2800, 3200, 3600, 4000, 4500, 5000, 5600, 6300, 7000, 8000, 9000, 10000, 11000, 12000, 14000, 16000];
export const frequency = (min, max) => ({ min, max, format: (v) => (HZ[v] < 1000 ? `${HZ[v]} Hz` : `${(HZ[v] / 1000).toFixed(1)} kHz`), parse: (t) => { const n = parseFloat(t) * (/k/i.test(t) ? 1000 : 1); return n > 0 ? Math.max(min, Math.min(max, HZ.reduce((b, f, i) => (Math.abs(f - n) < Math.abs(HZ[b] - n) ? i : b), 0))) : undefined; } });
export const CHANNELS = range(16).map((i) => [i, String(i + 1)]);
export const TUNE = (o) => ({ size: 4, min: 0, max: 2047, get: (d) => (d[o + 1] & 7) << 8 | (d[o + 2] & 15) << 4 | (d[o + 3] & 15), set: (d, v) => d.set([0, v >> 8 & 7, v >> 4 & 15, v & 15], o), format: (v) => `${R.tuneHz(v).toFixed(2)} Hz`, parse: (t) => { const f = parseFloat(t); return f > 300 && f < 600 ? Math.max(0, Math.min(2047, R.tuneOf(f))) : undefined; } });
/** One bit of a byte as a switch. */
export const bitOf = (o, n) => ({ ...SWITCH, id: `_b${n}`, get: (d) => d[o] >> n & 1, set: (d, v) => { d[o] = d[o] & ~(1 << n) | (v ? 1 << n : 0); } });
/** The four zones: both units have the same block. tx: the switches of the two transmit bytes. */
export function zones(add, L, note, tx) {
  for (const z of range(4)) {
    const b = `zone${z}`, g = { section: 'zones', group: `Zone ${z + 1}` }, m = { section: 'zones', group: `Zone ${z + 1}: MIDI sound` }, t = { section: 'zones', group: `Zone ${z + 1}: transmit` };
    add(b, 0, 'Zone', { ...g, ...SWITCH }); add(b, 1, 'MIDI channel', { ...g, max: 15, options: CHANNELS }); add(b, 2, 'Octave', { ...g, ...about64(-3, 3) }); add(b, 3, 'Transpose', { ...g, ...about64(-11, 11) });
    add(b, 4, 'Note limit low', { ...g, ...note }); add(b, 5, 'Note limit high', { ...g, ...note });
    add(b, 7, 'Volume', m); add(b, 8, 'Pan', { ...m, ...PAN }); add(b, 9, 'Bank MSB', { ...m, control: 'number' }); add(b, 10, 'Bank LSB', { ...m, control: 'number' }); add(b, 11, 'Program', { ...m, options: range(128).map((i) => [i, String(i + 1)]) });
    for (const [off, bits] of tx) bits.forEach((label, n) => label && add(b, off, label, { ...t, ...bitOf(L.at(b, off), n) }));
  }
}
export const zoneStart = (d, L) => range(4).forEach((z) => { const o = L.at(`zone${z}`); d.set([z ? 0 : 1, z, 64, 64, 0, 127, 0, 100, 64, 0, 0, 0, 0x1f, 0x3f], o); });

/** Moves of the panel (MIDI Control on) into the open object. map: controller -> [key of the setting, how many steps (0: the value itself)]. */
export const panelTaker = (map, params) => {
  const by = new Map(params.map((p) => [p.key, p]));
  return (raw, d) => {
    const row = map[raw[1]], p = row && by.get(row[0]);
    if (!p) return false;
    const v = row[1] ? p.min + Math.floor(raw[2] * row[1] / 128) : raw[2];
    if (v < p.min || v > p.max || readParam(d, p) === v) return false;
    writeParam(d, p, v); return true;
  };
};

// ------------------------------------------------------------------ the editor
/** spec: { id, name, model, codes: last bytes of the identity replies, sound: { L, params, init, sections, parts, ... }, system: { L, params, init, sections, groupInfo }, panel, simulate, toCommon, ... } */
export function stageDevice(spec) {
  const { name, sound: S, system: Y } = spec, F = spec.format, slotLabel = (b, i) => `${b + 1}-${i + 1}`;
  const NAME = byteName({ at: S.nameAt, length: 15 }), nameOf = (d) => String.fromCharCode(...d.subarray(S.nameAt, S.nameAt + 15)).replace(/[^ -~]/g, ' ').trimEnd();
  const setName = (d, t) => { const x = String(t ?? '').padEnd(15).slice(0, 15); for (const i of range(15)) { const c = x.charCodeAt(i); d[S.nameAt + i] = c > 31 && c < 127 ? c : 32; } return d; };
  const blocksOf = (L, d) => L.blocks.map((b) => [b.at, L.dataOf(b, d)]), messages = (d, ctx, place = EDIT) => F.wrap(place, blocksOf(S.L, d), ctx);
  /** Blocks and changes into a sound: null unless every block that must be there is. */
  const decode = (msgs, base = null) => {
    const d = base ? Uint8Array.from(base) : new Uint8Array(S.L.size), seen = new Set();
    for (const raw of msgs) {
      const m = F.parse(raw), o = m?.ok && (m.kind === 'bulk' || (base && m.kind === 'change')) ? S.L.offsetOf(m) : null;
      if (o === null) continue;
      const b = S.L.blocks.find((x) => o >= x.start && o < x.start + x.len);
      if (b.text) d.fill(0, b.start, b.start + b.len);
      m.data.forEach((v, i) => { if (o + i < b.start + b.len) d[o + i] = v; }); seen.add(b.name);
    }
    if (!base && S.L.blocks.some((b) => !b.optional && !seen.has(b.name))) return null;
    if (!base) for (const b of S.L.blocks) if (b.start0 && !seen.has(b.name)) d.set(b.start0, b.start);
    S.learn?.(d);
    return d;
  };
  const isHead = (m) => m?.kind === 'bulk' && m.at[0] === HEAD, isFoot = (m) => m?.kind === 'bulk' && m.at[0] === FOOT;
  async function read(api, place) {
    const got = []; let done = false;
    await api.g.client.request(Uint8Array.from(F.ask([HEAD, ...place], api.ctx)), {
      timeout: 2000,
      collect: (_m, raw) => {
        const m = F.parse(raw);
        if (!m?.ok || m.kind !== 'bulk' || (!got.length && !(isHead(m) && m.at[1] === place[0] && m.at[2] === place[1]))) return false;
        F.learn(m); got.push(Array.from(raw)); done = isFoot(m); return true;
      },
      complete: () => done,
    });
    const d = decode(got);
    if (!d) throw new Error(`The ${name} did not send a whole Live Set Sound.`);
    return d;
  }
  const sender = (L) => (p, v, d, ctx) => (typeof p.bytes === 'function' ? p.bytes(d) : p.bytes ?? [[p.offset, p.size || 1]]).map(([o, n]) => F.change(L.addressOf(o), Array.from(d.subarray(o, o + n)), ctx));

  const SOUND = {
    key: 'sound', page: 'Live Set Sound', icon: '◫', label: 'Live Set Sound', size: S.L.size, autoLoad: true, cols: 2, init: S.init, params: S.params, sections: S.sections, sectionLabel: 'Page', groupInfo: S.groupInfo, category: S.category,
    fetch: (api) => read(api, EDIT), sendParam: sender(S.L), name: nameOf, setName, note: 'Live over MIDI: the sound that plays now. Store keeps it in a Live Set.',
    nameField: [{ ...NAME, chars: charRange(32, 126), help: '15 characters: letters, digits and signs.', get: nameOf, set: setName, send: (d, ctx, before) => range(15).filter((i) => !before || d[S.nameAt + i] !== before[S.nameAt + i]).map((i) => F.change(S.L.addressOf(S.nameAt + i), [d[S.nameAt + i]], ctx)) }, ...(S.names?.(F) ?? [])],
    sendAll: { label: `Send to ${name}`, title: 'Send the whole sound to what plays now; no memory is changed', memory: false, build: (d, ctx) => messages(d, ctx) },
    toSyx: (d, ctx) => messages(d, ctx).flat(), fromSyx: (msgs) => { const end = msgs.findIndex((m) => isFoot(F.parse(m))); return decode(end < 0 ? msgs : msgs.slice(0, end)); },
    slots: {
      label: 'Live Set Sounds', banks: range(PAGES).map((b) => [b, `Page ${b + 1}`]), count: () => PER_PAGE, slotLabel, name: nameOf, autoNames: range(PAGES), writable: () => true, fetchName: async (api, b, i) => nameOf(await read(api, [b, i])),
      fetch: async (api, b, i) => { const d = await read(api, [b, i]); api.send(messages(d, api.ctx)); return d; },
      recall: (b, i, ctx) => { const c = R.channelOf({ ...ctx, data: { system: ctx?.data?.system ? [0, ctx.data.system[Y.L.at('system', 11)]] : null } }); return [[0xb0 | c, 0, 63], [0xb0 | c, 32, b], [0xc0 | c, i]]; },
      store: (b, i, ctx, d) => messages(d, ctx, [b, i]), note: () => 'If a stored sound is gone after power off, press STORE on the unit too.',
    },
    multi: S.multi, toCommon: spec.toCommon, fromCommon: spec.fromCommon, ...(S.more ?? {}),
  };
  const ofSystem = (raw) => { const m = F.parse(raw); return m?.ok && m.kind === 'bulk' && Y.L.offsetOf(m) !== null ? m : null; };
  let ports = null; // the two MIDI port switches as the unit had them
  const systemMessages = (d, ctx) => blocksOf(Y.L, d).map(([at, data]) => F.bulk(at, data, ctx));
  const takeSystem = (msgs, base) => { const d = Uint8Array.from(base); let n = 0; for (const raw of msgs) { const m = ofSystem(raw); if (m) { m.data.forEach((v, i) => { d[Y.L.offsetOf(m) + i] = v; }); n++; } } return n ? d : null; };
  const readBlock = async (api, b) => { let raw = null; await api.g.client.request(Uint8Array.from(F.ask(b.at, api.ctx)), { timeout: 1500, collect: (_m, x) => { const m = ofSystem(x); if (!m || m.at.join() !== b.at.join()) return false; F.learn(m); raw = Array.from(x); return true; }, complete: () => !!raw }); return raw; };
  const SYSTEM = {
    key: 'system', page: 'System', icon: '⚙', label: 'System', size: Y.L.size, autoLoad: true, cols: 2, mainlib: false, init: Y.init, params: Y.params, sections: Y.sections, sectionLabel: 'Page', groupInfo: Y.groupInfo, note: Y.note ?? 'Live over MIDI.',
    fetch: async (api) => { const got = []; for (const b of Y.L.blocks) got.push(await readBlock(api, b)); const d = takeSystem(got, Y.init()); ports = Array.from(d.subarray(0x15, 0x17)); return d; }, sendParam: (p, v, d, ctx) => { if (ports && (p.offset === 0x15 || p.offset === 0x16)) ports[p.offset - 0x15] = v; return sender(Y.L)(p, v, d, ctx); },
    // the ports that carry MIDI stay as the unit has them
    sendAll: { label: `Send to ${name}`, title: 'Send every system setting, except which connections carry MIDI', memory: true, build: (d, ctx) => { const x = Uint8Array.from(d); if (ports) x.set(ports, 0x15); return systemMessages(x, ctx); } },
    toSyx: (d, ctx) => systemMessages(d, ctx).flat(), fromSyx: (msgs) => takeSystem(msgs, Y.init()),
  };

  const libraryItems = (msgs) => {
    const items = []; let open = null, sys = [];
    const close = () => {
      const d = open && decode(open.msgs), [p, i] = open?.place ?? [];
      if (d) { const slot = p < PAGES && i < PER_PAGE; items.push({ key: slot ? `sound-${p}-${i}` : `sound-now-${items.length}`, label: slot ? `Live Set ${slotLabel(p, i)}` : 'Live Set Sound', name: nameOf(d), object: 'sound', data: d, ...(slot ? { bank: p, slot: i } : {}), msgs: messages(d, {}) }); } else if (open) items.push({ key: `other-${items.length}`, label: 'Part of a Live Set Sound', name: '', object: null, msgs: open.msgs });
      open = null;
    };
    for (const raw of msgs) {
      const m = F.parse(raw);
      if (m?.ok && m.kind === 'bulk') F.learn(m);
      if (isHead(m)) { close(); open = { place: m.at.slice(1), msgs: [] }; } else if (isFoot(m)) close();
      else if (open && m) open.msgs.push(raw); else if (ofSystem(raw)) sys.push(raw); else items.push({ key: `other-${items.length}`, label: 'Other message', name: '', object: null, msgs: [raw] });
    }
    close();
    if (sys.length) items.push({ key: 'system', label: 'System', name: '', object: 'system', msgs: sys });
    return items;
  };
  /** Closed doors: what the tables print without a description, and the maker's own addresses. */
  const blocked = (raw) => { const m = F.parse(raw); return !!m && ((m.at[0] === 0x20 && m.at[1] === 0x70) || m.at[0] === 0x0d || (m.at[0] & 0x70) === 0x70 || (m.at[0] & 0x70) === 0x10); };
  const soundStep = (n) => { const p = [n >> 3, n & 7]; return { label: `Live Set ${slotLabel(...p)}`, group: 'Live Set Sounds', entry: `Page ${p[0] + 1}`, seconds: 0.2, expect: (got) => got.some((r) => isHead(F.parse(r))) && isFoot(F.parse(got.at(-1))), retry: 1, timeout: 2000, bytes: (ctx) => F.ask([HEAD, ...p], ctx), accept: (raw) => { const m = F.parse(raw); return !!m?.ok && m.kind === 'bulk' && (isHead(m) || isFoot(m) ? m.at[1] === p[0] && m.at[2] === p[1] : S.L.offsetOf(m) !== null); } }; };
  const pairs = spec.panel ? spec.panel(SOUND, SYSTEM) : null, follow = pairs && [R.followPanel('sound', pairs.sound), R.followPanel('system', pairs.system)];
  return {
    id: spec.id, name, sysex: { manufacturer: [R.YAMAHA], model: [...R.GROUP, F.model], deviceIdDefault: 0 }, minGap: 10,
    identity: (raw) => { const b = Array.from(raw); return b[1] === 0x7e && b[3] === 6 && b[4] === 2 && b[5] === R.YAMAHA && b[6] === 0 && b[7] === 0x41 && spec.codes.includes(b[8]) && b[9] === 6; },
    coverage: spec.coverage, unitSetup: spec.unitSetup, fromDocs: true, credits: spec.credits,
    recognise: (raw) => { const m = F.parse(raw); return !!m?.ok && (m.kind === 'bulk' || m.kind === 'change') && !blocked(raw); }, isOwn: (raw) => !!F.parse(raw), isRequest: (raw) => /equest/.test(F.parse(raw)?.kind ?? ''),
    neverSend: (raw) => (blocked(raw) ? 'an address that the manual names without saying what it does' : null), skipOnSend: (raw) => (blocked(raw) ? 'not described in the manual' : null),
    gapAfter: (b) => { const m = F.parse(b); return isFoot(m) && m.at[1] < PAGES ? 150 : 0; }, // it writes the sound into its memory
    status: follow && ((g) => { pairs.open?.(g); for (const f of follow) f(g); }), simulate: spec.simulate, libraryItems, format: F, decode, messages,
    requests: [{ label: 'Live Set Sound (now)', bytes: (ctx) => F.ask([HEAD, ...EDIT], ctx) }, { label: 'Live Set 1-1', bytes: (ctx) => F.ask([HEAD, 0, 0], ctx) }, { label: 'System', bytes: (ctx) => F.ask(Y.L.blocks[0].at, ctx) }],
    fullDump: [...range(PAGES * PER_PAGE).map(soundStep), ...Y.L.blocks.map((b, i) => ({ label: i ? 'Master EQ' : 'System', group: 'System', entry: 'System', seconds: 0.1, expect: 1, retry: 1, timeout: 1500, bytes: (ctx) => F.ask(b.at, ctx), accept: (raw) => ofSystem(raw)?.at.join() === b.at.join() }))],
    objects: [SOUND, SYSTEM],
  };
}
