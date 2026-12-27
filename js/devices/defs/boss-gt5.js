// Boss GT-5 guitar effects processor: patches, quick settings, system settings and the program map, from its OS 1.07
// (docs/devices/boss-gt5.md). Effect settings are heard as they are changed, on every page of the unit. Pedals, assigns, stores
// and system settings are taken only while it shows MIDI Bulk Load; program changes only while it does not.

import { rq1, dt1, parseDt1, intToAddr, addrToInt } from '../../core/midi/roland.js';
import { blockChain } from './fx-blocks.js';
import * as P from './boss-gt5-params.js';
import { toCommon, fromCommon, nameOf, setName, summary } from './boss-gt5-translate.js';

const { MODEL, SIZE, BLOCKS, TEMP, USER, PARTS, QUICK, QUICK_SIZE, QUICK_NAME } = P;
const COUNT = [100, 150], SPAN = 6 * 128, LOAD = 'MIDI Bulk Load', WHERE = `UTILITY until 4.MIDI, then PARAMETER > until ${LOAD}`;
const U8 = (m) => Uint8Array.from(m), dev = (ctx) => ctx?.deviceId ?? 0;
const memory = (i) => USER + i * 2 ** 14;
const ask = (ctx, addr, size) => rq1(MODEL, dev(ctx), intToAddr(addr), size);
const say = (ctx, addr, data) => dt1(MODEL, dev(ctx), intToAddr(addr), Array.from(data));

// ------------------------------------------------------------------ messages
const patchMessages = (d, ctx, base) => BLOCKS.map((b) => say(ctx, base + b.index * 128, d.slice(b.offset, b.offset + b.size)));
const DONE = TEMP + 6 * 128;
/** The whole patch for the patch being played: the unit takes it with MIDI Bulk Load shown only. */
const wholeMessages = (d, ctx) => [...patchMessages(d, ctx, TEMP), say(ctx, DONE, [0])];
/** The effects one parameter after the other, as the unit takes them on every page: switches, chain, the settings in use, name; the delay
 *  times, which make the unit pause, last. Pedals and assigns have no such message. */
export const liveMessages = (d, ctx) => { const all = P.usedPlaces(d), send = (n) => all.filter((x) => x[1] === n).map(([o]) => P.change(ctx, d, o, n)); return [P.change(ctx, d, 0, 4), ...P.chainMessages(ctx, d), ...send(1), ...nameMessages(d, ctx), ...send(2)]; };
const nameMessages = (d, ctx) => Array.from({ length: P.CHARS }, (_, i) => P.change(ctx, d, P.NAME + i, 1));
/** Both: with MIDI Bulk Load shown all of the patch, else everything but pedals and assigns. */
export const playMessages = (d, ctx) => [...wholeMessages(d, ctx), ...liveMessages(d, ctx)];
// How long the unit works on a change (measured with its OS). It keeps 512 bytes meanwhile: more, and it stops with "Overflow !" until EXIT is pressed.
const BUSY = new Map([[0x20e, 760], [0x140, 1530], [0x14a, 1530], [0x164, 130], ...[0x100, 0x123, 0x12a, 0x12b, 0x139, 0x13a, 0x13c, 0x145, 0x154, 0x20d, 0x21c, 0x21d, 0x224, 0x225, 0x227, 0x228, ...Array.from({ length: P.PLACES }, (_, i) => P.CHAIN + i)].map((x) => [x, 40])]);
const gapAfter = (b) => (b[0] === 0xf0 && b[1] === 0x41 && b[5] === 0x12 && b[6] === 11 ? BUSY.get(b[8] * 256 + b[9]) ?? 0 : 0);

const systemMessages = (d, ctx) => PARTS.flatMap(({ addr, size, offset }) => Array.from({ length: Math.ceil(size / 128) }, (_, i) => say(ctx, addr + 128 * i, d.slice(offset + 128 * i, offset + Math.min(size, 128 * (i + 1))))));
const systemRequests = (ctx) => [0, 1, 2].map((top) => ask(ctx, top * 2 ** 21, 2 ** 21));

