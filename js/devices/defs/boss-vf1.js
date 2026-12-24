// Boss VF-1 effects processor: patches, utility settings, harmony scales and the program map, from its OS 1.13
// (docs/devices/boss-vf1.md). Changes of the patch being played and of the utility settings are heard on every page of the unit.
// Reading, storing and the program map need MIDI BULK LOAD on its display; program changes need another page.

import { rq1, dt1, parseDt1, intToAddr, addrToInt } from '../../core/midi/roland.js';
import { readParam, formatParam, paramRange } from '../../core/model/memmap.js';
import { eqGraph } from '../../core/ui/eqgraph.js';
import { blockChain } from './fx-blocks.js';
import { firmwarePresets, withFirmware } from './firmware-presets.js';
import * as P from './boss-vf1-params.js';
import { toCommon, fromCommon, nameOf, setName, summary, blockText } from './boss-vf1-translate.js';

const { MODEL, SIZE, PLAYED, UTILITY, UTILITY_SIZE, MAP, PER_BANK } = P;
const LOAD = 'MIDI BULK LOAD', WHERE = 'UTILITY, NUMBER knob to MIDI, press ENTER, then PARAMETER > to the last page', TEMP = 0x10 << 14, APPLY = 0x60 << 14, WRITE = 0x70 << 14, FIRST = 122;
const U8 = (m) => Uint8Array.from(m), dev = (ctx) => ctx?.deviceId ?? 0, range = (n) => Array.from({ length: n }, (_, i) => i);
const ask = (ctx, addr, size) => rq1(MODEL, dev(ctx), intToAddr(addr, 3), 2 * size, 3);
const userAt = (bank, i) => (bank ? 4 : 0) * 2 ** 14 + 512 * i; // bank 0: User A, 1: User B

// ------------------------------------------------------------------ messages
/** A whole patch into a memory, cut as the unit cuts its own dumps. */
const patchMessages = (d, ctx, base) => [P.put(ctx, base, 0, d.slice(0, FIRST)), P.put(ctx, base, FIRST, d.slice(FIRST, SIZE))];
/** A whole patch into a user memory. Places and assigns once more, as for the patch being played. */
const storeMessages = (d, ctx, base) => [...patchMessages(d, ctx, base), ...P.finish(d, ctx, base)];
/** Keep what was sent: the unit writes its user patches and program map to flash. */
const writeRequest = (ctx) => dt1(MODEL, dev(ctx), intToAddr(WRITE, 3), [0, 0]);
const applyRequest = (ctx) => dt1(MODEL, dev(ctx), intToAddr(APPLY, 3), [0, 0]);
/** For files: the patch as the unit dumps it, the request to play it, and places and assigns again. */
const fileMessages = (d, ctx) => [...patchMessages(d, ctx, TEMP), applyRequest(ctx), ...P.finish(d, ctx)];
const utilityMessages = (d, ctx) => range(Math.ceil(UTILITY_SIZE / 64)).map((i) => P.put(ctx, UTILITY, 64 * i, d.slice(64 * i, Math.min(UTILITY_SIZE, 64 * (i + 1)))));

const KIND_BYTES = new Set(P.ALGOS.flatMap((a) => [...a.kinds.keys()])), addressOf = (b) => (b[6] << 14) | (b[7] << 7) | b[8];
/** How long the unit works on a change (measured with its OS), in milliseconds. */
const gapAfter = (b) => {
  if (b[0] !== 0xf0 || b[1] !== 0x41 || b[4] !== MODEL[1] || b[5] !== 0x12) return 0;
  const a = addressOf(b), top = b[6]; if (top === 0x70) return 2500; if (top === 0x60) return 120; if (top !== 0x20) return 0;
  const at = (a - PLAYED) >> 1; return at < 2 ? 130 : at >= P.SOUND && b.length > 20 ? 120 : KIND_BYTES.has(at) ? 110 : 0;
};

