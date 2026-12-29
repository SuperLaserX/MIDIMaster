// Kawai MP4, MP5, MP8 and MP8II stage pianos (docs/devices/kawai-mp4.md): the definition they share. Read from the operating systems (MP4 2.12,
// MP5 1.15, MP8 2.15 / MP8II 1.15) and
// checked by running them (tools/kawai/mp_machine.mjs, tests/kawai-mp4-emu.test.js), not on hardware.
//
// The unit answers no request. It takes the setup that plays (432 bytes) at any time, so each change goes out as the whole setup, and it sends its
// data from its SYSTEM menu only. It takes no single stored setup or sound: storing one means sending all of them.
import * as F from './kawai-mp-data.js';
import * as P from './kawai-mp-params.js';
import * as T from './kawai-mp-translate.js';

const SOUND5 = T.soundTranslator('mp5'), upTo = (n) => Array.from({ length: n }, (_, i) => i), u8 = (d) => Uint8Array.from(d), chan = (ctx) => (ctx?.channel ?? 0) & 15, none = {};
/** The panel's name of a setup or a sound: 1-1 on the MP4, 1-1-A on the others. */
export const placeOf = (kind, i) => (F.isFive(kind) ? `${(i >> 5) + 1}-${((i >> 2) & 7) + 1}-${'ABCD'[i & 3]}` : `${(i >> 3) + 1}-${(i & 7) + 1}`);

