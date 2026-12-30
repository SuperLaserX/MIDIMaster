// What the Boss ME-5 and ME-10 and the Roland GP-8, GP-16 and RSP-550 share: Roland's one-way messages, patches that play or are stored, slots, copies before a store, demo unit.
//
//   F0 41 0n <model> 11 <address> <size> cs F7      request (n: MIDI channel less one)
//   F0 41 0n <model> 12 <address> <data> cs F7      data, from and to the unit
// The ME-5's manual can be read as one message for each setting, so a patch is put together from as many messages as come.

import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy, clamp } from './translate-helpers.js';
import { storeKeeper } from './store-keeper.js';
import { byteName } from '../generic/namefield.js';

export const range = (n, from = 0) => Array.from({ length: n }, (_, i) => i + from);
const chan = (ctx) => (ctx?.channel ?? 0) & 15, same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * cfg: {id, unit, model, size, width: 2 | 3 (bytes of an address), base(slot): address of a slot (0 .. count - 1), temp: that of the patch that plays (default: zeros), locate(address): {slot, at} or null
 * (slot -1: the patch that plays), banks: [[key, label, first slot, count]], slotLabel(slot), programs: slots that a program change selects,
 * params, layout, groupInfo, init, tag(data): text for a patch, toEffects(data), fromEffects(fx, put, report) -> data, after(ctx): messages after a change of
 * the patch that plays, name: {at, length} when the patches have names, note, storeNote, coverage, unitSetup}
 */