/** What a DT1 is for: {kind: 'patch' | 'live' | 'utility' | 'write' | 'apply', key, offset (byte), label}; null when nothing of the unit's. */
function place(a) {
  const top = a >> 14;
  if (a === WRITE) return { kind: 'write', key: 'write', label: 'request to store' }; if (a === APPLY) return { kind: 'apply', key: 'apply', label: 'request to play the patch sent' };
  if (top === 0x20) return (a - PLAYED) / 2 < SIZE ? { kind: 'live', key: 'live', offset: (a - PLAYED) / 2, label: 'Changes' } : null;
  if (top === 0x10) return (a - TEMP) / 2 < SIZE ? { kind: 'patch', key: 'temp', offset: (a - TEMP) / 2, label: 'Patch being played' } : null;
  if (top === 8) return (a - UTILITY) / 2 < UTILITY_SIZE ? { kind: 'utility', key: 'utility', offset: (a - UTILITY) / 2, label: 'Utility settings' } : null;
  const bank = top < 4 ? 0 : top < 8 ? 1 : -1, x = a - (bank > 0 ? 4 * 2 ** 14 : 0), i = x >> 9, offset = (x & 511) / 2;
  return bank >= 0 && i < PER_BANK && offset < SIZE ? { kind: 'patch', key: `${bank}:${i}`, bank, slot: i, offset, label: `User patch ${P.patchLabel(bank + 2, i)}` } : null;
}
const own = (raw) => { const p = parseDt1(raw, MODEL, 3); if (!p?.ok) return null; const at = place(addrToInt(p.addr)); return { addr: p.addr, at, bytes: Number.isInteger(at?.offset) ? Array.from({ length: p.data.length >> 1 }, (_, i) => ((p.data[2 * i] & 15) << 4) | (p.data[2 * i + 1] & 15)) : [] }; };
/** The data of the first whole object of a kind in messages. */
function gather(msgs, kind, size, key = null) {
  const found = new Map();
  for (const raw of msgs) {
    const p = own(U8(raw)); if (p?.at?.kind !== kind || (key && p.at.key !== key)) continue;
    if (!found.has(p.at.key)) found.set(p.at.key, { d: new Uint8Array(size), have: new Set() });
    const x = found.get(p.at.key); p.bytes.forEach((b, i) => { if (p.at.offset + i < size) { x.d[p.at.offset + i] = b; x.have.add(p.at.offset + i); } });
    if (x.have.size === size) return x.d;
  }
  return null;
}
/** Ask for an object and wait for all of it. */
async function fetchWhole(api, msg, kind, size, key, what, timeout = 2500) {
  const got = []; let have = 0;
  try {
    await api.g.client.request(U8(msg), { collect: (x, r) => { const raw = r ?? x.raw, p = own(raw); if (p?.at?.kind !== kind || p.at.key !== key) return false; got.push(raw); have += p.bytes.length; return true; }, complete: () => have >= size, quiet: 700, resolveOnQuiet: true, timeout });
  } catch (err) { if (!got.length && /time|answer|respon|reply/i.test(err?.message ?? '')) throw new Error(`No answer: the VF-1 sends ${what} only with ${LOAD} on its display (${WHERE}).`); throw err; }
  const whole = gather(got, kind, size, key); if (!whole) throw new Error(`The VF-1 sent ${what} incompletely. Read again.`);
  return whole;
}
const fetchTemp = (api) => fetchWhole(api, ask(api.ctx, TEMP, SIZE), 'patch', SIZE, 'temp', 'the patch');
const fetchUser = (api, bank, i, timeout) => fetchWhole(api, ask(api.ctx, userAt(bank, i), SIZE), 'patch', SIZE, `${bank}:${i}`, 'its patches', timeout);
const fetchUtility = (api) => fetchWhole(api, ask(api.ctx, UTILITY, UTILITY_SIZE), 'utility', UTILITY_SIZE, 'utility', 'its utility settings');
/** Bank select and program change for a patch (banks of the editor: User A, User B, Preset A, Preset B). */
const choose = (ctx, bank, i) => { const c = (ctx?.channel ?? 0) & 15; return [[0xb0 | c, 0, [4, 5, 2, 3][bank]], [0xc0 | c, i]]; };
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
/** A patch as a user memory keeps it when it comes over MIDI: the ends of its assigns are at most 100 there (OS 1.13). */
const ENDS = range(P.ASSIGNS).flatMap((n) => [0, 2].map((k) => P.ASSIGN + 16 * n + k)), over = (d) => ENDS.some((o) => d[o] * 256 + d[o + 1] > 100);
const kept = (src) => { const d = P.fit(src); for (const o of ENDS) if (d[o] * 256 + d[o + 1] > 100) { d[o] = 0; d[o + 1] = 100; } return d; };
const sameUsed = (a, b) => { const x = P.fit(a), y = P.fit(b); return x[1] === y[1] && P.inUse(y).every((i) => x[i] === y[i]); };
const pause = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
/** Read back after storing: the unit does not answer while it writes to its flash. */
async function readBack(read, right, tries = 5) {
  for (let n = 0; ; n++) { try { return right(await read()); } catch (err) { if (n + 1 >= tries) throw err; await pause(1000); } }
}