const quickAt = (top, kind, i) => top * 2 ** 21 + i * 2 ** 14 + kind * 128;
const quickMessages = (x, ctx, i) => [say(ctx, quickAt(3, x[0], i), x.slice(1, 1 + QUICK[x[0]].size)), say(ctx, quickAt(5, x[0], i), x.slice(QUICK_NAME, QUICK_SIZE))];
const quickRequests = (ctx, bank, i) => { const kind = bank % 15, set = bank >= 15 ? 1 : 0; return [ask(ctx, quickAt(3 + set, kind, i), QUICK[kind].size), ask(ctx, quickAt(5 + set, kind, i), P.CHARS)]; };

/** What a DT1 is for: {kind: 'patch' | 'live' | 'system' | 'quick' | 'done', key, offset, label}; null when nothing of the unit's. */
function place(p) {
  const a = addrToInt(p.addr), top = a >> 21, n = (a >> 14) & 127, block = (a >> 7) & 127, at = a & 127;
  if (a === DONE) return { kind: 'done', key: 'temp' };
  if (top < 3) { const s = PARTS.find((x) => a >= x.addr && a < x.addr + x.size); return s ? { kind: 'system', key: 'system', offset: s.offset + a - s.addr, label: 'System settings' } : null; }
  if (top < 7) {
    const name = top >= 5, set = (top - 3) % 2, q = QUICK[block]; if (!q || n >= (set ? q.presets : 5) || at >= (name ? P.CHARS : q.size)) return null;
    return { kind: 'quick', key: `q${block + 15 * set}:${n}`, quick: block, offset: (name ? QUICK_NAME : 1) + at, label: `${q.label} ${set ? 'P' : 'U'}${n + 1}` };
  }
  if (block >= 6 || at >= BLOCKS[block].size || ![7, 10, 11].includes(top)) return null;
  const offset = BLOCKS[block].offset + at;
  if (top === 11) return { kind: 'live', key: 'live', offset, label: 'Changes' };
  if (top === 10) return { kind: 'patch', key: 'temp', offset, label: 'Patch being played' };
  return n < 100 ? { kind: 'patch', key: `0:${n}`, offset, label: `User patch ${P.patchLabel(n)}` } : null;
}
const own = (raw) => { const p = parseDt1(raw, MODEL); return p?.ok ? { ...p, at: place(p) } : null; };
/** The data of the first whole object of a kind in messages. */
function gather(msgs, kind, size, key = null) {
  const found = new Map();
  for (const raw of msgs) {
    const p = own(U8(raw)); if (p?.at?.kind !== kind || (key && p.at.key !== key)) continue;
    if (!found.has(p.at.key)) { const d = new Uint8Array(size), have = new Set(); if (kind === 'quick') { d[0] = p.at.quick; have.add(0); for (let i = 1 + QUICK[d[0]].size; i < QUICK_NAME; i++) have.add(i); } found.set(p.at.key, { d, have }); }
    const x = found.get(p.at.key); p.data.forEach((b, i) => { if (p.at.offset + i < size) { x.d[p.at.offset + i] = b; x.have.add(p.at.offset + i); } });
    if (x.have.size === size) return x.d;
  }
  return null;
}
/** What a request brings, in bytes: a patch, a part of the system settings, or a quick setting. */
const answer = (m) => { const top = m[6]; return top >= 7 ? SIZE : top < 3 ? PARTS.reduce((n, x) => n + (x.addr >> 21 === top ? x.size : 0), 0) : m[13]; };
/** Send messages one after the other, each request with its whole answer, and give the object. */
async function fetchWhole(api, msgs, kind, size, key, what) {
  const c = api.g.client, got = [];
  for (const m of msgs) {
    if (m[0] !== 0xf0) { await c.send(U8(m)); continue; }
    let have = 0;
    await c.request(U8(m), { collect: (x, r) => { const raw = r ?? x.raw, p = own(raw); if (p?.at?.kind !== kind || (key && p.at.key !== key) || p.addr[0] !== m[6]) return false; got.push(raw); have += p.data.length; return true; }, complete: () => have >= answer(m), quiet: 700, resolveOnQuiet: true, timeout: 4000 });
  }
  const whole = gather(got, kind, size, key); if (!whole) throw new Error(`The GT-5 sent ${what} incompletely. Read again.`);
  return whole;
}
const fetchTemp = (api, first = []) => fetchWhole(api, [...first, ask(api.ctx, TEMP, SPAN)], 'patch', SIZE, 'temp', 'the patch');
const fetchUser = (api, i) => fetchWhole(api, [ask(api.ctx, memory(i), SPAN)], 'patch', SIZE, `0:${i}`, 'the patch');
const fetchSystem = (api) => fetchWhole(api, systemRequests(api.ctx), 'system', P.SYSTEM_SIZE, null, 'its system settings');
const fetchQuick = (api, bank, i) => fetchWhole(api, quickRequests(api.ctx, bank, i), 'quick', QUICK_SIZE, `q${bank}:${i}`, 'the setting');
/** Bank select and program change for a patch, as the unit numbers them with MIDI Map Select on Fix. */
const choose = (ctx, bank, i) => { const c = (ctx?.channel ?? 0) & 15, high = !bank ? 0 : i < 100 ? 1 : 2; return [[0xb0 | c, 0, high], [0xb0 | c, 32, 0], [0xc0 | c, i % 100]]; };
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
/** Choose patch i on the unit and read what it then plays. */
async function select(api, bank, i) {
  const want = bank ? null : await fetchUser(api, i), d = await fetchTemp(api, choose(api.ctx, bank, i));
  if (bank ? nameOf(d) === P.PRESETS[i] : same(d, want)) return d;
  if (!bank) { for (const m of playMessages(want, api.ctx)) await api.g.client.send(U8(m)); return want; } // chosen by hand: all it can be sent
  throw new Error(`The GT-5 did not go to ${P.patchLabel(100 + i)}. Leave ${LOAD} with EXIT, and set MIDI Map Select to Fix.`);
}
let told = 0; // when the last refusal was shown
const refused = () => new Error(`Not stored: the GT-5 has to show ${LOAD}. See the Connect page.`);
const warn = (api) => { if (Date.now() - told > 5000) { told = Date.now(); api.toast?.(refused().message, 'warn', 8000); } return false; };
async function sendSystem(api) {
  if (api.confirm && !(await api.confirm('Send to GT-5', `Replace all system settings, custom sounds, scales and the program map of the GT-5? It must show ${LOAD}.`, 'Send', true))) return;
  const d = Uint8Array.from(api.data);
  await fetchSystem(api); // nothing is written to a unit that does not answer
  for (const m of systemMessages(d, api.ctx)) await api.g.client.send(U8(m));
  if (!same(await fetchSystem(api), d)) throw refused();
  api.toast?.(`The GT-5 has taken the system settings. EXIT leaves ${LOAD}`, 'good');
}
async function sendWhole(api) {
  const d = Uint8Array.from(api.data);
  await fetchTemp(api);
  for (const m of wholeMessages(d, api.ctx)) await api.g.client.send(U8(m));
  if (!same(await fetchTemp(api), d)) throw new Error(`Not taken: the GT-5 has to show ${LOAD}. See the Connect page.`);
  api.toast?.(`The GT-5 plays the patch with its pedals and assigns. EXIT leaves ${LOAD}`, 'good');
}

