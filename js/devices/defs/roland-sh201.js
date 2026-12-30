// Roland SH-201 synthesizer: patches of two tones with delay, reverb and an arpeggio of their own, the 32 user patches, and the system
// settings, over SysEx. From Roland's MIDI Implementation 1.00 and the owner's manual; the memory in roland-sh201-model.js.
// docs/devices/roland-sh201.md
import { readParam, writeParam, readText, byteLength } from '../../core/model/memmap.js';
import { rq1, dt1, readBlock, intToAddr, addrToInt, parseDt1 } from '../../core/midi/roland.js';
import { byteName, charRange } from '../generic/namefield.js';
import * as D from './roland-sh201-model.js';
import { sh201Translator } from './roland-sh201-translate.js';

const N = 'SH-201', MODEL = [0, 0, 0x16], A = (...b) => addrToInt(b);
const SYSTEM = A(1, 0, 0, 0), TEMP = A(0x10, 0, 0, 0), USER = A(0x20, 0, 0, 0), STEP = A(0, 1, 0, 0), PATCHES = 32, SPAN = 768 + 128 * 15 + 66;
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));

// ------------------------------------------------------------------ objects
function build(start, blocks) {
  const params = [], parts = []; let size = 0;
  for (const [at, length, section, prefix, rows] of blocks) {
    const base = size; parts.push({ at, address: start + at, offset: base, size: length });
    for (const [o, key, group, label, { wave, dynamicLabel, ...more }, own] of rows) {
      const p = { key: prefix + key, group, label, section: own ?? section, offset: base + o, address: start + at + o, ...more };
      if (wave !== undefined) p.dynamic = (d) => { const [name, help] = dynamicLabel[d[base + wave]] ?? [label, 'This wave does not use it.']; return { label: name, help }; };
      p.send = (_v, ctx, d) => dt1(MODEL, ctx.deviceId, intToAddr(p.address), Array.from(d.slice(p.offset, p.offset + byteLength(p))));
      params.push(p);
    }
    size += length;
  }
  return { size, params, parts, start };
}
const patch = build(TEMP, D.PATCH_BLOCKS), system = build(SYSTEM, [[0, 33, 'system', '', D.SYSTEM]]);
const P = Object.fromEntries([...patch.params, ...system.params].map((p) => [p.key, p]));
const defaults = (b) => { const d = new Uint8Array(b.size); for (const p of b.params) writeParam(d, { ...p, dynamic: undefined }, p.default ?? 0); if (b === patch) d.set([...'New patch   '].map((c) => c.charCodeAt(0))); return d; };
const name = (d) => readText(d, 0, 12).trim();

// ------------------------------------------------------------------ messages
const read = (api, a, n) => readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(a), n);
async function fetchFrom(api, b, start = b.start) { const d = new Uint8Array(b.size); for (const p of b.parts) d.set(await read(api, start + p.at, p.size), p.offset); return d; }
const writeTo = (b, d, dev, start = b.start) => b.parts.map((p) => dt1(MODEL, dev, intToAddr(start + p.at), Array.from(d.slice(p.offset, p.offset + p.size))));
/** Lay one DT1 over an object that starts at `start`; true when it held some of it. */
function lay(b, d, p, start) {
  let hit = false; const a = addrToInt(p.addr) - start;
  for (const q of b.parts) for (let i = Math.max(0, q.at - a); i < p.data.length && a + i < q.at + q.size; i++) { d[q.offset + a + i - q.at] = p.data[i]; hit = true; }
  return hit;
}
/** What an address belongs to. */
function place(a) {
  if (a >= SYSTEM && a < SYSTEM + 33) return { object: 'system', start: SYSTEM, key: 'system', label: 'System' };
  if (a >= TEMP && a < TEMP + SPAN) return { object: 'patch', start: TEMP, key: 'patch', label: 'Patch being played' };
  const n = Math.floor((a - USER) / STEP);
  return n >= 0 && n < PATCHES && a - USER - n * STEP < SPAN ? { object: 'patch', start: USER + n * STEP, key: `user${n}`, label: `User patch ${D.placeName(n)}`, n } : null;
}
const fromSyx = (b, object) => (msgs) => {
  const d = defaults(b); let start = null;
  for (const m of msgs) { const p = parseDt1(m, MODEL), w = p?.ok && place(addrToInt(p.addr)); if (w?.object === object && (start === null || start === w.start) && lay(b, d, p, w.start)) start = w.start; }
  return start === null ? null : d;
};
/** A knob of the unit sends its controller: laid over the setting where the stored value is the same number. */
const CC = new Map(Object.entries(D.CC).flatMap(([t, l]) => Object.entries(l).map(([k, cc]) => [cc, P[t + k]])));
const receive = (b) => (raw, data) => {
  if (b === patch && (raw[0] & 0xf0) === 0xb0 && raw.length === 3) { const p = CC.get(raw[1]); if (!p) return null; const d = Uint8Array.from(data); writeParam(d, { ...p, dynamic: undefined }, Math.max(p.min, Math.min(p.max, raw[2]))); return d; }
  const p = parseDt1(raw, MODEL); if (!p?.ok) return null; const d = Uint8Array.from(data); return lay(b, d, p, b.start) ? d : null;
};