// ------------------------------------------------------------------ presets from the user's own firmware
const TABLE = 2 * PER_BANK * SIZE;
/** The preset patches of an image of the program, or of the part of an update that holds them: 194 bytes each, Preset A then B. */
export function findPresets(image) {
  const d = image[0] === 0x4d && image[1] === 0x54 && image[2] === 0x68 ? fromUpdate(image) : image, at = new Map();
  for (let i = 0; i + SIZE <= d.length; i++) { // algorithm, category, a name that is one of the presets', then a zero
    if (d[i] || d[i + 1] > 36 || d[i + 2] || d[i + 3] > 12 || d[i + 17] || d[i + 4] < 32) continue;
    const n = nameOf(d.subarray(i, i + 17)); if (NAMES.has(n)) { if (!at.has(n)) at.set(n, []); at.get(n).push(i); }
  }
  const out = new Uint8Array(TABLE), turn = new Map();
  for (const [k, n] of P.PRESETS.entries()) { const list = at.get(n), t = turn.get(n) ?? 0; if (!list?.length) return null; turn.set(n, t + 1); out.set(d.subarray(list[Math.min(t, list.length - 1)], list[Math.min(t, list.length - 1)] + SIZE), k * SIZE); }
  return out;
}
const NAMES = new Set(P.PRESETS);
/** The program bytes in a file of the update: messages F0 .. 41 00 00 23 12, a 4-byte address, bytes in halves, a checksum. */
function fromUpdate(f) {
  const out = [], head = [0x41, 0x00, 0x00, 0x23, 0x12];
  for (let i = 0; i + 12 < f.length; i++) if (head.every((b, k) => f[i + k] === b)) { let k = i + 9; const start = k; while (k < f.length && f[k] !== 0xf7) k++; if (f[k] === 0xf7 && (k - 1 - start) % 2 === 0) for (let j = start; j + 1 < k - 1 + 1; j += 2) out.push(((f[j] & 15) << 4) | (f[j + 1] & 15)); i = k; }
  return Uint8Array.from(out);
}
const firmware = firmwarePresets({ id: 'boss-vf1', unit: 'VF-1', what: 'preset patches', unsent: 'preset patches by number', file: "the VF-1's program or its update (the .mid files, or the .zip with them)", accept: '.mid,.bin,.rom,.zip', size: TABLE, find: findPresets });
const presetData = (bank, i) => { const t = firmware.tables(), k = ((bank - 2) * PER_BANK + i) * SIZE; return t ? P.fit(t.slice(k, k + SIZE)) : null; };

// ------------------------------------------------------------------ slots, sending
const warn = (api) => { api.toast?.(`Not stored: the VF-1 has to show ${LOAD}. See the Connect page.`, 'warn', 8000); return false; };
const sendAll = async (api, d) => { for (const m of P.playMessages(d, api.ctx)) await api.g.client.send(U8(m)); };
/** A patch into the editor and the patch being played. */
async function openSlot(api, bank, i) {
  const d = bank < 2 ? await fetchUser(api, bank, i) : presetData(bank, i);
  if (!d) throw new Error(`The VF-1 does not send a preset by its number. Use Load from firmware, or select ${P.patchLabel(bank - 2, i)} on the unit, show ${LOAD} and press Read.`);
  await sendAll(api, P.fit(d)); return d;
}
async function playSlot(api, bank, i) {
  for (const m of choose(api.ctx, bank, i)) await api.g.client.send(U8(m)); // taken on the unit's play page
  if (bank > 1) { const d = presetData(bank, i); if (d) await sendAll(api, d); return; }
  try { await sendAll(api, P.fit(await fetchUser(api, bank, i, 900))); } catch { /* on the play page the program change did it */ }
}
async function sendUtility(api) {
  if (api.confirm && !(await api.confirm('Send to VF-1', `Replace all utility settings, scales and the program map of the VF-1, and store them? It must show ${LOAD}.`, 'Send', true))) return;
  const d = P.fitUtility(Uint8Array.from(api.data));
  await fetchUtility(api); // nothing is written to a unit that does not answer
  for (const m of [...utilityMessages(d, api.ctx), writeRequest(api.ctx)]) await api.g.client.send(U8(m));
  if (!(await readBack(() => fetchUtility(api), (x) => same(x, d)))) throw new Error('The VF-1 did not take all of the settings. Read them again.');
  api.toast?.(`The VF-1 has stored the settings and the program map. EXIT leaves ${LOAD}`, 'good');
}
/** Several stores, or a complete dump sent back: the end of each user patch again, and one request to write, at the end. */
function tidySend(list, ctx) {
  const out = []; let kept = false;
  list.forEach((m, i) => {
    const x = own(U8(m)), at = x?.at; if (at?.kind === 'write') { kept = true; return; } out.push(m); if (at?.kind === 'utility' && at.offset + x.bytes.length > MAP) kept = true; if (at?.kind !== 'patch' || at.key === 'temp') return;
    kept = true; if (at.offset + x.bytes.length < SIZE || own(U8(list[i + 1] ?? []))?.at?.key === at.key) return;
    const d = gather(list.slice(Math.max(0, i - 8), i + 1), 'patch', SIZE, at.key); if (d) out.push(...P.finish(d, ctx, userAt(at.bank, at.slot)).map(U8));
  });
  return kept ? [...out, U8(writeRequest(ctx))] : out;
}