// ------------------------------------------------------------------ the chain as a picture
const kindText = (d, e) => { if (!P.isOn(d, e)) return 'off'; if (e.n === 14) return ''; const p = e.kind && P.PARAMS.find((x) => x.key === e.kind); return p ? String(p.options.find(([v]) => v === d[p.offset])?.[1] ?? 'on').replace(/^\w+: /, '') : 'on'; };
const drawChain = ({ data }) => blockChain(P.chainOf(data).map((n) => P.EFFECTS[n]).map((e) => ({ label: e.name, sub: kindText(data, e) })), { perRow: 5, w: 92 });

const nameField = {
  length: P.CHARS, get: (d) => nameOf(d), set: (d, t) => setName(d, t), chars: [...Array.from({ length: 94 }, (_, i) => String.fromCharCode(32 + i)), ...Object.values(P.SYMBOLS)].join(''), label: 'Name',
  help: 'Letters, digits and signs. Marks such as ␖ stand for symbols of the GT-5\'s own display', send: (d, ctx) => nameMessages(d, ctx),
};
const DEMO = ['INIT', 'CLEAN CHO', 'BIG LEAD', 'CRUNCHY', 'WIDE ECHO', 'PHASE IT', 'IN HARMONY'];
/** Patches of the demo unit, made here. */
function demoPatch(i) {
  const d = P.blank(), put = (key, v) => { const p = P.PARAMS.find((x) => x.key === key); p.set ? p.set(d, v) : (d[p.offset] = v); }, on = (...keys) => keys.forEach((k) => put(`${k}_on`, 1)), k = i % DEMO.length;
  setName(d, `${DEMO[k]}${i < DEMO.length ? '' : ` ${i + 1}`}`);
  if (k === 1) on('cs', 'ce', 'rv'); else if (k === 2) { on('od', 'pre', 'sp', 'dd', 'rv'); put('od_11e', 5); put('pre_123', 10); } else if (k === 3) { on('pre', 'sp', 'ns'); put('pre_123', 7); } else if (k === 4) on('dd', 'rv'); else if (k === 5) { on('mod', 'pre'); put('mod_139', 2); } else if (k === 6) { on('mod', 'od'); put('mod_139', 0); put('mod_13b', 4); }
  return d;
}
function demoQuick(bank, i) { const x = P.initQuick(bank % 15); return setName(x, bank < 15 ? `MY ${i + 1}` : `PRESET ${i + 1}`, QUICK_NAME); }

