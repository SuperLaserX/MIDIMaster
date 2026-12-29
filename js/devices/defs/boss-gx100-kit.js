// The editor of the Boss GX-100 and GX-10: memories, system, input settings and program maps. The parameters are in
// boss-gx100-params.js. Built from Roland's MIDI implementation; the OS is encrypted, so nothing here comes from it.

import { rq1, dt1, parseDt1, readBlock, intToAddr, addrToInt } from '../../core/midi/roland.js';
import { byteName } from '../generic/namefield.js';
import { blockChain } from './fx-blocks.js';
import { gx100Params, settingsOf, FX_TYPES, FX_COUNT, MODEL, LIVE_AT, USER_AT, USER_STEP, A } from './boss-gx100-params.js';
import { gx100Translator, nameOf, setName } from './boss-gx100-translate.js';

const range = (n) => Array.from({ length: n }, (_, i) => i), hex = (l) => Array.from(l, (x) => x.toString(16).padStart(2, '0')).join(' '), wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const NAME_HELP = 'Sixteen characters: letters, digits, space and signs', NUMBER_SIZE = 4, CHUNK = 128, LONGEST = 241, HEAD = 3 + MODEL.length, FAMILY = 'boss-gx100';
/** Where a block longer than 128 bytes is cut: between two values. */
const CUTS = { common: [105], fx: [127], map: [128, 256, 384] };

