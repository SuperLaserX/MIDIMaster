// The editor of the Boss GT-1000 and GT-1000CORE: patches, pedalboard, system, input settings, program maps and STOMPBOX names. The
// parameters are in boss-gt1000-params.js. Built from Roland's MIDI implementation; the OS is encrypted, so nothing here comes from it.

import { rq1, dt1, dt1Chunks, parseDt1, readBlock, intToAddr, addrToInt } from '../../core/midi/roland.js';
import { byteName } from '../generic/namefield.js';
import { blockChain } from './fx-blocks.js';
import { gt1000Params, FX_TYPES, MODEL, USER, PRESETS, PLACES, A } from './boss-gt1000-params.js';
import { gt1000Translator, nameOf, setName } from './boss-gt1000-translate.js';
import { STOMPS } from './boss-gt1000-data.js';

const CHUNK = 128, STEP = A(0, 1), range = (n) => Array.from({ length: n }, (_, i) => i), hex = (l) => Array.from(l, (x) => x.toString(16).padStart(2, '0')).join(' ');
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); }), NAME_HELP = 'Sixteen characters: letters, digits, space and signs';
/** The STOMPBOX names: ten memories of names for each effect, 16 characters each, in three runs per memory. */
const STOMP = { at: A(0x30, 0x0a), memories: 10, runs: [[A(0), 37], [A(0, 0x0a), 6], [A(0, 0x1e), 1]], size: 16 * STOMPS.length };
const FIXED = { Comp: 'COMPRESSOR', Dist: 'DISTORTION 1 and 2', Preamp: 'AIRD PREAMP', Ns: 'NOISE SUPPRESSOR', Eq: 'EQUALIZER', Delay: 'DELAY 1 to 4', MstDelay: 'MASTER DELAY', Chorus: 'CHORUS', Reverb: 'REVERB', PedalFx: 'PEDAL FX', Divider: 'DIVIDER' };
const FX_NAME = new Map(FX_TYPES.flatMap(([name, kind]) => [[`Fx${kind}`, name], ...(kind.endsWith('Bass') ? [[kind, name]] : [])])); FX_NAME.set('TouchWahBass', FX_NAME.get('TWahBass'));
const stompName = (n) => FX_NAME.get(n) ?? FIXED[n];
/** Longer blocks go in parts; the chain (49 bytes from 104 of the effect block) stays in one message. */
const CUTS = new Map([['efct', [104, 153]]]);