// ------------------------------------------------------------------ demo unit: takes and refuses as the OS does
export function simulate({ bulkLoad = true } = {}) {
  const st = { user: Array.from({ length: 100 }, (_, i) => demoPatch(i)), temp: demoPatch(0), next: demoPatch(0), system: P.initSystem(), quick: new Map(), bank: 0, bulkLoad };
  QUICK.forEach((q, k) => { for (let i = 0; i < 5; i++) st.quick.set(`q${k}:${i}`, demoQuick(k, i)); for (let i = 0; i < q.presets; i++) st.quick.set(`q${k + 15}:${i}`, demoQuick(k + 15, i)); });
  const preset = (i) => setName(demoPatch(i), P.PRESETS[i]), ctx = { deviceId: 0 }, FIX = P.SYSTEM_PARAMS.find((p) => p.key === 'select').offset, MAP = PARTS[7].offset;
  const program = (n) => { let v = st.bank === 0 ? n : Math.min(249, 100 * st.bank + n); if (st.system[FIX]) { const o = MAP + 256 * st.bank + 2 * n; v = st.system[o] * 128 + st.system[o + 1]; } st.temp = Uint8Array.from(v < 100 ? st.user[v] : preset(v - 100)); st.next = Uint8Array.from(st.temp); };
  return {
    state: st,
    handle(raw) {
      // the demo unit takes program changes on every page, so that all of the editor can be seen
      if ((raw[0] & 0xf0) === 0xb0) { if (raw[1] === 0 && raw[2] < 3) st.bank = raw[2]; return []; }
      if ((raw[0] & 0xf0) === 0xc0) { program(raw[1]); return []; }
      if (raw[0] !== 0xf0 || raw[1] !== 0x41 || raw[3] !== MODEL[0] || raw[4] !== MODEL[1] || (raw[2] !== 0 && raw[2] !== 0x7f)) return [];
      if (raw[5] === 0x11) {
        const a = addrToInt(Array.from(raw.slice(6, 10))), top = a >> 21, n = (a >> 14) & 127, block = (a >> 7) & 127;
        if (top < 3) return systemMessages(st.system, ctx).filter((m) => m[6] === top).map(U8);
        if (top < 7) { const x = st.quick.get(`q${block + 15 * ((top - 3) % 2)}:${n}`); return x ? [U8(say(ctx, a, top < 5 ? x.slice(1, 1 + QUICK[block].size) : x.slice(QUICK_NAME)))] : []; }
        const d = top === 10 ? st.temp : top === 7 ? st.user[n] : null; return d ? patchMessages(d, ctx, a - (a % 2 ** 14)).map(U8) : [];
      }
      const p = own(raw); if (!p?.at) return [];
      const { kind, key, offset } = p.at, into = (d) => p.data.forEach((b, i) => { if (offset + i < d.length) d[offset + i] = b; });
      if (kind === 'live') { if (offset >= P.EXP && offset < P.NAME) return []; if (offset >= P.CHAIN && offset < P.CHAIN + P.PLACES) { const c = P.chainOf(st.temp).filter((x) => x !== p.data[0]); c.splice(offset - P.CHAIN, 0, p.data[0]); st.temp.set(c, P.CHAIN); } else into(st.temp); st.temp = P.fit(st.temp); st.next = Uint8Array.from(st.temp); return []; }
      if (!st.bulkLoad) return [];
      if (kind === 'done') st.temp = P.fit(st.next); else if (key === 'temp') into(st.next); else if (kind === 'system') into(st.system); else if (kind === 'quick') { if (Number(key.slice(1).split(':')[0]) < 15) into(st.quick.get(key)); } else into(st.user[Number(key.slice(2))]);
      return [];
    },
  };
}

