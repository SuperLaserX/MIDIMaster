// Viscount Legend, Legend Live, Legend Solo and Legend Exp: the editor. Messages and values are from the units' own program (1.09); see docs/devices/viscount-legend.md.
import { startTransfer } from '../generic/dumpjob.js';
import { UNITS, typeName, range, panelParams, initPanel, controllerAt, offsetOf, AT, PANEL_SIZE, COUNT, SOUND_SIZE, SOUND_PARAMS,  allowed, cleanSound, real, putReal, initSound, functionParams, initFunctions, FUNCTIONS, MODEL, USB_MODE } from './viscount-legend-params.js';
import { translator } from './viscount-legend-translate.js';

const H = [0xf0, 0x31, 0x1e], END = 0xf7, u8 = (a) => Uint8Array.from(a), msg = (...b) => u8([...H, ...b, END]), flat = (msgs) => u8(msgs.flatMap((m) => Array.from(m)));
export const OP = { value: 1, fn: 2, store: 3, ask: 4, done: 5, link: 6, hello: 7, name: 9 }, ASK = { names: 0x7c, values: 0x7d, functions: 0x7e };
export const OPEN = msg(OP.link, 1), STORE = msg(OP.store, 3), ask = (what) => msg(OP.ask, what), IDENTITY = u8([0xf0, 0x7e, 0x7f, 6, 1, END]);
const view = new DataView(new ArrayBuffer(4));
export function valueMessage(i, v) { view.setFloat32(0, v); const n = view.getUint32(0); return msg(OP.value, i & 127, i >> 7, n & 127, n >>> 7 & 127, n >>> 14 & 127, n >>> 21 & 127, n >>> 28); }
const valueOf = (b) => { view.setUint32(0, (b[0] | b[1] << 7 | b[2] << 14 | b[3] << 21 | b[4] << 28) >>> 0); return view.getFloat32(0); };
export const functionMessage = (i, v) => msg(OP.fn, i, v);
export const parseIdentity = (b) => (b?.length === 15 && b[1] === 0x7e && b[3] === 6 && b[4] === 2 && b[5] === 0x31 && b[6] === 0x1e ? { type: b[7], version: `${b[b.length - 3]}.${String(b[b.length - 2]).padStart(2, '0')}` } : null);
export const isOurs = (b) => b?.length > 5 && H.every((v, i) => b[i] === v) && b[b.length - 1] === END && Array.prototype.every.call(b.slice(1, -1), (v) => v < 128);
/** {what, ...} of a message of the unit or of the editor; "other" is all that the editor does not use. */
export function parse(raw) {
  if (!isOurs(raw)) return null; const op = raw[3], a = raw.slice(4, -1);
  if (op === OP.value && a.length === 7) return { what: 'value', i: a[0] | a[1] << 7, v: valueOf(a.slice(2)) }; if (op === OP.fn && a.length === 2) return { what: 'function', i: a[0], v: a[1] };
  if (op === OP.done && a.length === 1) return { what: 'done', of: a[0] }; if (op === OP.name && a.length > 1) return { what: 'name', i: a[0], text: String.fromCharCode(...a.slice(1)).replace(/[^ -~]/g, '').trim() };
  if (op === OP.hello && a.length > 1) return { what: 'hello', type: a[0] }; if (op === OP.ask && a.length === 1 && Object.values(ASK).includes(a[0])) return { what: 'ask', of: a[0] };
  if (op === OP.link && a.length === 1 && a[0] < 2) return { what: 'link', on: a[0] }; if (op === OP.store && a.length === 1 && a[0] === 3) return { what: 'store' }; return { what: 'other', op };
}
const TOP = range(FUNCTIONS).map((i) => (i === MODEL ? 5 : 1)), DAMAGED = 'values that the unit does not have';
/** Why a message is not for this unit, or null. The unit takes any number for a setting, so the editor looks at each. */
export function refused(raw) {
  if (raw?.[0] !== 0xf0) return null; if (raw[1] === 0x7d) return 'messages between the parts of the unit'; if (raw[1] === 0x7e) return raw.length === 6 && raw[3] === 6 && raw[4] === 1 ? null : 'file transfer messages';
  if (raw[1] !== 0x31) return null; const m = parse(raw); if (!m || m.what === 'other') return 'messages that the editor never sends';
  if (m.what === 'value') return allowed(m.i, m.v) ? null : DAMAGED; if (m.what === 'function') return m.i < FUNCTIONS && m.v <= TOP[m.i] ? null : DAMAGED; return null;
}
export const soundMessages = (d0) => { const d = cleanSound(d0); return range(COUNT).map((i) => valueMessage(i, real(d, i))); };
/** The program waits 20 ms after each setting that it gives to its sound processor; a drum speed makes it give three. */
const gapAfter = (b) => { if (b[0] !== 0xf0) return b[1] === 25 ? 20 : 0; return b[1] === 0x31 && b[3] === OP.value ? (b[4] === 50 || b[4] === 51 ? 62 : 22) : 0; };
const describe = (raw) => { const m = parse(raw); if (!m) return null; return `Legend ${{ value: `sound setting ${m.i}`, function: `function ${m.i}`, done: 'end of an answer', name: `organ model name: ${m.text}`, hello: 'answer to the editor', ask: 'request', link: m.on ? 'editor opens' : 'editor closes', store: 'store', other: `message ${m.op}` }[m.what]}`; };