export function bossMe(cfg) {
  const { id, unit, model, size, width } = cfg, text = cfg.name && byteName(cfg.name), tag = (d) => text?.get(Uint8Array.from(d)).trim() || cfg.tag(d), total = cfg.banks.reduce((n, b) => n + b[3], 0);
  const wrap = (ctx, cmd, body) => [0xf0, 0x41, chan(ctx), model, cmd, ...body, (128 - (body.reduce((s, x) => s + x, 0) & 127)) & 127, 0xf7];
  const plus = (a, n) => { const x = [...a]; x[x.length - 1] += n; return x; }, len = range(width).map((i) => (i === width - 1 ? size : 0)), start = (slot) => (slot < 0 ? cfg.temp ?? Array(width).fill(0) : cfg.base(slot));
  const ask = (ctx, slot) => wrap(ctx, 0x11, [...start(slot), ...len]), set = (ctx, slot, d, at = 0) => wrap(ctx, 0x12, [...plus(start(slot), at), ...Array.from(d, (x) => x & 127)]);
  const play = (d, ctx) => [set(ctx, -1, d), ...(cfg.after?.(ctx) ?? [])], store = (d, ctx, slot) => set(ctx, slot, d);
  const ours = (m) => m?.[0] === 0xf0 && m[1] === 0x41 && m[2] < 16 && m[3] === model && (m[4] === 0x11 || m[4] === 0x12) && m.length > 7 + width && m[m.length - 1] === 0xf7;
  /** {cmd, slot, at, data} or null. The checksum is not tested: the ME-5 does not test it either. */
  const parse = (m) => { if (!ours(m)) return null; const p = cfg.locate(Array.from(m.slice(5, 5 + width))); if (!p) return null; const data = Array.from(m.slice(5 + width, -2)); return m[4] === 0x11 || (p.at + data.length <= size && data.every((x) => x < 128)) ? { cmd: m[4], ...p, data } : null; };
  const label = (slot) => (slot < 0 ? 'The patch that plays' : `Patch ${cfg.slotLabel(slot)}`);
  /** The patches that are whole in a list of messages: [{slot, data}], in their order. */
  function gather(msgs) {
    const open = new Map(), out = [];
    for (const raw of msgs) {
      const p = parse(raw); if (p?.cmd !== 0x12) continue;
      if (!open.has(p.slot)) open.set(p.slot, []); const x = open.get(p.slot); p.data.forEach((v, i) => { x[p.at + i] = v; });
      if (range(size).every((i) => x[i] !== undefined)) { out.push({ slot: p.slot, data: Uint8Array.from(x) }); open.delete(p.slot); }
    }
    return out;
  }
  /** match/decode for one answer, in one message or in many. */
  const collector = (slot) => { const got = []; return { match: (raw) => { if (parse(raw)?.slot !== slot || raw[4] !== 0x12) return false; got.push(raw); return gather(got).length > 0; }, data: () => gather(got)[0].data }; };
  const read = (api, slot) => { const c = collector(slot); return api.request(ask(api.ctx, slot), c.match, () => c.data()); };

  /** The message after a change of the patch that plays (the unit takes the change up then): not a part of a patch. */
  const isAfter = (raw) => !!cfg.after && cfg.after({ channel: raw[2] & 15 }).some((m) => same(m, Array.from(raw)));
  const waiting = new Map(); // copies before a store: the pieces of each patch
  const keeper = storeKeeper({
    unit, what: 'patch', keyOf: (m) => { const p = parse(m); return p?.cmd === 0x12 && p.slot >= 0 ? p.slot : null; }, label,
    ask: (slot, ctx) => ask(ctx, slot), answers: (slot) => { const c = collector(slot); waiting.set(slot, c); return c.match; }, toStore: (raw, slot) => store(waiting.get(slot).data(), { channel: raw[2] }, slot),
  });
  const first = (bank) => cfg.banks[Number(bank)][2], PARAMS = cfg.params.map((p) => {
    const bytes = p.bytes ?? 1, send = (_v, ctx, d) => Object.assign([set(ctx, -1, d.slice(p.offset, p.offset + bytes), p.offset), ...(cfg.after?.(ctx) ?? [])], { sendKey: p.key });
    return { ...p, send };
  });
  const receive = (raw, d) => { const p = parse(raw); if (p?.cmd !== 0x12 || p.slot !== -1) return null; const x = Uint8Array.from(d ?? cfg.init()); p.data.forEach((v, i) => { x[p.at + i] = v; }); return x; };

  function toCommon(d) { return { model: 1, kind: 'effect', name: tag(d), effects: cfg.toEffects(d), extra: { family: id, model: id, data: Array.from(d), match: hashBytes(d) } }; }
  function fromCommon(c) {
    const r = emptyReport(), x = c?.extra;
    if (x?.family === id && Array.isArray(x.data) && x.data.length === size) { r.mapped.push('Patch (exact)'); return { data: Uint8Array.from(x.data), report: tidy(r) }; }
    const fx = Object.fromEntries(Object.entries(c?.effects ?? {}).filter(([, e]) => e && (e.level ?? 1) > 0)), used = new Set(), d = cfg.init(); if (text && c?.name) text.set(d, c.name);
    cfg.fromEffects(fx, d, (k, text) => { used.add(k); r.approximated.push(text); });
    for (const k of Object.keys(fx)) if (!used.has(k)) r.dropped.push(`${k[0].toUpperCase()}${k.slice(1)}`);
    if (!used.size) r.dropped.push('No effect here that this unit has');
    return { data: d, report: tidy(r) };
  }

  const patch = {
    key: 'patch', page: 'Patch', icon: '◆', label: 'Patch', size, ...(text ? { nameField: { ...text, label: 'Name', help: 'Letters, digits and signs', send: (d, ctx) => Object.assign([set(ctx, -1, d.slice(cfg.name.at, cfg.name.at + cfg.name.length), cfg.name.at), ...(cfg.after?.(ctx) ?? [])], { sendKey: 'name' }) } } : {}), cols: 3, autoLoad: true, init: cfg.init, name: tag, needs: ['sysex', 'reply'], params: PARAMS, layout: cfg.layout, groupInfo: cfg.groupInfo,
    note: cfg.note, fetch: (api) => read(api, -1), receive, toCommon, fromCommon,
    sendAll: { label: `Send to the ${unit.replace(/^(Boss|Roland) /, '')}`, title: 'The patch that plays (heard, not stored)', memory: false, build: play },
    toSyx: (d, ctx) => set(ctx, -1, d), fromSyx: (msgs) => gather(msgs)[0]?.data ?? null,
    actions: [{ label: 'Init', title: 'Plain settings, all effects off (not sent until you change something or press Send)', run: (api) => api.setData(cfg.init()) }, keeper.putBack],
    slots: {
      label: 'Patches', banks: cfg.banks.map((b, i) => [i, b[1]]), count: (bank) => cfg.banks[Number(bank)][3], slotLabel: (bank, i) => cfg.slotLabel(first(bank) + i), name: tag,
      needs: ['sysex', 'reply'], storeNeeds: ['sysex', 'reply'], recallNeeds: 'pc', note: () => cfg.storeNote,
      ...(cfg.programs < total ? { play: async (api, bank, i) => { const slot = first(bank) + i; for (const m of slot < cfg.programs ? [[0xc0 | chan(api.ctx), slot]] : play(await read(api, slot), api.ctx)) await api.send(m); } } : {}),
      recall: (bank, i, ctx) => (first(bank) + i < cfg.programs ? [[0xc0 | chan(ctx), first(bank) + i]] : []),
      fetch: async (api, bank, i) => { const d = await read(api, first(bank) + i); for (const m of play(d, api.ctx)) await api.g.client.send(Uint8Array.from(m)); return d; },
      fetchName: async (api, bank, i) => tag(await read(api, first(bank) + i)),
      store: (bank, i, ctx, d) => [store(d, ctx, first(bank) + i)], stored: async (api, bank, i, d) => same(await read(api, first(bank) + i), d),
    },
  };

  function simulate() {
    const st = { mem: range(total).map((i) => cfg.demo(i)), edit: cfg.demo(0), stored: 0, load: true };
    return { state: st, handle(raw) {
      if ((raw[0] & 0xf0) === 0xc0) { st.edit = Uint8Array.from(st.mem[raw[1] % cfg.programs]); return []; }
      const p = parse(raw); if (!p) return []; const at = p.slot < 0 ? st.edit : st.mem[p.slot];
      if (p.cmd === 0x11) return [Uint8Array.from(set({ channel: raw[2] }, p.slot, at))];
      if (p.slot >= 0) { if (!st.load) return []; st.stored++; } at.set(p.data, p.at); return [];
    } };
  }

  return {
    coverage: cfg.coverage, fromDocs: true, deviceId: false, sysex: { manufacturer: [0x41], model: [model] }, unitSetup: cfg.unitSetup, minGap: 20,
    recognise: (raw) => { const p = parse(raw); return !!p && (p.cmd === 0x11 || (p.at === 0 && p.data.length === size)); }, isOwn: ours, isRequest: (raw) => ours(raw) && raw[4] === 0x11,
    describe: (raw) => { if (!ours(raw)) return null; if (isAfter(raw)) return `${unit}: play the changed patch`; const p = parse(raw); if (!p) return `${unit} message that is damaged or unknown`; const w = label(p.slot); return `${unit} ${p.cmd === 0x11 ? 'request: ' : ''}${w[0].toLowerCase()}${w.slice(1)}${p.cmd === 0x12 && p.data.length === size ? `: ${tag(p.data)}` : ''}`; },
    skipOnSend: (raw) => (!ours(raw) || parse(raw) || isAfter(raw) ? null : 'its address is not one of the unit'),
    gapAfter: (b) => { const p = parse(b); return p?.cmd === 0x12 && p.slot >= 0 ? 150 : 0; }, beforeWrite: keeper.beforeWrite, simulate,
    libraryItems: (msgs) => gather(msgs).map((x, i) => ({ key: x.slot < 0 ? `t${i}` : String(x.slot), label: label(x.slot), msgs: [set({}, x.slot, x.data)], name: tag(x.data), object: 'patch', data: x.data })),
    objects: [patch], requests: [{ label: 'The patch that plays', bytes: (ctx) => ask(ctx, -1) }, { label: 'Patch 1', bytes: (ctx) => ask(ctx, 0) }],
    fullDump: cfg.banks.flatMap(([, name, from, count]) => range(count, from).map((s) => ({ label: label(s), entry: name, group: name, bytes: (ctx) => ask(ctx, s), expect: (got) => gather(got).length > 0, timeout: 2000, seconds: 0.15, accept: (raw) => parse(raw)?.slot === s && raw[4] === 0x12 }))),
    _test: { ask, set, parse, gather, play },
  };
}

// ------------------------------------------------------------------ settings, used by both
/** A setting of one byte: key, offset, group, label, highest value, more. */
export const P = (key, offset, group, label, max, more = {}) => ({ key, offset, group, label, min: 0, max, control: more.options ? 'list' : 'knob', ...more });
export const list = (...a) => ({ options: a.map((x, i) => [i, x]), control: 'list' });
export const signed = (half) => ({ format: (v) => (v > half ? `+${v - half}` : String(v - half)), parse: (t) => Number.parseInt(t, 10) + half });
export const onOff = { options: [[0, 'Off'], [1, 'On']], control: 'switch' };
export { clamp };

// ------------------------------------------------------------------ the shared model
export const stagesOf = (fx) => (fx.dynamics ? (Array.isArray(fx.dynamics.stages) ? fx.dynamics.stages : [fx.dynamics]) : []);
export const modulationOf = (fx) => (fx.modulation ? ['modulation', fx.modulation] : fx.chorus ? ['chorus', fx.chorus] : null);
export const msOf = (e) => e.ms ?? (e.time !== undefined ? (e.time <= 1 ? 3000 * e.time : e.time) : 400);
export const secondsOf = (e) => e.seconds ?? (e.time !== undefined ? 25 * e.time : 2);
