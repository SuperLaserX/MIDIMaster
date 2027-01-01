// Editors of the Behringer 1U effects units DSP1124P, DSP1224P, DSP1424P and DSP2024P (docs/devices/behringer-dsp2024p.md;
// bytes and messages in behringer-dsp-format.js, the presets' settings in behringer-dsp-sounds.js).
// The units take a preset only as controllers. Three of them send their whole memory when asked (their manuals do not say
// so); the DSP1124P sends the values that play now when CC 10 = 15 comes in.
import { fxGenerator } from './fx-generator.js';
import { partsDump } from '../generic/partsdump.js';
import { objectApi } from '../generic/objects.js';
import { withFirmware } from './firmware-presets.js';
import { MODELS, messages } from './behringer-dsp-format.js';
import { SOUNDS } from './behringer-dsp-sounds.js';

const EDIT = 0x7f, NOW = 'the preset that plays', sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const MIDI_MODES = [[0, 'Off'], [1, 'Receive'], [2, 'Send'], [3, 'Send and receive']], ON = [[0, 'Off'], [1, 'On']];

/** o: { key, name, coverage, unitSetup, notes, page, firmware (the DSP2024P's ROM presets), unit: settings of the unit } */
export function makeDsp(o) {
  const M = MODELS[o.key], S = SOUNDS[o.key](), msg = messages(M), WHO = `Behringer ${o.name}`, fw = o.firmware, ALG = M.algs ? M.cc[0] : -1;
  const link = { channel: null, g: null, off: null, busy: 0 }, channelOf = (ctx) => link.channel ?? ctx?.channel ?? 0;
  const heard = (raw) => { if (raw[4] < 16) link.channel = raw[4]; return raw; };
  const cc = (ctx, c, v) => [0xb0 | channelOf(ctx), c, v], ccs = (ctx, list) => list.map(([c, v]) => cc(ctx, c, v));
  const prepare = (data) => { const d = Uint8Array.from({ length: M.size }, (_, i) => data?.[i] ?? 0); M.fit(d); return d; };
  const slotLabel = (n) => String(n + 1), params = S.params.map((p) => ({ ...p, send: (_v, ctx, data) => ccs(ctx, S.change(data, p)) }));
  const editOut = (data, ctx) => ccs(ctx, M.ccs(prepare(data)));

  // -------------------------------------------------------------- a preset in a file: the units have no message for one
  /** F0 7D "BD" <product> <place, 7F: plays now> <values> F7: only in files; sent as controllers. */
  const MARK = [0xf0, 0x7d, 0x42, 0x44, M.product];
  const mark = (n, d) => [...MARK, n, ...prepare(d), 0xf7], isMark = (raw) => raw?.length === M.size + 7 && MARK.every((v, i) => raw[i] === v) && raw.at(-1) === 0xf7 && (raw[5] < M.count || raw[5] === EDIT);
  const fromMark = (raw) => prepare(Array.from(raw).slice(6, -1));
  const storeOut = (ctx, n, d) => [...editOut(d, ctx), cc(ctx, M.store, n)];
  const isOwn = (raw) => msg.is(raw) || isMark(raw);

  // -------------------------------------------------------------- controllers into values
  /** The unit's place for each controller: what a row of messages leaves in the edit buffer and stores. */
  function follower(data) {
    const st = { d: Uint8Array.from(data ?? S.init()), side: 0, filter: 0, k: 0, stored: new Map() };
    st.take = (c, v) => {
      const d = st.d;
      if (c === M.store) { if (v < M.count) st.stored.set(v, Uint8Array.from(d)); return true; }
      if (M.algs) { const i = M.cc.indexOf(c); if (i < 0) return false; if (i === 0) { if (v < M.algs.length) M.select(d, v); } else if (v <= M.maxOf(d, i)) d[i] = v; return true; }
      if (o.key === '1424') {
        if (c === 78) { if (v === 0) { d.copyWithin(st.side ? 0 : 12, st.side ? 12 : 0, st.side ? 24 : 12); d[M.COUPLE] = 1; } else if (v < 3) { d[M.COUPLE] = 0; st.side = v - 1; } return true; }
        if (c === 72) { d[M.WIDTH] = Math.min(v, 100); return true; }
        const i = M.cc.indexOf(c); if (i < 0) return false; if (v <= M.maxOf(d, i)) { d[i + 12 * st.side] = v; if (d[M.COUPLE]) d[i] = d[i + 12] = v; } return true;
      }
      if (c < 10 || c > 16) return false;
      const at = (st.side * 12 + st.filter) * 5, both = () => { if (d[M.COUPLE]) d.copyWithin(st.side ? 0 : 60, st.side ? 60 : 0, st.side ? 120 : 60); };
      if (c === 12) { if (v === 0) { d[M.COUPLE] = 1; both(); } else if (v < 3) { d[M.COUPLE] = 0; st.side = v - 1; } } else if (c === 10) { if (v < 12) st.filter = v; } else if (c === 11) { if (v < 4) { d[at] = v; if (v > 1) d[at + 4] = 48; } } else if (d[at] < 2) {
        if (c === 13) { st.k = Math.min(v, 30); const x = st.k * 20; d[at + 1] = x >> 7; d[at + 2] = x & 127; } else if (c === 14) { const x = Math.max(0, Math.min(600, st.k * 20 + Math.min(v, 19) - 9)); d[at + 1] = x >> 7; d[at + 2] = x & 127; } else if (c === 15) d[at + 3] = Math.min(v, 119); else if (c === 16) d[at + 4] = Math.min(v, 64);
      }
      both(); return true;
    };
    return st;
  }
  /** place -> values, for the stores among some messages. */
  function storesOf(msgs) {
    const f = follower(); let n = 0;
    for (const m of msgs) { if ((m[0] & 0xf0) === 0xb0) { f.take(m[1], m[2]); n++; } else if (isMark(m) && m[5] !== EDIT) f.stored.set(m[5], fromMark(m)); }
    return n || f.stored.size ? f.stored : new Map();
  }

  /** Controllers that the unit sends when a knob is turned go into the preset on the page. */
  function follow(g) {
    if (!g || link.g === g) return;
    link.off?.(); link.g = g; link.off = null; if (!g.transport?.on) return;
    const f = follower(); let timer = null;
    const off = g.transport.on('midi', (raw) => {
      if (raw[0] !== (0xb0 | channelOf(g.ctx)) || link.busy || raw[1] === M.store || !g.objectData?.preset) return;
      f.d = g.objectData.preset; if (f.take(raw[1], raw[2])) timer ??= setTimeout(() => { timer = null; g.emit?.('object', 'preset'); }, 80);
    });
    link.off = () => { off?.(); clearTimeout(timer); };
  }

  // -------------------------------------------------------------- reading
  const memory = (api) => { follow(api.g); return api.request(msg.dump(), msg.isDump, (raw) => msg.memoryFrom(heard(raw))); };
  const status = (api) => api.request(msg.status(), msg.isStatus, (raw) => Array.from(heard(raw)).slice(7, -1));
  /** DSP1124P: every value that plays now, as controllers; the last is the active channel (0: coupled). */
  async function values(api) {
    follow(api.g); const tr = api.g?.transport ?? api.transport, ch = channelOf(api.ctx), d = S.init(), sens = [3, 3], got = []; let bypass = 2, s = 0, f = 0, k = 0;
    if (!tr?.on) throw new Error('Not connected.');
    await api.g?.client?.drain?.(); link.busy++;
    await new Promise((done, fail) => {
      const off = tr.on('midi', (raw) => { if (raw[0] !== (0xb0 | ch)) return; got.push([raw[1], raw[2]]); if (got.length === (got[1]?.[0] === 12 && got[1][1] === 0 ? 76 : 151)) end(); else { clearTimeout(timer); timer = setTimeout(end, 700); } });
      const end = () => { off?.(); clearTimeout(timer); if (got.length >= 75) done(); else fail(new Error(`The ${o.name} did not send its values. On the unit, controller mode 4 is necessary.`)); };
      let timer = setTimeout(end, 3000);
      Promise.resolve(api.send([cc(api.ctx, 10, 15)])).catch((err) => { off?.(); clearTimeout(timer); fail(err); });
    }).finally(() => { link.busy--; });
    let couple = 0;
    for (const [c, v] of got) {
      const at = (s * 12 + f) * 5;
      if (c === 12) { couple = +(v === 0); s = v === 2 ? 1 : 0; } else if (c === 10) f = v % 12; else if (c === 11) d[at] = v & 3; else if (c === 13) k = v; else if (c === 14) { const x = Math.max(0, k * 20 + v - 9); d[at + 1] = x >> 7; d[at + 2] = x & 127; } else if (c === 15) d[at + 3] = v; else if (c === 16) d[at + 4] = v; else if (c === 17) { sens[s] = v; if (couple) sens[1] = v; } else if (c === 19) bypass = v;
    }
    d[120] = couple; M.fit(d); return { d, sens, bypass };
  }
  const romPreset = (n) => { const w = fw?.whole(); return w ? prepare(w.slice(n * M.size, (n + 1) * M.size)) : null; };
  async function readEdit(api) {
    if (!M.requests) return (await values(api)).d;
    const mem = await memory(api), [bank, n] = M.current(mem);
    if (bank) return prepare(M.get(mem, n));
    const rom = romPreset(n); if (rom) return rom;
    throw new Error(`Preset I.${String(n + 1).padStart(3, '0')} of the ROM plays, and the unit does not send those. Select a user preset, or use "Load from firmware".`);
  }
  const recall = (bank, n, ctx) => [...(M.rom ? [cc(ctx, 0, bank)] : []), [0xc0 | channelOf(ctx), n]];
  async function readSlot(api, bank, n) {
    if (!bank) { const d = romPreset(n); if (d) return d; throw new Error('The unit does not send its ROM presets. Use "Load from firmware", or Play.'); }
    if (M.requests) return prepare(M.get(await memory(api), n));
    await api.send(recall(1, n, api.ctx)); await api.g?.client?.drain?.(); await sleep(api.wait ?? 900); return (await values(api)).d;
  }
  async function readMany(api, ns) {
    if (M.requests) { const mem = await memory(api); return new Map(ns.map((n) => [n, prepare(M.get(mem, n))])); }
    const out = new Map(); for (const n of ns) out.set(n, await readSlot(api, 1, n)); return out;
  }

  // -------------------------------------------------------------- storing
  const undo = [];
  async function beforeWrite(api, msgs) {
    const ns = [...storesOf(msgs).keys()]; if (!ns.length) return true;
    while (M.requests && !((await status(api)).at(-1) & 0x20)) if (!(await api.confirm('Switch on Store enable', `The ${o.name} does not take a store over MIDI now. On the unit, open its MIDI menu and switch on Store enable (${o.storeAt}).`, 'Check again'))) return false;
    undo.push(await readMany(api, ns)); undo.splice(0, undo.length - 20); return true;
  }
  const missing = async (api, want) => { const now = await readMany(api, [...want.keys()]); return [...want].filter(([n, d]) => !M.same(d, now.get(n))).map(([n]) => slotLabel(n)); };
  async function afterSend(api, msgs) {
    const want = storesOf(msgs); if (!want.size) return { lost: [], unread: [] };
    try { return { lost: await missing(api, want), unread: [] }; } catch { return { lost: [], unread: [...want.keys()].map(slotLabel) }; }
  }
  const putBack = {
    label: 'Put back', title: 'Undo the last store: write what it replaced', available: () => undo.length > 0,
    run: async (api) => {
      const last = undo.at(-1); if (!last || !(await api.confirm('Put back', 'Write what the last store replaced back into the unit? Store enable must be on.', 'Put back'))) return false;
      await api.send([...last].flatMap(([n, d]) => storeOut(api.ctx, n, d))); await api.g?.client?.drain?.();
      const bad = await missing(api, last); if (bad.length) { api.toast(`Not put back: preset ${bad.join(', ')}. Is Store enable on?`, 'warn', 10000); return false; }
      undo.pop(); api.toast('The last store is undone.', 'good'); api.refresh?.(); return true;
    },
  };
  /** The unit takes its whole memory only on its receive page, with all settings: the presets go one by one. */
  function rewriteOnSend(raw, ctx) {
    if (msg.isDump(raw)) { const mem = msg.memoryFrom(raw); return Array.from({ length: M.count }, (_, n) => storeOut(ctx, n, M.get(mem, n))).flat(); }
    if (isMark(raw)) return raw[5] === EDIT ? editOut(fromMark(raw), ctx) : storeOut(ctx, raw[5], fromMark(raw));
    return null;
  }
  const neverSend = (raw) => (raw?.[0] === 0xf0 && raw[1] === 0 && raw[2] === 0x20 && raw[3] === 0x32 ? !(M.requests && msg.isRequest(raw) && [0x40, 0x44, 0x45, 0x4f].includes(raw[6])) : raw?.[0] === 0xf0 && raw[1] === 0x7d && raw[2] === 0x42 && raw[3] === 0x44);
  function sendQuestion(msgs) {
    const n = msgs.reduce((x, m) => x + (msg.isDump(m) ? M.count : 0), 0) || storesOf(msgs).size;
    return n ? { title: 'Replace presets', text: `Replace ${n === M.count ? `all ${n} user presets` : `${n} preset${n > 1 ? 's' : ''}`} on the ${WHO}? Store enable must be on. The editor reads the old ones first: Put back writes them again.`, ok: 'Replace' } : null;
  }

  // -------------------------------------------------------------- the unit's settings
  // A setting of one side needs the channel controller first, and that would separate coupled channels: while they are
  // coupled the setting goes alone, for both sides. The page of the preset knows it best, else the last reading of the settings.
  const U = o.unit, together = (d) => !!(M.COUPLE && (link.g?.objectData?.preset?.[M.COUPLE] ?? d?.[COUPLED]));
  const uParams = U.map((u, i) => ({ key: u.key, group: u.group, label: u.label, offset: i, options: u.options, help: `CC ${u.cc}. ${u.help ?? ''}${u.before ? ' Coupled channels: the change is for both sides.' : ''}`.trim(),
    ...(u.before ? { relayout: true, set: (d, v) => { d[i] = v; if (together(d)) U.forEach((x, k) => { if (x.before && x.cc === u.cc) d[k] = v; }); } } : {}), send: (v, ctx, d) => ccs(ctx, [...(u.before && !together(d) ? u.before : []), [u.cc, v]]) }));
  const modes = M.requests ? [['ccMode', 'Controllers', MIDI_MODES, (c) => c & 3], ['pcMode', 'Program changes', MIDI_MODES, (c) => (c >> 2) & 3], ['omni', 'Omni', ON, (c) => (c >> 4) & 1], ['storeOn', 'Store enable', ON, (c) => (c >> 5) & 1]] : [];
  const unitParams = [...uParams, ...modes.map(([key, label, options], i) => ({ key, group: 'MIDI (set on the unit)', label, offset: U.length + i, options, readOnly: true, generator: false, help: 'Only the MIDI menu of the unit changes it.' })),
    ...(M.COUPLE ? [{ key: 'coupled', group: 'Channels', label: 'Left and right', offset: U.length + modes.length, options: [[0, 'Separate'], [1, 'Coupled']], readOnly: true, generator: false, help: 'Change it on the page of the preset.' }] : [])];
  const COUPLED = U.length + modes.length;
  const initUnit = () => Uint8Array.from([...U.map((u) => u.init ?? 0), ...modes.map(([k]) => (k === 'ccMode' || k === 'pcMode' ? 3 : 0)), ...(M.COUPLE ? [0] : [])]);
  async function readUnit(api) {
    if (!M.requests) { const { d, sens, bypass } = await values(api); return Uint8Array.from([bypass, ...sens, d[M.COUPLE]]); }
    const st = await status(api), d = Uint8Array.from([...U.map((u) => u.from(st)), ...modes.map(([, , , f]) => f(st.at(-1)))]); if (!M.COUPLE) return d;
    const mem = await memory(api); return Uint8Array.from([...d, M.get(mem, M.current(mem)[1])[M.COUPLE]]);
  }

  // -------------------------------------------------------------- simulator
  function simulate() {
    const mem = new Uint8Array(1024), F = M.settings; for (let n = 0; n < M.count; n++) M.put(mem, n, S.demo(n));
    if (o.key === '2024') mem[0x3f0] = 100; else if (o.key === '1124') mem[0x3f0] = 1;
    const st = { channel: 0, mem, unit: initUnit(), store: true, bank: 1, edit: null }; st.edit = follower(M.get(mem, 0)); mem[F.channel] = 1;
    const own = (body) => [0xf0, 0, 0x20, 0x32, st.channel, M.product, ...body, 0xf7], cfg = () => 0x0f | (st.store ? 0x20 : 0);
    const all = () => { const d = st.edit.d, out = [[19, st.unit[0]]], c = d[120]; for (const s of c ? [0] : [0, 1]) { out.push([12, c ? 0 : s + 1]); for (let f = 0; f < 12; f++) { const at = (s * 12 + f) * 5, v = d[at + 1] * 128 + d[at + 2], k = Math.min(30, Math.floor((v + 9) / 20)); out.push([10, f], [11, d[at]], [13, k], [14, v - k * 20 + 9], [15, d[at + 3]], [16, d[at + 4]]); } out.push([17, st.unit[1 + s]]); } out.push(...(c ? [] : [[12, 1]]), [10, 0]); return out.map(([a, b]) => [0xb0 | st.channel, a, b]); };
    return {
      state: st,
      handle(d) {
        if (d[0] === (0xb0 | st.channel)) {
          const [, c, v] = d;
          if (c === 0 && M.rom) { st.bank = v ? 1 : 0; return []; } if (o.key === '1124' && c === 10 && v === 15) return all();
          const side = st.edit.side, i = U.findIndex((u) => u.cc === c && (!u.before || u.before[0][1] === side + 1)); if (i >= 0) { U.forEach((u, k) => { if (k === i || (u.cc === c && M.COUPLE && st.edit.d[M.COUPLE])) st.unit[k] = v; }); return []; }
          if (c === M.store) { if (st.store && v < M.count) { const x = Uint8Array.from(st.edit.d); M.put(mem, v, x); setCurrent(v); } return []; }
          st.edit.take(c, v); return [];
        }
        if (d[0] === (0xc0 | st.channel)) { if (d[1] < M.count) { if (st.bank) st.edit = follower(M.get(mem, d[1])); if (o.key === '2024' && !st.bank) mem[0x3f0] = d[1]; else setCurrent(d[1]); } return []; }
        if (!msg.is(d) || (d[4] !== st.channel && d[4] !== 0x40)) return d[0] === 0xf0 && d[1] === 0 ? [] : null;
        if (!M.requests) return [];
        if (d[6] === 0x40) return [own([0, ...(o.key === '2024' ? [0, 0] : [1, 1])])];
        if (d[6] === 0x45) return [own([5, ...o.statusOf(st.unit), cfg()])];
        if (d[6] === 0x4f) return [msg.memoryTo(mem, st.channel)];
        return [];
      },
    };
    function setCurrent(n) { if (o.key === '2024') mem[0x3f0] = 100 + n; else if (o.key === '1124') mem[0x3f0] = n + 1; else mem[0x3ff] = n; }
  }

  // -------------------------------------------------------------- monitor text, library
  function describe(raw) {
    if (isMark(raw)) return `${WHO} ${raw[5] === EDIT ? NOW : `preset ${slotLabel(raw[5])}`} "${S.name(fromMark(raw))}"`;
    if (!msg.is(raw)) return null;
    const what = msg.isDump(raw) ? 'whole memory' : msg.isStatus(raw) ? 'state' : msg.isIdentity(raw) ? 'identity' : { 0x40: 'request identity', 0x44: 'request meters', 0x45: 'request state', 0x4f: 'request whole memory' }[raw[6]] ?? 'message';
    return `${WHO}${raw[4] < 16 ? ` (ch ${raw[4] + 1})` : ''} ${what}`;
  }
  const item = (n, d) => ({ key: n === EDIT ? 'edit' : `p${n}`, label: n === EDIT ? 'Plays now' : `Preset ${slotLabel(n)}`, name: S.name(d), object: 'preset', data: d, msgs: [mark(n, d)] });
  function libraryItems(msgs) {
    const items = [];
    for (const m of msgs) {
      if (msg.isDump(m)) { const mem = msg.memoryFrom(m); for (let n = 0; n < M.count; n++) items.push(item(n, prepare(M.get(mem, n)))); } else if (isMark(m)) items.push(item(m[5], fromMark(m)));
      else items.push({ key: `o${items.length}`, label: msg.is(m) ? `${WHO} message` : 'Other message', name: '', object: null, msgs: neverSend(m) || msg.is(m) ? [] : [m] });
    }
    return items;
  }
  const fromSyx = (msgs) => { const m = msgs.find((r) => isMark(r) || msg.isDump(r)); if (!m) return null; if (isMark(m)) return fromMark(m); const mem = msg.memoryFrom(m); return prepare(M.get(mem, M.current(mem)[0] ? M.current(mem)[1] : 0)); };

  // -------------------------------------------------------------- definition
  const banks = M.rom ? [[1, 'User presets'], [0, 'ROM presets']] : [[1, 'Presets']];
  const pace = (raw) => {
    if ((raw[0] & 0xf0) === 0xc0) return 700; if ((raw[0] & 0xf0) !== 0xb0) return 0;
    if (raw[1] === M.store) return 250; if (raw[1] === ALG) return 650; if (M.key === '1424' && raw[1] === 78 && raw[2] > 2) return 550;
    return M.requests ? 3 : [11, 12, 16].includes(raw[1]) ? 100 : 5;
  };
  /** DSP1124P: it has no request for its memory, so each preset is selected and read. */
  function dumpSpec(g, api = objectApi(g, def.objects[0])) {
    let now = null;
    return {
      text: 'Each preset is selected on the unit and read. What plays now is sent back at the end.', name: 'All presets', what: 'the presets', empty: `The ${o.name} did not send its values.`,
      around: async (run) => { now = (await values(api)).d; try { await run(); } finally { await api.send(editOut(now, api.ctx)); } },
      plan: async () => [{ label: 'Plays now', read: async () => mark(EDIT, now) }, ...Array.from({ length: M.count }, (_, n) => ({ label: `Preset ${n + 1}`, read: async () => mark(n, await readSlot(api, 1, n)) }))],
    };
  }
  const def = {
    coverage: o.coverage, unitSetup: o.unitSetup,
    sysex: { manufacturer: [0x00, 0x20, 0x32], model: M.product }, deviceId: false, identity: false, keyboard: false,
    minGap: 2, gapAfter: pace, describe, isOwn, isRequest: (raw) => msg.isRequest(raw), recognise: isOwn,
    simulate, libraryItems, neverSend, rewriteOnSend, sendQuestion, beforeWrite, afterSend,
    skipOnSend: (raw) => (msg.isRequest(raw) || msg.isStatus(raw) || msg.isIdentity(raw) ? 'request(s) and answers' : null),
    objects: [
      {
        key: 'preset', page: 'Preset', icon: '◆', label: 'Preset that plays', size: M.size, autoLoad: true, init: S.init, fetch: readEdit, params, name: S.name, patchKinds: ['effect'], toCommon: S.toCommon, fromCommon: S.fromCommon,
        cols: 4, layout: S.layout, ...(S.sections ? { sections: S.sections } : {}), ...(S.groupInfo ? { groupInfo: S.groupInfo } : {}), note: o.page,
        sendAll: { label: 'Send to the unit', title: 'Send every setting to the unit to play; nothing is stored', memory: false, build: editOut },
        generator: fxGenerator({ params, layout: S.layout, alg: S.alg, label: S.algLabel }),
        toSyx: (data) => mark(EDIT, data), fromSyx, actions: [putBack],
        slots: {
          label: 'Presets', banks, count: M.count, slotLabel: (_b, n) => slotLabel(n), note: o.slotsNote,
          writable: (b) => b === 1, name: S.name, fetch: readSlot, recall, namesSwitch: (b) => !M.requests && b === 1,
          ...(M.requests ? { scanBank: async (api, b, onName) => { if (!b) { if (fw?.whole()) for (let n = 0; n < M.count; n++) onName(n, S.name(romPreset(n))); return; } const mem = await memory(api); for (let n = 0; n < M.count; n++) onName(n, S.name(prepare(M.get(mem, n)))); } } : {}),
          store: (_b, n, ctx, data) => storeOut(ctx, n, data),
        },
      },
      {
        key: 'unit', page: 'Unit settings', icon: '⚙', label: 'Settings', size: unitParams.length, autoLoad: true, init: initUnit, mainlib: false, fetch: readUnit, params: unitParams, cols: 3, layout: [...new Set(unitParams.map((p) => p.group))].map((group) => ({ group })), name: () => '',
        note: 'These settings are for all presets. The unit keeps them.',
        sendAll: { label: 'Send settings', title: 'Send every setting that MIDI can change. The unit keeps them.', memory: true, build: (d, ctx) => U.flatMap((_u, i) => uParams[i].send(d[i], ctx, d)) },
      },
    ],
    ...(M.requests ? {
      requests: [{ label: 'Whole memory', bytes: () => [msg.dump()], expect: (l) => l.some(msg.isDump), timeout: 6000 }, { label: 'State', bytes: () => [msg.status()], expect: (l) => l.some(msg.isStatus), timeout: 2000 }, { label: 'Identity', bytes: () => [msg.identify()], expect: (l) => l.some(msg.isIdentity), timeout: 2000 }],
      fullDump: [{ request: 'Whole memory', timeout: 6000, expect: (l) => l.some(msg.isDump), seconds: 2 }],
    } : { completeDump: (g) => partsDump(g, dumpSpec(g)), missingParts: (g, entry) => partsDump(g, dumpSpec(g), entry) }),
    midiNotes: o.notes,
  };
  return { def: fw ? withFirmware(def, fw, ['preset']) : def, test: { M, S, msg, link, undo, params, unitParams, mark, follower, storesOf, values, prepare, beforeWrite, afterSend, simulate, readEdit, dumpSpec } };
}