export function makeDef(id) {
  const U = UNITS[id], NAME = U.name, fns = functionParams(U), takes = (i) => i === MODEL || fns.some((p) => p.index === i);
  // ---------------------------------------------------------------- what the editor knows of the unit, for one connection
  const unit = { who: null, names: null, start: null, functions: null }; let session; const forget = () => Object.assign(unit, { who: null, names: null, start: null, functions: null }), watched = new WeakSet();
  const same = (ctx) => { if (ctx && ctx.loaded !== session) { session = ctx.loaded; forget(); } return unit; };
  const NO_ANSWER = `No answer. Connect [USB TO HOST] of the ${NAME} to the computer, and choose its USB port here.`;
  async function ready(api) {
    same(api.ctx); if (api.g.transport?.on && !watched.has(api.g)) { watched.add(api.g); const off = api.g.transport.on('connection', forget); api.g.on?.('destroyed', () => { forget(); off?.(); }); }
    let who = unit.who; for (let k = 0; k < 2 && !who; k++) { try { const r = await api.g.client.request(IDENTITY, { match: (_m, raw) => !!parseIdentity(raw), timeout: 1200 }); who = parseIdentity(r.raw ?? r); } catch (err) { if (err?.cancelled) throw err; } }
    if (!who) throw new Error(NO_ANSWER); if (who.type !== U.type) throw new Error(`This is a ${typeName(who.type)}. Choose that editor.`);
    try { await api.g.client.request(OPEN, { match: (_m, raw) => parse(raw)?.what === 'hello', timeout: 1200 }); } catch (err) { if (err?.cancelled) throw err; unit.who = null; throw new Error(NO_ANSWER); }
    unit.who = who; return who;
  }
  /** Ask, and take what comes until the unit says that it is the end. */
  async function gather(api, what, count, ok) {
    for (let k = 0; k < 2; k++) {
      const got = new Map(); let end = false;
      try { await api.g.client.request(ask(what), { timeout: 1500, quiet: 1500, match: () => false, complete: () => end, collect: (_m, raw) => { const m = parse(raw); if (!m) return false; if (m.what === 'done' && m.of === what) { end = true; return true; } if (!ok(m)) return false; got.set(m.i, m.v ?? m.text); return true; } }); } catch (err) { if (err?.cancelled) throw err; continue; }
      if (got.size >= count) return got;
    }
    throw new Error(`${NO_ANSWER} Or read again.`);
  }
  async function readSound(api) { await ready(api); const got = await gather(api, ASK.values, COUNT, (m) => m.what === 'value' && m.i < COUNT), d = new Uint8Array(SOUND_SIZE); for (const [i, v] of got) putReal(d, i, v); unit.start ??= d.slice(); return d; }
  async function readFunctions(api) { await ready(api); const got = await gather(api, ASK.functions, FUNCTIONS, (m) => m.what === 'function' && m.i < FUNCTIONS), d = new Uint8Array(FUNCTIONS); for (const [i, v] of got) d[i] = v; unit.functions ??= d.slice(); return d; }
  async function readNames(api) { if (unit.names) return; try { const got = await gather(api, ASK.names, 0, (m) => m.what === 'name' && m.i > 2 && m.i < 6); unit.names = Object.fromEntries(got); } catch (err) { if (err?.cancelled) throw err; unit.names = {}; } }

  /** The panel tells the three main organ models only, so the model comes from the functions.
   *  Controller 119 makes the unit send its whole panel; the last part of it is the Tone control setting. It does so with USB MIDI on Sequencer only. */
  function listen(api) {
    const d = initPanel(); let n = 0, timer, off; const wait = new Promise((ok, no) => {
      const over = () => { off?.(); if (n > 30) ok(d); else no(new Error(`The ${NAME} did not send its panel. Release [TRANSPOSE SELECT] and read again.`)); };
      timer = setTimeout(over, 1500); off = api.g.transport.on('midi', (raw) => { const next = hear(raw, d); if (!next) return; n++; d.set(next); clearTimeout(timer); timer = setTimeout(over, 250); });
    });
    return wait;
  }
  async function readPanel(api) {
    await ready(api); await readNames(api); if (U.type === 6) throw new Error(`The ${NAME} cannot send its panel. Press Send to give it this page.`);
    const f = await readFunctions(api), was = f[USB_MODE]; if (!was) await api.g.client.send(functionMessage(USB_MODE, 1));
    try { const got = listen(api); await api.g.client.send(u8([0xb0, 119, 0])); const d = await got; d[offsetOf(0, 22)] = f[MODEL]; return d; } finally { if (!was) await api.g.client.send(functionMessage(USB_MODE, 0)); }
  }
  /** One message of the unit in the panel page, or null. */
  function hear(raw, d) {
    const m = raw[0] === 0xf0 ? parse(raw) : null, ch = raw[0] & 15; let i = -1, v = raw[2];
    if (m) { if (m.what !== 'function' || m.i !== MODEL) return null; i = offsetOf(0, 22); v = m.v; } else if ((raw[0] & 0xf0) === 0xb0) i = offsetOf(ch, raw[1]);
    if (i < 0 || v > 127) return null; const o = u8(d); o[i] = v; return o;
  }

  // ---------------------------------------------------------------- the panel
  const params = panelParams(U, () => unit.names), used = new Set(params.map((p) => p.at)), { toCommon, fromCommon } = translator(U);
  /** The unit takes the exact numbers of its lists only. */
  const exact = new Map(params.filter((p) => p.exact).map((p) => [p.at, p.exact])), one = (d, i) => { const c = controllerAt(i); return u8([0xb0 | c.ch, c.cc, exact.get(i)?.(d[i]) ?? d[i]]); }, whole = (d) => range(PANEL_SIZE).filter((i) => used.has(i)).map((i) => one(d, i));
  const panel = {
    key: 'panel', page: 'Panel', navGroup: 'sounds', icon: '♫', label: 'Panel', size: PANEL_SIZE, init: initPanel, params, cols: 4, category: () => 'organ', name: () => '', toCommon, fromCommon,
    layout: [{ group: 'Drawbars', wide: true, rows: [{ label: 'Upper', keys: range(9).map((i) => `u${i}`) }, { label: 'Lower', keys: range(9).map((i) => `l${i}`) }, { label: 'Pedals', keys: ['p0', 'p1'] }] }, ...[...new Set(params.map((p) => p.group))].slice(1).map((group) => ({ group }))],
    groupInfo: U.presets ? { 'Drawbar sets': { note: 'A new choice takes the drawbars of the unit. Get from device shows them.' } } : {},
    note: U.type === 6 ? 'Changes play at once. This unit cannot send its panel. The page starts with values of this editor.' : 'Changes play at once and are not stored. Get from device sets the sound back to the positions of the real panel. Presets are stored on the unit only.',
    ...(U.type === 6 ? {} : { fetch: readPanel }), receive: (raw, d) => (d ? hear(raw, d) : null), sendParam: (p, _v, d) => one(d, p.at),
    sendAll: { label: 'Send', memory: false, title: 'Send the whole panel: it plays at once', build: whole }, toSyx: null,
    actions: [{ label: 'Sound off', title: 'Stops notes that hang', run: async (api) => { for (const c of [0, 1, 2]) await api.g.client.send(u8([0xb0 | c, 123, 0])); } }],
  };

  // ---------------------------------------------------------------- the sound settings and the functions
  async function keep(g, name, msgs, notes) { if (!g.host?.library?.put) return; await g.host.library.put({ device: g.entry.id, name, bytes: flat(msgs), kind: 'sysex', notes: `${NAME}, ${new Date().toLocaleString()}: ${notes}` }); g.emit?.('library'); }
  const functionMessages = (d) => range(FUNCTIONS).filter(takes).map((i) => functionMessage(i, Math.min(TOP[i], d[i])));
  const store = {
    label: 'Store', sends: true, title: 'Keep the sound settings and the functions after power off',
    run: async (api) => {
      await ready(api); const start = unit.start, fn = unit.functions; if (!start) await readSound(api); if (!fn) await readFunctions(api);
      if (!(await api.confirm('Store', `Store the sound settings and functions that the ${NAME} has now? This replaces the stored ones.`, 'Store'))) return false;
      await keep(api.g, 'Settings before a store', [...soundMessages(unit.start), ...functionMessages(unit.functions)], 'the settings as the editor first read them. Send it, then press Store to put them back.');
      await api.g.client.request(STORE, { match: (_m, raw) => { const m = parse(raw); return m?.what === 'done' && m.of === 3; }, timeout: 4000 }); unit.start = await readSound(api); unit.functions = await readFunctions(api); api.toast('Stored.', 'good', 3000); return true;
    },
  };
  const page = { navGroup: 'settings', mainlib: false, generator: false, name: () => '', actions: [store] };
  const sound = {
    ...page, key: 'sound', page: 'Sound settings', icon: '⚙', label: 'Sound settings', size: SOUND_SIZE, init: initSound, params: SOUND_PARAMS, cols: 4, sections: [{ key: 'organ', label: 'Organ' }, { key: 'effects', label: 'Effects' }, { key: 'rotary', label: 'Rotary' }], layout: [...new Set(SOUND_PARAMS.map((p) => p.group))].map((group) => ({ group })), groupInfo: {},
    note: 'Changes play at once, for all sounds. Store keeps them after power off, but not the Tone control.', fetch: readSound,
    receive: (raw, d) => { const m = parse(raw); if (!d || m?.what !== 'value' || m.i >= COUNT || !Number.isFinite(m.v)) return null; const o = u8(d); putReal(o, m.i, m.v); return o; },
    sendParam: (p, _v, d) => { const c = cleanSound(d); return p.ids.map((i) => valueMessage(i, real(c, i))); }, sendAll: { label: 'Send', memory: false, title: 'Send all sound settings: they play at once', build: (d) => [OPEN, ...soundMessages(d)] },
    toSyx: soundMessages, fromSyx: (msgs) => { const d = initSound(); let n = 0; for (const raw of msgs) { const m = parse(raw); if (m?.what === 'value' && m.i < COUNT) { putReal(d, m.i, m.v); n++; } } return n ? cleanSound(d) : null; },
  };
  const functions = {
    ...page, key: 'functions', page: 'Functions', icon: '☰', label: 'Functions', size: FUNCTIONS, init: initFunctions, params: fns, cols: 3, layout: ['Sound', 'Pedals', 'MIDI'].map((group) => ({ group })), groupInfo: {}, note: 'Changes work at once. Store keeps them after power off.', fetch: readFunctions,
    receive: (raw, d) => { const m = parse(raw); if (!d || m?.what !== 'function' || m.i >= FUNCTIONS) return null; const o = u8(d); o[m.i] = m.v; return o; },
    sendParam: (p, _v, d) => functionMessage(p.index, d[p.index]), sendAll: { label: 'Send', memory: false, title: 'Send all functions: they work at once', build: (d) => [OPEN, ...functionMessages(d)] },
    toSyx: functionMessages, fromSyx: (msgs) => { const d = initFunctions(); let n = 0; for (const raw of msgs) { const m = parse(raw); if (m?.what === 'function' && m.i < FUNCTIONS) { d[m.i] = Math.min(TOP[m.i], m.v); n++; } } return n ? d : null; },
  };

  // ---------------------------------------------------------------- simulator, files
  /** A unit for demo mode and the tests, by the rules of its program. */
  function simulate() {
    const st = { real: initPanel(), panel: initPanel(), sound: initSound(), functions: initFunctions(), stored: null, open: false }; st.real[AT.upper] = U.sets ? 11 : 0; const tone = () => valueMessage(5, real(st.sound, 5));
    const names = ['Demo A', 'Demo B', 'Demo C'];
    return {
      state: st,
      handle(b) {
        if (b.length === 6 && b[1] === 0x7e && b[3] === 6) return [u8([0xf0, 0x7e, 0, 6, 2, 0x31, 0x1e, U.type, 0, 0, 1, 0, 0, 9, END])];
        const s = b[0] & 0xf0, ch = b[0] & 15; if (s === 0xb0) {
          if (b[1] === 119 && !ch) { if (U.type === 6 || !st.functions[USB_MODE]) return []; st.panel = st.real.slice(); return [...whole(st.panel), tone()]; }
          if (b[1] === 25 && !U.presets) return []; const i = offsetOf(ch, b[1]); if (i < 0) return []; if (b[1] === 22) { if (b[2] > 5) return []; st.functions[MODEL] = b[2]; } st.panel[i] = b[2]; return b[1] === 22 && st.open ? [functionMessage(MODEL, b[2])] : [];
        }
        const m = b[0] === 0xf0 ? parse(b) : null; if (!m) return []; if (m.what === 'link') { st.open = !!m.on; return m.on ? [msg(OP.hello, U.type, 0, 1, 0, 0, 9)] : []; } if (!st.open) return [];
        if (m.what === 'value') { if (m.i < COUNT) putReal(st.sound, m.i, m.v); return []; } if (m.what === 'function') { if (takes(m.i)) st.functions[m.i] = Math.min(TOP[m.i], m.v); return []; }
        if (m.what === 'store') { st.stored = { sound: st.sound.slice(), functions: st.functions.slice() }; return [msg(OP.done, 3)]; }
        if (m.what === 'ask') return [...(m.of === ASK.values ? range(COUNT).map((i) => valueMessage(i, real(st.sound, i))) : m.of === ASK.functions ? range(FUNCTIONS).map((i) => functionMessage(i, st.functions[i])) : names.map((t, i) => msg(OP.name, 3 + i, ...[...t].map((c) => c.charCodeAt(0))))), msg(OP.done, m.of)]; return [];
      },
    };
  }
  function libraryItems(msgs) {
    const own = msgs.map((raw) => [raw, parse(raw)]), of = (what) => own.filter(([, m]) => m?.what === what).map(([raw]) => raw), out = [], v = of('value'), f = of('function');
    if (v.length) { const data = sound.fromSyx(v); out.push({ key: 'sound', label: 'Sound settings', name: '', object: 'sound', data, msgs: soundMessages(data) }); } if (f.length && fns.length) { const data = functions.fromSyx(f); out.push({ key: 'functions', label: 'Functions', name: '', object: 'functions', data, msgs: functionMessages(data) }); }
    own.filter(([, m]) => !m).forEach(([raw], i) => out.push({ key: `x${i}`, label: 'Other message', name: '', object: null, msgs: [u8(raw)] })); return out;
  }
  /** A file is sent to an open unit only, and each setting once. */
  function tidySend(msgs) {
    const last = new Map(), rest = []; for (const raw of msgs) { if (refused(raw)) continue; const m = parse(raw); if (m?.what === 'value' || m?.what === 'function') last.set(`${m.what}${m.i}`, raw); else if (m?.what !== 'link') rest.push(raw); }
    const mine = [...last.values()]; return mine.length ? [OPEN, ...rest, ...mine] : rest;
  }
  const completeDump = (g) => startTransfer(g, {
    title: 'Complete dump', text: 'The sound settings and the functions. The presets cannot be read as a whole.', direction: 'read', exclusive: false, hold: false, done: (t) => `${NAME} read (${t}): the settings are in the Branch Library.`,
    run: async (io) => { const api = { g, ctx: g.ctx }, s = soundMessages(await readSound(api)); io.progress(1, 2, 'Sound settings'); const f = fns.length ? functionMessages(await readFunctions(api)) : [], all = [...s, ...f]; await keep(g, `Settings ${new Date().toLocaleString()}`, all, 'the sound settings and the functions. Send it to put them back, then press Store.'); io.progress(2, 2, 'Saved'); return flat(all).length; },
  });

  const def = {
    unitSetup: [
      { name: 'Connection', value: 'USB TO HOST', where: 'On the back.', need: 'reading and the sound settings.', required: true, more: 'This editor was checked over USB. Reading and settings through the MIDI sockets are not tried.' },
      ...(U.type === 6 ? [] : [{ name: 'USB MIDI', value: 'Sequencer', where: 'Functions page of this editor.', need: 'showing panel moves here.', more: 'To read the panel, the editor sets it by itself for a moment.' }]),
    ],
    coverage: `Edits the whole panel of the ${NAME} live${U.type === 6 ? '' : ', both ways'}: drawbars, percussion, vibrato, overdrive, reverb and rotary speaker. Also 85 sound settings${fns.length ? ' and the additional functions' : ''}, read, changed live and stored. ${U.presets ? 'The presets are stored on the unit only. ' : ''}Checked over USB with its operating system 1.09 in an emulator, not on hardware.`,
    sysex: { manufacturer: 0x31, model: 0x1e }, deviceId: false, channel: false, sds: false, minGap: 2, gapAfter, describe, recognise: (b) => { const m = parse(b); return !!m && m.what !== 'other' && !(m.what === 'name' && (m.i < 3 || m.i > 5)); }, isOwn: isOurs, isRequest: (raw) => ['ask', 'link'].includes(parse(raw)?.what), neverSend: refused, skipOnSend: refused, tidySend,
    completeDump, completeDumpTitle: 'Read the sound settings and the functions and save them in the Branch Library', simulate, libraryItems, objects: [panel, sound, ...(fns.length ? [functions] : [])],
    midiNotes: [
      'Upper manual: channel 1. Lower manual: channel 2. Pedals: channel 3. These do not change.', 'Controllers 12-20 are the nine drawbars, on channels 1 and 2; 12 and 13 on channel 3 are the pedals.',
      ...(U.type === 6 ? [] : ['Controller 119 on channel 1 makes the unit send its whole panel over USB, with USB MIDI on Sequencer. It then plays the positions of the real panel.']),
      'SysEx F0 31 1E <command> <data> F7. 06 01 opens the unit for an editor, 06 00 closes it. A closed unit takes no other command.', '01 <number, 2 bytes> <value, 5 bytes> is a sound setting: a 32-bit floating-point number in groups of 7 bits, the lowest first. 02 <number> <value> is a function.',
      '04 7D asks for the sound settings, 04 7E for the functions, 04 7C for the names of the organ models. 05 is the end of an answer. 03 03 stores.', 'The editor never sends the commands that reset the unit, write its program or move files.',
    ],
  };
  Object.defineProperty(def, 'inner', { enumerable: false, value: { unit, whole, one, params, readPanel, readSound, readFunctions, functionMessages, store, hear } }); return def;
}
