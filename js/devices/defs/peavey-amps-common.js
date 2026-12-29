// Peavey Transformer 112 / 212 and BAM 210: one family of messages. Built from the MIDI chapters of the owner's manuals; not checked on an amp.
// A preset is 31 bytes, the globals 14; every byte goes as two nibbles, the high one first. See docs/devices/peavey-transformer.md and peavey-bam210.md.
import { partsDump } from '../generic/partsdump.js';

export const BYTES = 31, SIZE = BYTES + 1, MADE = 31, USERS = 16, G_SIZE = 14, PRESETS_ALL = 992;
export const range = (n, from = 0) => Array.from({ length: n }, (_, i) => from + i), clampTo = (v, a, b) => Math.max(a, Math.min(b, Math.round(v))), opts = (l) => l.map((t, i) => [i, t]);
const equal = (a, b) => a?.length === b?.length && Array.prototype.every.call(a, (v, i) => v === b[i]), flat = (msgs) => Uint8Array.from(msgs.flatMap((m) => Array.from(m))), wait = (ms) => new Promise((f) => { setTimeout(f, ms); });
export const nibbles = (d) => Array.from(d).flatMap((v) => [v >> 4 & 15, v & 15]), joined = (a) => range(a.length >> 1).map((i) => a[2 * i] << 4 | a[2 * i + 1]);
export const slotName = (i) => `${'ABCD'[i >> 2]}${(i & 3) + 1}`;
export const bitsOf = (d, o, bit, n) => d[o] >> bit & (1 << n) - 1, putBits = (d, o, bit, n, v) => { const mask = (1 << n) - 1 << bit; d[o] = d[o] & ~mask | v << bit & mask; return d; };

/** The length of the data of each command, both ways. */
const LENGTH = { 0: 0, 1: 1, 2: 0, 3: 1, 4: 0, 5: PRESETS_ALL, 6: 1, 7: 1 + 2 * BYTES, 8: 0, 9: 2 * BYTES, 0x0a: 1, 0x0b: 1, 0x0c: 3, 0x0d: 3, 0x0e: 4, 0x0f: 1, 0x10: null, 0x12: 0, 0x13: 2 * G_SIZE, 0x14: 3, 0x15: 4 };
const KIND = { 0: 'foot', 1: 'foot', 2: 'askVersion', 3: 'version', 4: 'askAll', 5: 'all', 6: 'askOne', 7: 'user', 8: 'askEdit', 9: 'edit', 0x0a: 'store', 0x0b: 'askByte', 0x0c: 'byte', 0x0d: 'askBits', 0x0e: 'bits', 0x0f: 'askCurrent', 0x10: 'current', 0x12: 'askGlobals', 0x13: 'globals', 0x14: 'askGlobal', 0x15: 'global' };
const ASKS = ['askVersion', 'askAll', 'askOne', 'askEdit', 'askByte', 'askBits', 'askCurrent', 'askGlobals', 'askGlobal'];