// ------------------------------------------------------------------ complete dump, descriptions
const complete = (kind, size, key = null) => (got) => !!gather(got, kind, size, key), wait = { seconds: 0.7, timeout: 4000, quiet: 700 };
const patchStep = (i) => ({ label: `User patch ${P.patchLabel(i)}`, entry: 'User patches UG1-1-1 to UG4-5-5', bytes: (ctx) => ask(ctx, memory(i), SPAN), accept: (raw) => own(raw)?.at?.key === `0:${i}`, expect: complete('patch', SIZE), ...wait });
const presetStep = (i) => ({ label: `Preset ${P.patchLabel(100 + i)}`, entry: 'Presets PG1-1-1 to PG6-5-5', group: 'Presets (the unit goes through them; an unstored patch is lost)', optional: true, bytes: (ctx) => [...choose(ctx, 1, i), ask(ctx, TEMP, SPAN)], accept: (raw) => own(raw)?.at?.key === 'temp', expect: complete('patch', SIZE), ...wait });
const systemStep = { label: 'System settings', entry: 'System settings', bytes: systemRequests, accept: (raw) => own(raw)?.at?.kind === 'system', expect: complete('system', P.SYSTEM_SIZE), ...wait, seconds: 1 };
const quickStep = (q) => ({ label: `Quick settings, ${q.label}`, entry: 'Quick settings', bytes: (ctx) => [0, 1, 2, 3, 4].flatMap((i) => quickRequests(ctx, q.kind, i)), accept: (raw) => { const p = own(raw)?.at; return p?.kind === 'quick' && p.key.startsWith(`q${q.kind}:`); }, expect: (got) => [0, 1, 2, 3, 4].every((i) => gather(got, 'quick', QUICK_SIZE, `q${q.kind}:${i}`)), ...wait, seconds: 1 });
const FULL = [systemStep, ...QUICK.map(quickStep), ...Array.from({ length: 100 }, (_, i) => patchStep(i)), ...Array.from({ length: 150 }, (_, i) => presetStep(i))];
const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && raw[3] === MODEL[0] && raw[4] === MODEL[1] && (raw[5] === 0x11 || raw[5] === 0x12);
function describe(raw) {
  if (!isOwn(raw)) return null;
  const p = own(raw);
  if (p) return p.at ? (p.at.kind === 'done' ? 'GT-5: take the patch sent' : `GT-5 ${p.at.label}, ${p.data.length} bytes`) : `GT-5 data at ${p.addr.map((b) => b.toString(16).padStart(2, '0')).join(' ')}`;
  return raw[5] === 0x11 ? `GT-5 request ${place({ addr: Array.from(raw.slice(6, 10)) })?.label ?? ''}`.trimEnd() : 'GT-5 message with a wrong checksum';
}
function libraryItems(msgs) {
  const items = new Map(); let run = 0; // presets come one after the other as the patch being played
  for (const raw of msgs) {
    const p = own(U8(raw)); if (!p) continue;
    const kind = p.at?.kind, temp = p.at?.key === 'temp'; if (temp && p.at.offset === 0) run++;
    const key = temp ? `temp${run}` : p.at?.key ?? 'other';
    if (!items.has(key)) items.set(key, { key, label: p.at?.label ?? 'Other messages', object: ['patch', 'system', 'quick'].includes(kind) ? kind : null, name: '', msgs: [] });
    const x = items.get(key); x.msgs.push(raw);
    if (kind === 'patch' && p.at.offset === P.NAME) { x.name = nameOf(p.data, 0); const i = temp ? P.PRESETS.indexOf(x.name) : -1; if (i >= 0) x.label = `Preset ${P.patchLabel(100 + i)}`; }
    if (kind === 'quick' && p.at.offset === QUICK_NAME) x.name = nameOf(p.data, 0);
  }
  return [...items.values()];
}