export function makeDef(kind) {
  const five = F.isFive(kind), NAME = kind.toUpperCase(), COUNT = F.COUNT[kind], states = new WeakMap(), PRESS = 'then VALUE UP twice';
  const PAGE = { setup: 'Dump Current', setups: five ? 'Dump All Setup' : 'Dump All', sounds: 'Dump All Sound' }, steps = (what) => `press SYSTEM, MENU to "${PAGE[what]}", ${PRESS}`;
  /** What came from the unit in this session: every setup and every sound, by number. */
  const stateOf = (ctx) => { const key = ctx?.data ?? none; if (!states.has(key)) states.set(key, { setups: [], sounds: [] }); return states.get(key); };
  const keep = (ctx, what, list) => { stateOf(ctx)[what] = list.map(u8); };
  /** Each place plays its own tone: the unit passes over the tone of a stored sound (proven in the emulator). */
  const placed = (what, i, d) => { if (what === 'sounds') { d[8] = F.PANEL.mp5[i] >> 7; d[9] = F.PANEL.mp5[i] & 127; } return d; };
  const allOf = (ctx, what, i, d) => { const have = stateOf(ctx)[what]; if (have.length !== COUNT) throw new Error(`Read all ${what} first: ${steps(what)}.`); const list = have.slice(); list[i] = placed(what, i, u8(d)); stateOf(ctx)[what] = list; return F.buildAll(kind, list, chan(ctx)); };

  // ---------------------------------------------------------------- the dumps that the panel starts
  const heard = { g: null, off: null };
  /** Keeps the stored setups and sounds whenever a dump of them comes. Called from def.status, as that runs when a connection opens. */
  function follow(g) {
    if (heard.g === g) return; heard.off?.(); Object.assign(heard, { g, off: null }); if (!g?.transport?.on) return; const take = F.collector(kind);
    heard.off = g.transport.on('sysex', (raw) => { const r = take(raw); if (!r || r === 'part' || r.what === 'setup') return; keep(g.ctx, r.what, r.list); for (const k of ['object', 'names']) g.emit?.(k, r.what.slice(0, -1)); });
  }
  function listen(api, what) {
    const { g } = api, tr = g.transport; if (!tr?.on) return Promise.reject(new Error('No MIDI input is open.')); if (!tr.sim) api.toast?.(`On the ${NAME}: ${steps(what)}.`, 'info', 20000);
    return new Promise((resolve, reject) => {
      const take = F.collector(kind); let timer, off; const end = (f) => { clearTimeout(timer); off?.(); f(); };
      const wait = (ms) => { clearTimeout(timer); timer = setTimeout(() => end(() => reject(new Error(`Nothing whole arrived. On the ${NAME}: ${steps(what)}.`))), ms); };
      off = tr.on('sysex', (raw) => { const r = take(raw); if (r === 'part') { wait(8000); return; } if (!r) return; if (r.what !== 'setup') keep(g.ctx, r.what, r.list); if (r.what === what) end(() => resolve(r.list)); });
      wait(180000); if (tr.sim?.panel) for (const m of tr.sim.panel(what)) setTimeout(() => tr.emit('sysex', u8(m)), 1);
    });
  }
  const readAll = (what) => ({ label: `Read all ${what}`, title: `Start the dump on the unit: ${steps(what)}`, run: async (api) => { await listen(api, what); api.g.emit?.('names', what.slice(0, -1)); api.toast?.(`All ${COUNT} ${what} read.`, 'good', 3000); } });
  const bankOne = five ? '' : ' Set SYSTEM, "Setup Bank" to 1 first: in another bank the unit damages or ignores them.';
  const slots = (what, name, banks, recall) => ({
    label: what[0].toUpperCase() + what.slice(1), banks: banks.map((b, i) => [i, b]), count: COUNT / banks.length, slotLabel: (b, i) => placeOf(kind, b * (COUNT / banks.length) + i), name, scannable: () => false,
    writable: (_b, ctx) => stateOf(ctx)[what].length === COUNT, names: (b, ctx) => { const l = stateOf(ctx)[what], n = COUNT / banks.length; return l.length ? upTo(n).map((i) => name(l[b * n + i])) : null; }, recall,
    cannotRead: (_b, _i, ctx) => (stateOf(ctx)[what].length ? null : `Click "Read all ${what}" first`),
    fetch: async (api, b, i) => { const d = stateOf(api.ctx)[what][b * (COUNT / banks.length) + i]; if (!d) throw new Error(`Click "Read all ${what}" first.`); api.send(recall(b, i, api.ctx)); return u8(d); },
    store: (b, i, ctx, d) => allOf(ctx, what, b * (COUNT / banks.length) + i, d),
    storeQuestion: (b, i, ctx) => { const n = b * (COUNT / banks.length) + i, was = stateOf(ctx)[what][n]; return `Replace ${what.slice(0, -1)} ${placeOf(kind, n)}${was ? ` (${name(was)})` : ''}? The unit takes only all ${COUNT} ${what} at once: the others go back as they were read. Changes made on the unit since then are lost.${what === 'sounds' ? ` The place keeps its own tone, ${F.toneName(kind, F.PANEL.mp5[n])}; only the settings change.` : ''}${bankOne}`; },
    note: `The unit sends its ${what} only from its panel. Click "Read all ${what}" to see names, to edit and to store.`,
  });

  // ---------------------------------------------------------------- the pages
  const nameField = { length: F.NAME_LENGTH, allow: (c) => c >= 32 && c < 127, get: F.nameOf, set: F.putName, help: 'Up to 14 characters: letters, digits and signs' };
  const whole = (d, ctx) => { const out = [F.buildSetup(kind, d, chan(ctx))]; out.sendKey = 'setup'; return out; };
  const ranges = { eq: { bands: [{ type: 'lowshelf', freq: 100, gain: 'eq0' }, { type: 'peak', freq: 500, gain: 'eq1' }, { type: 'peak', freq: 2000, gain: 'eq2' }, { type: 'highshelf', freq: 8000, gain: 'eq3' }], range: 12 } };
  const setup = {
    key: 'setup', page: 'Setup', icon: '♪', label: 'Setup', size: F.SETUP, init: () => F.initSetup(kind), params: P.setupParams(kind), sections: P.SETUP_SECTIONS, cols: 3, name: F.nameOf, nameField,
    groupInfo: { Equalizer: { note: 'The curve is a sketch: the unit does not state its frequencies.', eq: ranges.eq }, 'Tone': { envelope: false } },
    fetchOnOpen: false, readNeedsButton: 'start the dump on the unit', fetch: async (api) => u8((await listen(api, 'setup'))[0]),
    receive: (raw) => { const r = F.collector(kind)(raw); return r && r !== 'part' && r.what === 'setup' ? r.list[0] : null; },
    sendParam: (_p, _v, d, ctx) => whole(d, ctx), sendAll: { label: 'Send', memory: false, title: 'To the setup that plays. Press STORE on the unit to keep it', build: (d, ctx) => whole(d, ctx) },
    note: `Changes are heard at once. To keep them, press STORE on the ${NAME}.`,
    actions: [readAll('setups'), { label: 'Init', title: 'One piano in zone 1', run: async (api) => api.setData(F.initSetup(kind)) }],
    toSyx: (d, ctx) => F.buildSetup(kind, d, chan(ctx)), fromSyx: (msgs) => F.dumpsOf(kind, msgs).find((r) => r.what !== 'sounds')?.list[0] ?? null,
    slots: slots('setups', F.nameOf, five ? ['1 to 4', '5 to 8'] : ['Bank 1'], five ? (b, i, ctx) => [[0xb0 | chan(ctx), 0, 0], [0xb0 | chan(ctx), 32, 2 + b], [0xc0 | chan(ctx), i]] : (_b, i, ctx) => [0xc0 | chan(ctx), 64 + i]),
    toCommon: T.setupToCommon(kind), fromCommon: T.setupFromCommon(kind),
  };
  const sound = five && {
    key: 'sound', page: 'Sound', icon: '◆', label: 'Sound', size: F.SOUND, init: F.initSound, params: P.soundParams(kind), cols: 3, name: T.soundName, fetchOnOpen: false, notLive: true, groupInfo: { Tone: { envelope: false } },
    fetch: async (api) => u8((await listen(api, 'sounds'))[0]), readNeedsButton: 'start the dump on the unit',
    sendAll: { label: 'Listen', memory: false, title: 'Plays this sound as zone 1 of the setup in the unit. Nothing is stored', build: (d, ctx) => whole(P.soundAsSetup(d), ctx) },
    note: 'The 256 sounds of the panel, each with its own settings. A place always plays its own tone. Listen plays the sound without storing it.', actions: [readAll('sounds')],
    toSyx: (d, ctx) => F.buildSetup(kind, P.soundAsSetup(d), chan(ctx)), fromSyx: (msgs) => F.dumpsOf(kind, msgs).find((r) => r.what === 'sounds')?.list[0] ?? null,
    slots: slots('sounds', T.soundName, ['1 to 4', '5 to 8'], (b, i, ctx) => [[0xb0 | chan(ctx), 0, 0], [0xb0 | chan(ctx), 32, b], [0xc0 | chan(ctx), i]]),
    toCommon: SOUND5.toCommon, fromCommon: SOUND5.fromCommon,
  };

  // ---------------------------------------------------------------- demo unit
  function simulate() {
    const make = (name, edit) => { const d = F.putName(F.initSetup(kind), name); edit?.(d); return d; }, by = (k) => setup.params.find((p) => p.key === k), put = (d, k, v) => { const p = by(k); if (p.set) p.set(d, v); else d[p.offset] = v; };
    const own = [make('Demo Piano'), make('Demo Pno+Str', (d) => { put(d, 'z2.on', 1); put(d, 'z2.tone', 128); put(d, 'z2.volume', 70); }), make('Demo Bass/EP', (d) => { put(d, 'z1.tone', 32); put(d, 'z1.low', 60); put(d, 'z2.on', 1); put(d, 'z2.tone', 228); put(d, 'z2.high', 59); })];
    const mem = { setups: upTo(COUNT).map((i) => own[i] ?? make(`Demo ${placeOf(kind, i)}`, (d) => put(d, 'z1.tone', F.PANEL[kind][i]))), sounds: five ? upTo(COUNT).map((i) => { const d = F.initSound(); d[8] = F.PANEL.mp5[i] >> 7; d[9] = F.PANEL.mp5[i] & 127; return d; }) : [] };
    let now = u8(mem.setups[0]), bank = 0; const take = F.collector(kind);
    return {
      mem, now: () => now, panel: (what) => (what === 'setup' ? [F.buildSetup(kind, now)] : F.buildAll(kind, mem[what])),
      handle(raw) {
        const m = Array.from(raw); if (m[0] === 0xf0) { const r = take(m); if (!r) return null; if (r !== 'part') { if (r.what === 'setup') now = u8(r.list[0]); else mem[r.what] = r.list.map(u8); } return []; }
        if ((m[0] & 0xf0) === 0xb0 && m[1] === 32) { bank = m[2]; return []; }
        if ((m[0] & 0xf0) === 0xc0) { const n = five ? (bank > 1 ? (bank - 2) * 128 + m[1] : -1) : m[1] - 64; if (n >= 0) now = u8(mem.setups[n] ?? now); return []; } return null;
      },
    };
  }

  // ---------------------------------------------------------------- the definition
  function libraryItems(msgs) {
    return F.dumpsOf(kind, msgs).flatMap(({ what, list }, k) => list.map((data, i) => (what === 'sounds'
      ? { key: `s${i}`, label: `Sound ${placeOf(kind, i)}`, name: T.soundName(data), object: 'sound', data, msgs: [F.buildSetup(kind, P.soundAsSetup(data))] }
      : { key: what === 'setup' ? `now${k}` : String(i), label: what === 'setup' ? 'Setup' : `Setup ${placeOf(kind, i)}`, name: F.nameOf(data), object: 'setup', data, msgs: [F.buildSetup(kind, data)] })));
  }
  const describe = (raw) => { if (!F.isOwn(kind, raw)) return null; const r = F.collector(kind)(raw); return r === 'part' || raw[3] > 0x21 ? 'Part of a dump' : !r ? 'Not a whole dump' : r.what === 'setup' ? `Setup: ${F.nameOf(r.list[0])}` : `All ${COUNT} ${r.what}`; };
  /** Only whole dumps go, on the channel chosen here: another one makes the unit show an error. */
  const tidySend = (msgs, ctx) => msgs.map((m) => { if (!F.isOwn(kind, m)) return m; const out = Array.from(m); out[2] = chan(ctx); return out; });
  const sendQuestion = (msgs) => { const l = F.dumpsOf(kind, msgs).filter((r) => r.what !== 'setup'); return l.length ? `This replaces all ${COUNT} ${l.map((r) => r.what).join(' and all ')} on the unit.${bankOne}` : null; };
  const skipOnSend = (raw) => (raw[0] !== 0xf0 || raw[1] === 0x7f ? null : F.isOwn(kind, raw) ? (raw[3] < 0x22 && !F.collector(kind)(raw) ? 'not a whole dump' : null) : raw[1] === F.MAKER ? `not a dump of the ${NAME}` : null);
  return {
    coverage: `Edits the setup that plays, live: four zones with sounds, key ranges, tone, effects, pedals and MIDI OUT${five ? '; the 256 sounds' : ''}; names and stores all ${COUNT} setups. The unit sends its data only when you start the dump on its panel. SYSTEM settings have no MIDI message. Checked with its operating system in an emulator, not on hardware.`,
    sysex: { manufacturer: [F.MAKER], deviceIdDefault: 0 }, deviceId: false, identity: false, minGap: 5,
    // after all setups or sounds the unit writes its flash memory
    gapAfter: (b) => (b[0] !== 0xf0 ? 0 : b[3] === 0x21 || (b[3] === 0x23 && b[6] === 0x7b) ? 8000 : b[3] === 0x20 ? 40 : 10),
    unitSetup: [
      { name: 'System Channel', value: 'The MIDI channel selected here', where: 'SYSTEM, MENU to "System Ch".', need: 'everything: dumps on another channel give "Sys.Ch Error".', required: true },
      ...(five ? [{ name: 'Multi-Timbral Mode', value: 'Off', where: 'SYSTEM menu.', need: 'choosing setups and sounds from here.' }]
        : [{ name: 'Setup Bank', value: '1', where: 'SYSTEM, MENU to "Setup Bank" (OS 2.12).', need: 'storing setups.', required: true, more: 'With bank 2 nothing is stored; bank 3 or 4 is filled with garbage. "Dump All" always sends bank 1. Read a setup of another bank with "Dump Current".' }]),
    ],
    status: (g) => { follow(g); return []; },
    isOwn: (raw) => F.isOwn(kind, raw), isRequest: () => false, recognise: (raw) => F.isOwn(kind, raw), describe, libraryItems, tidySend, sendQuestion, skipOnSend,
    panelDump: { text: `SYSTEM, MENU to "${PAGE.setups}", ${PRESS}`, quiet: 6000, expect: five ? null : 1 },
    midiNotes: [
      five ? 'Bank select LSB 0 and 1 with a program change choose a sound, 2 and 3 a setup.' : 'Program changes 1 to 64 choose a sound, 65 to 128 a setup.',
      `The ${NAME} takes a whole setup in about 0.15 seconds, so changes made here follow each other closely.`, ...(five ? ['With SYSTEM, "Dump Mode" on Divide the dumps come in small parts. Both ways are read here.'] : []),
    ],
    simulate, objects: [setup, sound].filter(Boolean), _test: { stateOf, follow, listen, keep },
  };
}
