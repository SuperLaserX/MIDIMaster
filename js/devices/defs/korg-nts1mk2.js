// Korg NTS-1 digital kit mkII: one voice, three effects, a sequencer of 8 steps, an arpeggiator, and slots for own oscillators and effects.
// It holds one program, the one that plays. Made from Korg's MIDI implementation 1.00 and owner's manual; its system program was not at hand (docs/devices/korg-nts1mk2.md).
//   A knob goes as control changes with its exact value. The types with their edit menus, the sequencer and the name go in the whole program:
//   it names a type outright, while the controller for a type counts through a list whose length depends on the loaded units. After a new type the
//   program is read again.
import * as D from './korg-nts1mk2-data.js';
import { pack, unpack } from './korg-ms2000.js';
import { korgRefusal } from './korg-refusal.js';
import { readParam, formatParam } from '../../core/model/memmap.js';
import { PLATFORMS } from './korg-logue-units2.js';
import { crc32, unitsEntry } from './korg-logue-units.js';
import { unitDump } from './korg-logue-dump.js';
import { LOAD, KINDS, kindOf, logueUnits2, simulatedUnits2, slotLabel } from './korg-logue-load2.js';
import { mk2Sim } from './korg-nts1mk2-sim.js';
import { toCommon, fromCommon } from './korg-nts1mk2-translate.js';

const { NAME, PRODUCT } = D, READ = ['sysex', 'reply'], ch = (ctx) => (ctx?.channel ?? 0) & 15, FN = { programReq: 0x10, globalReq: 0x0e, program: 0x40, global: 0x51, changed: 0x7e };
export const message = (channel, fn, ...x) => Uint8Array.from([0xf0, 0x42, 0x30 | channel, 0, 1, PRODUCT, fn, ...x, 0xf7]);
const isOwn = (b) => b?.[0] === 0xf0 && b[1] === 0x42 && (b[2] & 0xf0) === 0x30 && b[3] === 0 && b[4] === 1 && b[5] === PRODUCT && b[b.length - 1] === 0xf7;
const dataOf = (raw, fn, good) => { if (!isOwn(raw) || raw[6] !== fn) return null; const d = Uint8Array.from(unpack(Uint8Array.from(raw).subarray(7, -1))); return good(d) ? d : null; };
const programOf = (raw) => dataOf(raw, FN.program, D.isProgram), globalOf = (raw) => dataOf(raw, FN.global, D.isGlobal);
const M = { program: (c, d) => message(c, FN.program, ...pack(d)), global: (c, d) => message(c, FN.global, ...pack(d)), programReq: (c) => message(c, FN.programReq), globalReq: (c) => message(c, FN.globalReq) };

let before = Promise.resolve(); const inTurn = (run) => { const mine = before.then(run); before = mine.catch(() => {}); return mine; };
const UNITS = logueUnits2({ name: NAME, product: PRODUCT, P: PLATFORMS.nts1mkii, message, slotOf: D.slotOf, inTurn });
async function read(api, bytes, take) {
  let failed; for (let i = 0; i < 3; i++) { let d = null; try { await api.g.client.request(bytes, { timeout: 2500, match: (_m, raw) => !!(d = take(Uint8Array.from(raw))) }); return d; } catch (err) { failed = err; } } throw failed;
}
const firstOf = (take) => (msgs) => { for (const r of msgs) { const d = take(r); if (d) return d; } return null; };
async function names(api) {
  let found; try { found = await UNITS.readNames(api.g, ch(api.ctx)); } catch (err) { api.g.error?.(err, 'Read user units'); return; } if (!found) return;
  api.refresh?.(); const n = Object.values(found).reduce((s, k) => s + Object.keys(k).length, 0); api.toast?.(n ? `${n} user oscillators and effects found. The lists show their names.` : 'No user oscillators or effects are loaded.', n ? 'good' : 'info');
}

