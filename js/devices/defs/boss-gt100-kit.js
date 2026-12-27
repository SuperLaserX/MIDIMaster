// The editor of the Boss GT-100 family: messages, pages, demo unit. A model gives its parameters (gt100Params, boss-gt100-params.js)
// and a few facts (boss-gt100.js). The unit answers and stores on every screen. Patch numbers and the other commands work only
// while the unit is in its editor mode, which it leaves again unless the person follows the panel.

import { rq1, dt1, parseDt1, readBlock, intToAddr, addrToInt } from '../../core/midi/roland.js';
import { writeParam } from '../../core/model/memmap.js';
import { byteName } from '../generic/namefield.js';
import { blockChain } from './fx-blocks.js';
import { range } from './boss-gt100-base.js';

const U8 = (m) => Uint8Array.from(m), TOP = 128 ** 3, same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const EDITOR = 0x7f * TOP + 1, NUMBER = 128 * 128; // 7F 00 00 01: editor mode; 00 01 00 00: the patch being played, by number

/**
 * model: { id, name, D, P, T, users, presets, patchName(v), live, userAt, presetAt (addresses), system (parts), identity, demo: [[name, (put, on) => ...]], more: rest of the def }
 * and where it differs: { on, kind: chain element -> key of its switch or type; chainNote, noAnswer, groupInfo, systemInfo }
 */