// ------------------------------------------------------------------ pictures
const draw = (d, state) => blockChain(P.chainOf(d).map((b) => ({ label: b.name, ...(state ? { sub: blockText(d, b) } : {}) })), state ? { perRow: 5, w: 92 } : {});
const PARALLEL = { 3: '2x2 Chorus and Reverb side by side', 11: 'Reverb and Delay side by side', 22: 'Left and right input each with its own', 32: 'Left and right input each with its own', 33: 'Left and right input each with its own', 34: 'Left and right input each with its own', 35: 'Left and right input each with its own' };
const drawAlgorithm = ({ value }) => blockChain(P.chainOf(P.blank(value)).map((b) => b.name));

// ------------------------------------------------------------------ demo unit: takes and refuses as the OS does
const DEMO = [['INIT', 0], ['CLEAN ROOM', 0], ['STAGE BASS', 2], ['WOOD BOX', 3], ['ORGAN SPIN', 5], ['SINGER', 6], ['BIG HALL', 12], ['DUST RADIO', 10], ['OLD TAPE', 21], ['WIDE TAPS', 20]];
/** Patches of the demo unit, made here. */
function demoPatch(i) { const [n, a] = DEMO[i % DEMO.length], d = P.blank(a); return setName(d, i < DEMO.length ? n : `${n.slice(0, 9)} ${i + 1}`); }
export function simulate({ bulkLoad = true } = {}) {
  const st = { user: range(2 * PER_BANK).map((i) => demoPatch(i)), temp: demoPatch(0), next: demoPatch(0), utility: P.initUtility(), bank: 4, bulkLoad, writes: 0 }, ctx = { deviceId: 0 };
  const preset = (k) => presetData(2 + Math.floor(k / PER_BANK), k % PER_BANK) ?? setName(demoPatch(k), P.PRESETS[k]);
  const program = (n) => { let b = st.bank - 2, i = n; if (b < 0) { const o = MAP + 4 * n; b = st.utility[o + 1]; i = st.utility[o + 3]; } if (i < PER_BANK) st.temp = Uint8Array.from(b < 2 ? preset(b * PER_BANK + i) : st.user[(b - 2) * PER_BANK + i]); };
  return {
    state: st,
    handle(raw) {
      // the demo unit takes program changes on every page, so that all of the editor can be seen
      if ((raw[0] & 0xf0) === 0xb0) { if (raw[1] === 0 && raw[2] < 6) st.bank = raw[2]; return []; }
      if ((raw[0] & 0xf0) === 0xc0) { program(raw[1]); return []; }
      if (raw[0] !== 0xf0 || raw[1] !== 0x41 || raw[2] !== 0 || raw[3] !== MODEL[0] || raw[4] !== MODEL[1]) return [];
      if (raw[5] === 0x11) {
        if (!st.bulkLoad) return [];
        const a = addressOf(raw), at = place(a); if (at?.kind === 'utility') return utilityMessages(st.utility, ctx).map(U8);
        return at?.kind === 'patch' ? patchMessages(at.key === 'temp' ? st.temp : st.user[at.bank * PER_BANK + at.slot], ctx, at.key === 'temp' ? TEMP : userAt(at.bank, at.slot)).map(U8) : [];
      }
      const p = own(raw); if (!p?.at) return [];
      const { kind, key, offset } = p.at, into = (d) => p.bytes.forEach((b, i) => { if (offset + i < d.length) d[offset + i] = b; });
      if (kind === 'live') {
        const was = Uint8Array.from(st.temp), end = offset + p.bytes.length; if (offset < 2 && end > 1 && p.bytes[1 - offset] !== was[1]) P.start(st.temp, Math.min(36, p.bytes[1 - offset]));
        for (const o of [...P.algorithm(st.temp).kinds.keys(), ...(P.MOVED[st.temp[1]] ?? []).map(([x]) => x)]) if (o >= offset && o < end) { const q = P.PARAMS.find((x) => x.algo === st.temp[1] && x.offset === o); q.set(st.temp, Math.min(q.options.at(-1)[0], p.bytes[o - offset])); }
        const chain = (P.MOVED[st.temp[1]] ?? []).map(([x]) => [x, st.temp[x]]); into(st.temp); for (const [x, v] of chain) st.temp[x] = v;
        st.temp = P.fit(st.temp); st.next = Uint8Array.from(st.temp); return [];
      }
      if (kind === 'utility') { p.bytes.forEach((b, i) => { if (offset + i < MAP || st.bulkLoad) st.utility[offset + i] = b; }); return []; }
      if (!st.bulkLoad) return [];
      if (kind === 'write') st.writes++; else if (kind === 'apply') st.temp = P.fit(st.next); else if (key === 'temp') into(st.next); else into(st.user[p.at.bank * PER_BANK + p.at.slot]);
      return [];
    },
  };
}