/** name: 'GX-100' or 'GX-10'. */
export function gx100Editor({ name: N, coverage }) {
  const P = gx100Params(N), { PATCH, SYSTEM } = P, T = gx100Translator(P, FAMILY), USERS = P.N.user, PRESETS = P.N.preset, numberOf = (bank, i) => (bank === 1 ? P.N.first + i : i);
  const read = (api, address, size) => readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(address), size);
  const at = (parts) => ({ parts }), LIVE = at(PATCH.parts), users = new Map(), user = (i) => { if (!users.has(i)) users.set(i, at(P.userParts(i))); return users.get(i); };
  async function fetchParts(api, { parts }, size = PATCH.size) { const out = new Uint8Array(size); for (const b of parts) out.set(await read(api, b.address, b.size), b.offset); return out; }
  const writeParts = ({ parts }, data, dev) => parts.flatMap((b) => { const cuts = [0, ...(CUTS[b.name.split(' ')[0]] ?? []).filter((c) => c < b.size), b.size]; return cuts.slice(1).map((end, i) => dt1(MODEL, dev, intToAddr(b.address + cuts[i]), Array.from(data.slice(b.offset + cuts[i], b.offset + end)))); });
  /** Puts a DT1 into an object's data; false when it holds none of it. */
  function put({ parts }, p, d) {
    const a = addrToInt(p.addr); let hit = false;
    for (const b of parts) if (a < b.address + b.size && a + p.data.length > b.address) p.data.forEach((x, i) => { const k = a + i - b.address; if (k >= 0 && k < b.size) { d[b.offset + k] = x; hit = true; } });
    return hit;
  }
  const receiver = (L) => (raw, data) => { const p = parseDt1(raw, MODEL), d = Uint8Array.from(data); return p?.ok && put(L, p, d) ? d : null; };

  // ---------------------------------------------------------------- what an address holds
  const inside = (L, a) => L.parts.some((b) => a >= b.address && a < b.address + b.size);
  /** { key, object, label, L, slot } of an address, or null. */
  function place(a) {
    const hit = (key, label, L, slot, object = 'patch') => (inside(L, a) ? { key, object, label, L, slot } : null);
    if (a < A(1)) return hit('system', 'System', SYSTEM, undefined, 'system');
    if (a < USER_AT) return hit('live', 'Memory being played', LIVE);
    const i = Math.floor((a - USER_AT) / USER_STEP); return i < USERS ? hit(`user.${i}`, `Memory ${P.numberLabel(i)}`, user(i), i) : null;
  }
  const whole = (raw) => { const p = parseDt1(raw, MODEL); if (!p?.ok || !p.data.length) return null; const a = addrToInt(p.addr), w = place(a), z = place(a + p.data.length - 1); return w && w.key === z?.key ? { p, a, w } : null; };
  const fromSyx = (object, blank) => (msgs) => { const d = blank(); let key = null; for (const raw of msgs) { const x = whole(raw); if (x?.w.object === object && (key === null || key === x.w.key) && put(x.w.L, x.p, d)) key = x.w.key; } return key === null ? null : d; };
  function libraryItems(msgs) {
    const items = new Map();
    for (const m of msgs) {
      const x = whole(m), w = x?.w ?? { key: 'other', label: 'Other messages', object: null };
      if (!items.has(w.key)) items.set(w.key, { key: w.key, label: w.label, object: w.object, name: '', msgs: [] });
      const item = items.get(w.key); item.msgs.push(m); if (x && w.object === 'patch' && w.L.parts[0].address === x.a && x.p.data.length >= 16) item.name = nameOf(Uint8Array.from(x.p.data.slice(0, 16)));
    }
    return [...items.values()];
  }

  // ---------------------------------------------------------------- choosing memories: the Memory Number of the system settings
  const choose = (ctx, n) => dt1(MODEL, ctx.deviceId, intToAddr(0), [0, n >> 8, (n >> 4) & 15, n & 15]), playing = async (api) => (await read(api, 0, NUMBER_SIZE)).reduce((v, b) => v * 16 + b, 0);
  async function select(api, bank, i) {
    const n = numberOf(bank, i); await api.g.client.send(Uint8Array.from(choose(api.ctx, n)));
    for (let k = 0; k < 10; k++) { if (await playing(api) === n) return; await wait(50); }
    throw new Error(`The ${N} did not select ${P.numberLabel(n)}`);
  }

  // ---------------------------------------------------------------- pictures and notes
  const drawChain = ({ data }) => { const l = P.itemsOf(data); return blockChain(l ? (l.length ? l : ['No item']).map((x) => (typeof x === 'number' ? `Item ${x}` : x)) : ['The chain runs in a loop'], { perRow: 8, w: l ? 60 : 160 }); };
  /** One block for each FX, without lines: the numbers are not the order of the chain. */
  const drawFx = ({ data }) => { const el = document.createElement('div'); el.className = 'row'; for (const i of range(FX_COUNT)) el.append(blockChain([{ label: FX_TYPES[P.typeOf(data, i + 1)] ?? '?', sub: `FX ${i + 1} ${P.isOn(data, i + 1) ? 'on' : 'off'}` }], { perRow: 1, w: 130 })); return el; };
  const fxNote = (n) => (data) => { const type = P.typeOf(data, n), l = settingsOf(type); return l.length ? `${FX_TYPES[type]} has: ${l.join(', ')}. Roland does not say which number is which setting.` : `Roland lists no settings for ${FX_TYPES[type] ?? 'this type'}.`; };

  // ---------------------------------------------------------------- the memory
  const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]), sendName = (d, ctx) => dt1(MODEL, ctx.deviceId, intToAddr(LIVE_AT), Array.from(d.slice(0, 16)));
  const EMPTY = 'This memory has no effects and no chain: it was not read from a unit.', ends = (bank) => { const n = bank ? PRESETS : USERS; return `${P.numberLabel(numberOf(bank, 0))} - ${P.numberLabel(numberOf(bank, n - 1))}`; };
  const patch = {
    key: 'patch', page: 'Memory', icon: '◆', label: 'Memory', size: PATCH.size, autoLoad: true, cols: 3, namesFrom: ['patch'],
    init: P.blank, fetch: (api) => fetchParts(api, LIVE), params: P.PATCH_PARAMS, sections: P.PATCH_SECTIONS, receive: receiver(LIVE), name: nameOf, setName, toCommon: T.toCommon, fromCommon: T.fromCommon,
    nameField: { ...byteName({ at: 0, length: 16 }), card: 'Name', section: 'main', help: NAME_HELP, send: sendName },
    groupInfo: {
      Memory: { note: 'The type and the state of each FX, by number. The order of the sound is on Chain.', draw: drawFx, wide: true },
      Order: { note: 'The items of the chain from the input to the output. Roland numbers them and does not say which effect an item is.', draw: drawChain, wide: true },
      'Next item': { note: 'Which item comes after which; -1 is none. Only a chain without a loop goes to the unit.' },
      ...Object.fromEntries(range(FX_COUNT).map((i) => [`Settings of FX ${i + 1}`, { note: fxNote(i + 1), wide: true }])),
      'Switch state': { note: 'Whether each switch is on when the memory is chosen.' }, 'Manual mode: functions': { note: 'What each switch does while manual mode is on.' },
    },
    note: 'Edits the memory being played. Store keeps it in a user memory.',
    sendAll: { label: `Send to ${N}`, memory: false, title: 'Replaces the memory being played, not a stored one', build: (data, ctx) => writeParts(LIVE, data, ctx.deviceId) },
    toSyx: (data, ctx) => writeParts(LIVE, data, ctx.deviceId).flatMap((x) => Array.from(x)), fromSyx: fromSyx('patch', P.blank),
    slots: {
      label: 'Memories', banks: [[0, `User (${ends(0)})`], [1, `Preset (${ends(1)})`]], count: (bank) => (bank ? PRESETS : USERS), slotLabel: (bank, i) => P.numberLabel(numberOf(bank, i)), name: nameOf,
      recall: (bank, i, ctx) => [choose(ctx, numberOf(bank, i))], play: select,
      fetch: async (api, bank, i) => { if (bank === 0) return fetchParts(api, user(i)); await select(api, bank, i); return fetchParts(api, LIVE); },
      fetchName: async (api, bank, i) => { if (bank === 1) await select(api, bank, i); return nameOf(await read(api, bank === 1 ? LIVE_AT : user(i).parts[0].address, 16)); },
      // a preset has no address of its own: its name is read from the memory being played, only when asked
      scanNote: (bank) => (bank === 1 ? `The ${N} selects the presets one after another to give their names. Unsaved changes on the unit are lost.` : null),
      store: (_bank, i, ctx, data) => writeParts(user(i), data, ctx.deviceId), writable: (bank) => bank === 0,
      storeQuestion: (_bank, i, _ctx, data) => (P.isBlank(data) ? `${EMPTY} Replace memory ${P.numberLabel(i)} with it?` : null),
      stored: async (api, _bank, i, d) => { const ok = same(await fetchParts(api, user(i)), Uint8Array.from(d)); if (!ok) api.toast?.(`Not stored: the ${N} did not confirm it`, 'warn', 8000); return ok; },
      note: (bank) => (bank === 1 ? `The unit gives a preset only while it plays it: Edit selects it on the ${N}.` : 'Store writes the editor\'s memory into that place.'),
    },
  };

  // ---------------------------------------------------------------- system; the Memory Number is never sent with it
  const sent = at(SYSTEM.parts.map((b) => (b.name === 'common' ? { ...b, address: b.address + NUMBER_SIZE, offset: b.offset + NUMBER_SIZE, size: b.size - NUMBER_SIZE } : b)));
  const eqKey = (l) => P.SYSTEM_PARAMS.find((p) => p.group === 'Global EQ' && p.label === l).key;
  const system = {
    key: 'system', mainlib: false, page: 'System', icon: '⚙', label: 'System', size: SYSTEM.size, cols: 3, namesFrom: ['patch'], init: P.blankSystem, fetch: (api) => fetchParts(api, SYSTEM, SYSTEM.size), params: P.SYSTEM_PARAMS, sections: P.SYSTEM_SECTIONS, receive: receiver(SYSTEM),
    nameField: range(10).map((i) => { const b = SYSTEM.part(`input ${i + 1}`); return { ...byteName({ at: b.offset, length: 16 }), label: `Input setting ${i + 1}`, section: 'in', card: 'Names', keys: range(16).map((c) => `input${i + 1}_${c}`), help: NAME_HELP, send: (d, ctx) => dt1(MODEL, ctx.deviceId, intToAddr(b.address), Array.from(d.slice(b.offset, b.offset + 16))) }; }),
    groupInfo: {
      'Global EQ': { eq: { range: 20, bands: [{ type: 'lowshelf', freq: 100, gain: eqKey('LOW GAIN'), label: 'Low' }, { type: 'peak', freq: eqKey('LOW MID FREQ'), q: eqKey('LOW MID Q'), gain: eqKey('LOW MID GAIN'), label: 'Low-mid' }, { type: 'peak', freq: eqKey('HIGH MID FREQ'), q: eqKey('HIGH MID Q'), gain: eqKey('HIGH MID GAIN'), label: 'High-mid' }, { type: 'highshelf', freq: 10000, gain: eqKey('HIGH GAIN'), label: 'High' }] } },
      'Set by': { note: 'MEMORY: each memory has its own function. SYSTEM: the function on this page.' }, 'Manual mode: functions': { note: 'What each switch does while manual mode is on.' },
    },
    note: `Settings for all memories; the ${N} takes them as you change them.`,
    sendAll: { label: `Send to ${N}`, memory: true, question: () => `Replace all system settings of the ${N}, with its input settings and program maps?`, build: (data, ctx) => writeParts(sent, data, ctx.deviceId) },
    toSyx: (data, ctx) => writeParts(sent, data, ctx.deviceId).flatMap((x) => Array.from(x)), fromSyx: fromSyx('system', P.blankSystem),
  };

  // ---------------------------------------------------------------- complete dump
  const asks = (L) => (ctx) => L.parts.map((b) => rq1(MODEL, ctx.deviceId, intToAddr(b.address), b.size)), PACE = 0.015, sum = (L) => L.parts.reduce((n, b) => n + b.size, 0);
  const step = (label, key, L, extra) => ({ label, bytes: asks(L), accept: (raw) => whole(raw)?.w.key === key, expect: (got) => got.reduce((n, x) => n + (parseDt1(x, MODEL)?.data.length ?? 0), 0) >= sum(L), seconds: Math.round(L.parts.length * PACE * 10) / 10 + 0.5, timeout: 4000, quiet: 1500, ...extra });
  const fullDump = [step('System', 'system', SYSTEM), step('Memory being played', 'live', LIVE), ...range(USERS).map((i) => step(`Memory ${P.numberLabel(i)}`, `user.${i}`, user(i), { entry: 'User memories' }))];

  // ---------------------------------------------------------------- demo unit
  function simulate() {
    /** Demo sounds of our own: a few effects on, in a chain. */
    const demo = (t, i) => { const d = setName(P.blank(), t); [8, 37, 4, 13, 61].forEach((type, k) => P.setFx(d, k + 1, (type + (i % 3)) % FX_TYPES.length, k !== i % 5)); d.set([1, 2, 3, 4, 5, 0], P.CHAIN); return d; };
    const kept = new Map(), userData = (i) => { if (!kept.has(i)) kept.set(i, demo(`DEMO ${i + 1}`, i)); return kept.get(i); }, state = { live: demo('DEMO 1', 0), system: P.blankSystem() };
    const dataOf = (w) => (w.key === 'live' ? state.live : w.key === 'system' ? state.system : userData(w.slot));
    /** The array and index behind an address. */
    const cell = (a, w = place(a)) => { const b = w?.L.parts.find((x) => a >= x.address && a < x.address + x.size); return b ? [dataOf(w), b.offset + a - b.address] : null; };
    return {
      state,
      handle(d) {
        if (d[0] !== 0xf0) return [];
        if (d[1] === 0x7e && d[3] === 6 && d[4] === 1) return [Uint8Array.from([0xf0, 0x7e, 0x10, 6, 2, 0x41, 0x0b, 4, 0, 0, N === 'GX-10' ? 1 : 0, 0, 0, 0, 0xf7])];
        if (d[1] !== 0x41 || MODEL.some((b, i) => d[3 + i] !== b)) return null;
        if (d[2] !== 0x10 && d[2] !== 0x7f) return [];
        if (d[HEAD] === 0x12) {
          const p = parseDt1(d, MODEL); if (!p?.ok) return [];
          const a = addrToInt(p.addr); p.data.forEach((b, i) => { const c = cell(a + i); if (c) c[0][c[1]] = b; });
          if (a < NUMBER_SIZE) { const n = Array.from(state.system.slice(0, 4)).reduce((v, b) => v * 16 + b, 0); if (P.valid(n)) state.live = Uint8Array.from(n < USERS ? userData(n) : demo(`PRESET ${n - P.N.first + 1}`, n)); }
          return [];
        }
        if (d[HEAD] !== 0x11) return [];
        const a = addrToInt(Array.from(d.slice(HEAD + 1, HEAD + 5))), size = addrToInt(Array.from(d.slice(HEAD + 5, HEAD + 9))), w = place(a), bytes = range(size).map((i) => { const c = cell(a + i, w); return c && c[0][c[1]]; }), out = [];
        for (let i = 0; i < size; i++) { if (bytes[i] === null) continue; let n = 1; while (i + n < size && bytes[i + n] !== null && n < LONGEST) n++; out.push(Uint8Array.from(dt1(MODEL, 0x10, intToAddr(a + i), bytes.slice(i, i + n)))); i += n - 1; }
        return out;
      },
    };
  }

  const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && MODEL.every((b, i) => raw[3 + i] === b), number = (raw, i) => addrToInt(Array.from(raw.slice(HEAD + i, HEAD + i + 4)));
  const def = {
    keyboard: false, // the MIDI chart: note messages are not recognised
    coverage,
    describeIdentity: (raw) => (raw?.length === 15 && raw[1] === 0x7e && raw[3] === 6 && raw[4] === 2 && raw[5] === 0x41 && raw[6] === 0x0b && raw[7] === 4 && raw[8] === 0 && raw[9] === 0 && raw[10] === (N === 'GX-10' ? 1 : 0) ? `Boss ${N}` : null),
    sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0x10 }, minGap: 10, speedTest: { target: { object: 'patch', label: 'Memory being played' } },
    describe(raw) {
      if (!isOwn(raw)) return null;
      const p = parseDt1(raw, MODEL), what = place(number(raw, 1))?.label ?? hex(raw.slice(HEAD + 1, HEAD + 5));
      return p ? `${N} ${what} (${p.data.length} bytes)${p.ok ? '' : ' checksum error'}` : raw[HEAD] === 0x11 ? `${N} request ${what}, size ${number(raw, 5)}` : null;
    },
    recognise: (raw) => !!parseDt1(raw, MODEL)?.ok, isOwn, isRequest: (raw) => isOwn(raw) && raw[HEAD] === 0x11, simulate, libraryItems, fullDump,
    /** Why a message of a file does not go to the unit, or null. */
    skipOnSend(m) {
      const raw = Uint8Array.from(m); if (!isOwn(raw)) return null;
      if (raw[HEAD] === 0x11) return place(number(raw, 1)) ? null : `a request outside the known memory of the ${N}`;
      const p = parseDt1(raw, MODEL); if (!p?.ok) return 'a damaged message (checksum)';
      return whole(raw) ? null : 'an address this editor does not know';
    },
    objects: [patch, system],
    requests: [{ label: 'Memory being played', bytes: asks(at([LIVE.parts[0]])) }, { label: 'System', bytes: asks(SYSTEM) }],
  };
  return { def, _test: { P, T, place, user, LIVE, sent, writeParts, choose, CHUNK } };
}