// ------------------------------------------------------------------ selecting
// The two documents differ: the owner's manual (p. 71) has user = LSB 0 and presets = LSB 64, the MIDI Implementation presets = 0 and user =
// 32 (its table prints 020). The System block holds the bank of the patch that plays, so a bank that only the second scheme has settles it.
const BANKS = { manual: { preset: 64, user: 0 }, midi: { preset: 0, user: 32 } };
function scheme(ctx) { const s = ctx?.loaded?.has('system') && ctx.data?.system; return s && s[0] === 87 && [20, 32].includes(s[1]) ? { preset: 0, user: s[1] } : BANKS.manual; }
const recall = (bank, i, ctx) => { const ch = ctx.channel & 15; return [[0xb0 | ch, 0, 87], [0xb0 | ch, 32, scheme(ctx)[bank ? 'preset' : 'user']], [0xc0 | ch, i]]; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------ simulator (demo mode, tests)
function simulate() {
  const mem = new Map(), put = (b, start, d) => b.parts.forEach((p) => { for (let i = 0; i < p.size; i++) mem.set(start + p.at + i, d[p.offset + i]); });
  const demo = (s, ed) => { const d = defaults(patch); d.set([...s.padEnd(12).slice(0, 12)].map((c) => c.charCodeAt(0))); for (const [k, v] of Object.entries(ed ?? {})) writeParam(d, { ...P[k], dynamic: undefined }, v); return d; };
  const user = range(PATCHES, (i) => demo(`Demo ${D.placeName(i)}`, { uosc1Wave: i % 8, ucutoff: 127 - 2 * i, keyMode: i % 3 })), preset = D.PRESETS.map((s) => demo(s));
  user.forEach((d, i) => put(patch, USER + i * STEP, d)); const s0 = defaults(system); s0.set([87, 0, 0]); put(system, SYSTEM, s0); put(patch, TEMP, user[0]);
  let bank = [87, 0];
  const get = (b, start) => { const d = new Uint8Array(b.size); b.parts.forEach((p) => { for (let i = 0; i < p.size; i++) d[p.offset + i] = mem.get(start + p.at + i); }); return d; };
  return {
    mem, get, state: { errors: 0 },
    handle(m) {
      const st = m[0] & 0xf0;
      if (st === 0xb0) { if (!m[1]) bank[0] = m[2]; if (m[1] === 32) bank = [bank[0], m[2]]; return []; }
      if (st === 0xc0) { if (bank[0] === 87 && m[1] < PATCHES) { put(patch, TEMP, bank[1] === 64 ? preset[m[1]] : get(patch, USER + m[1] * STEP)); [...bank, m[1]].forEach((v, i) => mem.set(SYSTEM + i, v)); } return []; }
      if (m[0] !== 0xf0) return null;
      if (m[1] === 0x7e && m[3] === 6 && m[4] === 1) return [[0xf0, 0x7e, 0x10, 6, 2, 0x41, 0x16, 2, 0, 0, 0, 3, 0, 0, 0xf7]];
      if (!isOurs(m)) return null;
      if (m[6] === 0x12) { const p = parseDt1(m, MODEL); if (!p?.ok) { this.state.errors++; return []; } const a = addrToInt(p.addr); p.data.forEach((v, i) => { if (mem.has(a + i) && v < 128) mem.set(a + i, v); else this.state.errors++; }); return []; }
      if (m[6] !== 0x11) return [];
      const a = addrToInt(Array.from(m.slice(7, 11))), n = addrToInt(Array.from(m.slice(11, 15))), out = [];
      for (let i = 0; i < n;) { const run = [], from = a + i; while (i < n && mem.has(a + i) && run.length < 256) run.push(mem.get(a + i++)); if (run.length) out.push(dt1(MODEL, m[2], intToAddr(from), run)); else i++; }
      return out;
    },
  };
}
const isOurs = (m) => m?.[0] === 0xf0 && m[1] === 0x41 && MODEL.every((v, i) => m[3 + i] === v);
function describe(m) {
  const p = isOurs(m) && parseDt1(m, MODEL); if (p) return `${N} data: ${place(addrToInt(p.addr))?.label ?? 'unknown address'} (${p.data.length} bytes)${p.ok ? '' : ', checksum error'}`;
  return isOurs(m) && m[6] === 0x11 ? `${N} request: ${place(addrToInt(Array.from(m.slice(7, 11))))?.label ?? 'unknown address'}` : null;
}
/** A SysEx file, one item for each patch in it. */
function libraryItems(msgs) {
  const all = new Map();
  for (const m of msgs) {
    const p = parseDt1(m, MODEL), w = (p?.ok && place(addrToInt(p.addr))) || { key: 'other', label: 'Other messages', object: null };
    if (!all.has(w.key)) all.set(w.key, { ...w, name: '', msgs: [] }); const it = all.get(w.key); it.msgs.push(m);
    if (w.object === 'patch' && addrToInt(p.addr) === w.start && p.data.length >= 12) it.name = name(p.data);
  }
  return [...all.values()].map(({ key, label, object, name: nm, msgs: l }) => ({ key, label, object, name: nm, msgs: l }));
}

// ------------------------------------------------------------------ the editor
const TR = sh201Translator(patch.params), ask = (a, n) => (ctx) => rq1(MODEL, ctx.deviceId, intToAddr(a), n);
const io = (b, object) => ({
  size: b.size, params: b.params, init: () => defaults(b), receive: receive(b), fetch: (api) => fetchFrom(api, b), fromSyx: fromSyx(b, object), toSyx: (d, ctx) => writeTo(b, d, ctx.deviceId).flat(),
});
const field = byteName({ at: 0, length: 12 });
const TONE_CARDS = [...new Set(D.TONE.map((r) => r[2]))];
const def = {
  coverage: 'Edits patches (both tones, delay, reverb, arpeggio), the 32 user patches and the system settings. From Roland\'s documents, not checked on hardware.', fromDocs: true,
  unitSetup: [
    { name: 'DEVICE ID', value: '17', where: 'hold CANCEL and press TAP, press PRESET, hold WIDE and press NUMBER 1, press CANCEL', need: 'an answer. The Connect page counts from 0: 17 is 16 there.', required: true },
    { name: 'EDIT DATA', value: 'ON', where: 'hold CANCEL and press TAP, press PRESET and BANK C, press NUMBER 7 (lit), press CANCEL', need: 'this editor to follow the panel of the unit.', more: 'Off: the unit sends only the controllers of some knobs.' },
    { name: 'PROGRAM CHANGE and BANK SELECT', value: 'ON', where: 'hold CANCEL and press TAP, press PRESET and BANK C, light NUMBER 3 and 4, press CANCEL', need: 'the Play buttons of the patch list.' },
  ],
  sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0x10 }, minGap: 20,
  // the document sends packets about 20 ms apart; a user patch goes to the unit's memory
  gapAfter: (m) => { const p = isOurs(m) && parseDt1(m, MODEL); return p?.ok && addrToInt(p.addr) >= USER ? 60 : (m[0] & 0xf0) === 0xc0 ? 200 : 0; },
  speedTest: { target: { object: 'patch', label: 'Patch being played' } },
  describe, simulate, libraryItems, isOwn: isOurs, isRequest: (m) => isOurs(m) && m[6] === 0x11, recognise: (m) => !!parseDt1(m, MODEL)?.ok,
  identity: (m) => m?.[0] === 0xf0 && m[1] === 0x7e && m[3] === 6 && m[4] === 2 && m[5] === 0x41 && m[6] === 0x16 && m[7] === 2,
  fullDump: ['System', ...range(PATCHES, (i) => ({ label: `User patch ${D.placeName(i)}`, entry: 'User patches', group: 'User patches', bytes: ask(USER + i * STEP, SPAN) })), 'Patch being played'],
  objects: [
    {
      key: 'patch', page: 'Patch', icon: '◆', label: 'Patch', autoLoad: true, ...io(patch, 'patch'), cols: 4,
      name, nameField: { ...field, chars: charRange(32, 125), section: 'common', card: 'Name', help: 'Up to 12 characters.', send: (d, ctx) => dt1(MODEL, ctx.deviceId, intToAddr(TEMP), Array.from(d.slice(0, 12))) },
      sendParam: (p, v, d, ctx) => p.send(v, ctx, d), sendAll: { label: `Send to ${N}`, memory: false, build: (d, ctx) => writeTo(patch, d, ctx.deviceId) },
      ...TR,
      sections: [{ key: 'common', label: 'Common' }, { key: 'upper', label: 'Upper tone' }, { key: 'lower', label: 'Lower tone' }, { key: 'effects', label: 'Effects' }, { key: 'arp', label: 'Arpeggio' }],
      layout: ['Patch', 'Keyboard', 'Controllers', 'D Beam', ...TONE_CARDS, 'Delay', 'Reverb', 'Arpeggio', ...range(16, (n) => `Note ${n + 1}`)].map((group) => ({ group })),
      groupInfo: Object.fromEntries(range(16, (n) => [`Note ${n + 1}`, { wide: true, note: 'How hard each step plays this note. A dash is a rest, TIE holds the step before. Steps after the number of steps do not play.', steps: { lanes: { '': 'Velocity' }, end: (d) => readParam(d, P.endStep) } }])),
      generator: { exclude: ['Keyboard', 'Controllers', 'D Beam', 'Arpeggio', ...range(16, (n) => `Note ${n + 1}`)], parts: [{ key: 'upper', label: 'Upper tone', sections: ['upper'] }, { key: 'lower', label: 'Lower tone', sections: ['lower'] }, { key: 'effects', label: 'Effects', sections: ['effects'] }] },
      note: 'Edits the patch being played, heard at once. Another patch replaces it: Store keeps it in a user patch.',
      slots: {
        label: 'Patches', banks: () => [[0, 'User'], [1, 'Preset']], count: () => PATCHES, slotLabel: (b, i) => (b ? `${D.placeName(i)} ${D.PRESETS[i]}` : D.placeName(i)), recall,
        fetchName: async (api, b, i) => (b ? D.PRESETS[i] : name(await read(api, USER + i * STEP, 12))),
        fetch: async (api, b, i) => { if (!b) return fetchFrom(api, patch, USER + i * STEP); recall(b, i, api.ctx).forEach((m) => api.send(m)); await wait(api.g?.demo ? 0 : 400); return fetchFrom(api, patch); },
        store: (b, i, ctx, d) => writeTo(patch, d, ctx.deviceId, USER + i * STEP), writable: (b) => !b, scannable: (b) => !b,
        note: (b) => (b ? 'Presets cannot be read from memory: Load selects the preset and reads it.' : 'Store writes the editor\'s version into this user patch.'),
      },
    },
    {
      key: 'system', page: 'System', icon: '⚙', label: 'System', mainlib: false, autoLoad: true, ...io(system, 'system'), cols: 3, sections: [{ key: 'system', label: 'System' }],
      sendParam: (p, v, d, ctx) => p.send(v, ctx, d), note: 'Settings for the whole unit.',
    },
  ],
  requests: [{ label: 'System', bytes: ask(SYSTEM, 33) }, { label: 'Patch being played', bytes: ask(TEMP, SPAN) }, ...range(PATCHES, (i) => ({ label: `User patch ${D.placeName(i)}`, bytes: ask(USER + i * STEP, SPAN) }))],
  templates: [],
  _test: { MODEL, patch, system, P, defaults, place, recall, scheme, CC, USER, STEP, TEMP, SYSTEM, SPAN },
};
export default def;