// ------------------------------------------------------------------ complete dump, descriptions
const complete = (kind, size, key) => (got) => !!gather(got, kind, size, key), wait = { seconds: 0.3, timeout: 2500, quiet: 700 };
const patchStep = (bank, i) => ({ label: `User patch ${P.patchLabel(bank + 2, i)}`, entry: `User patches ${P.BANKS[bank + 2][0]}`, bytes: (ctx) => ask(ctx, userAt(bank, i), SIZE), accept: (raw) => own(raw)?.at?.key === `${bank}:${i}`, expect: complete('patch', SIZE, `${bank}:${i}`), ...wait });
const FULL = [{ label: 'Utility settings', entry: 'Utility settings', bytes: (ctx) => ask(ctx, UTILITY, UTILITY_SIZE), accept: (raw) => own(raw)?.at?.kind === 'utility', expect: complete('utility', UTILITY_SIZE, 'utility'), ...wait, seconds: 1 }, ...[0, 1].flatMap((bank) => range(PER_BANK).map((i) => patchStep(bank, i)))];
const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && raw[3] === MODEL[0] && raw[4] === MODEL[1] && (raw[5] === 0x11 || raw[5] === 0x12);
function describe(raw) {
  if (!isOwn(raw)) return null; const p = own(raw);
  if (p) return p.at ? `VF-1 ${p.at.label}${p.bytes.length ? `, ${p.bytes.length} bytes` : ''}` : `VF-1 data at ${p.addr.map((b) => b.toString(16).padStart(2, '0')).join(' ')}`;
  return raw[5] === 0x11 ? `VF-1 request ${place(addressOf(raw))?.label ?? ''}`.trimEnd() : 'VF-1 message with a wrong checksum';
}
function libraryItems(msgs) {
  const items = new Map(); let run = 0;
  for (const raw of msgs) {
    const p = own(U8(raw)); if (!p || p.at?.kind === 'write' || p.at?.kind === 'apply' || p.at?.kind === 'live') continue;
    const kind = p.at?.kind, temp = p.at?.key === 'temp'; if (temp && p.at.offset === 0) run++;
    const key = temp ? `temp${run}` : p.at?.key ?? 'other';
    if (!items.has(key)) items.set(key, { key, label: p.at?.label ?? 'Other messages', object: ['patch', 'utility'].includes(kind) ? kind : null, name: '', msgs: [] });
    const x = items.get(key); x.msgs.push(raw); if (kind === 'patch' && p.at.offset === 0 && p.bytes.length >= P.NAME + P.CHARS) x.name = nameOf(p.bytes);
  }
  return [...items.values()];
}