/** core: the GT-1000CORE; name: as the texts call it. */
export function gt1000Editor({ core, name: N, family, coverage }) {
  const P = Object.assign(gt1000Params(core), { family }), { PATCH, SYSTEM, PATCH_NUMBERS } = P, T = gt1000Translator(P, N);
  const read = (api, address, size) => readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(address), size);
  const write = (dev, address, bytes) => dt1Chunks(MODEL, dev, intToAddr(address), Array.from(bytes), CHUNK);
  const at = (parts) => ({ parts }), LIVE = at(PATCH.parts), users = new Map(), user = (i) => { if (!users.has(i)) users.set(i, at(P.partsAt(PLACES.user(i)))); return users.get(i); }, BOARD = at(P.partsAt(PLACES.board));
  async function fetchParts(api, { parts }, size = PATCH.size) { const out = new Uint8Array(size); for (const b of parts) out.set(await read(api, b.address, b.size), b.offset); return out; }
  const writeParts = ({ parts }, data, dev) => parts.flatMap((b) => { const cuts = [0, ...(CUTS.get(b.name) ?? []).filter((c) => c < b.size), b.size]; return cuts.slice(1).flatMap((end, i) => write(dev, b.address + cuts[i], data.slice(b.offset + cuts[i], b.offset + end))); });
  /** Puts a DT1 into an object's data; false when it holds none of it. */
  function put({ parts }, p, d) {
    const a = addrToInt(p.addr); let hit = false;
    for (const b of parts) if (a < b.address + b.size && a + p.data.length > b.address) p.data.forEach((x, i) => { const k = a + i - b.address; if (k >= 0 && k < b.size) { d[b.offset + k] = x; hit = true; } });
    return hit;
  }
  const receiver = (L) => (raw, data) => { const p = parseDt1(raw, MODEL), d = Uint8Array.from(data); return p?.ok && put(L, p, d) ? d : null; };

  // ---------------------------------------------------------------- STOMPBOX names
  const stompAddress = (m, i) => { let n = i; for (const [o, count] of STOMP.runs) { if (n < count) return STOMP.at + o + m * STEP + 16 * n; n -= count; } return null; };
  /** Memory m's runs as parts of an object. */
  const stompRuns = range(STOMP.memories).map((m) => { let offset = 0; return at(STOMP.runs.map(([o, count]) => { const p = { name: 'names', address: STOMP.at + o + m * STEP, size: 16 * count, offset }; offset += p.size; return p; })); }), stompParts = (m) => stompRuns[m];

  // ---------------------------------------------------------------- what an address holds
  const USER_AT = PLACES.user(0), inside = (L, a) => L.parts.some((b) => a >= b.address && a < b.address + b.size);
  /** { key, object, label, L } of an address, or null. */
  function place(a) {
    if (a < A(1)) return inside(SYSTEM, a) ? { key: 'system', object: 'system', label: 'System', L: SYSTEM } : null;
    const top = Math.floor(a / A(1)), hit = (key, label, L, slot, object = 'patch') => (inside(L, a) ? { key, object, label, L, slot } : null);
    if (top === 0x10) return hit('live', 'Patch being played', LIVE);
    if (top === 0x28 && !core) return hit('board', 'Pedalboard', BOARD);
    if (top === 0x30) { for (const m of range(STOMP.memories)) { const w = hit(`stomp.${m}`, `STOMPBOX names ${m + 1}`, stompParts(m), m, 'stompbox'); if (w) return w; } return null; }
    for (const base of USER_AT) { const i = Math.floor((a - base) / STEP); if (i >= 0 && i < USER) { const w = hit(`user.${i}`, `Patch ${PATCH_NUMBERS[i]}`, user(i), i); if (w) return w; } }
    return null;
  }
  const whole = (raw) => { const p = parseDt1(raw, MODEL); if (!p?.ok || !p.data.length) return null; const a = addrToInt(p.addr), w = place(a), z = place(a + p.data.length - 1); return w && w.key === z?.key ? { p, a, w } : null; };
  const fromSyx = (object, blank) => (msgs) => { const d = blank(); let key = null; for (const raw of msgs) { const x = whole(raw); if (x?.w.object === object && (key === null || key === x.w.key) && put(x.w.L, x.p, d)) key = x.w.key; } return key === null ? null : d; };
  const isPatchName = (x) => x.w.object === 'patch' && x.w.L.parts[0].address === x.a && x.p.data.length >= 16;
  function libraryItems(msgs) {
    const items = new Map();
    for (const m of msgs) {
      const x = whole(m), w = x?.w ?? { key: 'other', label: 'Other messages', object: null };
      if (!items.has(w.key)) items.set(w.key, { key: w.key, label: w.label, object: w.object, name: '', msgs: [] });
      const item = items.get(w.key); item.msgs.push(m); if (x && isPatchName(x)) item.name = nameOf(Uint8Array.from(x.p.data.slice(0, 16)));
    }
    return [...items.values()];
  }

  // ---------------------------------------------------------------- choosing patches: the Patch Number of the system settings
  const NUMBER = 0, NUMBER_SIZE = 4, nibbles = (n) => [0, n >> 8, (n >> 4) & 15, n & 15], numberOf = (bank, i) => (bank === 1 ? USER + i : i), choose = (ctx, n) => dt1(MODEL, ctx.deviceId, intToAddr(NUMBER), nibbles(n));
  const playing = async (api) => (await read(api, NUMBER, NUMBER_SIZE)).reduce((v, b) => v * 16 + b, 0);
  async function select(api, bank, i) {
    const n = numberOf(bank, i); await api.g.client.send(Uint8Array.from(choose(api.ctx, n)));
    for (let k = 0; k < 10; k++) { if (await playing(api) === n) return; await wait(50); }
    throw new Error(`The ${N} did not select ${PATCH_NUMBERS[n]}`);
  }

  // ---------------------------------------------------------------- pictures and curves
  const ON = { 'PEDAL FX': 'pfx_0', COMPRESSOR: 'comp_0', CHORUS: 'cho_0', REVERB: 'rev_0', 'MASTER DELAY': 'mdly_0' };
  const switchOf = (n) => { const m = /^(DISTORTION|AIRD PREAMP|NOISE SUPPRESSOR|FX|EQUALIZER|DELAY) (\d)$/.exec(n); return ON[n] ?? (m && `${{ DISTORTION: 'dist', 'AIRD PREAMP': 'amp', 'NOISE SUPPRESSOR': 'ns', FX: 'fx', EQUALIZER: 'eq', DELAY: 'dly' }[m[1]]}${m[2]}_0`); };
  const drawChain = ({ data }) => blockChain(P.chainShown(data).map((e) => { const label = P.nameOfElement(e), key = switchOf(label), on = key && P.byKey.has(key) ? P.read(data, key) : null, type = /^fx\d_0$/.test(key ?? '') ? P.textOf(P.byKey.get(key.replace('_0', '_1')), P.read(data, key.replace('_0', '_1'))) : ''; return { label, sub: on === null ? '' : on ? type || 'on' : 'off' }; }), { perRow: 7, w: 96 });
  const eqOf = (k) => ({ range: 20, bands: [{ type: 'lowshelf', freq: 100, gain: `${k}_2`, label: 'Low' }, { type: 'peak', freq: `${k}_5`, q: `${k}_6`, gain: `${k}_7`, label: 'Low-mid' }, { type: 'peak', freq: `${k}_8`, q: `${k}_9`, gain: `${k}_10`, label: 'High-mid' }, { type: 'highshelf', freq: 10000, gain: `${k}_3`, label: 'High' }] });

  // ---------------------------------------------------------------- the patch
  const sendName = (d, ctx) => dt1(MODEL, ctx.deviceId, intToAddr(PATCH.part('common').address), Array.from(d.slice(0, 16))), BANK = core ? ['U001 - U250', 'P001 - P250'] : ['U01-1 - U50-5', 'P01-1 - P50-5'];
  const memory = (bank, i) => (bank === 2 ? BOARD : user(i));
  const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
  const patch = {
    key: 'patch', page: 'Patch', icon: '◆', label: 'Patch', size: PATCH.size, autoLoad: true, cols: 3, namesFrom: ['patch'],
    init: P.blank, fetch: (api) => fetchParts(api, LIVE), params: P.PATCH_PARAMS, sections: P.PATCH_SECTIONS, receive: receiver(LIVE), name: nameOf, setName, toCommon: T.toCommon, fromCommon: T.fromCommon,
    nameField: { ...byteName({ at: 0, length: 16 }), group: 'Name', help: NAME_HELP, send: sendName },
    groupInfo: {
      Place: { note: 'What comes before what, from the input. A divider starts two paths; its mixer joins them.', draw: drawChain, wide: true },
      ...Object.fromEntries([1, 2, 3, 4].map((n) => [`EQUALIZER ${n}: parametric`, { eq: eqOf(`eq${n}`) }])),
      'Switch state': { note: 'Whether each switch is on when the patch is chosen.' }, 'Set by': { note: 'PATCH: each patch has its own function. SYSTEM: the function on the System page.' }, 'Manual mode': { note: 'What each switch does while manual mode is on.' },
    },
    note: 'Edits the patch being played. Store keeps it in a user patch.',
    sendAll: { label: `Send to ${N}`, memory: false, title: 'Replaces the patch being played, not a memory', build: (data, ctx) => writeParts(LIVE, data, ctx.deviceId) },
    toSyx: (data, ctx) => writeParts(LIVE, data, ctx.deviceId).flatMap((x) => Array.from(x)), fromSyx: fromSyx('patch', P.blank),
    slots: {
      label: 'Patches', banks: [[0, `User (${BANK[0]})`], [1, `Preset (${BANK[1]})`], ...(core ? [] : [[2, 'Pedalboard']])], count: (bank) => (bank === 2 ? 1 : 250), slotLabel: (bank, i) => (bank === 2 ? 'Pedalboard' : PATCH_NUMBERS[numberOf(bank, i)]), name: nameOf,
      recall: (bank, i, ctx) => (bank === 2 ? [] : [choose(ctx, numberOf(bank, i))]),
      play: async (api, bank, i) => { if (bank === 2) throw new Error(`Choose the pedalboard on the ${N}`); return select(api, bank, i); },
      fetch: async (api, bank, i) => { if (bank !== 1) return fetchParts(api, memory(bank, i)); await select(api, bank, i); return fetchParts(api, LIVE); },
      fetchName: async (api, bank, i) => { if (bank === 1) await select(api, bank, i); return nameOf(await read(api, (bank === 1 ? LIVE : memory(bank, i)).parts[0].address, 16)); },
      // a preset's name is read from the patch being played: only when asked
      scanNote: (bank) => (bank === 1 ? `The ${N} selects the presets one after another to give their names. Unsaved changes on the unit are lost.` : null),
      store: (bank, i, ctx, data) => writeParts(memory(bank, i), data, ctx.deviceId), writable: (bank) => bank !== 1,
      stored: async (api, bank, i, d) => { const ok = same(await fetchParts(api, memory(bank, i)), Uint8Array.from(d)); if (!ok) api.toast?.(`Not stored: the ${N} did not confirm it`, 'warn', 8000); return ok; },
      note: (bank) => (bank === 1 ? `The unit gives a preset only while it plays it: Edit selects it on the ${N}.` : bank === 2 ? 'The sound of the pedalboard, kept apart from the patches.' : 'Store writes the editor\'s patch into that memory.'),
    },
  };

  // ---------------------------------------------------------------- system
  const setup = SYSTEM.part('setup'), sent = at(SYSTEM.parts.filter((b) => b !== setup).map((b) => (b.name === 'common' ? { ...b, address: b.address + NUMBER_SIZE, offset: b.offset + NUMBER_SIZE, size: b.size - NUMBER_SIZE } : b)));
  const outEq = (group) => { const k = (l) => P.SYSTEM_PARAMS.find((p) => p.group === group && p.label === l)?.key; return { range: 20, bands: [{ type: 'lowshelf', freq: 100, gain: k('LOW GAIN'), label: 'Low' }, { type: 'peak', freq: k('MID FREQ'), q: k('MID Q'), gain: k('MID GAIN'), label: 'Mid' }, { type: 'highshelf', freq: 10000, gain: k('HIGH GAIN'), label: 'High' }] }; };
  const system = {
    key: 'system', mainlib: false, page: 'System', icon: '⚙', label: 'System', size: SYSTEM.size, cols: 3, namesFrom: ['patch'], init: P.blankSystem, fetch: (api) => fetchParts(api, SYSTEM, SYSTEM.size), params: P.SYSTEM_PARAMS, sections: P.SYSTEM_SECTIONS, receive: receiver(SYSTEM),
    nameField: range(P.INPUTS).map((i) => { const b = SYSTEM.part(`input ${i + 1}`); return { ...byteName({ at: b.offset, length: 16 }), label: `Input setting ${i + 1}`, section: 'in', card: 'Names', keys: range(16).map((c) => `in${i + 1}n_${c}`), help: NAME_HELP, send: (d, ctx) => dt1(MODEL, ctx.deviceId, intToAddr(b.address), Array.from(d.slice(b.offset, b.offset + 16))) }; }),
    groupInfo: { ...Object.fromEntries(['MAIN L', 'MAIN R', 'SUB L', 'SUB R'].map((o) => [`${o} global EQ`, { eq: outEq(`${o} global EQ`) }])), 'Set by': { note: 'PATCH: each patch has its own function. SYSTEM: the function on this page.' }, 'Knobs on the play screen': { note: 'What each knob changes while you play.' } },
    note: `Settings for all patches; the ${N} keeps them as you change them.`,
    sendAll: { label: `Send to ${N}`, memory: true, question: () => `Replace all system settings of the ${N}, with its input settings and program maps?`, build: (data, ctx) => writeParts(sent, data, ctx.deviceId) },
    toSyx: (data, ctx) => writeParts(sent, data, ctx.deviceId).flatMap((x) => Array.from(x)), fromSyx: fromSyx('system', P.blankSystem),
  };

  // ---------------------------------------------------------------- STOMPBOX names
  const blankNames = () => new Uint8Array(STOMP.size).fill(32), stompMessages = (m, d, ctx) => writeParts(stompParts(m), d, ctx.deviceId);
  const stompbox = {
    key: 'stompbox', mainlib: false, page: 'STOMPBOX names', icon: '▤', label: 'STOMPBOX names', size: STOMP.size, cols: 3, notLive: true, init: blankNames, params: [], sections: [{ key: 'names', label: 'Names' }], receive: () => null,
    nameField: STOMPS.map((n, i) => ({ ...byteName({ at: 16 * i, length: 16 }), label: stompName(n), section: 'names', card: FX_NAME.has(n) ? 'FX types' : 'Effects', help: NAME_HELP })),
    note: 'Each effect has ten STOMPBOX memories. A page holds the names of one number for every effect: Edit reads it, Store writes it.',
    toSyx: (d, ctx) => stompMessages(0, d, ctx).flatMap((x) => Array.from(x)), fromSyx: fromSyx('stompbox', blankNames),
    slots: {
      label: 'STOMPBOX numbers', banks: [[0, 'Names']], count: () => STOMP.memories, slotLabel: (_b, i) => String(i + 1), names: () => range(STOMP.memories).map((i) => `STOMPBOX ${i + 1} of each effect`), writable: () => true,
      fetch: (api, _b, i) => fetchParts(api, stompParts(i), STOMP.size), store: (_b, i, ctx, d) => stompMessages(i, d, ctx),
      storeQuestion: (_b, i) => `Replace the names of STOMPBOX ${i + 1} of every effect?`, note: () => 'Only the names are here: the settings of a STOMPBOX stay on the unit.',
    },
  };

  // ---------------------------------------------------------------- complete dump
  const asks = (L) => (ctx) => L.parts.map((b) => rq1(MODEL, ctx.deviceId, intToAddr(b.address), b.size)), PACE = 0.015, sum = (L) => L.parts.reduce((n, b) => n + b.size, 0);
  const step = (label, key, L, extra) => ({ label, bytes: asks(L), accept: (raw) => whole(raw)?.w.key === key, expect: (got) => got.reduce((n, x) => n + (parseDt1(x, MODEL)?.data.length ?? 0), 0) >= sum(L), seconds: Math.round(L.parts.length * PACE * 10) / 10 + 0.5, timeout: 4000, quiet: 1500, ...extra });
  const fullDump = [step('System', 'system', SYSTEM), step('Patch being played', 'live', LIVE), ...range(USER).map((i) => step(`Patch ${PATCH_NUMBERS[i]}`, `user.${i}`, user(i), { entry: 'User patches' })), ...(core ? [] : [step('Pedalboard', 'board', BOARD)]), ...range(STOMP.memories).map((m) => step(`STOMPBOX names ${m + 1}`, `stomp.${m}`, stompParts(m), { entry: 'STOMPBOX names' }))];

  // ---------------------------------------------------------------- demo unit
  function simulate() {
    const named = (t) => setName(P.blank(), t), users = new Map(), userData = (i) => { if (!users.has(i)) users.set(i, named(`DEMO ${i + 1}`)); return users.get(i); };
    const state = { live: named('DEMO 1'), board: named('PEDALBOARD'), system: P.blankSystem(), stomp: range(STOMP.memories).map((m) => { const d = blankNames(); STOMPS.forEach((_n, i) => byteName({ at: 16 * i, length: 16 }).set(d, `STOMPBOX ${m + 1}`)); return d; }) };
    const dataOf = (w) => (w.key === 'live' ? state.live : w.key === 'board' ? state.board : w.key === 'system' ? state.system : w.object === 'stompbox' ? state.stomp[w.slot] : userData(w.slot));
    /** The array and index behind an address. */
    const cell = (a, w = place(a)) => { const b = w?.L.parts.find((x) => a >= x.address && a < x.address + x.size); return b ? [dataOf(w), b.offset + a - b.address] : null; };
    return {
      state,
      handle(d) {
        if (d[0] !== 0xf0) return [];
        if (d[1] === 0x7e && d[3] === 6 && d[4] === 1) return [Uint8Array.from([0xf0, 0x7e, 0x10, 6, 2, 0x41, 0x4f, 3, 0, 0, core ? 2 : 0, 0, core ? 0 : 1, 0, 0xf7])];
        if (d[1] !== 0x41 || MODEL.some((b, i) => d[3 + i] !== b)) return null;
        if (d[2] !== 0x10 && d[2] !== 0x7f) return [];
        if (d[7] === 0x12) {
          const p = parseDt1(d, MODEL); if (!p?.ok) return [];
          const a = addrToInt(p.addr); p.data.forEach((b, i) => { const c = cell(a + i); if (c) c[0][c[1]] = b; });
          if (a < NUMBER + NUMBER_SIZE) { const n = Array.from(state.system.slice(0, 4)).reduce((v, b) => v * 16 + b, 0); state.live = Uint8Array.from(n < USER ? userData(n) : named(`PRESET ${n - USER + 1}`)); }
          return [];
        }
        if (d[7] !== 0x11) return [];
        const a = addrToInt(Array.from(d.slice(8, 12))), size = addrToInt(Array.from(d.slice(12, 16))), w = place(a), bytes = range(size).map((i) => { const c = cell(a + i, w); return c && c[0][c[1]]; }), out = [];
        for (let i = 0; i < size; i++) { if (bytes[i] === null) continue; let n = 1; while (i + n < size && bytes[i + n] !== null && n < 241) n++; out.push(Uint8Array.from(dt1(MODEL, 0x10, intToAddr(a + i), bytes.slice(i, i + n)))); i += n - 1; }
        return out;
      },
    };
  }

  const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && MODEL.every((b, i) => raw[3 + i] === b), addressOf = (raw) => addrToInt(Array.from(raw.slice(8, 12)));
  const def = {
    keyboard: false, // the MIDI chart: note messages are not recognised
    unitSetup: [{ name: 'Device ID', value: '17', where: 'MENU > MIDI > MIDI SETTING > DEVICE ID', need: 'every message of this editor.', required: true, more: 'Device ID 17 is 16 on this page: one less. For another number, set the device ID here to match.' }],
    coverage,
    describeIdentity: (raw) => (raw?.length === 15 && raw[1] === 0x7e && raw[3] === 6 && raw[4] === 2 && raw[5] === 0x41 && raw[6] === 0x4f && raw[7] === 3 && raw[8] === 0 && raw[9] === 0 && (raw[10] === 2) === core ? (raw[10] === 1 ? 'Boss GT-1000L' : `Boss ${N}`) : null),
    sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0x10 }, minGap: 10, speedTest: { target: { object: 'patch', label: 'Patch being played' } },
    describe(raw) {
      if (!isOwn(raw)) return null;
      const p = parseDt1(raw, MODEL), what = place(addressOf(raw))?.label ?? hex(raw.slice(8, 12));
      return p ? `${N} ${what} (${p.data.length} bytes)${p.ok ? '' : ' checksum error'}` : raw[7] === 0x11 ? `${N} request ${what}, size ${addrToInt(Array.from(raw.slice(12, 16)))}` : null;
    },
    recognise: (raw) => !!parseDt1(raw, MODEL)?.ok, isOwn, isRequest: (raw) => isOwn(raw) && raw[7] === 0x11, simulate, libraryItems, fullDump,
    /** Why a message of a file does not go to the unit, or null. */
    skipOnSend(m) {
      const raw = Uint8Array.from(m); if (!isOwn(raw)) return null;
      if (raw[7] === 0x11) return place(addressOf(raw)) ? null : `a request outside the known memory of the ${N}`;
      const p = parseDt1(raw, MODEL); if (!p?.ok) return 'a damaged message (checksum)';
      return whole(raw) ? null : 'an address this editor does not know';
    },
    objects: [patch, system, stompbox],
    requests: [{ label: 'Patch being played', bytes: (ctx) => asks(at([LIVE.parts[0]]))(ctx) }, { label: 'System', bytes: asks(SYSTEM) }],
  };
  return { def, _test: { P, T, place, select, stompAddress, choose, user, BOARD, LIVE, sent, setup, writeParts } };
}