/** o: {UNIT, PRODUCT, params, globals, spare: masks of the bits that are not ours, afterModel(d): messages that follow a new model, nameOf, modelBits, init, initGlobals, setupKeys, demo, model(d): what the amp sets with a model} */
export function makeAmp(o) {
  const { UNIT, PRODUCT } = o, session = { g: null, loaded: undefined, undo: [], channel: undefined };
  const msg = (cmd, ...a) => Uint8Array.from([0xf0, 0, 0, 0x1b, PRODUCT, 0, cmd, ...a, 0xf7]), body = (d) => nibbles(d.slice(0, BYTES));
  const editMessage = (d) => msg(9, ...body(d)), userMessage = (i, d) => msg(7, i, ...body(d)), byteMessage = (d, a) => msg(0x0c, a, ...nibbles([d[a]])), bitMessage = (d, a, bit, n) => msg(0x0e, a, bit, n, bitsOf(d, a, bit, n)), globalMessage = (d, a, bit, n) => msg(0x15, a, bit, n, bitsOf(d, a, bit, n)), globalsMessage = (d) => msg(0x13, ...nibbles(d));
  const isOurs = (b) => b?.length > 7 && b[0] === 0xf0 && !b[1] && !b[2] && b[3] === 0x1b && b[b.length - 1] === 0xf7 && (b[4] === PRODUCT || (b[4] === 0x10 && b[6] < 2 && !!o.footIsOld)) && b[5] === 0;
  const preset = (a) => { const d = new Uint8Array(SIZE); d.set(joined(a)); return d; }, small = (a) => a.every((v) => v < 16);
  /** {what, ...}: see KIND; 'broken' for a wrong length or value, 'other' for a command that the manual does not have. */
  function parse(raw) {
    if (!isOurs(raw)) return null; const cmd = raw[6], a = Array.from(raw.slice(7, -1)), what = KIND[cmd]; if (!what) return { what: 'other', cmd }; const broken = { what: 'broken', cmd }, n = LENGTH[cmd]; if ((n !== null && a.length !== n) || a.some((v) => v > 127)) return broken;
    if (what === 'all') return small(a) ? { what, presets: range(USERS).map((i) => preset(a.slice(2 * BYTES * i, 2 * BYTES * (i + 1)))) } : broken; if (what === 'edit') return small(a) ? { what, data: preset(a) } : broken;
    if (what === 'user') return a[0] < USERS && small(a.slice(1)) ? { what, n: a[0], data: preset(a.slice(1)) } : broken; if (what === 'globals') return small(a) ? { what, data: Uint8Array.from(joined(a)) } : broken;
    if (what === 'store' || what === 'askOne') return a[0] < USERS || a[0] === 127 ? { what, n: a[0] } : broken; if (what === 'byte') return a[0] < BYTES && small(a.slice(1)) ? { what, at: a[0], v: joined(a.slice(1))[0] } : broken;
    if (/^(bits|askBits|global|askGlobal)$/.test(what)) return a[0] < (/lobal/.test(what) ? G_SIZE : BYTES) && a[1] < 8 && a[2] > 0 && a[1] + a[2] <= 8 ? { what, at: a[0], bit: a[1], n: a[2], v: a[3] } : broken;
    return { what, at: a[0], v: a[1] };
  }

  // ------------------------------------------------------------------ the preset
  const params = o.params, spare = o.spare, plain = (d) => Uint8Array.from(d.slice(0, BYTES), (v, i) => v & ~(spare[i] ?? 0)), sameSound = (a, b) => !!a && !!b && equal(plain(a), plain(b));
  const place = (p) => p.bits ?? null, sendOf = (p, d) => (place(p) ? bitMessage(d, p.offset, ...p.bits) : byteMessage(d, p.offset));
  /** A whole preset to the amp. A sound that was not read from an amp does not know the bytes that the amp makes with a model: choose the model again, then set what it changed. */
  const whole = (d) => [editMessage(d), ...(d[MADE] ? o.afterModel(d).map(([a, bit, n]) => (bit === undefined ? byteMessage(d, a) : bitMessage(d, a, bit, n))) : [])];
  const storeMessages = (i, d) => (d[MADE] ? [...whole(d), msg(0x0a, i)] : [userMessage(i, d)]);
  const wrong = (now, d) => params.filter((p) => p.get(now) !== p.get(d)).map((p) => p.label);

  // ------------------------------------------------------------------ reading
  const same = (api) => { if (api?.g) session.g = api.g; const l = api?.ctx?.loaded; if (l !== undefined && l !== session.loaded) Object.assign(session, { loaded: l, undo: [], channel: undefined }); };
  const NO_ANSWER = `No answer. Connect both MIDI cables: MIDI OUT and MIDI IN of the ${UNIT}.`;
  async function ask(api, message, good, tries = 2, timeout = 1200) { same(api); for (let k = 0; k < tries; k++) { try { const r = await api.g.client.request(message, { match: (_m, raw) => (good(raw) ?? null) !== null, timeout }); return good(r.raw ?? r); } catch (err) { if (err?.cancelled) throw err; } } throw new Error(NO_ANSWER); }
  const wanted = (what) => (raw) => { const m = parse(raw); return m?.what === what ? m : null; };
  const readEdit = async (api) => (await ask(api, msg(8), wanted('edit'))).data, readUsers = async (api) => (await ask(api, msg(4), wanted('all'), 2, 3000)).presets;
  const readGlobals = async (api) => { const d = (await ask(api, msg(0x12), wanted('globals'))).data; session.channel = d[3] & 15; return d; };
  async function load(api, bank, i) { if (session.channel === undefined) await readGlobals(api); const c = session.channel; await api.g.client.send(Uint8Array.from([0xb0 | c, 32, bank])); await api.g.client.send(Uint8Array.from([0xc0 | c, i])); await wait(session.pause ?? 300); return readEdit(api); }
  /** Factory presets can be read only while they play; user presets are read and then played. */
  async function open(api, b, i) { if (!b) return load(api, 0, i); const d = (await readUsers(api))[i]; await api.g.client.send(editMessage(d)); return d; }

  // ------------------------------------------------------------------ storing, the copy, Put back
  /** What messages change for good: {users: Map place -> data or null when it is not known, globals: Map 'byte:bit:count' -> value, all}. And what they make play. */
  function writes(msgs) {
    const users = new Map(), globals = []; let edit = null, plays = false;
    for (const raw of msgs) { const m = parse(raw); if (!m) continue; if (m.what === 'edit') { edit = Uint8Array.from(m.data); plays = true; } else if (m.what === 'byte') { if (edit) edit[m.at] = m.v; plays = true; } else if (m.what === 'bits') { if (edit) putBits(edit, m.at, m.bit, m.n, m.v); plays = true; } else if (m.what === 'all') m.presets.forEach((d, i) => users.set(i, d)); else if (m.what === 'user') users.set(m.n, m.data); else if (m.what === 'store' && m.n < USERS) users.set(m.n, edit && Uint8Array.from(edit)); else if (m.what === 'globals') range(G_SIZE).forEach((i) => globals.push([i, 0, 8, m.data[i]])); else if (m.what === 'global') globals.push([m.at, m.bit, m.n, m.v]); }
    return { users, globals, edit, plays };
  }
  const textFor = (w) => [w.users.size === 1 ? `user preset ${slotName([...w.users.keys()][0])}` : w.users.size ? `${w.users.size} user presets` : '', w.globals.length ? 'the settings of the amp' : ''].filter(Boolean).join(' and ');
  async function beforeWrite(api, msgs) {
    same(api); const w = writes(msgs), undo = []; if (!w.users.size && !w.globals.length) return true;
    if (w.users.size) { const now = await readUsers(api); for (const i of w.users.keys()) undo.push(userMessage(i, now[i])); } if (w.globals.length) undo.push(globalsMessage(await readGlobals(api)));
    if (api.g.host?.library?.put) { await api.g.host.library.put({ device: api.g.entry.id, name: `Before a store: ${textFor(w)}`, bytes: flat(undo), kind: 'sysex', notes: `${UNIT}, ${new Date().toLocaleString()}: what a store replaced. Send it to put it back.` }); api.g.emit?.('library'); }
    session.undo.push(undo); if (session.undo.length > 20) session.undo.shift(); return true;
  }
  /** Read back what went out: the user presets, the settings, else what plays. */
  async function afterSend(api, msgs) {
    same(api); const w = writes(msgs), lost = [], unread = [], tryIt = async (what, f) => { try { await f(); } catch (err) { if (err?.cancelled) throw err; unread.push(what); } };
    if (w.users.size) await tryIt('User presets', async () => { let now = await readUsers(api); const bad = () => [...w.users].filter(([i, d]) => d && !sameSound(now[i], d)); if (bad().some(([, d]) => !d[MADE])) { for (const [i, d] of bad()) { const m = userMessage(i, d); await api.g.client.send(m); await wait(session.pause ?? gapAfter(m)); } now = await readUsers(api); } for (const [i] of bad()) lost.push(`User preset ${slotName(i)}`); });
    if (w.globals.length) await tryIt('Settings', async () => { const now = await readGlobals(api), last = new Map(w.globals.map((x) => [x.slice(0, 3).join(':'), x])); for (const [a, bit, n, v] of last.values()) for (const p of o.globals) { const [b, k] = p.bits ?? [0, 8]; if (p.offset !== a || b + k <= bit || b >= bit + n) continue; const want = putBits(Uint8Array.from(now), a, bit, n, v); if (p.get(want) !== p.get(now)) lost.push(p.label); } });
    if (!w.users.size && w.edit) await tryIt('What plays', async () => { lost.push(...wrong(await readEdit(api), w.edit)); }); return { lost, unread };
  }
  const putBack = {
    label: 'Put back', title: 'Undo the last store: write what it replaced', available: () => session.undo.length > 0,
    run: async (api) => {
      const last = session.undo.at(-1); if (!last || !(await api.confirm('Put back', `Write back what the last store replaced: ${textFor(writes(last))}?`, 'Put back'))) return false;
      for (const m of last) { await api.g.client.send(m); await wait(session.pause ?? gapAfter(m)); } session.undo.splice(session.undo.indexOf(last), 1); const r = await afterSend(api, last), bad = [...r.lost, ...r.unread];
      if (bad.length) api.toast(`Not put back: ${bad.join(', ')}.`, 'warn', 10000); else api.toast('The last store is undone.', 'good'); api.g.emit?.('refresh'); return true;
    },
  };

  // ------------------------------------------------------------------ following the amp
  let timer = null;
  /** The amp chose another preset, or set values together with a model: read what plays. */
  function readAgain(ms = 300) { const g = session.g; if (!g?.client || !g.setObjectData) return; clearTimeout(timer); timer = setTimeout(async () => { try { if (g.connected !== false) g.setObjectData('preset', await readEdit({ g, ctx: g.ctx })); } catch { /* the page keeps what it shows */ } }, session.pause ?? ms); timer.unref?.(); }

  // ------------------------------------------------------------------ pages
  const BANKS = [[0, 'Factory'], [1, 'User']];
  const presetObject = {
    key: 'preset', page: 'Preset', icon: '◆', label: 'Preset', size: SIZE, init: o.init, params, cols: 4, name: o.nameOf, category: () => 'none', patchKinds: ['effect'], toCommon: o.toCommon, fromCommon: o.fromCommon, layout: o.layout, groupInfo: o.groupInfo, actions: [putBack],
    note: 'Changes play at once and are not stored. Store keeps them. The amp does not tell when you turn a knob: read again.',
    fetch: (api) => readEdit(api), toSyx: (d) => flat(whole(d)), fromSyx: (msgs) => { const w = writes(msgs); return w.edit ?? [...w.users.values()].find(Boolean) ?? null; },
    sendParam: (p, _v, d) => { if (o.reread(p, d)) readAgain(); return Object.assign([sendOf(p, d)], { sendKey: `p:${p.key}` }); },
    receive: (raw, d) => { if (raw?.length === 2 && (raw[0] & 0xf0) === 0xc0) { readAgain(); return null; } const m = parse(raw); return m?.what === 'edit' && !equal(m.data, d) ? m.data : null; },
    sendAll: { label: 'Send', title: 'Send the whole preset: heard, not stored', memory: false, build: (d) => whole(d) },
    slots: {
      label: 'Presets', banks: BANKS, count: () => USERS, slotLabel: (_b, i) => slotName(i), name: o.nameOf, writable: (b) => b === 1, scanNote: (b) => (b ? 'The sound does not change.' : 'The amp plays each factory preset for a moment.'),
      note: (b) => (b ? 'Edit opens a preset here and plays it. Presets have no names: the list shows the amp model.' : 'Edit opens a preset here and plays it. Factory presets cannot be replaced.'),
      fetch: open, play: async (api, b, i) => { const d = await open(api, b, i); api.g.setObjectData?.('preset', d); }, fetchName: async (api, b, i) => { if (b) return o.nameOf((await readUsers(api))[i]); const was = await readEdit(api), d = await load(api, 0, i); await api.g.client.send(editMessage(was)); return o.nameOf(d); },
      scanBank: async (api, b, onName, stop) => { if (b) { (await readUsers(api)).forEach((d, i) => onName(i, o.nameOf(d))); return; } const was = await readEdit(api); try { for (const i of range(USERS)) { if (stop?.()) return; onName(i, o.nameOf(await load(api, 0, i))); } } finally { await api.g.client.send(editMessage(was)); } },
      store: (b, i, _ctx, d) => { if (!b) throw new Error('The factory presets cannot be replaced.'); return storeMessages(i, d); }, stored: async (api, b, i, d) => { const now = (await readUsers(api))[i]; return b === 1 && sameSound(now, d); },
      storeQuestion: (_b, i, ctx, d) => { const was = String(ctx?.names?.preset?.get?.(`1:${i}`) || '').trim(); return `Store "${o.nameOf(d)}" as user preset ${slotName(i)}? It replaces ${was ? `"${was}"` : 'what is there'}.${d[MADE] ? ' The amp plays it then.' : ''}`; },
    },
  };
  const globalsObject = {
    key: 'settings', mainlib: false, page: 'Settings', icon: '⚙', label: 'Settings', size: G_SIZE, init: () => o.initGlobals(), params: o.globals, cols: 4, layout: o.globalLayout, actions: [putBack], note: 'Changes work at once and are stored.', fetch: readGlobals,
    sendParam: (p, _v, d) => { if (p.offset === 3) session.channel = d[3] & 15; return Object.assign([globalMessage(d, p.offset, ...(p.bits ?? [0, 7]))], { sendKey: `g:${p.key}` }); }, receive: (raw, d) => { const m = parse(raw); return m?.what === 'globals' && !equal(m.data, d) ? m.data : null; },
    sendAll: { label: 'Send', title: 'Send all settings to the amp', memory: true, question: () => 'Replace the settings of the amp?', build: (d) => [globalsMessage(d)] }, toSyx: globalsMessage, fromSyx: (msgs) => msgs.map(parse).find((m) => m?.what === 'globals')?.data ?? null,
  };

  // ------------------------------------------------------------------ files
  const labelAt = (list, m) => list.find((p) => p.offset === m.at && (!p.bits || !m.n || p.bits[0] === m.bit))?.label ?? `byte ${m.at}`;
  function describe(raw) {
    const m = parse(raw); if (!m) return null; const t = { foot: 'footswitch message', askVersion: 'request: version', version: `version ${m.at}`, askAll: 'request: all user presets', all: 'all 16 user presets', askOne: `request: preset ${m.n === 127 ? 'in use' : slotName(m.n ?? 0)}`, user: `user preset ${slotName(m.n ?? 0)}`, askEdit: 'request: what plays', edit: 'what plays', store: `store as user preset ${m.n === 127 ? 'in use' : slotName(m.n ?? 0)}`, askByte: `request: ${labelAt(params, m)}`, askBits: `request: ${labelAt(params, m)}`, byte: `${labelAt(params, m)} = ${m.v}`, bits: `${labelAt(params, m)} = ${m.v}`, askCurrent: 'request: a knob', current: 'a knob', askGlobals: 'request: settings', globals: 'settings', askGlobal: `request: ${labelAt(o.globals, m)}`, global: `${labelAt(o.globals, m)} = ${m.v}`, broken: 'damaged message', other: `message ${(m.cmd ?? 0).toString(16)}h` }[m.what]; return `${UNIT} ${t}${m.data && !/globals/.test(m.what) ? ` "${o.nameOf(m.data)}"` : ''}`;
  }
  function libraryItems(msgs) {
    const items = []; let open2 = null;
    msgs.forEach((raw, i) => {
      const m = parse(raw), bytes = [Uint8Array.from(raw)], one = (key, label, data, list) => ({ key, label, name: o.nameOf(data), object: 'preset', data, msgs: list }); if (m?.what === 'all') { m.presets.forEach((d, n) => items.push(one(`u${n}-${i}`, `User ${slotName(n)}`, d, [userMessage(n, d)]))); open2 = null; return; } if (m?.what === 'user') { items.push(one(`u${m.n}-${i}`, `User ${slotName(m.n)}`, m.data, bytes)); open2 = null; return; }
      if (m?.what === 'edit') { open2 = one(`e${i}`, 'What plays', m.data, bytes); items.push(open2); return; } if (open2 && (m?.what === 'byte' || m?.what === 'bits')) { open2.msgs.push(...bytes); open2.data = writes(open2.msgs).edit; open2.name = o.nameOf(open2.data); return; }
      open2 = null; items.push(m?.what === 'globals' ? { key: `g${i}`, label: 'Settings', name: '', object: 'settings', data: m.data, msgs: bytes } : { key: `x${i}`, label: describe(raw) || 'Other message', name: '', object: null, msgs: bytes });
    }); return items;
  }
  const sendQuestion = (msgs) => { const t = textFor(writes(msgs)); return t ? { title: 'Store', ok: 'Send', text: `This replaces ${t}.`, more: 'The editor reads what is replaced first and keeps it in the Branch Library.' } : null; };
  const dumpSpec = (g) => { const api = { g, get ctx() { return g.ctx; }, toast() {} }; return {
    text: 'The settings and the 16 user presets. The sound does not change.', name: 'Everything', what: 'the settings and the user presets', notes: `${UNIT}: settings and the 16 user presets. Send it to put both back. The factory presets are not in it: the amp always has them.`,
    plan: () => [{ label: 'Settings', read: async () => { const d = await readGlobals(api); g.setObjectData?.('settings', d); return globalsMessage(d); } }, { label: 'User presets', read: async () => { const all = await readUsers(api); all.forEach((d, i) => g.setSlotName?.('preset', 1, i, o.nameOf(d))); return msg(5, ...all.flatMap(body)); } }],
  }; };
  const skipOnSend = (raw) => { if (raw?.[0] === 0xff) return 'a reset message'; const m = parse(raw); return !m ? null : m.what === 'foot' ? 'footswitch message(s)' : m.what === 'broken' ? 'message(s) that are damaged' : m.what === 'other' ? 'message(s) of an unknown kind' : null; };
  /** Pauses in ms after a message. The manual gives none; the amp writes its memory after 05, 07, 0A and 13. */
  const gapAfter = (b) => { const m = b[0] === 0xf0 ? parse(b) : null; return m ? { all: 1500, user: 300, store: 300, globals: 300, global: 60, edit: 100, bits: m.at === 0 ? 100 : 15, byte: 15 }[m.what] ?? 4 : 0; };

  // ------------------------------------------------------------------ simulator, made from the same manual
  function simulator() {
    const read = (d) => { const x = Uint8Array.from(d); x[MADE] = 0; return x; }, fill = (d) => { const x = read(d); x.set(o.model(x, true)); return x; };
    const st = { factory: range(USERS).map((i) => fill(o.demo(i))), user: range(USERS).map((i) => fill(o.demo(15 - i))), globals: o.initGlobals(), edit: null, bank: 0, number: 0 }; st.edit = read(st.factory[0]);
    const change = (a, before) => { if (a === 0 && (before & 15) !== (st.edit[0] & 15)) st.edit.set(o.model(st.edit, false)); else o.follow?.(st.edit, a, before); };
    return { state: st, handle(b) {
      if (b[0] >= 0x80 && b[0] < 0xf0) { if ((b[0] & 15) !== st.globals[3]) return []; if ((b[0] & 0xf0) === 0xb0 && b[1] === 32) st.bank = b[2] & 1; if ((b[0] & 0xf0) === 0xc0 && b[1] < USERS) { st.number = b[1]; st.edit = read((st.bank ? st.user : st.factory)[b[1]]); } return []; }
      const m = parse(b); if (!m) return []; const was = m.what === 'byte' || m.what === 'bits' ? st.edit[m.at] : 0;
      switch (m.what) {
        case 'askVersion': return [msg(3, 1)]; case 'askAll': return [msg(5, ...st.user.flatMap(body))]; case 'askOne': return m.n < USERS ? [editMessage(st.user[m.n])] : []; case 'askEdit': return [editMessage(st.edit)]; case 'askGlobals': return [globalsMessage(st.globals)]; case 'askByte': return [byteMessage(st.edit, m.at)]; case 'askBits': return [bitMessage(st.edit, m.at, m.bit, m.n)]; case 'askGlobal': return [globalMessage(st.globals, m.at, m.bit, m.n)];
        case 'all': st.user = m.presets; return []; case 'user': st.user[m.n] = m.data; return []; case 'edit': st.edit = m.data; return []; case 'store': st.user[m.n === 127 ? st.number : m.n] = read(st.edit); return []; case 'byte': st.edit[m.at] = m.v; change(m.at, was); return []; case 'bits': putBits(st.edit, m.at, m.bit, m.n, m.v); change(m.at, was); return []; case 'globals': st.globals = m.data; return []; case 'global': putBits(st.globals, m.at, m.bit, m.n, m.v); return []; default: return [];
      }
    }, panel(bank, i) { st.bank = bank; st.number = i; st.edit = read((bank ? st.user : st.factory)[i]); return Uint8Array.from([0xc0 | st.globals[3], i]); } };
  }
  const def = {
    fromDocs: true, sysex: { manufacturer: [0, 0, 0x1b], model: PRODUCT, deviceIdDefault: 0 }, identity: false, keyboard: false, minGap: 2, gapAfter, describe, recognise: (raw) => ['all', 'user', 'edit', 'globals'].includes(parse(raw)?.what), isOwn: isOurs, isRequest: (raw) => ASKS.includes(parse(raw)?.what),
    completeDump: (g) => partsDump(g, dumpSpec(g)), missingParts: (g, entry) => partsDump(g, dumpSpec(g), entry), completeDumpTitle: 'Read the settings and the user presets and save them in the Branch Library', skipOnSend, libraryItems, sendQuestion, beforeWrite, afterSend, simulate: simulator, objects: [presetObject, globalsObject],
    unitSetup: [{ name: 'MIDI cables', value: 'Both, IN and OUT', where: 'On the back. A normal 5-pin cable fits the 8-pin MIDI IN', need: 'reading.', required: true }], coverage: o.coverage,
    midiNotes: [
      `SysEx F0 00 00 1B ${PRODUCT.toString(16)} 00 <command> <data> F7. Bytes go as two nibbles, the high one first.`, '04: ask for the 16 user presets, answered by 05. 08: ask for what plays, answered by 09. 12: ask for the settings, answered by 13.',
      '09 <31 bytes>: what plays, heard at once. 07 <place> <31 bytes>: writes a user preset. 0A <place>: stores what plays.', '0C <byte> <value>: one byte of what plays. 0E <byte> <first bit> <bits> <value>: a part of it. 15: the same for the settings.',
      'Program change 0-15 loads A1-D4; controller 32 chooses factory (0) or user (1); controller 7 is the volume. The amp sends a program change when you choose a preset.', 'SysEx has no device ID: with two amps on one cable both obey.',
    ],
  };
  return { def, session, msg, parse, editMessage, userMessage, byteMessage, bitMessage, globalMessage, globalsMessage, whole, storeMessages, readEdit, readUsers, readGlobals, writes, beforeWrite, afterSend, putBack, dumpSpec, gapAfter, simulator, plain, sameSound };
}

