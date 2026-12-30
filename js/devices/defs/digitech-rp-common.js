// DigiTech RP family (RP150, RP155, RP250, RP255, RP355, RP500, RP1000), guitar multi-effects with modelled amps: editor over USB. Built from the notes of the gdigi project (facts only, no code)
// and the owner's manuals; not checked on a unit. Messages, reading, storing, files, simulator. The preset and its controls: digitech-rp-preset.js.
// The GNX4 and GNX3000 speak the same messages under another family number, with more banks and with amp data in a preset (command 55): digitech-gnx-usb.js. See docs/devices/digitech-rp500.md and digitech-rp-family.md.
import { partsDump } from '../generic/partsdump.js';

const FACTORY = 0, USER = 1, EDIT = 4, RP_NAMES = { 1: 'RP150', 2: 'RP250', 5: 'RP500', 6: 'RP1000', 7: 'RP155', 8: 'RP255', 9: 'RP355' };
const range = (n, from = 0) => Array.from({ length: n }, (_, i) => from + i), flat = (m) => Uint8Array.from(m.flatMap((x) => Array.from(x))), wait = (ms) => new Promise((f) => { setTimeout(f, ms); }), equal = (a, b) => a?.length === b?.length && Array.prototype.every.call(a, (v, i) => v === b[i]);

// ------------------------------------------------------------------ messages
/** Groups of seven bytes; a byte before each group holds their top bits. */
export const pack = (a) => { const o = []; for (let i = 0; i < a.length; i += 7) { const g = a.slice(i, i + 7); o.push(g.reduce((m, v, n) => m | (v >> 7 & 1) << (6 - n), 0), ...g.map((v) => v & 127)); } return o; };
export const unpack = (a) => { const o = []; for (let i = 0; i < a.length; i += 8) for (let n = 1; n < 8 && i + n < a.length; n++) o.push(a[i + n] | (a[i] >> (7 - n) & 1) << 7); return o; };
/** A value below 128 is one byte; else a byte 80h + count, then the bytes, the high one first. */
export const pushValue = (v) => { if (v < 128) return [v]; const b = []; for (let x = v; x > 0; x = Math.floor(x / 256)) b.unshift(x % 256); return [0x80 | b.length, ...b]; };