// ------------------------------------------------------------------ objects
const EQ_TITLES = [...new Set(P.ALGOS.flatMap((a) => a.blocks.filter((b) => b.name.endsWith('EQ')).map((b) => b.title)))];
/** The curve of a four-band equalizer; which settings it shows depends on the algorithm. */
function drawEq(title, { data, set, prev }) {
  const b = P.algorithm(data).blocks.find((x) => x.title === title); if (!b) return null;
  const k = (n) => `a${data[1]}_${b.base + b.recs.find((r) => r[0] === n)[2]}`, get = (key) => { const p = P.PARAMS.find((x) => x.key === key); return p && { ...paramRange(p), v: readParam(data, p), text: formatParam(p, readParam(data, p)), label: p.label, format: (x) => formatParam(p, x) }; };
  const spec = { range: 20, bands: [{ type: 'lowshelf', freq: 100, gain: k('LOW EQ'), label: 'Low' }, ...['LOW-MID', 'HIGH-MID'].map((n, i) => ({ type: 'peak', freq: k(`${n} F`), q: k(`${n} Q`), gain: k(`${n} EQ`), label: i ? 'High-Mid' : 'Low-Mid' })), { type: 'highshelf', freq: 10000, gain: k('HIGH EQ'), label: 'High' }] };
  const el = eqGraph({ spec, get, set, prev: prev?.algorithm === data[1] ? prev : undefined }); if (el) el.algorithm = data[1]; return el;
}
const patch = {
  key: 'patch', page: 'Patch', icon: '◆', label: 'Patch', size: SIZE, autoLoad: true, cols: 3, generator: true, patchKinds: ['effect'],
  init: () => P.blank(), params: P.PARAMS, sections: P.SECTIONS, name: (d) => nameOf(d), setName: (d, t) => setName(d, t), category: () => 'none', toCommon, fromCommon, fetch: fetchTemp,
  nameField: { length: P.CHARS, get: (d) => nameOf(d), set: (d, t) => setName(d, t), chars: String.fromCharCode(...range(94).map((i) => 32 + i)), label: 'Name', help: 'Up to 13 letters, digits and signs, without ~', send: (d, ctx) => P.change(ctx, d, P.NAME, P.CHARS) },
  note: 'Heard as you change it. Store keeps it: it is lost when another patch is selected.',
  groupInfo: {
    Algorithm: { note: 'The effects and their order. Off: switched off in this patch.', draw: ({ data }) => draw(data, true), wide: true },
    Master: { note: 'Foot Volume Level is what an assign to a pedal moves.' },
    ...Object.fromEntries(EQ_TITLES.map((t) => [t, { draw: (x) => drawEq(t, x) }])),
    ...Object.fromEntries(range(P.ASSIGNS).map((n) => [`Assign ${n + 1}`, { note: 'A pedal, foot switch or MIDI controller moves one setting between Target Min and Max.' }])),
  },
  galleries: [{ key: 'algorithms', page: 'Algorithms', param: 'algorithm', after: 'patch', label: (v, l) => `${l}${PARALLEL[v] ? `: ${PARALLEL[v].toLowerCase()}` : ''}`, note: 'Another algorithm starts with its own settings.', draw: drawAlgorithm }],
  sendAll: { label: 'Send', title: 'Play this on the unit, without storing it', build: P.playMessages },
  toSyx: (d, ctx) => fileMessages(d, ctx).flat(), fromSyx: (msgs) => { const d = gather(msgs, 'patch', SIZE); return d && P.fit(d); },
  slots: {
    label: 'Patches', banks: [[0, 'User A'], [1, 'User B'], [2, 'Preset A'], [3, 'Preset B']], count: () => PER_BANK, slotLabel: (bank, i) => P.patchLabel((bank + 2) % 4, i), name: (d) => nameOf(d), writable: (bank) => bank < 2,
    names: (bank) => (bank > 1 ? P.PRESETS.slice((bank - 2) * PER_BANK, (bank - 1) * PER_BANK) : null),
    note: (bank) => (bank < 2 ? `Edit opens a patch here and plays it. Reading and storing need ${LOAD} on the unit's display.` : 'Edit needs your own copy of the firmware (Load from firmware): the unit does not send presets by number. Play works on the unit\'s play page.'),
    fetch: openSlot, play: playSlot,
    fetchName: async (api, bank, i) => (bank > 1 ? P.PRESETS[(bank - 2) * PER_BANK + i] : nameOf(await fetchUser(api, bank, i))),
    store: (bank, i, ctx, d) => [...storeMessages(P.fit(d), ctx, userAt(bank, i)), writeRequest(ctx)],
    storeQuestion: (bank, i, ctx, d) => { const now = ctx?.names?.patch?.get?.(`${bank}:${i}`); return `Write "${nameOf(d)}" into user patch ${P.patchLabel(bank + 2, i)}${now ? `, which holds "${now}"` : ', replacing what it holds'}? The VF-1 must show ${LOAD}. Leave it switched on until this is done.${over(P.fit(d)) ? ' It keeps assign ends above 100 as 100: to keep them in full, press WRITE on the VF-1 instead.' : ''}`; },
    stored: async (api, bank, i, d) => (await readBack(() => fetchUser(api, bank, i), (x) => sameUsed(x, kept(d)))) || warn(api),
  },
};
const utility = {
  key: 'utility', mainlib: false, page: 'Utility', icon: '⚙', label: 'Utility settings', size: UTILITY_SIZE, autoLoad: true, cols: 4, namesFrom: ['patch'],
  init: P.initUtility, params: P.UTILITY_PARAMS, sections: P.UTILITY_SECTIONS, fetch: fetchUtility,
  note: 'Settings and scales are stored by the unit as you change them. The program map goes with Send to VF-1.',
  groupInfo: { ...Object.fromEntries(range(5).map((s) => [`Scale #${s + 1}`, { note: `For each note played in the key of C, the note the harmonist plays with Harmony on SCALE#${s + 1}. Other keys follow.` }])) },
  actions: [{ label: 'Send to VF-1', title: `Replaces all settings, scales and the program map, stores them and reads them back. Needs ${LOAD} on the unit's display`, run: sendUtility }],
  toSyx: (d, ctx) => utilityMessages(d, ctx).flat(), fromSyx: (msgs) => { const d = gather(msgs, 'utility', UTILITY_SIZE); return d && P.fitUtility(d); },
};