// ---------------------------------------------------------------- program
const whole = (d, ctx) => Object.assign([M.program(ch(ctx), d)], { sendKey: 'program:whole' }), cc = (ctx, l) => l.map((x) => Uint8Array.from([0xb0 | ch(ctx), ...x])), follow = D.decoder();
const show = (api, d, text) => { api.setData(d); api.send(whole(d, api.ctx)); if (text) api.toast(text, 'info', 5000); };
const FILE = '.nts1mkiiprog', part = (key, label, ...groups) => ({ key, label, test: (p) => groups.includes(p.group) });
const program = {
  key: 'program', page: 'Program', label: 'Program', icon: '◆', size: D.SIZE, cols: 3, autoLoad: true, needs: READ, params: D.PROGRAM, init: () => D.initProgram(),
  sections: [{ key: 'sound', label: 'Panel' }, { key: 'edit', label: 'Edit menu' }, { key: 'seq', label: 'Sequencer' }],
  note: `The program that plays now; the ${NAME} holds no others, so keep yours in the library. Knobs play live. Types, their edit menus, steps and the name go as a whole program.`,
  groupInfo: {
    Steps: { wide: true, pattern: D.stepsGrid, note: 'What each of the 8 steps does, with its note, velocity and length.' },
    ...Object.fromEntries(['Oscillator', 'Mod Effect', 'Delay', 'Reverb'].map((x) => [`${x} Settings`, { note: 'The edit menu of the type. Read user units shows the names for your own units.' }])),
  },
  generator: { parts: [part('osc', 'Oscillator', 'Oscillator'), part('filter', 'Filter', 'Filter'), part('eg', 'EG', 'EG'), part('fx', 'Effects', 'Mod Effect', 'Delay', 'Reverb')], exclude: (p) => p.section !== 'sound' },
  name: D.nameAt, setName: D.setName, nameField: { ...D.nameField, send: (d, ctx) => whole(d, ctx) },
  fetch: (api) => inTurn(() => read(api, M.programReq(ch(api.ctx)), programOf)),
  sendParam: (p, v, d, ctx) => { const l = D.messagesFor(p, v); return l ? cc(ctx, l) : p.kind ? [M.program(ch(ctx), d), M.programReq(ch(ctx))] : whole(d, ctx); },
  receive: (raw, d, ctx) => {
    const x = programOf(raw); if (x) return x; if ((raw[0] & 0xf0) !== 0xb0 || (raw[0] & 15) !== ch(ctx)) return null;
    const hit = follow(raw[1], raw[2], d, ctx); if (!hit || readParam(d, hit.p) === hit.v) return null; const y = Uint8Array.from(d); D.put(y, hit.p.key, hit.v); return y;
  },
  sendAll: { label: 'Send', needs: 'sysex', title: 'Send the whole program; it plays at once', build: whole, memory: false },
  toSyx: (d, ctx) => M.program(ch(ctx), d), fromSyx: firstOf(programOf),
  actions: [
    { label: 'Init', needs: 'sysex', title: 'A plain program', run: (api) => show(api, D.initProgram()) },
    { label: 'Open file', title: `A ${FILE} file. It is sent to the unit`, needs: 'sysex', run: async (api) => { const { pickFiles } = await import('../../core/ui/dom.js'), [f] = (await pickFiles(FILE, false)) || []; if (!f) return; const d = new Uint8Array(await f.arrayBuffer()); if (D.isProgram(d)) show(api, d); else api.toast(`Not a program of the ${NAME}.`, 'warn', 5000); } },
    { label: 'Save file', title: `This program as a ${FILE} file`, run: async (api) => { const { downloadBlob, safeFileName } = await import('../../core/ui/dom.js'); downloadBlob(api.data, `${safeFileName(D.nameAt(api.data) || 'Program')}${FILE}`, 'application/octet-stream'); } },
    { label: 'Read user units', needs: READ, title: 'The lists then show your own oscillators and effects, and the knobs the names of their settings. It changes nothing.', run: names },
  ],
  toCommon, fromCommon,
};