// ------------------------------------------------------------------ controls
export const knob = (key, label, group, offset, help, more = {}) => ({ key, label, group, offset, min: 1, max: 33, get: (d) => d[offset], set: (d, v) => { d[offset] = v; }, help, ...more });
export const field = (key, label, group, offset, bits, options, help, more = {}) => ({ key, label, group, offset, bits, options, get: (d) => bitsOf(d, offset, ...bits), set: (d, v) => { putBits(d, offset, ...bits, v); }, help, ...more });
export const ON_OFF = [[0, 'Off'], [1, 'On']];
/** The settings that both amps have; `foot` is the name of the footswitch. */
export function globalParams({ foot, stereo, tuner, gateHelp }) {
  const G = { preset: 'Presets', midi: 'MIDI', gate: 'Noise gate', tuner: 'Tuner', out: 'Output' }, byte = (key, label, group, offset, max, help, more) => ({ key, label, group, offset, min: 0, max, get: (d) => d[offset], set: (d, v) => { d[offset] = v; }, help, ...more }), list = (key, label, group, offset, l, help) => byte(key, label, group, offset, l.length - 1, help, { options: opts(l), control: 'list' });
  return [
    list('bankStyle', 'After a bank change', G.preset, 1, ['Same number in the new bank', 'Preset 1 of the new bank', 'Wait for the preset switch'], 'What the footswitch loads when you choose another bank'), field('userFirst', 'User presets at power on', G.preset, 4, [0, 1], ON_OFF, 'Off: the amp starts with the factory presets', { control: 'switch' }), list('footInfo', `${foot} lights`, G.preset, 2, ['Only the mode in use', 'The other mode is dim', 'Both modes are bright'], 'What the lights of the footswitch show'),
    byte('channel', 'MIDI channel', G.midi, 3, 15, 'For program changes and volume. SysEx always works', { options: range(16).map((i) => [i, String(i + 1)]) }), ...(stereo ? [field('stereo', 'Effects send', G.out, 4, [1, 1], [[0, 'Mono'], [1, 'Stereo']], 'Stereo: for a second amp at the SEND jack')] : []),
    byte('gateThr', 'Threshold', G.gate, 5, 25, gateHelp, { format: (v) => (v ? String(v) : 'Off'), parse: (t) => (/off/i.test(t) ? 0 : Number.parseInt(t, 10)) }), byte('gateSens', 'Sensitivity', G.gate, 6, 25, 'Higher: the gate works more strongly'),
    field('flat', 'Half a step lower', G.tuner, 9, [0, 1], ON_OFF, 'For instruments that are tuned to E flat', { control: 'switch' }), field('chromatic', 'Chromatic', G.tuner, 9, [1, 1], ON_OFF, `Off: the tuner knows only the strings of a ${tuner}`, { control: 'switch' }), byte('tunerVol', 'Volume', G.tuner, 0x0a, 25, 'How loud you hear the instrument while you tune. 0: silent', { format: (v) => (v ? String(v) : 'Silent'), parse: (t) => (/sil/i.test(t) ? 0 : Number.parseInt(t, 10)) }),
  ];
}
