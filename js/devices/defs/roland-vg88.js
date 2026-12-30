// Roland VG-88 V-Guitar System: the 100 user patches, the 160 presets (read only) and the system settings, over SysEx. From Roland's
// MIDI Implementation 2.00 and the owner's manuals of versions 1 and 2; the memory in roland-vg88-model.js. docs/devices/roland-vg88.md
import { rq1, dt1, readBlock, addrToInt, intToAddr, parseDt1 } from '../../core/midi/roland.js';
import { charRange } from '../generic/namefield.js';
import { blockChain } from './fx-blocks.js';
import * as M from './roland-vg88-model.js';
import { toCommon, fromCommon, summary } from './roland-vg88-translate.js';

const N = 'VG-88', MODEL = [0, 0x27], RAW = 2 * M.SIZE, USERS = 100, PRESETS = 160, CHUNK = 256;
const range = (n, f = (i) => i) => Array.from({ length: n }, (_, i) => f(i)), A = addrToInt;
const split = (d) => Array.from(d).flatMap((b) => [b >> 4, b & 15]), join = (raw) => Uint8Array.from({ length: raw.length >> 1 }, (_, i) => (raw[2 * i] << 4) | (raw[2 * i + 1] & 15));
/** Address of patch n: 0-99 user, then the presets. */
const patchAt = (n) => (n < USERS ? [0x0c, n, 0, 0] : n < 228 ? [0x0e, n - USERS, 0, 0] : [0x0f, n - 228, 0, 0]);
const patchOf = ([a, b]) => (a === 0x0c && b < USERS ? b : a === 0x0e ? USERS + b : a === 0x0f && b < 32 ? 228 + b : -1);
const label = (n) => `${n < USERS ? 'User' : 'Preset'} ${M.place(n)}`;
const BLOCKS = M.BLOCKS.map(([addr, size], i, all) => ({ addr, start: A(addr), size, offset: all.slice(0, i).reduce((s, b) => s + b[1], 0) }));

// ------------------------------------------------------------------ messages
const isOurs = (m) => m?.[0] === 0xf0 && m[1] === 0x41 && m[3] === MODEL[0] && m[4] === MODEL[1];
const messages = (addr, bytes, dev) => range(Math.ceil(bytes.length / CHUNK), (i) => dt1(MODEL, dev, intToAddr(A(addr) + i * CHUNK), Array.from(bytes.slice(i * CHUNK, (i + 1) * CHUNK))));
const patchMessages = (n, d, dev) => messages(patchAt(n), split(d), dev), systemMessages = (d, dev) => BLOCKS.flatMap((b) => messages(b.addr, d.slice(b.offset, b.offset + b.size), dev));
const read = (api, addr, n) => readBlock(api.g.client, MODEL, api.ctx.deviceId, addr, n);
const fetchPatch = async (api, n) => join(await read(api, patchAt(n), RAW));
async function fetchSystem(api) { const d = new Uint8Array(M.SYSTEM_SIZE); for (const b of BLOCKS) d.set(await read(api, b.addr, b.size), b.offset); return d; }
/** What a data message belongs to. */
function place(addr) { const n = patchOf(addr); if (n >= 0) return { object: 'patch', key: `patch${n}`, label: label(n), n }; const a = A(addr); return BLOCKS.some((b) => a >= b.start && a < b.start + b.size) ? { object: 'system', key: 'system', label: 'System' } : null; }
function patchFrom(msgs) {
  const raw = new Uint8Array(RAW), have = new Set(); let n = -1;
  for (const m of msgs) { const p = parseDt1(m, MODEL); if (!p?.ok) continue; const w = patchOf(p.addr); if (w < 0 || (n >= 0 && w !== n)) continue; n = w; const at = A(p.addr) - A(patchAt(n)); p.data.forEach((v, i) => { if (at + i < RAW) { raw[at + i] = v; have.add(at + i); } }); }
  return have.size === RAW ? join(raw) : null;
}
function layBlocks(d, p) { let hit = false; const a = A(p.addr); for (const b of BLOCKS) p.data.forEach((v, i) => { if (a + i >= b.start && a + i < b.start + b.size) { d[b.offset + a + i - b.start] = v; hit = true; } }); return hit; }
function systemFrom(msgs) { const d = M.blankSystem(); let hit = false; for (const m of msgs) { const p = parseDt1(m, MODEL); if (p?.ok && patchOf(p.addr) < 0 && layBlocks(d, p)) hit = true; } return hit ? d : null; }
/** Selecting: bank select 0-2 and a program number, while the unit's PC MAP SELECT is FIX. */
const recall = (bank, i, ctx) => { const n = bank ? USERS + i : i, ch = ctx.channel & 15; return [[0xb0 | ch, 0, Math.floor(n / 100)], [0xb0 | ch, 32, 0], [0xc0 | ch, n % 100]]; };