/** A program file as the Branch Library keeps it. */
const fileKind = {
  kind: 'korg-nts1mk2-file', label: `${NAME} program file`, accept: FILE, ext: FILE,
  identify: (raw, name) => { const d = raw instanceof Uint8Array ? raw : new Uint8Array(raw); return D.isProgram(d) ? { name: D.nameAt(d) || 'Program', notes: `${NAME} program, from ${name || 'a file'}` } : null; },
  actions: [{ label: 'Open', title: 'Into the Program page, and to the unit when it is connected', run: (api, e) => { const d = Uint8Array.from(new Uint8Array(e.bytes)); api.g.setObjectData('program', d); if (api.g.connected) api.send(whole(d, api.ctx)); api.g.nav?.('program'); } }],
  patches: async (b) => { const d = Uint8Array.from(b); return D.isProgram(d) ? [{ object: 'program', name: D.nameAt(d), data: d, tags: [] }] : []; },
};

// ---------------------------------------------------------------- global settings
const globalObj = {
  key: 'global', page: 'Global', label: 'Global', icon: '⚙', size: D.GLOBAL_SIZE, cols: 3, autoLoad: true, mainlib: false, notLive: true, noName: true, generator: false, needs: READ, params: D.GLOBAL, init: D.initGlobal,
  note: 'Changes stay here until Send writes them into the unit. After a new MIDI Channel, select it on the Connect page too.',
  fetch: (api) => inTurn(() => read(api, M.globalReq(ch(api.ctx)), globalOf)),
  sendAll: { label: 'Send', needs: 'sysex', title: 'Write the global settings into the unit', build: (d, ctx) => [M.global(ch(ctx), d)], question: (d) => (d[D.ROUTE] === D.MIDI_ONLY ? 'Write the global settings? MIDI Route is MIDI only: the USB connection of the editor ends until you change it on the unit.' : 'Write the global settings into the unit? They are stored at once.') },
  toSyx: (d, ctx) => M.global(ch(ctx), d), fromSyx: firstOf(globalOf), receive: (raw) => globalOf(raw),
};

