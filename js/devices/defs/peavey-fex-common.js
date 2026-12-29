// Peavey TransFex Pro 212S and Tube Fex: one family of messages (reading, editing, storing, files, simulator).
// Built from the owner's manuals, not checked on a unit: docs/devices/peavey-transfex-pro-212s.md and peavey-tube-fex.md.
import { partsDump } from '../generic/partsdump.js';
import { makeSound, range, NAME, CHAIN, CHAIN_LEN, PLACES, LEVELS, END, LEFT_END } from './peavey-fex-sound.js';

const USERS = 128, MAPS = 2, TAIL = 80, equal = (a, b) => a?.length === b?.length && Array.prototype.every.call(a, (v, i) => v === b[i]), flat = (l) => Uint8Array.from(l.flatMap((m) => Array.from(m))), wait = (ms) => new Promise((f) => { setTimeout(f, ms); });
const nibbles = (d) => Array.from(d).flatMap((v) => [v >> 4 & 15, v & 15]), joined = (a) => range(a.length >> 1).map((i) => a[2 * i] << 4 | a[2 * i + 1]);
/** The parts of a preset dump of the 212S after name and chain: levels, then [effect, bytes]. `chorus` is 7 bytes in the list of settings and 5 in the table of the dump: the length of the message tells. */
const PARTS = (chorus) => [[1, 5], [2, 8], [3, 5], [4, chorus], [5, 8], [6, 7], [7, 7], [8, 8], [9, 4], [0x0a, 5], [0x0b, 6], [0x0c, 16], [0x0d, 4], [0x0e, 2], [0x0f, 5], [0x10, 6], [0x11, 3], [0x12, 1], [0x13, 3], [0x14, 4], [0x15, 4], [0x16, 6], [0x17, 8], [0x18, 6], [0x19, 3], [0x1a, 8]];
export const bodyLength = (chorus) => 2 * (NAME + CHAIN_LEN + PLACES + PARTS(chorus).reduce((a, [, n]) => a + n, 0)) + TAIL;