// ------------------------------------------------------------------ objects
const bands = (key, x) => ({ range: 20, bands: [{ type: 'lowshelf', freq: 100, gain: `${key}_${x.toString(16)}`, label: 'Low' }, ...[1, 4].map((i) => ({ type: 'peak', freq: `${key}_${(x + i).toString(16)}`, q: `${key}_${(x + i + 1).toString(16)}`, gain: `${key}_${(x + i + 2).toString(16)}`, label: i === 1 ? 'Lo-Mid' : 'Hi-Mid' })), { type: 'highshelf', freq: 10000, gain: `${key}_${(x + 7).toString(16)}`, label: 'High' }] });
const CONTROL = `Not heard as you change it: the GT-5 takes pedals and assigns only in a whole patch, with ${LOAD} shown (Send with pedals, or Store).`;
const patch = {
  key: 'patch', page: 'Patch', icon: '◆', label: 'Patch', size: SIZE, autoLoad: true, cols: 3, generator: true, patchKinds: ['effect'],
  init: () => P.blank(), params: P.PARAMS, sections: P.SECTIONS, name: (d) => nameOf(d), setName: (d, t) => setName(d, t), nameField, category: () => 'none', toCommon, fromCommon,
  fetch: (api) => fetchTemp(api),
  note: 'Effects are heard as you change them. Store keeps them: they are lost when another patch is selected.',
  groupInfo: {
    'Effect Chain': { note: 'The guitar goes through the effects in this order.', draw: drawChain, wide: true },
    Equalizer: { eq: bands('eq', 0x130) }, 'EXP PEDAL': { note: CONTROL }, 'CTL PEDAL': { note: CONTROL },
    ...Object.fromEntries(Array.from({ length: P.ASSIGNS }, (_, n) => [`ASSIGN ${n + 1}`, { note: 'A pedal or MIDI controller moves one setting between Min and Max. Sent with the whole patch only.' }])),
  },
  sendAll: { label: 'Send', title: `Play this on the unit, without storing it. Pedals and assigns go along only with ${LOAD} shown`, build: playMessages },
  actions: [{ label: 'Send with pedals', title: `Send all of the patch, with ${LOAD} on the unit's display (${WHERE}), and read it back`, run: sendWhole }],
  toSyx: (d, ctx) => wholeMessages(d, ctx).flat(), fromSyx: (msgs) => { const d = gather(msgs, 'patch', SIZE); return d && P.fit(d); },
  slots: {
    label: 'Patches', banks: [[0, 'User UG1-1-1 to UG4-5-5'], [1, 'Presets PG1-1-1 to PG6-5-5']], count: (bank) => COUNT[bank], slotLabel: (bank, i) => P.patchLabel(i + 100 * bank), name: (d) => nameOf(d), writable: (bank) => bank === 0,
    names: (bank) => (bank ? P.PRESETS : null),
    note: (bank) => `${bank ? 'Edit opens a preset here and plays it' : 'Edit opens a patch here and plays it'} (program change: not while ${LOAD} is shown).${bank ? '' : ` Store needs ${LOAD} on the unit's display.`}`,
    fetch: select, play: async (api, bank, i) => { await select(api, bank, i); },
    fetchName: async (api, bank, i) => (bank ? P.PRESETS[i] : nameOf(await fetchUser(api, i))), // a part of a patch asked for alone comes back wrong
    store: (bank, i, ctx, d) => patchMessages(P.fit(d), ctx, memory(i)),
    storeQuestion: (bank, i, ctx, d) => { const now = ctx?.names?.patch?.get?.(`${bank}:${i}`); return `Write "${nameOf(d)}" into user patch ${P.patchLabel(i)}${now ? `, which holds "${now}"` : ', replacing what it holds'}? The GT-5 must show ${LOAD}: ${WHERE}. EXIT leaves it afterwards.`; },
    stored: async (api, bank, i, d) => same(await fetchUser(api, i), P.fit(d)) || warn(api),
  },
};
const quick = {
  key: 'quick', mainlib: false, page: 'Quick settings', icon: '❖', label: 'Quick setting', size: QUICK_SIZE, cols: 3, notLive: true,
  init: () => P.initQuick(0), params: P.QUICK_PARAMS, sections: [{ key: 'all', label: 'Quick setting' }], name: (x) => nameOf(x, QUICK_NAME), setName: (x, t) => setName(x, t, QUICK_NAME),
  nameField: { ...nameField, get: (x) => nameOf(x, QUICK_NAME), set: (x, t) => setName(x, t, QUICK_NAME), send: undefined },
  note: 'The settings U1-U5 and P1, P2 ... that the unit offers on the first page of each effect. Open one below, or take the patch\'s own.',
  actions: [
    { label: 'Use in the patch', title: 'Puts this setting into the patch in the editor and, for an effect, into the patch being played', run: async (api) => {
      const x = Uint8Array.from(api.data), d = api.ctx.data?.patch; if (!d) throw new Error('Open the Patch page first.');
      P.layQuick(x, d); const list = P.QUICK_PARAMS.filter((p) => p.key !== 'q_kind' && !p.dynamic(x).hidden), done = new Set();
      for (const p of list) { const q = P.PARAMS.find((y) => y.key === p.key.slice(2)); if (q.section === 'control' || done.has(q.offset)) continue; done.add(q.offset); await api.g.client.send(U8(P.change(api.ctx, d, q.offset, q.size ?? 1))); }
      api.toast?.(`${nameOf(x, QUICK_NAME)} is in the patch`, 'good');
    } },
    { label: 'Take from the patch', title: 'Fills this setting with what the patch in the editor has', run: async (api) => { const d = api.ctx.data?.patch; if (!d) throw new Error('Open the Patch page first.'); api.setData(P.takeQuick(d, api.data[0], Uint8Array.from(api.data))); } },
  ],
  toSyx: (x, ctx) => quickMessages(x, ctx, 0).flat(), fromSyx: (msgs) => { const x = gather(msgs, 'quick', QUICK_SIZE); return x && P.fitQuick(x); },
  slots: {
    label: 'Quick settings', banks: [...QUICK.map((q) => [q.kind, `${q.label}: user`]), ...QUICK.map((q) => [q.kind + 15, `${q.label}: presets`])], count: (bank) => (bank < 15 ? 5 : QUICK[bank - 15].presets), slotLabel: (bank, i) => `${bank < 15 ? 'U' : 'P'}${i + 1}`, name: (x) => nameOf(x, QUICK_NAME), writable: (bank) => bank < 15,
    note: (bank) => (bank < 15 ? `Store needs ${LOAD} on the unit's display.` : 'Presets are read only.'),
    fetch: fetchQuick, fetchName: async (api, bank, i) => nameOf(await fetchQuick(api, bank, i), QUICK_NAME),
    store: (bank, i, ctx, x) => { const y = P.fitQuick(x); return y[0] === bank ? quickMessages(y, ctx, i) : []; },
    storeQuestion: (bank, i, ctx, x) => (x[0] === bank ? `Write "${nameOf(x, QUICK_NAME)}" into ${QUICK[bank].label} U${i + 1}? The GT-5 must show ${LOAD}: ${WHERE}. EXIT leaves it afterwards.` : `This is a setting of ${QUICK[x[0]].label}: it cannot go into ${QUICK[bank].label}. Nothing will be written.`),
    stored: async (api, bank, i, x) => { if (x[0] !== bank) { api.toast?.(`Not stored: a setting of ${QUICK[x[0]].label}`, 'warn'); return false; } return same(await fetchQuick(api, bank, i), P.fitQuick(x)) || warn(api); },
  },
};
const system = {
  key: 'system', mainlib: false, page: 'System', icon: '⚙', label: 'System settings', size: P.SYSTEM_SIZE, autoLoad: true, cols: 4, namesFrom: ['patch'], notLive: true,
  init: P.initSystem, params: P.SYSTEM_PARAMS, sections: P.SYSTEM_SECTIONS, fetch: fetchSystem,
  note: `Changes stay here until Send to GT-5, with ${LOAD} on the unit's display.`,
  groupInfo: { 'Manual mode': { note: 'The effect each number pedal switches while MANUAL is on.' }, ...Object.fromEntries(Array.from({ length: 29 }, (_, i) => [`User${i + 1}`, { note: 'For each note played, the note the harmonist plays with Scale on User and this scale in Harm. (and how many semitones away), in the key of C. The other keys follow.' }])) },
  actions: [{ label: 'Send to GT-5', title: 'Replaces the settings, custom sounds, scales and the program map, and reads them back', run: sendSystem }],
  toSyx: (d, ctx) => systemMessages(d, ctx).flat(), fromSyx: (msgs) => { const d = gather(msgs, 'system', P.SYSTEM_SIZE); return d && P.fitSystem(d); },
};