// ---------------------------------------------------------------- the definition
const USB = /NTS-?1/i, CAN = ['sysex', 'cc', 'notes', 'reply'];
const WORDS = { 0x0e: 'request global settings', 0x10: 'request program', 0x17: 'version request', 0x18: 'room request', 0x19: 'request a slot', 0x1a: 'request a user unit', 0x47: 'version', 0x48: 'room for user units', 0x49: 'slot', 0x4a: 'user unit', 0x51: 'global settings', 0x7e: 'the program changed', 0x23: 'done', 0x24: 'busy', 0x26: 'not understood' };
function describe(b) {
  if ((b?.[0] & 0xf0) === 0xb0) { const x = D.ofCC(b[1]); return !x ? null : `${NAME} ${x.p.group}: ${x.p.label}${x.low ? ' (low bits)' : x.p.options ? ` ${x.p.kind ? b[2] : formatParam(x.p, Math.min(x.p.options.length - 1, Math.floor(b[2] / Math.floor(128 / x.p.options.length))))}` : ` = ${formatParam(x.p, b[2] << 3)}`}`; }
  if (!isOwn(b)) return null; const p = programOf(b); if (p) return `${NAME} program "${D.nameAt(p)}"`;
  const slot = [0x19, 0x1a, 0x49, 0x4a].includes(b[6]) && kindOf(b[7]) ? `${slotLabel(b[7], b[8])}: ` : ''; return `${NAME} ${slot}${WORDS[b[6]] ?? `message ${b[6].toString(16).toUpperCase()}h`}`;
}
const REQUESTS = new Set([0x0e, 0x10, 0x17, 0x18, 0x19, 0x1a]), step = (label, make, take) => ({ entry: label, label, group: label, bytes: (ctx) => make(ch(ctx)), accept: (raw) => !!take(raw), expect: 1, retry: 2, timeout: 2500, seconds: 0.2 });
const dump = unitDump({ U: UNITS, product: PRODUCT, crc: crc32 });
export default {
  unitName: NAME, deviceId: false, // the channel in a message (3g) is the MIDI channel
  unitSetup: [
    { name: 'MIDI Channel', value: 'the channel selected here', where: 'power on with REVERB held, then the TYPE knob', need: 'everything this editor sends and reads.', required: true },
    { name: 'MIDI RX/short messages', value: 'On', where: 'power on with REVERB held, then the TYPE knob', need: 'knobs that play live.' },
  ],
  coverage: 'Edits the whole program live: the oscillator, filter, EG, three effects with the settings of their types, the 8 steps and the arpeggiator. Edits the global settings. Shows your user oscillators and effects by name, loads, saves and removes them. Made from Korg\'s MIDI implementation, not on hardware.',
  link: ({ output = '', input = '' } = {}) => (USB.test(`${output} ${input}`) ? { key: 'usb', label: `USB (${output || input})`, short: 'USB', can: CAN, note: 'Everything works over USB.' } : { key: 'din', label: `MIDI ("${output || input}")`, short: 'MIDI', can: CAN, note: 'Its MIDI jacks are 3.5 mm TRS, type A. Needs both cables and MIDI Route USB + MIDI. If nothing can be read, use USB.' }),
  ports: { output: USB, input: USB }, minGap: 2, gapAfter: (b) => (isOwn(b) && (b[6] === FN.program || b[6] === FN.global) ? 80 : 0),
  simulate: ({ channel = 0 } = {}) => mk2Sim({ channel, units: (c) => simulatedUnits2({ P: PLATFORMS.nts1mkii, message }, c) }),
  isOwn, recognise: isOwn, isRequest: (b) => isOwn(b) && REQUESTS.has(b[6]), describe, refusal: korgRefusal((raw) => (isOwn(raw) ? raw[6] : undefined), { 0x24: 'it is busy' }),
  identity: (b) => b?.[0] === 0xf0 && b[1] === 0x7e && b[3] === 6 && b[4] === 2 && b[5] === 0x42 && b[6] === PRODUCT && b[7] === 1, describeIdentity: (b) => (b[6] === PRODUCT ? `Korg ${NAME} (${b[12]}.${b[10]})` : null),
  rewriteOnSend: (x, ctx) => { if (!isOwn(x) || (x[2] & 15) === ch(ctx)) return null; const y = Uint8Array.from(x); y[2] = 0x30 | ch(ctx); return [y]; },
  // 4A loads code that the unit runs, 1B removes a unit: only from the page User units, which asks first. 1D and 1E clear or swap many at once.
  skipOnSend: (b) => (b[0] !== 0xf0 || (b[1] === 0x7e && b[3] === 6) ? null : !isOwn(b) ? `not a message of the ${NAME}` : b[6] === LOAD ? 'user units are loaded on the page User units' : REQUESTS.has(b[6]) ? `requests (they ask the ${NAME} for data)` : programOf(b) || globalOf(b) ? null : 'only programs and global settings are sent'),
  connectTasks: [{ label: 'Reading the user units', needs: READ, enabled: (ctx) => !ctx.settings?.logueUnits, run: names }],
  libraryItems: (l) => dump.items(l, (rest) => rest.map((m, i) => { const p = programOf(m), g = p ? null : globalOf(m), d = p ?? g; return { key: String(i), label: p ? 'Program' : g ? 'Global settings' : describe(m) ?? `Message ${i + 1}`, name: p ? D.nameAt(p) : '', ...(d ? { object: p ? 'program' : 'global', data: d } : {}), msgs: [m] }; })),
  objects: [program, globalObj], pages: [unitsEntry(UNITS, 'then take its power off and on, and choose another type.')],
  files: [fileKind],
  readFile: async (_name, bytes) => (D.isProgram(bytes) ? [{ object: 'program', data: Uint8Array.from(bytes), name: D.nameAt(bytes) }] : null),
  requests: [{ label: 'Program', bytes: (ctx) => M.programReq(ch(ctx)), needs: READ }, { label: 'Global settings', bytes: (ctx) => M.globalReq(ch(ctx)), needs: READ }],
  fullDump: [step('Global settings', M.globalReq, globalOf), step('Program', M.programReq, programOf), ...dump.steps],
};
export const _test = { UNITS, M, KINDS, programOf, globalOf, program, globalObj };