// ------------------------------------------------------------------ simulator (demo mode, tests)
function demoPatch(name, guitar, amp, mod, on) { const d = M.blank(), set = (k, v) => M.PARAMS.find((p) => p.key === k).set(d, v); set('guitar_81', guitar); set('mod_140', mod); d[M.AMP] = amp; for (const o of on) d[o] = 1; return M.setName(d, name); }
function simulate() {
  const G = M.GUITARS.length, patches = range(USERS + PRESETS, (n) => split(demoPatch(`Demo ${n + 1}`, n % G, (n * 5) % 32, n % 12, [84, ...[100, 102, 103, 104, 105, 106].filter((_, i) => (n >> i) & 1)]))), system = M.blankSystem();
  const mem = new Map(); patches.forEach((p, n) => p.forEach((v, i) => mem.set(A(patchAt(n)) + i, v))); BLOCKS.forEach((b) => range(b.size, (i) => mem.set(b.start + i, system[b.offset + i])));
  const state = { errors: 0, playing: 0, bank: 0 };
  return {
    mem, state, patch: (n) => join(range(RAW, (i) => mem.get(A(patchAt(n)) + i))), system: () => { const d = new Uint8Array(M.SYSTEM_SIZE); BLOCKS.forEach((b) => range(b.size, (i) => { d[b.offset + i] = mem.get(b.start + i); })); return d; },
    handle(m) {
      const st = m[0] & 0xf0; if (st === 0xb0) { if (!m[1] && m[2] < 3) state.bank = m[2]; return []; } if (st === 0xc0) { state.playing = state.bank * 100 + m[1]; return []; }
      if (!isOurs(m)) return m[0] === 0xf0 ? [] : null;
      if (m[5] === 0x12) { const p = parseDt1(m, MODEL); if (!p?.ok || patchOf(p.addr) >= USERS) { state.errors++; return []; } p.data.forEach((v, i) => { const a = A(p.addr) + i; if (mem.has(a) && v < 128) mem.set(a, v); else state.errors++; }); return []; }
      if (m[5] !== 0x11) return [];
      const a = A(Array.from(m.slice(6, 10))), n = A(Array.from(m.slice(10, 14))), out = [];
      for (let i = 0; i < n;) { const run = [], from = a + i; while (i < n && mem.has(a + i) && run.length < CHUNK) run.push(mem.get(a + i++)); if (run.length) out.push(dt1(MODEL, m[2], intToAddr(from), run)); else i++; }
      return out;
    },
  };
}
function describe(m) {
  if (!isOurs(m)) return null; const p = parseDt1(m, MODEL); if (p) return `${N} data: ${place(p.addr)?.label ?? 'unknown address'} (${p.data.length} bytes)${p.ok ? '' : ', checksum error'}`;
  return m[5] === 0x11 ? `${N} request: ${place(Array.from(m.slice(6, 10)))?.label ?? 'unknown address'}` : null;
}
/** A SysEx file, one item for each patch in it. */
function libraryItems(msgs) {
  const all = new Map(); for (const m of msgs) { const p = parseDt1(m, MODEL), w = (p?.ok && place(p.addr)) || { key: 'other', label: 'Other messages', object: null }; if (!all.has(w.key)) all.set(w.key, { ...w, msgs: [] }); all.get(w.key).msgs.push(m); }
  return [...all.values()].map(({ key, label: l, object, msgs: list }) => { const d = object === 'patch' && patchFrom(list); return { key, label: l, object, name: d ? M.nameOf(d) : '', msgs: list }; });
}