/** o: {kind: '212s' | 'tube', UNIT, FAMILY, note, coverage, unitSetup, midiNotes} */
export function makeFex(o) {
  const S = makeSound(o), { UNIT } = o, { SIZE, CTRL, CODE, nameOf } = S, stores = o.kind === '212s', session = { g: null, loaded: undefined, undo: [], tail: 0x100 };
  const chOf = (ctx) => (ctx?.channel ?? 0) & 15, msg = (ch, ...a) => Uint8Array.from([0xf0, 0, 0, 0x1b, 9, 5, 0, ch, ...a, 0xf7]), one = (ch, code, pram, v) => msg(ch, 0x10, code, pram, v >> 4 & 15, v & 15), two = (ch, code, pram, a, b) => msg(ch, 0x10, code, pram, a >> 4, a & 15, 0, b >> 4, b & 15), storeMessage = (ch, i) => msg(ch, 0x11, i);
  const isOurs = (b) => b?.length > 9 && b[0] === 0xf0 && !b[1] && !b[2] && b[3] === 0x1b && b[4] === 9 && b[5] === 5 && b[b.length - 1] === 0xf7, slotName = (i) => `U${i}`;

  // ------------------------------------------------------------------ messages
  /** A preset dump: name, chain and levels come first in both units; the 212S's table gives the rest. */
  function decode(body) {
    const b = joined(body), d = S.init({}, '', []); d.set(b.slice(0, NAME + CHAIN_LEN + PLACES)); let at = NAME + CHAIN_LEN + PLACES;
    if (!stores) { for (const t of S.byType.keys()) S.setUnread(d, t, true); return d; }
    const chorus = body.length === bodyLength(7) ? 7 : 5; for (const [t, n] of PARTS(chorus)) { if (t === 4 && chorus !== 7) S.setUnread(d, t, true); else d.set(b.slice(at, at + n), S.at.get(t)); at += n; } d.set(b.slice(at, at + 40), CTRL); return d;
  }
  const okBody = (n) => (stores ? n === bodyLength(7) || n === bodyLength(5) : n >= 2 * (NAME + CHAIN_LEN + PLACES) + TAIL && n % 2 === 0 && n < 700);
  /** {what, ...}. Dump commands as the manual prints them for requests; the number that a dump itself carries is not printed: the length decides. */
  function parse(raw) {
    if (!isOurs(raw)) return null; const ch = raw[7], cm = raw[8], a = Array.from(raw.slice(9, -1));
    if (cm === 0x10 && (a.length === 4 || (a.length === 7 && a[4] === 0)) && a.slice(2).every((v) => v < 16)) return { what: 'value', ch, code: a[0], pram: a[1], v: a[2] << 4 | a[3], ...(a.length === 7 ? { v2: a[5] << 4 | a[6] } : {}) }; if (cm === 0x11 && a.length === 1) return { what: 'store', ch, n: a[0] };
    if (cm < 0x10 && a.length > 100 && a.slice(1).every((v, i, l) => v < 16 || i === l.length - 1)) for (const head of [1, 0]) { const body = a.slice(head, -1); if (okBody(body.length)) { const edit = !head || cm >= 0x0c; if (!edit && cm > 1) break; if (body.every((v) => v < 16)) return { what: edit ? 'edit' : 'user', ch, n: edit ? undefined : a[0], body, get data() { return decode(body); } }; } }
    if (a.length <= 1) { if (cm === 0 && a.length) return { what: 'askUser', ch, n: a[0] }; if (cm === 2 && a.length) return { what: 'askSet', ch, n: a[0] }; if (cm === 4) return { what: 'askAll', ch }; if (cm === 6) return { what: 'askMaps', ch }; if (cm === 0x0e) return { what: 'askEdit', ch }; }
    if ((cm === 6 || cm === 7) && a.length > 200) return { what: 'maps', ch, body: a.slice(0, -1) }; return { what: 'other', ch, cm };
  }
  /** The value of a message goes into a preset: the page data has the settings under the numbers of the messages. */
  function putValue(d, m) {
    const vals = m.v2 === undefined ? [m.v] : [m.v, m.v2]; if (m.code === 0) { if (m.pram >= PLACES) return false; d[CHAIN + m.pram] = m.v; return true; } if (m.code === CODE.name) { if (m.pram >= NAME) return false; d[m.pram] = m.v; return true; } if (m.code === CODE.level) { if (m.pram >= PLACES) return false; d[LEVELS + m.pram] = m.v; return true; }
    if (m.code >= CODE.ctrl && m.code < CODE.level) { const k = S.CTRL_PRAM.indexOf(m.pram); if (k < 0) return false; d.set(vals.slice(0, k ? 1 : 2), CTRL + 5 * (m.code - CODE.ctrl) + k); return true; } const e = S.byType.get(m.code); if (!e || m.pram + vals.length > e.size) return false; d.set(vals, S.at.get(e.t) + m.pram); return true;
  }
  const chainMessages = (ch, a, b) => S.chainSteps(a, b).map(([i, v]) => one(ch, 0, i, v)), chainOf = (d) => d.slice(CHAIN, CHAIN + CHAIN_LEN), nameMessages = (ch, d, was) => range(NAME).filter((i) => !was || was[i] !== d[i]).map((i) => one(ch, CODE.name, i, d[i]));
  const valueMessage = (ch, p, d) => { if (p.ctrl !== undefined) { const a = CTRL + 5 * p.ctrl; return p.pram < 2 ? two(ch, p.code, 0, d[a], d[a + 1]) : one(ch, p.code, p.pram, d[p.offset]); } return p.value?.two ? two(ch, p.code, p.pram, d[p.offset], d[p.offset + 1]) : one(ch, p.code, p.pram, d[p.offset]); };
  /** What plays becomes this preset, by the edit messages of the manual. The chain is made from nothing, so it does not matter what was there. Settings that were not read are left out. */
  function whole(d, ctx) {
    const ch = chOf(ctx), out = [...range(PLACES).reverse().map((i) => one(ch, 0, i, END)), ...chainMessages(ch, new Uint8Array(CHAIN_LEN), chainOf(d))], seen = new Set();
    for (const p of S.params) { if (p.chain !== undefined || (stores && p.effect && S.isUnread(d, p.effect))) continue; const m = valueMessage(ch, p, d), k = `${m[9]}:${m[10]}`; if (seen.has(k)) continue; seen.add(k); out.push(m); } return [...out, ...nameMessages(ch, d)];
  }
  const storeMessages = (i, d, ctx) => [...whole(d, ctx), storeMessage(chOf(ctx), i)];

  // ------------------------------------------------------------------ reading
  const same = (api) => { if (api?.g) session.g = api.g; const l = api?.ctx?.loaded; if (l !== undefined && l !== session.loaded) Object.assign(session, { loaded: l, undo: [] }); };
  const NO_ANSWER = `No answer. Connect both MIDI cables and set RC (receive) and TC (transmit) on the MIDI menu of the ${UNIT} to the channel of the editor.`;
  async function ask(api, message, good, tries = 2) { same(api); for (let k = 0; k < tries; k++) { try { const r = await api.g.client.request(message, { match: (_m, raw) => (good(raw) ?? null) !== null, timeout: 2000 }); return { m: good(r.raw ?? r), raw: Uint8Array.from(r.raw ?? r) }; } catch (err) { if (err?.cancelled) throw err; } } throw new Error(NO_ANSWER); }
  const wanted = (f) => (raw) => { const m = parse(raw); return m && f(m) ? m : null; }, isPreset = (m) => m.what === 'edit' || m.what === 'user';
  /** The dump of the edit buffer may carry a place number: after this request each preset dump is the answer. */
  const readEdit = async (api) => (await ask(api, msg(chOf(api.ctx), 0x0e), wanted(isPreset))).m.data, readUserRaw = (api, i) => ask(api, msg(chOf(api.ctx), 0, i), wanted((m) => m.what === 'user' && m.n === i)), readUser = async (api, i) => (await readUserRaw(api, i)).m.data, readMaps = async (api) => (await ask(api, msg(chOf(api.ctx), 6), wanted((m) => m.what === 'maps'))).raw;
  const sendList = async (api, l) => { for (const m of l) { await api.g.client.send(m); await wait(session.pause ?? gapAfter(m)); } };
  async function program(api, b, i) { const c = chOf(api.ctx); await sendList(api, [[0xb0 | c, 0, 0], [0xb0 | c, 32, b], [0xc0 | c, i]].map((m) => Uint8Array.from(m))); await wait(session.pause ?? 400); return readEdit(api); }
  /** What differs: labels of the settings. A setting that one of the two did not read does not count. */
  const wrong = (now, d) => [...S.params.filter((p) => !(!stores && p.ctrl !== undefined) && !(p.effect && (S.isUnread(d, p.effect) || S.isUnread(now, p.effect))) && p.get(now) !== p.get(d) && !(p.chain !== undefined && p.chain > Math.max(S.inUse(now).length, S.inUse(d).length))).map((p) => (p.chain !== undefined ? `Chain, place ${p.chain + 1}` : `${p.group}: ${p.label}`)), ...(nameOf(now) === nameOf(d) ? [] : ['Name'])];

  // ------------------------------------------------------------------ storing, the copy, Put back (212S)
  function writes(msgs) { const users = new Map(); let edit = null, maps = null; for (const raw of msgs) { const m = parse(raw); if (!m) continue; if (m.what === 'edit') edit = m.data; else if (m.what === 'value') { edit ??= S.init({}, '', []); putValue(edit, m); } else if (m.what === 'user') users.set(m.n, { raw, data: m.data }); else if (m.what === 'store') users.set(m.n, { data: edit && Uint8Array.from(edit) }); else if (m.what === 'maps') maps = raw; } return { users, edit, maps }; }
  const textFor = (w) => [w.users.size === 1 ? `user preset ${slotName([...w.users.keys()][0])}` : w.users.size ? `${w.users.size} user presets` : '', w.maps ? 'the program list' : ''].filter(Boolean).join(' and ');
  async function beforeWrite(api, msgs) {
    same(api); const w = writes(msgs); if (!w.users.size && !w.maps) return true; if (!stores) throw new Error(`The editor does not write the memory of the ${UNIT}.`);
    const undo = []; for (const i of w.users.keys()) undo.push((await readUserRaw(api, i)).raw); if (w.maps) undo.push(await readMaps(api));
    if (api.g.host?.library?.put) { await api.g.host.library.put({ device: api.g.entry.id, name: `Before a store: ${textFor(w)}`, bytes: flat(undo), kind: 'sysex', notes: `${UNIT}, ${new Date().toLocaleString()}: what a store replaced. Send it to put it back.` }); api.g.emit?.('library'); }
    session.undo.push(undo); if (session.undo.length > 20) session.undo.shift(); return true;
  }
  async function afterSend(api, msgs) {
    same(api); const w = writes(msgs), lost = [], unread = [], tryIt = async (what, f) => { try { await f(); } catch (err) { if (err?.cancelled) throw err; unread.push(what); } };
    for (const [i, x] of w.users) await tryIt(`User preset ${slotName(i)}`, async () => { const now = await readUserRaw(api, i); if (x.raw ? !equal(now.m.body, parse(x.raw).body) : x.data && wrong(now.m.data, x.data).length) lost.push(`User preset ${slotName(i)}`); });
    if (w.maps) await tryIt('Program list', async () => { if (!equal(parse(await readMaps(api)).body, parse(w.maps).body)) lost.push('Program list'); }); if (!w.users.size && w.edit && msgs.length > PLACES) await tryIt('What plays', async () => { lost.push(...wrong(await readEdit(api), w.edit)); }); return { lost, unread };
  }
  const putBack = {
    label: 'Put back', title: 'Undo the last store: write what it replaced', available: () => session.undo.length > 0,
    run: async (api) => {
      const last = session.undo.at(-1); if (!last || !(await api.confirm('Put back', `Write back what the last store replaced: ${textFor(writes(last))}?`, 'Put back'))) return false;
      await sendList(api, last); session.undo.splice(session.undo.indexOf(last), 1); const r = await afterSend(api, last), bad = [...r.lost, ...r.unread]; if (bad.length) api.toast(`Not put back: ${bad.join(', ')}.`, 'warn', 10000); else api.toast('The last store is undone.', 'good'); api.g.emit?.('refresh'); return true;
    },
  };

  // ------------------------------------------------------------------ the page
  let timer = null; function readAgain() { const g = session.g; if (!g?.client || !g.setObjectData) return; clearTimeout(timer); timer = setTimeout(async () => { try { if (g.connected !== false) g.setObjectData('preset', await readEdit({ g, ctx: g.ctx })); } catch { /* the page keeps what it shows */ } }, session.pause ?? 400); timer.unref?.(); }
  /** For live editing the unit must play the preset that the page shows. */
  const openUser = async (api, i) => { const d = await readUser(api, i); await sendList(api, whole(d, api.ctx)); return d; };
  const BANKS = [...(stores ? [[3, 'User presets']] : []), [0, 'Programs A'], [1, 'Programs B'], [2, 'Programs C (cartridge)']], groups = ['Chain', 'Levels', ...S.effects.map((e) => e.name), ...range(8).map((i) => `Controller ${i + 1}`)], open = (api, b, i) => (b === 3 ? openUser(api, i) : program(api, b, i));
  const presetObject = {
    key: 'preset', page: 'Preset', icon: '◆', label: 'Preset', size: SIZE, init: () => S.init({ [`e${0x17}.mode`]: 0 }), params: S.params, cols: 4, name: nameOf, setName: S.setName, category: () => 'none', patchKinds: ['effect'], toCommon: S.toCommon, fromCommon: S.fromCommon, autoLoad: true, layout: groups.map((group) => ({ group, ...(/^(Chain|Levels|4-band|Delay|Reverb|Tra|Tube|Rotary)/.test(group) ? { wide: true } : {}) })),
    nameField: { length: NAME, get: nameOf, set: S.setName, help: 'The name of the preset, 10 characters. It goes to the unit at once and is kept when you store', send: (d, ctx, before) => nameMessages(chOf(ctx), d, before?.length === SIZE ? before : null) },
    groupInfo: {
      Chain: { note: (d) => `${S.chainText(d) ? `On the display: ${S.chainText(d)}` : 'No effects'}. ${S.inUse(d).includes(LEFT_END) ? 'Effects behind the end of the left path are on the right path. ' : ''}${S.inUse(d).some((v) => !S.known(v)) ? 'A number has a mark that the manual does not explain. The editor keeps it.' : ''}`.trim() }, Levels: { note: 'The level behind each effect of the chain.' },
      '5-band graphic EQ': { ...(stores ? {} : { note: 'Not read from the unit.' }), eq: { range: 12, bands: [100, 330, 1000, 3000, 10000].map((h, i) => ({ type: 'peak', freq: h, gain: `e10.g${i}`, q: 1.2, label: ['100 Hz', '330 Hz', '1 kHz', '3 kHz', '10 kHz'][i] })) } },
      ...(stores ? {} : Object.fromEntries(groups.slice(2).filter((x) => x !== '5-band graphic EQ').map((x) => [x, { note: 'Not read from the unit.' }]))),
    },
    note: o.note, fetch: readEdit, toSyx: (d) => flat(whole(d, { channel: 0 })), fromSyx: (msgs) => { const w = writes(msgs); return w.edit ?? [...w.users.values()].map((x) => x.data).find(Boolean) ?? null; },
    sendParam: (p, _v, d, ctx, from) => { const ch = chOf(ctx); if (p.chain === undefined) return Object.assign([valueMessage(ch, p, d)], { sendKey: `p:${p.code}:${p.pram}` }); return Object.assign(from?.length === SIZE ? chainMessages(ch, chainOf(from), chainOf(d)) : [...range(PLACES).reverse().map((i) => one(ch, 0, i, END)), ...chainMessages(ch, new Uint8Array(CHAIN_LEN), chainOf(d))], { sendKey: null }); },
    receive: (raw, d) => { if (raw?.length === 2 && (raw[0] & 0xf0) === 0xc0) { readAgain(); return null; } const m = parse(raw); if (m?.what !== 'edit') return null; const x = m.data; return equal(x, d) ? null : x; },
    sendAll: { label: 'Send', title: 'Send the whole preset: heard, not stored', memory: false, build: (d, ctx) => whole(d, ctx) }, actions: stores ? [putBack] : [],
    slots: {
      label: stores ? 'Presets' : 'Programs', banks: BANKS, count: () => USERS, slotLabel: (b, i) => `${b === 3 ? 'U' : 'ABC'[b]}${i}`, name: nameOf, writable: (b) => stores && b === 3, scanNote: (b) => (b === 3 ? 'The sound does not change.' : 'The unit plays each program for a moment.'),
      note: (b) => (b === 3 ? 'Edit opens a preset here and plays it.' : 'A program calls a user, factory or cartridge preset. Edit plays the program and opens its preset here.'),
      fetch: open, play: async (api, b, i) => { const d = await open(api, b, i); api.g.setObjectData?.('preset', d); }, fetchName: async (api, b, i) => { if (b === 3) return nameOf(await readUser(api, i)); return nameOf(await program(api, b, i)); },
      scanBank: async (api, b, onName, stop) => { for (const i of range(USERS)) { if (stop?.()) return; onName(i, nameOf(b === 3 ? await readUser(api, i) : await program(api, b, i))); } },
      ...(stores ? { store: (b, i, ctx, d) => { if (b !== 3) throw new Error('Only the user presets can be replaced.'); return storeMessages(i, d, ctx); }, stored: async (api, b, i, d) => b === 3 && !wrong(await readUser(api, i), d).length,
        storeQuestion: (_b, i, ctx, d) => { const was = String(ctx?.names?.preset?.get?.(`3:${i}`) || '').trim(); return `Store "${nameOf(d)}" as user preset ${slotName(i)}? It replaces ${was ? `"${was}"` : 'what is there'}. The unit plays it then.${S.isUnread(d, 4) && S.has(d, 4) ? ' The chorus settings were not read: the unit stores those that it has now.' : ''}`; } } : {}),
    },
  };

  // ------------------------------------------------------------------ files
  const labelOf = (m) => (m.code === 0 ? `chain, place ${m.pram + 1}` : m.code === CODE.name ? `name, letter ${m.pram + 1}` : m.code === CODE.level ? `level ${m.pram + 1}` : (() => { const p = S.params.find((x) => x.code === m.code && x.pram === m.pram); return p ? `${p.group}: ${p.label}` : `setting ${m.pram} of effect ${m.code}`; })());
  function describe(raw) { const m = parse(raw); if (!m) return null; return `${UNIT} ${{ value: () => `${labelOf(m)} = ${m.v}${m.v2 === undefined ? '' : `, ${m.v2}`}`, store: () => `store as user preset ${slotName(m.n)}`, user: () => `user preset ${slotName(m.n)} "${nameOf(m.data)}"`, edit: () => `what plays "${nameOf(m.data)}"`, maps: () => 'program list', askUser: () => `request: user preset ${slotName(m.n)}`, askSet: () => `request: set ${m.n} of the user presets`, askAll: () => 'request: all presets', askMaps: () => 'request: program list', askEdit: () => 'request: what plays', other: () => `message ${m.cm.toString(16)}h` }[m.what]()}`; }
  function libraryItems(msgs) {
    const items = []; let group = null; msgs.forEach((raw, i) => { const m = parse(raw), bytes = Uint8Array.from(raw); if (m?.what === 'value') { if (!group) { group = { key: `v${i}`, label: 'What plays', name: '', object: 'preset', data: null, msgs: [] }; items.push(group); } group.msgs.push(bytes); group.data = writes(group.msgs).edit; group.name = nameOf(group.data); return; } if (m?.what === 'store' && group) { group.msgs.push(bytes); group.label = `User ${slotName(m.n)}`; group = null; return; }
      group = null; items.push(m && isPreset(m) ? { key: `p${i}`, label: m.what === 'user' ? `User ${slotName(m.n)}` : 'What plays', name: nameOf(m.data), object: 'preset', data: m.data, msgs: [bytes] } : { key: `x${i}`, label: describe(raw) || 'Other message', name: '', object: null, msgs: [bytes] }); }); return items;
  }
  const sendQuestion = (msgs) => { const t = stores ? textFor(writes(msgs)) : ''; return t ? { title: 'Store', ok: 'Send', text: `This replaces ${t}.`, more: 'The editor reads what is replaced first and keeps it in the Branch Library.' } : null; };
  const skipOnSend = (raw) => { if (raw?.[0] === 0xff) return 'a reset message'; const m = parse(raw); if (!m) return null; if (/^ask/.test(m.what)) return 'request(s)'; if (m.what === 'value') return putValue(S.init(), m) ? null : 'message(s) for settings that the unit does not have'; if (!stores && ['user', 'edit', 'maps', 'store'].includes(m.what)) return 'message(s) that write the memory: the form of its data is not proven'; if (m.what === 'edit') return 'copy or copies of what played: the manual gives no message to load them'; return m.what === 'other' ? 'message(s) of an unknown kind' : m.what === 'store' && m.n >= USERS ? 'store message(s) for a place that does not exist' : null; };
  /** Edit and store messages go to the channel of the unit. A dump goes back as it came: what its checksum covers is not printed. */
  const rewriteOnSend = (raw) => { const m = parse(raw), ch = chOf(session.g?.ctx); return m && ['value', 'store'].includes(m.what) && m.ch !== ch ? [Uint8Array.from(raw, (v, i) => (i === 7 ? ch : v))] : null; };
  const dumpSpec = (g) => { const api = { g, get ctx() { return g.ctx; }, toast() {} }; return {
    text: 'The 128 user presets and the program list. The sound does not change. It takes about 2 minutes.', name: 'Everything', what: 'the user presets and the program list', notes: `${UNIT}: 128 user presets and the program list. Send it to put them back. Factory presets are not in it: the unit always has them.`,
    plan: () => [...range(USERS).map((i) => ({ label: `User ${slotName(i)}`, read: async () => { const r = await readUserRaw(api, i); g.setSlotName?.('preset', 3, i, nameOf(r.m.data)); return r.raw; } })), { label: 'Program list', read: () => readMaps(api) }],
  }; };
  /** Pauses in ms after a message. The manual gives none. */
  const gapAfter = (b) => { const m = b[0] === 0xf0 ? parse(b) : null; return m ? { value: m.code === 0 ? 30 : 10, store: 500, user: 300, maps: 500 }[m.what] ?? 4 : 0; };

  // ------------------------------------------------------------------ simulator, made from the same manual
  function simulate() {
    const c = [[0x17, 1, 0x14, 5], [4, 0x17, 8], [0x17, 6, 7, 5, 8], [1, 2, 0x0a, 8], [0x17, 0x18, 8], [0x17, 0x16, 6, 5, LEFT_END, 7, 8]], NAMES = ['CleanRoom', 'WideChorus', 'Harmony', 'FuzzBox', 'Surf', 'TwoPaths'], demo = (i) => S.init({ 'e23.mode': i % 4, 'e23.pre': 20 + i % 60, 'e8.type': i % 8, 'e5.type': i % 3, 'e6.pitch': 12 + [0, 4, 7][i % 3], 'e7.pitch': [0, 5, 24][i % 3] }, `${NAMES[i % 6].slice(0, i < 6 ? 10 : 7)}${i < 6 ? '' : i}`, c[i % 6]);
    const st = { user: range(USERS).map(demo), factory: range(USERS).map((i) => demo(i + 6)), maps: [range(USERS), range(USERS).map((i) => i + USERS)], edit: null, bank: 0, channel: 0, chorus: 7 }; st.edit = Uint8Array.from(st.user[0]);
    const body = (d) => nibbles([...d.slice(0, NAME + CHAIN_LEN + PLACES), ...(stores ? PARTS(st.chorus).flatMap(([t, n]) => Array.from(d.slice(S.at.get(t), S.at.get(t) + n))) : [...S.effects.flatMap((e) => Array.from(d.slice(S.at.get(e.t), S.at.get(e.t) + (e.t === 0x0d ? 1 : e.size)))), ...Array(14).fill(0)]), ...d.slice(CTRL, CTRL + 40)]), sum = (a) => a.reduce((x, v) => x + v, 0) & 127, dump = (cm, i, d) => { const b = body(d); return msg(st.channel, cm, i, ...b, sum(b)); }, mapBody = () => st.maps.flatMap((l) => nibbles(l));
    const place = (i, v) => { const x = S.inUse(st.edit); if (i > x.length || i >= PLACES || (v !== END && x.some((w, j) => w === v && j !== i))) return; st.edit[CHAIN + i] = v; };
    return { state: st, handle(b) {
      if (b[0] >= 0x80 && b[0] < 0xf0) { if ((b[0] & 15) !== st.channel) return []; if ((b[0] & 0xf0) === 0xb0 && b[1] === 32 && b[2] < 2) st.next = b[2]; if ((b[0] & 0xf0) === 0xc0) { st.bank = st.next ?? st.bank; const k = st.maps[st.bank][b[1]]; st.edit = Uint8Array.from(k < USERS ? st.user[k] : st.factory[k - USERS]); } return []; }
      const m = parse(b); if (!m || m.ch !== st.channel) return []; switch (m.what) {
        case 'askEdit': return [dump(0x0f, 0, st.edit)]; case 'askUser': return [dump(1, m.n, st.user[m.n])]; case 'askMaps': { const a = mapBody(); return [msg(st.channel, 7, ...a, sum(a))]; }
        case 'value': if (m.code === 0) place(m.pram, m.v); else putValue(st.edit, m); return []; case 'store': if (m.n < USERS) st.user[m.n] = Uint8Array.from(st.edit); return [];
        case 'user': st.user[m.n] = m.data; return []; case 'maps': { const l = joined(m.body); st.maps = range(MAPS).map((k) => l.slice(USERS * k, USERS * (k + 1))); return []; } default: return [];
      }
    }, panel(i) { const k = st.maps[st.bank][i]; st.edit = Uint8Array.from(k < USERS ? st.user[k] : st.factory[k - USERS]); return Uint8Array.from([0xc0 | st.channel, i]); } };
  }
  const recognise = (raw) => { const m = parse(raw); return !!m && (m.what === 'value' || (isPreset(m) && (stores ? !spareZero(m.body) : m.body.length !== bodyLength(5) && spareZero(m.body)))); }, spareZero = (b) => b.slice(-TAIL - 28, -TAIL).every((v) => v === 0);
  const def = {
    fromDocs: true, sysex: { manufacturer: [0, 0, 0x1b], model: 9, deviceIdDefault: 0 }, identity: false, deviceId: false, keyboard: false, minGap: 2, gapAfter, describe, recognise, isOwn: isOurs, isRequest: (raw) => /^ask/.test(parse(raw)?.what ?? ''), skipOnSend, rewriteOnSend, libraryItems, sendQuestion, beforeWrite, afterSend, simulate, objects: [presetObject], unitSetup: o.unitSetup, coverage: o.coverage, midiNotes: o.midiNotes,
    ...(stores ? { completeDump: (g) => partsDump(g, dumpSpec(g)), missingParts: (g, entry) => partsDump(g, dumpSpec(g), entry), completeDumpTitle: 'Read the user presets and the program list and save them in the Branch Library' } : {}),
  };
  return { def, simulate, S, session, msg, one, two, parse, decode, whole, storeMessages, storeMessage, writes, wrong, putBack, dumpSpec, gapAfter, readEdit, readUser };
}