export function gt100Editor(model) {
  const { name: UNIT, D, P, T, users, presets, patchName, live, userAt, presetAt, identity, demo } = model, { MODEL, SIZE, NAMES_AT, NAME_LEN } = P;
  const COUNT = [users, presets], STEP = 128 * 128, memory = (bank, i) => (bank ? presetAt : userAt) + i * STEP, numberOf = (bank, i) => i + users * bank;
  const dev = (ctx) => ctx?.deviceId ?? 0, ask = (ctx, addr, size) => rq1(MODEL, dev(ctx), intToAddr(addr), size), say = (ctx, addr, data) => dt1(MODEL, dev(ctx), intToAddr(addr), Array.from(data));
  const { nameOf, setName } = T;

  // ---------------------------------------------------------------- messages
  const patchMessages = (d, ctx, base = live) => P.CUTS.map(([o, n]) => say(ctx, base + o, d.slice(o, o + n)));
  const systemMessages = (d, ctx) => P.SYSTEM_CUTS.map(([o, n]) => say(ctx, P.systemAt(o), d.slice(o, o + n)));
  const PARTS = model.system;
  /** What an address holds: { kind, key, offset, label }; null when nothing of the unit's. */
  function place(a) {
    const part = PARTS.findIndex((b) => a >= b.address && a < b.address + b.size); if (part >= 0) return { kind: 'system', key: 'system', offset: PARTS[part].offset + a - PARTS[part].address, label: 'System settings' };
    if (a >= live && a < live + SIZE) return { kind: 'patch', key: 'live', offset: a - live, label: 'Patch being played' };
    for (const bank of [0, 1]) { const i = Math.floor((a - memory(bank, 0)) / STEP), offset = a - memory(bank, i); if (i >= 0 && i < COUNT[bank] && offset < SIZE) return { kind: 'patch', key: `${bank}:${i}`, offset, label: `${bank ? 'Preset' : 'User patch'} ${patchName(numberOf(bank, i))}` }; }
    return a >= NUMBER && a < NUMBER + 2 ? { kind: 'number', key: 'number', offset: a - NUMBER, label: 'Patch number' } : null;
  }
  const own = (raw) => { const p = parseDt1(raw, MODEL); return p?.ok ? { ...p, at: place(addrToInt(p.addr)) } : null; };
  const KNOWN = { patch: P.KNOWN, system: P.SYSTEM_KNOWN };
  /** The data of the first whole object of a kind in messages; the unused places stay 0. */
  function gather(msgs, kind, key = null) {
    const known = KNOWN[kind], found = new Map();
    for (const raw of msgs) {
      const p = own(U8(raw)); if (p?.at?.kind !== kind || (key && p.at.key !== key)) continue;
      if (!found.has(p.at.key)) found.set(p.at.key, { d: new Uint8Array(known.length), have: new Uint8Array(known.length) });
      const x = found.get(p.at.key); p.data.forEach((b, i) => { const o = p.at.offset + i; if (known[o]) { x.d[o] = b; x.have[o] = 1; } });
      if (known.every((k, i) => !k || x.have[i])) return x.d;
    }
    return null;
  }

  // ---------------------------------------------------------------- reading
  /** Send requests one after the other and take the whole object; what did not arrive is asked for again. */
  async function fetchWhole(api, kind, key, requests) {
    const got = [], mine = (at) => at?.kind === kind && at.key === key;
    for (let attempt = 0; attempt < 3; attempt++) {
      for (const [m, complete] of requests(got)) {
        const here = [];
        try { await api.g.client.request(U8(m), { collect: (x, r) => { const raw = r ?? x.raw; if (!mine(own(raw)?.at)) return false; got.push(raw); here.push(raw); return true; }, complete: () => complete(here), quiet: 500, resolveOnQuiet: true, timeout: 2500 }); } catch (e) { if (e?.cancelled) throw e; if (!got.length && attempt === 2) throw new Error(`No answer from the ${UNIT}. ${model.noAnswer ?? 'Check the cable and MIDI IN from (its System > MIDI settings).'}`); }
      }
      const d = gather(got, kind, key); if (d) return d;
    }
    throw new Error(`The ${UNIT} sent its data incompletely. Read again.`);
  }
  const reaches = (end) => (msgs) => msgs.some((raw) => { const p = own(raw); return p.at.offset + p.data.length >= end; });
  const PATCH_END = P.KNOWN.lastIndexOf(1) + 1;
  const fetchPatch = (api, base, key) => fetchWhole(api, 'patch', key, () => [[ask(api.ctx, base, SIZE), reaches(PATCH_END)]]);
  const systemRequests = (ctx) => PARTS.map((b) => ask(ctx, b.address, b.size));
  const fetchSystem = (api) => fetchWhole(api, 'system', 'system', () => systemRequests(api.ctx).map((m, i) => [m, reaches(PARTS[i].offset + P.SYSTEM_KNOWN.slice(PARTS[i].offset, PARTS[i].offset + PARTS[i].size).lastIndexOf(1) + 1)]));
  const fetchLive = (api) => fetchPatch(api, live, 'live'), fetchMemory = (api, bank, i) => fetchPatch(api, memory(bank, i), `${bank}:${i}`);

  // ---------------------------------------------------------------- choosing patches, following the panel
  const editorMode = (ctx, on) => say(ctx, EDITOR, [on ? 1 : 0]), flag = `${model.id}Follow`, following = (g) => !!g?.ctx?.[flag];
  const setup = (ctx, n) => [editorMode(ctx, true), say(ctx, NUMBER, [n >> 7, n & 127])];
  /** Selects a patch and waits until the unit says it is playing it. */
  async function select(api, bank, i) {
    const n = numberOf(bank, i), { client } = api.g;
    try {
      for (const m of setup(api.ctx, n)) await client.send(U8(m));
      for (let k = 0; k < 10; k++) { const d = await readBlock(client, MODEL, dev(api.ctx), intToAddr(NUMBER), 2); if (d[0] * 128 + d[1] === n) return; await wait(50); }
      throw new Error(`The ${UNIT} did not select ${patchName(n)}`);
    } finally { if (!following(api.g)) await client.send(U8(editorMode(api.ctx, false))); }
  }
  const follow = (on) => async (api) => { await api.g.client.send(U8(editorMode(api.ctx, on))); api.g.ctx[flag] = on; api.toast?.(on ? `Changes on the ${UNIT} now show here` : 'No longer following the panel'); api.refresh?.(); };
  const FOLLOW = [
    { label: 'Follow the panel', title: `The ${UNIT} sends what you change on it`, run: follow(true), available: (g) => !following(g) },
    { label: 'Stop following', title: `The ${UNIT} stops sending what you change on it`, run: follow(false), available: following },
  ];
  const receiver = (kind) => (raw, data) => { const p = own(raw); if (p?.at?.kind !== kind || (kind === 'patch' && p.at.key !== 'live')) return null; const d = U8(data); p.data.forEach((b, i) => { if (KNOWN[kind][p.at.offset + i]) d[p.at.offset + i] = b; }); return d; };

  // ---------------------------------------------------------------- pictures and names
  const ON = { COMP: 'comp_on', 'SEND/RETURN': 'sr_on', 'PREAMP A': 'pre_a_on', 'PREAMP B': 'pre_b_on', EQ: 'eq_on', FX1: 'fx1_on', FX2: 'fx2_on', DELAY: 'dly_on', CHORUS: 'cho_on', REVERB: 'rev_on', 'PEDAL FX': 'pfx_on', NS1: 'ns1_on', NS2: 'ns2_on', 'OD/DS': 'od_on' }, KIND = { COMP: 'comp_type', 'PREAMP A': 'pre_a_type', 'PREAMP B': 'pre_b_type', FX1: 'fx1_type', FX2: 'fx2_type', DELAY: 'dly_type', REVERB: 'rev_type', 'OD/DS': 'od_type', ACCEL: 'acc_type', DIVIDER: 'div_mode', MIXER: 'mix_mode' };
  Object.assign(ON, model.on); Object.assign(KIND, model.kind);
  const drawChain = ({ data }) => blockChain(P.chainShown(data).map((e) => { const label = D.CHAIN[e], there = (k) => (P.byKey.has(k) ? k : null), on = there(ON[label]), kind = there(KIND[label]); return { label, sub: on && !P.read(data, on) ? 'off' : kind ? P.textOf(P.byKey.get(kind), P.read(data, kind)) : on ? 'on' : label === 'CHANNEL B' ? 'starts here' : ' ' }; }), { perRow: 7, w: 88 });
  const nameChars = { allow: (c) => c >= 32 && c <= 125, help: 'Letters, digits and signs' };
  const nameField = [
    { ...byteName({ at: 0, length: 16 }), ...nameChars, group: 'Name', send: (d, ctx) => P.change(ctx, d, 0, 16) },
    ...(D.SETTING_NAMES ?? []).map((label, i) => ({ ...byteName({ at: NAMES_AT + NAME_LEN * i, length: NAME_LEN }), ...nameChars, label, section: 'names', card: i < 4 ? 'Drive' : /^FX/.test(label) ? 'FX1 and FX2' : /^ACCEL/.test(label) ? 'ACCEL' : 'Other effects', send: (d, ctx) => P.change(ctx, d, NAMES_AT + NAME_LEN * i, NAME_LEN) })),
  ];

  // ---------------------------------------------------------------- demo unit
  function demoPatch(i) {
    const d = P.blank(), [title, make] = demo[i % demo.length], put = (key, v) => writeParam(d, P.byKey.get(key), v);
    make(put, (...keys) => keys.forEach((k) => put(`${k}_on`, 1))); return setName(d, `${title}${i < demo.length ? '' : ` ${i + 1}`}`);
  }
  function simulate() {
    const st = { user: range(users).map(demoPatch), number: 0, editor: 0, system: P.initSystem() }; st.live = U8(st.user[0]);
    const patchOf = (key) => { if (key === 'live') return st.live; const [bank, i] = key.split(':').map(Number); return bank ? setName(demoPatch(i), `PRESET ${i + 1}`) : st.user[i]; };
    return {
      state: st,
      handle(raw) {
        if (raw[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 6 && raw[4] === 1) return [U8([0xf0, 0x7e, 0, 6, 2, 0x41, ...identity.family, ...identity.model, 0, 0, 0, 0, 0xf7])];
        if (raw[0] !== 0xf0 || raw[1] !== 0x41 || MODEL.some((b, i) => raw[3 + i] !== b) || (raw[2] !== 0 && raw[2] !== 0x7f)) return [];
        const c = 3 + MODEL.length;
        if (raw[c] === 0x11) {
          const a = addrToInt(Array.from(raw.slice(c + 1, c + 5))), size = addrToInt(Array.from(raw.slice(c + 5, c + 9)));
          const at = place(a); if (!at) return [];
          if (at.kind === 'number') return st.editor ? [U8(say({}, a, [st.number >> 7, st.number & 127]))] : [];
          const src = at.kind === 'system' ? st.system : patchOf(at.key), known = KNOWN[at.kind], end = at.kind === 'system' ? PARTS.map((b) => b.offset + b.size).find((e) => e > at.offset) : SIZE, out = [];
          // the unit sends at most 242 bytes a message and leaves longer unused places out
          for (let o = at.offset; o < Math.min(end, at.offset + size);) { if (!known[o]) { o++; continue; } let n = 0; while (n < 242 && o + n < Math.min(end, at.offset + size) && known.slice(o + n, o + n + 3).some((x) => x)) n++; out.push(U8(say({}, a + o - at.offset, src.slice(o, o + n)))); o += n; }
          return out;
        }
        const p = parseDt1(raw, MODEL); if (!p?.ok) return [];
        const a = addrToInt(p.addr); if (a === EDITOR) { st.editor = p.data[0]; return []; }
        const at = place(a); if (!at) return [];
        if (at.kind === 'number') { if (st.editor && p.data.length === 2) { const n = p.data[0] * 128 + p.data[1]; if (n < users + presets) { st.number = n; st.live = U8(patchOf(n < users ? `0:${n}` : `1:${n - users}`)); } } return []; }
        if (at.key[0] === '1') return [];
        const d = at.kind === 'system' ? st.system : patchOf(at.key), chain = Array.from(d.slice(P.CHAIN, P.CHAIN + P.PLACES)); p.data.forEach((b, i) => { if (KNOWN[at.kind][at.offset + i]) d[at.offset + i] = b; });
        if (at.kind === 'patch') P.written?.(d, at.offset, p.data.length);
        if (at.kind === 'patch' && !P.validChain(Array.from(d.slice(P.CHAIN, P.CHAIN + P.PLACES)))) d.set(chain, P.CHAIN);
        return [];
      },
    };
  }

  // ---------------------------------------------------------------- complete dump, descriptions
  const answers = (kind, key) => ({ accept: (raw) => { const at = own(raw)?.at; return at?.kind === kind && at.key === key; }, expect: (got) => !!gather(got, kind, key), timeout: 3000, quiet: 700 });
  const span = (bank) => `${patchName(users * bank)} to ${patchName(users * bank + COUNT[bank] - 1)}`;
  const patchStep = (bank) => (i) => ({ label: `${bank ? 'Preset' : 'User patch'} ${patchName(numberOf(bank, i))}`, entry: `${bank ? 'Presets' : 'User patches'} ${span(bank)}`, ...(bank ? { group: 'Presets', optional: true } : {}), bytes: (ctx) => ask(ctx, memory(bank, i), SIZE), seconds: 0.9, ...answers('patch', `${bank}:${i}`) });
  const FULL = [{ label: 'System settings', entry: 'System settings', bytes: systemRequests, seconds: 0.8, ...answers('system', 'system') }, ...range(users).map(patchStep(0)), ...range(presets).map(patchStep(1))];
  const c0 = 3 + MODEL.length, isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && MODEL.every((b, i) => raw[3 + i] === b) && (raw[c0] === 0x11 || raw[c0] === 0x12), hex = (l) => Array.from(l, (x) => x.toString(16).padStart(2, '0')).join(' ');
  function describe(raw) {
    if (!isOwn(raw)) return null;
    const addr = Array.from(raw.slice(c0 + 1, c0 + 5)), at = place(addrToInt(addr)), what = at ? at.label : `data at ${hex(addr)}`;
    if (raw[c0] === 0x11) return `${UNIT} request ${what}`;
    const p = own(raw); return p ? `${UNIT} ${what}, ${p.data.length} bytes` : `${UNIT} message with a wrong checksum`;
  }
  function libraryItems(msgs) {
    const items = new Map();
    for (const raw of msgs) {
      const p = own(U8(raw)); if (!p) continue;
      const kind = p.at?.kind === 'number' ? null : p.at?.kind, key = kind ? p.at.key : 'other';
      if (!items.has(key)) items.set(key, { key, label: kind ? p.at.label : 'Other messages', object: kind ?? null, name: '', msgs: [] });
      const x = items.get(key); x.msgs.push(raw); if (kind === 'patch' && p.at.offset === 0 && p.data.length >= 16) x.name = nameOf(U8(p.data));
    }
    return [...items.values()];
  }

  // ---------------------------------------------------------------- objects
  const eq = (k, mid) => ({ range: 20, bands: [{ type: 'lowshelf', freq: 100, gain: `${k}_low_gain`, label: 'Low' }, ...mid.map(([m, label]) => ({ type: 'peak', freq: `${k}_${m}_freq`, q: `${k}_${m}_q`, gain: `${k}_${m}_gain`, label })), { type: 'highshelf', freq: 10000, gain: `${k}_high_gain`, label: 'High' }] }), TWO = [['low_mid', 'Low-mid'], ['high_mid', 'High-mid']];
  const patch = {
    key: 'patch', page: 'Patch', icon: '◆', label: 'Patch', size: SIZE, autoLoad: true, cols: 3, generator: true, patchKinds: ['effect'], namesFrom: ['patch'],
    init: P.blank, params: P.PARAMS, sections: P.SECTIONS, name: nameOf, setName, nameField, category: () => 'none', toCommon: T.toCommon, fromCommon: T.fromCommon, fetch: fetchLive, receive: receiver('patch'),
    note: 'Edits the patch being played. Store keeps it in a user patch.',
    groupInfo: { Place: { note: model.chainNote ?? 'What comes before what, from the input. The divider, the start of channel B and the mixer keep their order.', draw: drawChain, wide: true }, Equalizer: { eq: eq('eq', TWO) }, Master: { eq: eq('mst', [['mid', 'Mid']]) }, 'Manual mode': { note: 'What each pedal does while manual mode is on.' }, 'Pedal FX': { note: 'Pedal bend or wah, as the function of the EXP pedal says.' }, ...Object.fromEntries(range(8).map((n) => [`Assign ${n + 1}`, { note: 'A pedal or controller moves one setting between Target min and Target max.' }])), ...model.groupInfo },
    actions: FOLLOW,
    sendAll: { label: `Send to ${UNIT}`, title: 'Replaces the patch being played, not a memory', memory: false, build: (d, ctx) => patchMessages(P.fit(d), ctx) },
    toSyx: (d, ctx) => patchMessages(P.fit(d), ctx).flat(), fromSyx: (msgs) => { const d = gather(msgs, 'patch'); return d && P.fit(d); },
    slots: {
      label: 'Patches', banks: [[0, `User ${span(0)}`], ...(presets ? [[1, `Presets ${span(1)}`]] : [])], count: (bank) => COUNT[bank], slotLabel: (bank, i) => patchName(numberOf(bank, i)), name: nameOf, writable: (bank) => bank === 0,
      note: (bank) => `Edit selects the ${bank ? 'preset' : 'patch'} on the ${UNIT} and opens it here.`,
      play: select, fetch: async (api, bank, i) => { await select(api, bank, i); return fetchLive(api); }, fetchName: async (api, bank, i) => nameOf(await readBlock(api.g.client, MODEL, dev(api.ctx), intToAddr(memory(bank, i)), 16)),
      recall: (bank, i, ctx) => setup(ctx, numberOf(bank, i)),
      store: (bank, i, ctx, d) => patchMessages(P.fit(d), ctx, memory(0, i)), stored: async (api, bank, i, d) => { const ok = same(await fetchMemory(api, 0, i), P.fit(d)); if (!ok) api.toast?.(`Not stored: the ${UNIT} did not confirm it`, 'warn', 8000); return ok; },
    },
  };
  const system = {
    key: 'system', page: 'System', icon: '⚙', label: 'System settings', size: P.SYSTEM_SIZE, autoLoad: true, cols: 3, namesFrom: ['patch'], mainlib: false,
    init: P.initSystem, params: P.SYSTEM_PARAMS, sections: P.SYSTEM_SECTIONS, fetch: fetchSystem, receive: receiver('system'),
    note: `Changes go to the ${UNIT} as you make them.`,
    groupInfo: { 'Settings come from': { note: 'PATCH: each patch has its own. SYSTEM: the settings on this page are used in every patch.' }, Knobs: { note: 'What the knobs change on the play screen.' }, 'Guitar to MIDI': { note: 'Sends MIDI notes for what you play.' }, ...model.systemInfo },
    sendAll: { label: `Send to ${UNIT}`, question: () => `Replace all system settings and the program map of the ${UNIT}?`, build: (d, ctx) => systemMessages(P.fitSystem(d), ctx) },
    toSyx: (d, ctx) => systemMessages(P.fitSystem(d), ctx).flat(), fromSyx: (msgs) => { const d = gather(msgs, 'system'); return d && P.fitSystem(d); },
  };
  /** The last message of a write into a user patch. */
  const LAST = P.CUTS.at(-1), endsPatch = (raw) => { const at = raw[0] === 0xf0 && raw[1] === 0x41 ? own(U8(raw))?.at : null; return at?.kind === 'patch' && at.key !== 'live' && at.offset === LAST[0]; };
  const def = {
    identity, sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0 }, minGap: 20, gapAfter: (raw) => (endsPatch(raw) ? 500 : 0), speedTest: { target: { object: 'patch', label: 'Patch being played' } },
    describe, libraryItems, simulate, isOwn, recognise: (raw) => !!own(raw)?.at, isRequest: (raw) => isOwn(raw) && raw[c0] === 0x11,
    fullDump: FULL, objects: [patch, system], requests: [{ label: 'Patch being played', bytes: (ctx) => ask(ctx, live, SIZE) }, { label: 'System settings', bytes: systemRequests }], ...model.more,
  };
  return { def, _test: { patch, system, patchMessages, systemMessages, gather, own, place, memory, demoPatch, select, setup, fetchLive, fetchMemory, fetchSystem } };
}