// ------------------------------------------------------------------ the editor
const field = (at, more) => ({ length: M.CHARS, get: (d) => M.nameOf(d, at), set: (d, t) => { M.setName(d, t, at); return d; }, chars: `${charRange(32, 125)}→←`, help: 'Up to 8 characters. The unit also has the arrows → and ←.', ...more });
const KIND = [() => '', () => '', (d) => M.AMPS[d[M.AMP]], () => '', () => '', () => '', (d) => M.MODS[d[M.MOD]], () => '', () => '', () => ''];
const chain = ({ data }) => blockChain(M.chainOf(data).map((e) => ({ label: M.EFFECTS[e], sub: M.FLAG[e] !== null && !data[M.FLAG[e]] ? 'off' : KIND[e](data) })), { perRow: 5, w: 116 });
const ask = (n) => (ctx) => rq1(MODEL, ctx.deviceId, patchAt(n), RAW), askSystem = (ctx) => BLOCKS.map((b) => rq1(MODEL, ctx.deviceId, b.addr, b.size));
const LOAD = 'SYSTEM, [F6], [F5] (MIDI), then PAGE to BULK LOAD';
const def = {
  coverage: 'Edits the 100 user patches and the system settings, reads the 160 presets. From Roland\'s documents, not checked on hardware.', fromDocs: true,
  unitSetup: [
    { name: 'BULK LOAD screen', value: 'shown', where: LOAD, need: 'an answer. The unit sends its data only while it shows this screen.', required: true, when: 'every time you connect' },
    { name: 'DEVICE ID', value: '1', where: 'SYSTEM, [F6], [F5] (MIDI)', need: 'an answer. The Connect page counts from 0: 1 is 0 there.', required: true },
    { name: 'PC MAP SELECT', value: 'FIX', where: 'SYSTEM, [F6], [F5] (MIDI)', need: 'the Play buttons of the patch list.', more: 'PROG: a program change picks the patch that the program maps on the System page name.' },
  ],
  sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0 }, minGap: 20,
  // the document asks for 20 ms between long messages; after the last of a patch the unit keeps it
  gapAfter: (m) => { const p = isOurs(m) && m[5] === 0x12 && parseDt1(m, MODEL); if (!p?.ok) return (m[0] & 0xf0) === 0xc0 ? 200 : 0; return patchOf(p.addr) >= 0 && A(p.addr.slice(2)) + p.data.length >= RAW ? 150 : 40; },
  speedTest: { slot: { object: 'patch', bank: 0, index: 0, label: 'User patch 1-1' } }, describe, simulate, libraryItems, isOwn: isOurs, isRequest: (m) => isOurs(m) && m[5] === 0x11, recognise: (m) => !!parseDt1(m, MODEL)?.ok,
  fullDump: ['System', ...range(USERS, (n) => ({ label: label(n), entry: 'User patches', group: 'User patches', bytes: ask(n) }))],
  objects: [
    {
      key: 'patch', page: 'Patch', icon: '◆', label: 'Patch', notLive: true, size: M.SIZE, cols: 4, params: M.PARAMS, sections: M.SECTIONS, init: M.blank, name: (d) => M.nameOf(d), category: () => 'none',
      nameField: field(M.NAME, { section: 'patch', card: 'Name' }), summary, fromSyx: patchFrom, toSyx: (d, ctx) => patchMessages(0, d, ctx.deviceId).flat(), toCommon, fromCommon,
      layout: [...new Set(['Patch', 'Order of effects', 'COSM guitar', ...M.PARAMS.map((p) => p.group)])].map((group) => ({ group })),
      groupInfo: { 'Order of effects': { wide: true, note: 'The path of the sound, input first.', draw: chain }, 'COSM guitar': { note: 'Choosing another type gives it plain first settings: the types share their memory.' } },
      generator: { exclude: ['Order of effects', 'Patch'], parts: [{ key: 'guitar', label: 'COSM guitar', sections: ['guitar'] }, { key: 'amp', label: 'COSM amp', sections: ['amp'] }, { key: 'effects', label: 'Effects', sections: ['fx', 'mod', 'delay'] }] },
      note: 'Load a patch, edit it, then Store it in a user patch and press Play to hear it. The unit gives no way to change the patch that it plays.',
      slots: {
        label: 'Patches', banks: () => [[0, 'User'], [1, 'Preset']], count: (b) => (b ? PRESETS : USERS), slotLabel: (b, i) => M.place(b ? USERS + i : i), recall,
        fetchName: async (api, b, i) => M.nameOf(await fetchPatch(api, b ? USERS + i : i)), fetch: (api, b, i) => fetchPatch(api, b ? USERS + i : i),
        store: (_b, i, ctx, d) => patchMessages(i, d, ctx.deviceId), writable: (b) => !b, note: (b) => (b ? 'Presets can be read, not replaced. Store an edited one in a user patch.' : 'Store writes the editor\'s version into this user patch.'),
      },
    },
    {
      key: 'system', page: 'System', icon: '⚙', label: 'System', mainlib: false, notLive: true, size: M.SYSTEM_SIZE, cols: 4, params: M.SYSTEM, sections: M.SYSTEM_SECTIONS, init: M.blankSystem, fetch: fetchSystem, fromSyx: systemFrom,
      toSyx: (d, ctx) => systemMessages(d, ctx.deviceId).flat(), sendAll: { label: `Send to ${N}`, memory: true, build: (d, ctx) => systemMessages(d, ctx.deviceId) },
      nameField: M.DRIVERS.map((at, n) => field(at + 5, { label: `Setting ${'ABCDE'[n]}`, section: 'driver', card: 'Names of the settings' })), note: 'Settings for the whole unit. Get them from the unit first; Send stores all of them.',
      groupInfo: Object.fromEntries(range(3, (b) => [`Bank ${b}`, { wide: true, note: `The patch for each program number after bank select ${b}, while Program change picks "By the program map".` }])),
    },
  ],
  requests: [{ label: 'System', bytes: askSystem }, ...range(USERS + PRESETS, (n) => ({ label: label(n), bytes: ask(n) }))],
  templates: [],
  _test: { MODEL, patchAt, patchOf, patchMessages, systemMessages, split, join, BLOCKS, recall, RAW },
};
export default def;