const def = {
  keyboard: false, // it ignores note messages (OS 1.13)
  identity: false,
  minGap: 5, gapAfter, tidySend,
  unitSetup: [
    { name: LOAD, value: 'on the display', where: WHERE, need: 'reading, storing and the program map.', required: true, more: 'Leave the unit there while you work: changes are heard there too. Only program changes need another page. EXIT leaves it.' },
    { name: 'MIDI Device ID', value: '1', where: 'UTILITY, NUMBER knob to MIDI, press {enter} ENTER, then PARAMETER > to the device ID', need: 'every message of this editor.', required: true, more: 'SysEx device ID 0 on this page is 1 on the unit. For another number, set one less here.' },
    { name: 'MIDI Channel', value: 'as on this page, or Omni on', where: 'UTILITY, NUMBER knob to MIDI, press {enter} ENTER', need: 'selecting patches with program changes.', more: 'Also on the Utility page here.' },
  ],
  coverage: 'Edits every stored setting: the 37 algorithms, effect order, the four assigns, utility settings, harmony scales, program map. Presets: names here; their settings come from your own copy of the firmware, or from the unit when selected there. Checked with its own OS in an emulator, not on hardware.',
  sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0 },
  speedTest: { target: { object: 'patch', label: 'Patch being played' } },
  describe, libraryItems, simulate, isOwn,
  recognise: (raw) => { const k = own(raw)?.at?.kind; return k === 'patch' || k === 'utility'; },
  isRequest: (raw) => isOwn(raw) && raw[5] === 0x11,
  fullDump: FULL,
  objects: [patch, utility],
  requests: [{ label: 'Patch being played', bytes: (ctx) => ask(ctx, TEMP, SIZE) }, { label: 'Utility settings', bytes: (ctx) => ask(ctx, UTILITY, UTILITY_SIZE) }],
};
export default withFirmware(def, firmware, ['patch']);

export const _test = { patch, storeMessages, utility, firmware, patchMessages, fileMessages, utilityMessages, writeRequest, applyRequest, gather, own, userAt, ask, choose, openSlot, playSlot, fetchTemp, fetchUser, fetchUtility, sendUtility, tidySend, gapAfter, demoPatch, summary, place, sameUsed, kept, TEMP };