export default {
  keyboard: false, // it ignores note messages (OS 1.07)
  identity: false,
  minGap: 5, gapAfter,
  unitSetup: [
    { name: 'MIDI Device ID', value: 'ID = 1', where: 'UTILITY until 4.MIDI, then PARAMETER > to MIDI Device ID', need: 'every message of this editor.', required: true, more: '1 from the factory: SysEx device ID 0 on this page. For another number, set one less here.' },
    { name: LOAD, value: 'on the display', where: WHERE, need: 'storing, the system settings, pedals and assigns.', more: 'The GT-5 writes to its memories only while it shows this page. Leave it with EXIT: the unit then checks what it received, and takes program changes again.' },
    { name: 'MIDI Map Select', value: 'Fix', where: 'UTILITY until 4.MIDI, then PARAMETER > to MIDI Map Select', need: 'opening and playing patches from here.', more: 'Fix from the factory. With Prog, program changes go through the program map.' },
    { name: 'MIDI Omni Mode', value: 'Omni On', where: 'UTILITY until 4.MIDI, then PARAMETER > to MIDI Omni Mode', need: 'opening and playing patches from here.', more: 'On from the factory. With Omni Off, set the channel of this page to MIDI RX Channel.' },
  ],
  coverage: 'Needs OS 1.07: a GT-5 with OS 1.03 stops at the first read, until it is switched off. Edits every stored setting: effects and their order, pedals, assigns, quick settings, custom overdrives and preamps, scales, system settings, program map. Loads the presets. Checked with its own OS in an emulator, not on hardware.',
  sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0 },
  speedTest: { target: { object: 'patch', label: 'Patch being played' } },
  describe, libraryItems, simulate, isOwn,
  recognise: (raw) => { const k = own(raw)?.at?.kind; return !!k && k !== 'live' && k !== 'done'; },
  isRequest: (raw) => isOwn(raw) && raw[5] === 0x11,
  fullDump: FULL,
  objects: [patch, quick, system],
  requests: [{ label: 'Patch being played', bytes: (ctx) => ask(ctx, TEMP, SPAN) }, { label: 'System settings', bytes: systemRequests }],
};

export const _test = { patch, quick, system, patchMessages, wholeMessages, systemMessages, systemRequests, quickMessages, quickRequests, gather, own, memory, choose, select, fetchTemp, fetchSystem, sendSystem, sendWhole, demoPatch, summary, gapAfter, BLOCKS };