/** M: a unit of digitech-rp-models.js. P: its preset, from makePreset(M). */
export function makeRp(M, P) {
  const FAMILY = M.family ?? 0x5e, NAMES = M.siblings ?? RP_NAMES, SECTIONS = M.sections ?? null, BANKS = M.banks ?? [[FACTORY, 'Factory'], [USER, 'User']], ALONE = M.short ?? 'RP';
  const MODEL = M.model, PRODUCT = M.product, USERS = M.users, hexed = PRODUCT.toString(16).padStart(2, '0').toUpperCase();
  /** The number on the display: 100 shows as 00. */
  const slotName = (b, i) => { const mark = BANKS.find(([x]) => x === b)?.[2]; if (mark !== undefined) return `${mark}${i + 1}`; const n = b === USER || !M.factoryFrom ? i + 1 : M.factoryFrom + i; return `${b === USER || M.factoryFrom ? '' : 'F'}${n === 100 && USERS !== 60 ? '00' : n}`; };
  const xor = (a) => a.reduce((x, v) => x ^ v, 0), HIDDEN = !!M.hiddenName, session = { g: null, loaded: undefined, device: 0, heard: '', known: false, gui: false, direct: true, linksAsked: false, undo: [], objects: [] };
  const wrap = (device, family, product, cmd, data) => { const b = [0, 0, 0x10, device, family, product, cmd, ...pack(data)]; return Uint8Array.from([0xf0, ...b, xor(b), 0xf7]); };
  const msg = (cmd, ...data) => wrap(session.device, FAMILY, PRODUCT, cmd, data), text = (t) => [...Array.from(String(t), (c) => c.charCodeAt(0) & 127), 0], id2 = (id) => [id >> 8, id & 255];
  const CMD = { 1: 'askWho', 2: 'who', 8: 'askConfig', 9: 'config', 0x10: 'askGlobals', 0x11: 'globals', 0x18: 'askBulk', 0x19: 'bulk', 0x1b: 'bulk', 0x21: 'askNames', 0x22: 'names', 0x28: 'askName', 0x29: 'rename', 0x2a: 'askPreset', 0x2b: 'start', 0x2c: 'end', 0x2d: 'list', 0x39: 'move', 0x3a: 'askLinks', 0x3b: 'links', 0x40: 'askValue', 0x41: 'value', ...(SECTIONS ? { 0x55: 'object' } : {}), 0x57: 'erase', 0x70: 'notice', 0x7e: 'yes', 0x7f: 'no' };
  const isOurs = (b) => b?.length > 9 && b[0] === 0xf0 && !b[1] && !b[2] && b[3] === 0x10 && b[5] === FAMILY && b[6] === PRODUCT && b[b.length - 1] === 0xf7, isWho = (b) => b?.length > 12 && b[0] === 0xf0 && !b[1] && !b[2] && b[3] === 0x10 && b[7] === 2;
  function values(a, n, from) { const list = []; let i = from; while (list.length < n) { if (i + 3 >= a.length) return null; const id = a[i] << 8 | a[i + 1], at = a[i + 2]; let v = a[i + 3]; i += 4; if (v > 0x80) { const k = v & 127; if (k > 4 || i + k > a.length) return null; v = 0; for (let j = 0; j < k; j++) v = v * 256 + a[i++]; } list.push([id, at, v]); } return list; }
  const string = (a, i) => { const e = a.indexOf(0, i); return e < 0 ? null : [String.fromCharCode(...a.slice(i, e)), e + 1]; };
  /** {what, ...}: see CMD; 'broken' for a wrong checksum or length, 'other' for an unknown command. */
  function parse(raw) {
    if (!isOurs(raw) && !isWho(raw)) return null; const cmd = raw[7], what = CMD[cmd], body = Array.from(raw.slice(1, -2)), broken = { what: 'broken', cmd }; if (xor(body) !== raw[raw.length - 2]) return broken; if (!what) return { what: 'other', cmd }; const a = unpack(body.slice(7)), name = (i) => string(a, i);
    switch (what) {
      case 'who': return a.length >= 3 ? { what, device: a[0], family: a[1], product: a[2] } : broken;
      case 'value': { const l = values(a, 1, 0); return l ? { what, list: l } : broken; } case 'globals': case 'list': { const l = values(a, a[0] << 8 | a[1], 2); return l ? { what, list: l } : broken; }
      case 'askPreset': case 'askName': return a.length > 1 ? { what, bank: a[0], n: a[1] } : broken; case 'askNames': return { what, bank: a[0] }; case 'askValue': return a.length > 2 ? { what, id: a[0] << 8 | a[1], at: a[2] } : broken;
      case 'names': { const list = []; for (let i = 2, s; list.length < a[1]; i = s[1]) { s = name(i); if (!s) return broken; list.push(s[0]); } return { what, bank: a[0], list }; }
      case 'start': { const s = name(2); return s ? { what, bank: a[0], n: a[1], name: s[0], more: a[s[1] + 1] } : broken; } case 'rename': { const s = name(2); return s ? { what, bank: a[0], n: a[1], name: s[0] } : broken; }
      case 'object': { const s = name(4), n = s ? a[s[1]] << 8 | a[s[1] + 1] : 0; return s && a.length >= s[1] + 2 + n ? { what, section: a[0], bank: a[1], n: a[2] << 8 | a[3], name: s[0], data: a.slice(s[1] + 2, s[1] + 2 + n) } : broken; }
      case 'move': { const s = name(4); return s ? { what, bank: a[0], n: a[1], toBank: a[2], to: a[3], name: s[0], load: a[s[1]] } : broken; }
      case 'links': { const n = a[2] << 8 | a[3]; return a.length >= 4 + 3 * n ? { what, list: range(n).map((i) => [a[4 + 3 * i] << 8 | a[5 + 3 * i], a[6 + 3 * i]]) } : broken; } case 'notice': return { what, code: a[0], a: a.slice(1) }; default: return { what };
    }
  }
  const valueMessage = (id, at, v) => msg(0x41, ...id2(id), at, ...pushValue(v));
  /** The tone library (8704) and effects library (8705) of blocks 25 and 26 stay out: one value of each is known to stop a unit of this family, and the unit would load a library over the preset. */
  const LIBRARY = [8704, 8705], safe = (list) => list.filter(([id]) => !LIBRARY.includes(id)), sent = (d) => safe(P.settingsOf(d)), listMessage = (list) => msg(0x2d, list.length >> 8, list.length & 255, ...list.flatMap(([id, at, v]) => [...id2(id), at, ...pushValue(v)]));
  /** A whole preset into the edit buffer: heard, not stored. HIDDEN (a unit that shows only numbers; no source says which names it takes): a name from here stays here. The message carries the name
   * that the unit gave for what plays, a store an empty one, which keeps the name. own: d comes from the unit with its name, which goes back as it was. */
  const objectMessage = (o) => msg(0x55, o.section, EDIT, o.n >> 8, o.n & 255, ...text(o.name), o.data.length >> 8, o.data.length & 255, ...o.data);
  /** With SECTIONS a preset has its amp data. For one that has none the amps that play stay, then each amp value goes out by itself: the unit loads the amps from their numbers. */
  const whole = (d, own = !HIDDEN) => { const has = P.objectsOf?.(d) ?? [], objects = has.length ? has : session.objects; return [msg(0x2b, EDIT, 0, ...text(own ? P.nameOf(d) : session.heard), 0, 2 + objects.length), listMessage(sent(d)), ...objects.map(objectMessage), msg(0x2c), ...(has.length ? [] : P.ampValues?.(d) ?? []).map((x) => valueMessage(...x))]; };
  const loadMessage = (b, i) => msg(0x39, b, i, EDIT, 0, 0, 1), storeMessages = (i, d, own = !HIDDEN) => [...whole(d, own), msg(0x39, EDIT, 0, USER, i, ...text(own ? P.nameOf(d) : ''), 1)];
  /** The name for a file (HIDDEN): a message that is never sent. */
  const nameNote = (d) => (HIDDEN && P.nameOf(d) ? [msg(0x29, EDIT, 0, ...text(P.nameOf(d)))] : []);
  /** The settings whose value is not the one that was sent. */
  const wrong = (now, d) => { const m = new Map(P.settingsOf(now).map(([id, at, v]) => [`${id}@${at}`, v])); return [...sent(d).filter(([id, at, v]) => m.get(`${id}@${at}`) !== v).map(([id, at]) => { const r = P.rowOf(id, at); return r ? P.labelOf(r, d) : `Setting ${id} of block ${at}`; }), ...(HIDDEN || P.nameOf(now) === P.nameOf(d) ? [] : ['Name']), ...(P.sameObjects?.(now, d) ?? true ? [] : ['Amp data'])]; };

  // ------------------------------------------------------------------ reading
  const same = (api) => { if (api?.g) session.g = api.g; const l = api?.ctx?.loaded; if (l !== undefined && l !== session.loaded) { Object.assign(session, { loaded: l, device: 0, heard: '', known: false, gui: false, direct: true, linksAsked: false, undo: [], objects: [] }); P.session.links = null; } };
  const NO_ANSWER = M.noAnswer ?? `No answer. Connect the USB cable to the computer and close other editors for the ${MODEL}.`, pause = (ms) => wait(session.pause ?? ms);
  async function once(api, message, good, timeout) { const r = await api.g.client.request(message, { match: (_m, raw) => !!good(parse(raw)), timeout }); return parse(r.raw ?? r); }
  /** Who are you: gives the device number, and says so when another unit of the family answers. */
  async function meet(api) {
    same(api); if (session.known) return; let m = null; for (let k = 0; k < 2 && !m; k++) { try { m = await once(api, wrap(127, 127, 127, 1, [127, 127, 127]), (x) => x?.what === 'who', 1200); } catch (err) { if (err?.cancelled) throw err; if (k) throw new Error(NO_ANSWER, { cause: err }); } }
    if (m.family !== FAMILY || m.product !== PRODUCT) throw new Error(`This is not ${M.family ? 'a' : 'an'} ${MODEL}${m.family === FAMILY && NAMES[m.product] ? `: it answers as ${NAMES[m.product]}` : ` (it answers with ${m.family}, ${m.product})`}.`); session.device = m.device; session.known = true;
  }
  const guiOn = async (api) => { await api.g.client.send(valueMessage(12298, 0, 1)); session.gui = true; await pause(50); };
  async function ask(api, message, good, tries = 2, timeout = 1200) {
    await meet(api); for (let k = 0; k < tries; k++) { try { return await once(api, message, good, timeout); } catch (err) { if (err?.cancelled || err?.refused || k === tries - 1) throw err?.cancelled ? err : new Error(err?.refused ? `The ${MODEL} did not accept the request.` : NO_ANSWER, { cause: err }); if (!session.gui) await guiOn(api); } } return null;
  }
  /** The three messages of a preset. */
  async function readMessages(api, bank, n, tries = 2) {
    await meet(api); for (let k = 0; k < tries; k++) {
      let head = null; const list = [], objects = []; const good = (raw) => { const m = parse(raw); if (m?.what === 'start' && m.bank === bank && m.n === n) { head = m; list.length = 0; objects.length = 0; return false; } if (head && m?.what === 'list') { list.push(...m.list); return false; } if (head && m?.what === 'object') { objects.push(m); return false; } return !!head && m?.what === 'end'; };
      try { await api.g.client.request(msg(0x2a, bank, n), { match: (_m, raw) => good(raw), timeout: SECTIONS ? 6000 : 2500 }); if (list.length) { if (bank === EDIT) Object.assign(session, { heard: head.name, objects }); return P.presetFrom(head.name, list, objects); } } catch (err) { if (err?.cancelled) throw err; if (k === tries - 1) throw new Error(NO_ANSWER, { cause: err }); }
      if (!session.gui) await guiOn(api);
    } throw new Error(`The ${MODEL} sent an empty preset.`);
  }
  const readEdit = (api) => readMessages(api, EDIT, 0), readNames = async (api, bank) => (await ask(api, msg(0x21, bank), (m) => m?.what === 'names' && m.bank === bank, 2, 3000)).list;
  async function sendAll(api, msgs) { for (const m of msgs) { await api.g.client.send(m); await pause(gapAfter(m)); } }
  async function load(api, b, i) { await sendAll(api, [loadMessage(b, i)]); return readEdit(api); }
  /** A stored preset. The sources show only the request for what plays; when the unit does not answer for a place, the editor loads the preset, reads it and puts the sound back. */
  async function readPlace(api, b, i) {
    await meet(api); if (session.direct) { try { return await readMessages(api, b, i, 1); } catch (err) { if (err?.cancelled) throw err; } }
    const was = await readEdit(api); try { const d = await load(api, b, i); session.direct = false; return d; } finally { await sendAll(api, whole(was, true)); session.heard = P.nameOf(was); }
  }
  async function readLinks(api) { if (session.linksAsked) return; session.linksAsked = true; try { P.session.links = (await once(api, msg(0x3a, 0, 1), (m) => m?.what === 'links', 1200)).list; } catch (err) { if (err?.cancelled) throw err; } }

  // ------------------------------------------------------------------ the settings of the unit
  const G = [
    { id: 12361, key: 'bypass', label: 'Amp and cabinet off', group: 'Unit', max: 1, options: [[0, 'Off'], [1, 'On']], control: 'switch', help: 'For all presets: for use with your own amp' }, { id: 12370, key: 'stomp', label: 'Pedalboard mode', group: 'Unit', max: 1, options: [[0, 'Off'], [1, 'On']], control: 'switch', help: 'On: the footswitches switch effects. Off: they choose presets', start: 1 },
    { id: 12288, key: 'tuning', label: 'Tuning reference', group: 'Unit', max: 29, help: 'A=427 to A=453 or a lower tuning. The sources do not say which number is which: look at the unit', start: 13 }, { id: 12298, key: 'gui', label: 'Editor mode', group: 'Unit', max: 1, options: [[0, 'Off'], [1, 'On']], control: 'switch', help: 'Other editors switch it on while they work. This one does it only when the unit does not answer' },
    { id: 12297, key: 'mix', label: 'Mix', group: 'USB audio', max: 100, format: (v) => (v === 50 ? 'Equal' : v < 50 ? `USB ${v}` : `${ALONE} ${100 - v}`), parse: (t) => { const n = Number.parseInt(String(t).replace(/\D+/g, ''), 10); return /^\s*u/i.test(t) ? n : new RegExp(`^\\s*${ALONE[0]}`, 'i').test(t) ? 100 - n : 50; }, help: `Balance of the computer and the ${MODEL}. USB 0: only the computer. ${ALONE} 0: only the ${MODEL}`, start: 50 }, { id: 12307, key: 'level', label: 'Record level', group: 'USB audio', max: 36, format: (v) => `${v > 12 ? '+' : ''}${v - 12} dB`, parse: (t) => { const v = Number.parseFloat(String(t).replace('−', '-')); return Number.isFinite(v) ? Math.max(0, Math.min(36, Math.round(v + 12))) : null; }, help: 'Level that the computer records', start: 12 },
  ].filter((g) => (g.key !== 'bypass' || M.bypass) && (g.key !== 'stomp' || M.stomp));
  const GUI = 2 * G.findIndex((g) => g.key === 'gui') + 1;
  const G_SIZE = 2 * G.length, seen = (d, i) => !!d[2 * i], globalParams = G.map(({ id, max, start, ...x }, i) => ({ ...x, id, offset: 2 * i + 1, min: 0, max, get: (d) => d[2 * i + 1], set: (d, v) => { d[2 * i] = 1; d[2 * i + 1] = v; }, dynamic: (d) => ({ hidden: !seen(d, i) }) }));
  const initGlobals = () => Uint8Array.from(G.flatMap((g) => [1, g.start ?? 0])), putGlobal = (d, id, v) => { const i = G.findIndex((g) => g.id === id); if (i >= 0) { d[2 * i] = 1; d[2 * i + 1] = Math.min(255, v); } return i >= 0; };
  const globalMessages = (d) => G.flatMap((g, i) => (seen(d, i) && g.key !== 'gui' ? [valueMessage(g.id, 0, d[2 * i + 1])] : []));
  async function readGlobals(api) {
    const d = new Uint8Array(G_SIZE); let first = null; try { for (const [id, at, v] of (await ask(api, msg(0x10, 0, 1), (m) => m?.what === 'globals')).list) if (at === 0) putGlobal(d, id, v); } catch (err) { if (err?.cancelled) throw err; first = err; }
    let silent = 0; for (const [i, g] of G.entries()) if (!seen(d, i) && silent < 3) { try { const [[, , v]] = (await ask(api, msg(0x40, ...id2(g.id), 0), (m) => m?.what === 'value' && m.list[0][0] === g.id && m.list[0][1] === 0, 1, 500)).list; putGlobal(d, g.id, v); } catch (err) { if (err?.cancelled) throw err; silent++; } } if (first && !d.some((v, i) => i % 2 === 0 && v)) throw first; return d;
  }

  // ------------------------------------------------------------------ storing, the copy, Put back
  /** What messages change for good: {users: Map place -> preset, globals: Map number -> value}; edit: what plays then; plays: they change what plays. */
  function writes(msgs) {
    const users = new Map(), globals = new Map(); let edit = null, plays = false, open = null;
    for (const raw of msgs) {
      const m = parse(raw); if (!m) continue; if (m.what === 'start' && m.bank === EDIT) open = { name: m.name, list: [], objects: [] }; else if (m.what === 'list' && open) open.list.push(...m.list); else if (m.what === 'object' && open) open.objects.push(m); else if (m.what === 'end' && open) { edit = P.presetFrom(open.name, open.list, open.objects); open = null; plays = true; }
      else if (m.what === 'value') { const [[id, at, v]] = m.list; if (at === 0) { if (id !== 12298) globals.set(id, v); } else { plays = true; if (edit) { P.putAny(edit, id, at, v); if (P.isAmp?.(id, at)) P.dropObjects(edit); } } } else if (m.what === 'move' && m.toBank === EDIT) { edit = null; plays = true; } else if (m.what === 'move' && m.bank === EDIT && m.toBank === USER) { if (edit && m.name) P.setName(edit, m.name); users.set(m.to, edit && Uint8Array.from(edit)); } else if (m.what === 'rename' && m.bank === EDIT && edit) P.setName(edit, m.name);
    } return { users, globals, edit, plays };
  }
  const textFor = (w) => [w.users.size === 1 ? `user preset ${slotName(USER, [...w.users.keys()][0])}` : w.users.size ? `${w.users.size} user presets` : '', w.globals.size ? 'settings of the unit' : ''].filter(Boolean).join(' and ');
  async function beforeWrite(api, msgs) {
    same(api); const w = writes(msgs), undo = []; if (!w.users.size && !w.globals.size) return true; const now = w.users.size ? await readEdit(api) : null;
    for (const i of w.users.keys()) undo.push(...storeMessages(i, await readPlace(api, USER, i), true)); if (now) undo.push(...whole(now, true)); if (w.globals.size) undo.push(...globalMessages(await readGlobals(api)));
    if (api.g.host?.library?.put) { await api.g.host.library.put({ device: api.g.entry.id, name: `Before a store: ${textFor(w)}`, bytes: flat(undo), kind: 'sysex', notes: `${MODEL}, ${new Date().toLocaleString()}: what a store replaced. Send it to put it back.` }); api.g.emit?.('library'); }
    session.undo.push(undo); if (session.undo.length > 20) session.undo.shift(); return true;
  }
  /** Read back what went out: the user presets, the settings, else what plays. */
  async function afterSend(api, msgs) {
    same(api); const w = writes(msgs), lost = [], unread = [], tryIt = async (what, f) => { try { await f(); } catch (err) { if (err?.cancelled) throw err; unread.push(what); } };
    for (const [i, d] of w.users) if (d) { const what = `User preset ${slotName(USER, i)}`; await tryIt(what, async () => { const bad = wrong(await readPlace(api, USER, i), d); if (bad.length) lost.push(what); }); if (unread.length > 2) break; }
    if (w.globals.size) await tryIt('Settings', async () => { const now = await readGlobals(api); G.forEach((g, i) => { if (w.globals.has(g.id) && seen(now, i) && now[2 * i + 1] !== w.globals.get(g.id)) lost.push(g.label); }); });
    if (!w.users.size && w.edit) await tryIt('What plays', async () => { lost.push(...wrong(await readEdit(api), w.edit)); }); return { lost, unread };
  }
  const putBack = {
    label: 'Put back', title: 'Undo the last store: write what it replaced', available: () => session.undo.length > 0,
    run: async (api) => {
      const last = session.undo.at(-1); if (!last || !(await api.confirm('Put back', `Write back what the last store replaced: ${textFor(writes(last))}?`, 'Put back'))) return false;
      await sendAll(api, last); session.undo.splice(session.undo.indexOf(last), 1); const r = await afterSend(api, last), bad = [...r.lost, ...r.unread]; if (bad.length) api.toast(`Not put back: ${bad.join(', ')}.`, 'warn', 10000); else api.toast('The last store is undone.', 'good'); api.g.emit?.('refresh'); return true;
    },
  };

  // ------------------------------------------------------------------ following the unit
  let timer = null;
  /** The unit loaded a preset, or set values together with a type: read what plays. */
  function readAgain(ms = 400, then) { const g = session.g; if (!g?.client || !g.setObjectData) return; clearTimeout(timer); timer = setTimeout(async () => { try { if (g.connected !== false) g.setObjectData('preset', await readEdit({ g, ctx: g.ctx })); then?.(g); } catch { /* the page keeps what it has; Get from device reads again */ } }, session.pause ?? ms); }
  function followed(raw, d) {
    const m = parse(raw); if (!m) return null; if (m.what === 'notice') { if (m.code === 0 || (m.code === 3 && m.a[2] === EDIT)) readAgain(); if (m.code === 2) session.linksAsked = false; return null; } if (m.what === 'links') { P.session.links = m.list; return null; }
    if (m.what !== 'value') return null; const [[id, at, v]] = m.list; if (!at) return null; const x = Uint8Array.from(d); P.putAny(x, id, at, v); return equal(x, d) ? null : x;
  }

  // ------------------------------------------------------------------ pages
  const count = () => USERS, NARROW = M.narrow ?? ['Pickup', 'Amp channel', 'Amp loop', 'Wah', 'Compressor', 'Distortion', 'Noise gate', 'Volume'];
  const presetObject = {
    key: 'preset', page: 'Preset', icon: '◆', label: 'Preset', size: P.SIZE, init: () => P.init(), params: P.params, cols: 4, autoLoad: true, name: P.nameOf, setName: P.setName, category: () => 'none', patchKinds: ['effect'], toCommon: P.toCommon, fromCommon: P.fromCommon,
    nameField: { length: P.NAME, get: P.nameOf, set: P.setName, help: HIDDEN ? `The ${MODEL} shows only the number of a preset. The name stays in the libraries and files of the editor: it does not go to the unit` : `The display shows ${P.NAME} characters. The name goes to the unit with Send or Store` }, layout: P.GROUPS.map((group) => ({ group, ...(NARROW.includes(group) ? {} : { wide: true }) })),
    groupInfo: {
      ...(M.kinds.eq ? { Equalizer: { eq: { range: 12, bands: ['Low', 'Mid', 'High'].map((n, i) => ({ type: 'peak', freq: `equalizer.${3213 + i}.24`, gain: `equalizer.${3203 + i}.24`, q: `equalizer.${3216 + i}.24`, on: 'equalizer.3212.24', label: n })), qv: (v) => [0.7, 1.4, 2.8][v] ?? 1.4 } } } : {}),
      'Expression pedal': { note: (d) => { const n = P.others(d).filter(([id]) => ![8706, 8708, 8710, 8712, ...LIBRARY].includes(id)).length; return `${M.pedalNote?.(d) ?? ''}${n ? `The preset has ${n} more value${n === 1 ? '' : 's'} that the editor does not know. The editor keeps ${n === 1 ? 'it' : 'them'}.` : ''}`; } },
      ...M.groupInfo,
    },
    note: `Changes play at once and are not stored${HIDDEN ? ', and a name stays in the editor' : ''}. Store keeps them. Chain: ${M.chain}.`,
    fetch: async (api) => { const d = await readEdit(api); await readLinks(api); return d; }, toSyx: (d) => flat([...whole(d), ...nameNote(d)]), fromSyx: (msgs) => { const w = writes(msgs); return w.edit ?? [...w.users.values()].find(Boolean) ?? null; },
    sendParam: (p, v, d) => { if (p.row.type || p.row.assign) readAgain(); return Object.assign([valueMessage(p.row.id, p.row.at, p.get(d))], { sendKey: `p:${p.key}` }); }, receive: followed,
    sendAll: { label: 'Send', title: 'Send the whole preset: heard, not stored', memory: false, build: (d) => whole(d) }, actions: [putBack],
    slots: {
      label: 'Presets', banks: BANKS.map(([b, t]) => [b, t]), count, autoNames: [USER, FACTORY], slotLabel: slotName, name: (d) => (HIDDEN ? session.heard : P.nameOf(d)), writable: (b) => b === USER, scanNote: 'The sound does not change.', note: (b) => M.bankNotes?.[b] ?? (b ? 'Edit opens a preset here and plays it.' : 'Edit opens a preset here and plays it. Factory presets cannot be replaced.'),
      fetch: load, play: async (api, b, i) => { const d = await load(api, b, i); api.g.setObjectData?.('preset', d); }, fetchName: async (api, b, i) => (await readNames(api, b))[i] ?? '', scanBank: async (api, b, onName) => { (await readNames(api, b)).slice(0, USERS).forEach((t, i) => onName(i, t.trim())); },
      store: (b, i, _ctx, d) => { if (b !== USER) throw new Error('The factory presets cannot be replaced.'); return storeMessages(i, d); }, stored: async (api, b, i, d) => b === USER && !wrong(await readPlace(api, b, i), d).length,
      storeQuestion: (b, i, ctx, d) => { const was = String(ctx?.names?.preset?.get?.(`${b}:${i}`) || '').trim(); return `Store ${HIDDEN ? 'this preset' : `"${P.nameOf(d)}"`} as user preset ${slotName(b, i)}? It replaces ${was ? `"${was}"` : 'what is there'}. The unit plays it then.${HIDDEN && P.nameOf(d) ? ` The name "${P.nameOf(d)}" stays in the editor: save the preset to a library to keep it.` : ''}`; },
    },
  };
  const settingsObject = {
    key: 'settings', mainlib: false, page: 'Settings', icon: '⚙', label: 'Settings', size: G_SIZE, init: initGlobals, params: globalParams, cols: 4, autoLoad: true, layout: ['Unit', 'USB audio'].map((group) => ({ group })), actions: [putBack], note: 'Changes work at once. A setting that the unit does not tell is not shown.',
    fetch: readGlobals, sendParam: (p, v) => Object.assign([valueMessage(p.id, 0, v)], { sendKey: `g:${p.key}` }), receive: (raw, d) => { const m = parse(raw); if (m?.what !== 'value' && m?.what !== 'globals') return null; const x = Uint8Array.from(d); for (const [id, at, v] of m.list) if (at === 0) putGlobal(x, id, v); return equal(x, d) ? null : x; },
    sendAll: { label: 'Send', title: 'Send all settings to the unit', memory: true, question: () => 'Replace the settings of the unit?', build: globalMessages }, toSyx: (d) => flat(globalMessages(d)), fromSyx: (msgs) => { const w = writes(msgs); if (!w.globals.size) return null; const d = new Uint8Array(G_SIZE); let n = 0; for (const [id, v] of w.globals) n += putGlobal(d, id, v) ? 1 : 0; return n ? d : null; },
  };

  // ------------------------------------------------------------------ files
  const NOTICES = ['a preset was loaded', 'a preset was stored', 'the list of the pedal changed', 'a preset was moved', 'an object was moved', 'an object was renamed', 'the card changed', 'the settings changed', 'the order of the presets changed', 'a preset was renamed'], bankName = (b, i) => (b === EDIT ? 'what plays' : BANKS.some(([x]) => x === b) ? `${M.banks ? BANKS.find(([x]) => x === b)[1].toLowerCase() : b ? 'user' : 'factory'} preset ${slotName(b, i)}` : `bank ${b}, place ${i + 1}`);
  function describe(raw) {
    const m = parse(raw); if (!m) return null; const where = (id, at) => { const r = P.rowOf(id, at), g = at ? null : G.find((x) => x.id === id); return g?.label ?? (r ? P.labelOf(r, P.init()) : `setting ${id} of block ${at}`); };
    const t = { askWho: 'request: who are you', who: `it is ${NAMES[m.product] ?? `product ${m.product}`}`, askConfig: 'request: versions', config: 'versions and the preset in use', askGlobals: 'request: settings', globals: 'settings', askBulk: 'request: everything', bulk: 'part of a full dump', askNames: 'request: names', names: `${m.list?.length} names`, askName: 'request: a name', rename: `name of ${bankName(m.bank, m.n)}: ${m.name}`, askPreset: `request: ${bankName(m.bank, m.n)}`, start: `${bankName(m.bank, m.n)}: ${m.name}`, list: `${m.list?.length} values of a preset`, end: 'end of a preset', move: m.toBank === EDIT ? `load ${bankName(m.bank, m.n)}` : `copy ${bankName(m.bank, m.n)} to ${bankName(m.toBank, m.to)}`, askLinks: 'request: what the pedal can move', links: 'what the pedal can move', object: `amp data: ${m.name}`, erase: 'delete', yes: 'accepted', no: 'not accepted', other: `unknown command ${m.cmd?.toString(16)}`, broken: 'damaged message' }[m.what];
    return `${MODEL}: ${m.what === 'value' ? `${where(...m.list[0])} = ${m.list[0][2]}` : m.what === 'askValue' ? `request: ${where(m.id, m.at)}` : m.what === 'notice' ? NOTICES[m.code] ?? 'message' : t}`;
  }
  function libraryItems(msgs) {
    const items = []; let group = null, glob = null;
    msgs.forEach((raw, i) => {
      const m = parse(raw), bytes = Uint8Array.from(raw); if (m?.what === 'value' && m.list[0][1] === 0) { if (!glob) { glob = { key: `g${i}`, label: 'Settings', name: '', object: 'settings', data: null, msgs: [] }; items.push(glob); } glob.msgs.push(bytes); glob.data = settingsObject.fromSyx(glob.msgs); return; }
      if (m?.what === 'start') { group = { key: `p${i}`, label: 'What plays', name: m.name, object: 'preset', data: null, msgs: [bytes], done: false }; items.push(group); return; } if (group && m?.what === 'rename' && m.bank === EDIT) { group.msgs.push(bytes); group.data = writes(group.msgs).edit; group.name = m.name; group = null; return; } if (group && ['list', 'end', 'move', 'value', 'object'].includes(m?.what)) { group.msgs.push(bytes); const w = writes(group.msgs); group.data = w.edit; if (m.what === 'move') { group.label = `User ${slotName(USER, m.to)}`; group.name = m.name || group.name; group = null; } return; }
      group = null; items.push({ key: `x${i}`, label: describe(raw) || 'Other message', name: '', object: null, msgs: [bytes] });
    }); return items.map(({ done, ...x }) => (x.data ? x : { ...x, object: null }));
  }
  const sendQuestion = (msgs) => { const t = textFor(writes(msgs)); return t ? { title: 'Store', ok: 'Send', text: `This replaces ${t}.`, more: 'The editor reads what is replaced first and keeps it in the Branch Library.' } : null; };
  /** What never goes to the unit from a file. */
  function skipOnSend(raw) {
    if (raw?.[0] === 0xff) return 'a reset message'; const m = parse(raw); if (!m) return null; if (m.what === 'broken') return 'message(s) that are damaged'; if (['start', 'end', 'list'].includes(m.what)) return m.what === 'start' && m.bank !== EDIT ? 'preset(s) for a place that the unit may not accept' : null;
    if (m.what === 'object') return SECTIONS.includes(m.section) && m.bank === EDIT && m.n < 4 ? null : 'amp, drum or song data for another place'; if (m.what === 'value') return LIBRARY.includes(m.list[0][0]) ? 'tone or effects library message(s), which can stop the unit' : null; if (m.what === 'move') return (m.toBank === EDIT && m.to === 0 && m.n < USERS && BANKS.some(([b]) => b === m.bank)) || (m.bank === EDIT && m.toBank === USER && m.to < USERS) ? null : 'copy message(s) to or from another place';
    if (HIDDEN && m.what === 'rename') return 'name(s), which stay in the library'; return /^ask/.test(m.what) || ['who', 'config', 'names', 'rename', 'links', 'notice', 'yes', 'no'].includes(m.what) ? 'request(s) and answers' : m.what === 'erase' ? 'delete message(s)' : m.what === 'bulk' ? 'part(s) of a full dump, whose form is not known' : 'message(s) of an unknown kind';
  }
  /** The device number of this unit, and no library values. */
  const rewriteOnSend = (raw) => { const m = parse(raw); if (!m || !isOurs(raw)) return null; if (m.what === 'list' && safe(m.list).length !== m.list.length) return [listMessage(safe(m.list))]; if (raw[4] === session.device) return null; return [wrap(session.device, FAMILY, PRODUCT, raw[7], unpack(Array.from(raw.slice(8, -2))))]; };
  const dumpSpec = (g) => { const api = { g, get ctx() { return g.ctx; }, toast() {} }; let was = null; return {
    text: `The settings, the ${USERS} user presets and what plays. It takes a minute or two.`, name: 'Everything', what: 'the settings and the user presets', notes: `${MODEL}: settings, the ${USERS} user presets and what played. Send it to put them back. The factory presets are not in it: the unit always has them.`,
    plan: async () => { was = await readEdit(api); return [{ label: 'Settings', read: async () => { const d = await readGlobals(api); g.setObjectData?.('settings', d); return flat(globalMessages(d)); } }, ...range(USERS).map((i) => ({ label: `User ${slotName(USER, i)}`, read: async () => { const d = await readPlace(api, USER, i); g.setSlotName?.('preset', USER, i, P.nameOf(d)); return flat(storeMessages(i, d, true)); } })), { label: 'What plays', read: async () => flat(whole(was, true)) }]; },
  }; };
  /** Pauses in ms after a message. No source gives one. */
  const gapAfter = (b) => { const m = b[0] === 0xf0 ? parse(b) : null; return m ? { move: m.toBank === USER ? 400 : 250, end: 100, object: 60, list: 30, start: 10, value: 5 }[m.what] ?? 4 : 0; };

  // ------------------------------------------------------------------ simulator, made from the same sources
  const DEMO = ['CLEANCHR', 'TWEEDY', 'BRITLEAD', 'PLEXIROK', 'JAZZBOX', 'METALHED', 'SURFTREM', 'OCTAFUZZ', 'WHAMMO', 'ACOUSTIC'];
  const demo = (i, lfo = true) => {
    if (M.demo) return M.demo(P, i, DEMO[i % 10].slice(0, i < 10 ? P.NAME : P.NAME - 1) + (i >= 10 ? Math.floor(i / 10) : ''));
    const b = Object.fromEntries(P.BLOCKS.map((x) => [x.key, x.kinds[(i * 7 + x.at) % x.kinds.length][0]])), pick = (n) => (i >> n & 1) || n === i % 6, [tone, effect] = M.libraryAt ?? [], when = (key, at, v) => (P.rowOf(key, at) ? { [`${key}@${at}`]: v } : {});
    const d = P.init(`${DEMO[i % 10].slice(0, i < 10 ? P.NAME : P.NAME - 1)}${i >= 10 ? Math.floor(i / 10) : ''}`, {
      amp: b.amp, ...(pick(0) ? { fx: b.fx } : {}), ...(pick(1) ? { delay: b.delay } : {}), ...(pick(2) ? { reverb: b.reverb } : {}), ...(pick(3) ? { dist: b.dist } : {}), ...(pick(4) ? { comp: b.comp } : {}), ...(b.pickup && pick(5) ? { pickup: b.pickup } : {}), ...(b.eq && pick(3) ? { eq: b.eq, '3203@24': 15, '3205@24': 14 } : {}), ...(b.ampB ? { ampB: b.ampB, ...(pick(4) ? { eqB: b.eqB, '3203@25': 9 } : {}) } : {}), ...when(256, 7, i % 5 === 3 ? 1 : 0),
      '8194@19': 13 * 65536 + 2626, '2626@13': 99, '2626@17': 99, '2626@18': 60 + i % 30, ...when(770, 14, 1544), ...(lfo && M.lfos ? Object.fromEntries([22, 23].flatMap((at) => [[`8258@${at}`, 0], [`8259@${at}`, 0], [`8260@${at}`, 99], [`8263@${at}`, 0], [`8262@${at}`, 95]])) : {}), '8384@21': 196737, ...(M.libraryAt ? { [`8704@${tone}`]: 1800, [`8705@${effect}`]: 1858, [`8706@${effect}`]: 50 } : {}),
    }); return P.presetFrom(P.nameOf(d), P.settingsOf(d));
  };
  const CHOICES = new Set([...P.BLOCKS.map((b) => b.type), P.CAB, P.CHANNEL, 770, 1904]);
  function simulate() {
    const st = { factory: range(USERS).map((i) => demo(i)), user: range(USERS).map((i) => demo((i + 5) % USERS)), more: new Map(BANKS.filter(([b]) => b !== USER && b !== FACTORY).map(([b]) => [b, range(USERS).map((i) => demo((i + 9) % USERS))])), globals: initGlobals(), edit: null, device: 0, direct: true, needGui: false }; st.edit = Uint8Array.from(st.user[0]); let open = null;
    const answer = (cmd, ...data) => wrap(st.device, FAMILY, PRODUCT, cmd, data), tell = (id, at, v) => answer(0x41, ...id2(id), at, ...pushValue(v)), full = (b, n, d) => { const l = P.settingsOf(d), objects = P.objectsOf?.(d) ?? []; return [answer(0x2b, b, n, ...text(P.nameOf(d)), 0, 2 + objects.length), answer(0x2d, l.length >> 8, l.length & 255, ...l.flatMap(([id, at, v]) => [...id2(id), at, ...pushValue(v)])), ...objects.map((o) => answer(0x55, o.section, b, o.n >> 8, o.n & 255, ...text(o.name), o.data.length >> 8, o.data.length & 255, ...o.data)), answer(0x2c)]; }, bank = (b) => (b === USER ? st.user : b === FACTORY ? st.factory : st.more.get(b) ?? null), no = () => [answer(0x7f)];
    const sim = { state: st, turn(id, at, v) { P.putAny(st.edit, id, at, v); return tell(id, at, v); }, foot(b, i) { st.edit = Uint8Array.from(bank(b)[i]); return answer(0x70, 3, b, i, EDIT, 0); }, handle(raw) {
      if (raw[0] !== 0xf0 || raw[3] !== 0x10) return []; if (raw[7] === 1) return [answer(2, st.device, FAMILY, PRODUCT, 1)]; const m = parse(raw); if (!m) return []; if (st.needGui && !st.globals[GUI] && !(m.what === 'value' && m.list[0][0] === 12298)) return [];
      switch (m.what) {
        case 'askGlobals': return [answer(0x11, 0, G.length, ...G.flatMap((g, i) => [...id2(g.id), 0, ...pushValue(st.globals[2 * i + 1])]))]; case 'askNames': return bank(m.bank) ? [answer(0x22, m.bank, USERS, ...bank(m.bank).flatMap((d) => text(P.nameOf(d))))] : no(); case 'askPreset': return m.bank === EDIT ? full(EDIT, 0, st.edit) : st.direct && bank(m.bank)?.[m.n] ? full(m.bank, m.n, bank(m.bank)[m.n]) : no();
        case 'askValue': { const i = G.findIndex((g) => g.id === m.id); return m.at === 0 ? (i < 0 ? no() : [tell(m.id, 0, st.globals[2 * i + 1])]) : P.settingsOf(st.edit).filter(([id, at]) => id === m.id && at === m.at).map((x) => tell(...x)); }
        case 'askLinks': { const l = P.settingsOf(st.edit).filter(([id, at]) => at < 18 && !CHOICES.has(id)); return [answer(0x3b, 0, 1, 0, l.length, ...l.flatMap(([id, at]) => [...id2(id), at]))]; }
        case 'start': open = m.bank === EDIT ? { name: m.name, list: [], objects: [] } : null; return []; case 'list': open?.list.push(...m.list); return []; case 'object': open?.objects.push(m); return []; case 'end': if (open) { const lib = P.others(st.edit), before = P.objectsOf?.(st.edit); st.edit = P.presetFrom(open.name, open.list, open.objects.length ? open.objects : before); for (const x of lib) if (LIBRARY.includes(x[0])) P.putAny(st.edit, ...x); } open = null; return [];
        case 'value': { const [[id, at, v]] = m.list; if (at === 0) { putGlobal(st.globals, id, v); return []; } const b = P.BLOCKS.find((x) => x.type === id && x.at === at), p = P.by.get(`${id}@${at}`); if (b) { P.setType(st.edit, b, v); if (b.cab) P.putAny(st.edit, P.CAB, b.cab, 576); M.simTouch?.(P, st.edit, id, at); return P.settingsOf(st.edit).filter((x) => x[1] === at && x[0] !== id).map((x) => tell(...x)); } if (p?.row.assign) p.set(st.edit, v); else P.putAny(st.edit, id, at, v); M.simTouch?.(P, st.edit, id, at); return []; }
        case 'move': if (m.toBank === EDIT) { if (!bank(m.bank)?.[m.n]) return no(); st.edit = Uint8Array.from(bank(m.bank)[m.n]); return [answer(0x7e)]; } if (m.bank !== EDIT || m.toBank !== USER || m.to >= USERS) return no(); st.user[m.to] = P.setName(Uint8Array.from(st.edit), m.name || P.nameOf(st.edit)); if (m.name) P.setName(st.edit, m.name); return [answer(0x7e)];
        default: return [];
      }
    } }; return sim;
  }

  const def = {
    // the user agreed to this thank-you on 2026-12-29, for the seven RP units, the GNX4 and the GNX3000
    ...(M.credits === false ? {} : { credits: { text: 'The gdigi project published notes on the messages of this unit. We used them for reference and checking only; no code was copied. Thanks to its authors.', link: 'gdigi', href: 'https://github.com/desowin/gdigi' } }),
    fromDocs: true, sysex: { manufacturer: [0, 0, 0x10], model: PRODUCT, deviceIdDefault: 0 }, identity: false, deviceId: false, keyboard: false, minGap: 2, gapAfter, describe, isOwn: (b) => isOurs(b), isRequest: (b) => { const m = parse(b); return !!m && /^ask/.test(m.what); }, recognise: (raw) => ['start', 'list', 'end', 'move', 'value', 'globals', ...(SECTIONS ? ['object'] : []), ...(HIDDEN ? ['rename'] : [])].includes(parse(raw)?.what), refusal: (raw) => (parse(raw)?.what === 'no' ? `the ${MODEL} did not accept the message` : null),
    objects: [presetObject, ...(M.pages?.({ readAgain, session }) ?? []), settingsObject], simulate, completeDump: (g) => partsDump(g, dumpSpec(g)), missingParts: (g, entry) => partsDump(g, dumpSpec(g), entry), completeDumpTitle: 'Read the settings and the user presets and save them in the Branch Library', skipOnSend, rewriteOnSend, libraryItems, sendQuestion, beforeWrite, afterSend,
    unitSetup: M.unitSetup ?? [{ name: 'Connection', value: 'USB cable to the computer', where: 'On the back. The unit has no MIDI sockets', need: 'everything.', required: true }, { name: 'Other editors', value: 'Closed', where: 'On the computer: DigiTech X-Edit', need: 'answers to this editor.' }],
    coverage: M.coverage ?? `Edits the effects, the amp${HIDDEN ? ' and' : ','} the pedal${HIDDEN ? '' : ' and the names of the presets'}, stores the ${USERS} user presets with a copy of what they replace, and changes the settings. Built from the notes of the gdigi project and the owner's manual, not checked on a unit. Values that the sources do not explain stay as they are. The tone and effects libraries are chosen on the unit.${HIDDEN ? ' The unit shows no names: a name stays in the editor.' : ''}`,
    midiNotes: M.midiNotes ?? [
      `USB only. SysEx F0 00 00 10 <device> 5E ${hexed} <command> <packed data> <checksum> F7. The checksum is the XOR of all bytes after F0. Before every seven data bytes comes a byte with their top bits, the first byte in bit 6.`, `01: who are you, sent to 7F 7F 7F. 02: the answer with device, family (5E) and product (${hexed}).`,
      '41 <number, 2 bytes> <block> <value>: one setting, both ways; 40 asks for it. A value above 127 comes as 80h + count and its bytes.', '2A <bank> <place>: ask for a preset, answered by 2B (name), 2D (the list of its settings) and 2C (end). Bank 0 factory, 1 user, 4 with place 0 is what plays.',
      '39 <from bank, place> <to bank, place> <name> 00 01: loads a preset (to 4, 0) or stores what plays (to bank 1). 21: ask for the names of a bank.', 'The editor never sends 57 (delete), a full dump, or a tone or effects library number.',
    ],
  };
  const _test = { session, msg, wrap, parse, whole, storeMessages, loadMessage, valueMessage, readPlace, readEdit, writes, putBack, dumpSpec, gapAfter, wrong, demo, G, sent };
  return { def, simulate, slotName, _test };
}
