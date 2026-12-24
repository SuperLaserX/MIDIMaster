// The editor of the Boss GT-3 family of floor units: messages, pages, demo unit. A model gives its parameters (boss-gt3-params.js)
// and a few facts (boss-gt3.js). Memories and system settings are asked for in whole areas and only while the unit shows its MIDI
// bulk page; one block of the patch being played is taken on every page.

import { rq1, dt1, parseDt1, intToAddr, addrToInt } from '../../core/midi/roland.js';
import { blockChain } from './fx-blocks.js';
import { range, TOP, UNIT, PHRASE_SIZE, PHRASE_PARAMS, PHRASE_SECTIONS, NOTES, END, initPhrase, fitPhrase } from './boss-gt-kit-params.js';
import { NAME_CHARS, readName, writeName } from './boss-gt-kit-translate.js';

const U8 = (m) => Uint8Array.from(m), dev = (ctx) => ctx?.deviceId ?? 0;
const same = (a, b) => !!a && !!b && a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * model: { name, P, QK, SY, T (translator), PRESETS, patchLabel, users, load (name of the bulk page), where (the way to it),
 *   tops: { user, preset, temp, live, quick: [user, presets, user names, preset names] } (top address bytes),
 *   phrases: address of the first auto riff phrase, quickUsers, demo: [[name, (put, on) => ...]], more: rest of the def }
 */
export function gtEditor(model) {
  const { name: UNITNAME, P, QK, SY, T, PRESETS, patchLabel, users, load, where, tops, phrases, quickUsers, demo } = model, { MODEL, SIZE, BLOCKS } = P, { QUICK, QUICK_SIZE, QUICK_NAME } = QK;
  const presets = PRESETS.length, COUNT = [users, presets], LIVE = tops.live * TOP, TEMP = tops.temp * TOP, KINDS = QUICK.length, PHRASES = phrases ? 10 : 0;
  const memory = (bank, i) => (bank ? tops.preset : tops.user) * TOP + i * UNIT;
  const ask = (ctx, addr, size) => rq1(MODEL, dev(ctx), intToAddr(addr), size), say = (ctx, addr, data) => dt1(MODEL, dev(ctx), intToAddr(addr), Array.from(data));
  const { nameOf, setName } = T, quickName = (x) => readName(x, QUICK_NAME, QUICK_SIZE - QUICK_NAME), setQuickName = (x, t) => writeName(x, t, QUICK_NAME, QUICK_SIZE - QUICK_NAME);
  const HINT = `The ${UNITNAME} has to show ${load}: ${where}.`;

  // ------------------------------------------------------------------ messages
  const patchMessages = (d, ctx, base) => BLOCKS.map((b) => say(ctx, base + b.index * 128, d.slice(b.offset, b.offset + b.size)));
  /** The whole patch for the patch being played, heard at once, on every page of the unit. */
  const playMessages = (d, ctx) => [...P.controlMessages(ctx, d), ...P.effectMessages(ctx, d)];
  /** One message each, as the unit itself sends them: scales one by one, the program map in blocks of 64. */
  const CHUNKS = SY.PARTS.flatMap((p) => { const size = p.what === 'scales' ? 12 : p.what === 'map' ? 64 : p.size, step = p.what === 'scales' ? 128 : size; return range(p.size / size).map((i) => ({ part: p, addr: p.addr + step * i, offset: p.offset + size * i, size })); });
  const systemMessages = (d, ctx) => CHUNKS.map((c) => say(ctx, c.addr, d.slice(c.offset, c.offset + c.size)));
  const systemRequests = (ctx) => SY.PARTS.map((p) => { const c = CHUNKS.filter((x) => x.part === p).at(-1); return ask(ctx, p.addr, c.addr + c.size - p.addr); });
  const quickAt = (set, name, kind, i) => tops.quick[set + (name ? 2 : 0)] * TOP + i * UNIT + kind * 128;
  const quickMessages = (x, ctx, i) => [say(ctx, quickAt(0, false, x[0], i), QK.encodeQuick(x)), say(ctx, quickAt(0, true, x[0], i), x.slice(QUICK_NAME, QUICK_SIZE))];
  const quickRequests = (ctx, set) => [false, true].map((n) => ask(ctx, quickAt(set, n, 0, 0), TOP));
  const phraseMessage = (x, ctx, i) => say(ctx, phrases + 256 * i, x), phraseRequest = (ctx) => ask(ctx, phrases, 256 * PHRASES);

  /** What a DT1 is for: {kind: 'patch' | 'live' | 'system' | 'quick' | 'phrase', key, offset, label}; null when nothing of the unit's. */
  function place(p) {
    const a = addrToInt(p.addr), top = Math.floor(a / TOP), n = (a >> 14) & 127, block = (a >> 7) & 127, at = a & 127;
    if (PHRASES && a >= phrases && a < phrases + 256 * PHRASES) { const i = (a - phrases) >> 8, o = (a - phrases) & 255; return o < PHRASE_SIZE ? { kind: 'phrase', key: `p${i}`, offset: o, label: `Phrase User${i + 1}` } : null; }
    const c = CHUNKS.find((x) => a >= x.addr && a < x.addr + x.size); if (c) return { kind: 'system', key: 'system', offset: c.offset + a - c.addr, size: c.size, label: 'System settings' };
    const s = tops.quick.indexOf(top);
    if (s >= 0) { const name = s >= 2, set = s % 2, q = QUICK[block]; return q && n < (set ? q.presets : quickUsers) && at === 0 ? { kind: 'quick', key: `q${block + KINDS * set}:${n}`, quick: block, name, offset: name ? QUICK_NAME : 1, label: `${q.label} ${set ? 'P' : 'U'}${n + 1}` } : null; }
    const b = BLOCKS[block]; if (!b || at >= b.size) return null;
    const offset = b.offset + at;
    if (top === tops.live) return n ? null : { kind: 'live', key: 'live', offset, label: 'Changes' };
    if (top === tops.temp) return n ? null : { kind: 'patch', key: 'temp', offset, label: 'Patch being played' };
    for (const bank of [1, 0]) { const i = Math.floor((a - memory(bank, 0)) / UNIT); if (i >= 0 && i < COUNT[bank]) return { kind: 'patch', key: `${bank}:${i}`, offset, label: `${bank ? 'Preset' : 'User patch'} ${patchLabel(i + users * bank)}` }; }
    return null;
  }
  const own = (raw) => { const p = parseDt1(raw, MODEL); return p?.ok ? { ...p, at: place(p) } : null; };
  /** The bytes a message brings for its object, as [offset, bytes]. */
  const content = (p) => { const { kind, offset, name, quick, size } = p.at; return kind === 'quick' && !name ? QK.decodeQuick(quick, p.data) : kind === 'system' ? p.data.slice(0, size - (offset - CHUNKS.find((c) => offset >= c.offset && offset < c.offset + c.size).offset)) : p.data; };
  /** The data of the first whole object of a kind in messages. */
  function gather(msgs, kind, size, key = null) {
    const found = new Map();
    for (const raw of msgs) {
      const p = own(U8(raw)); if (p?.at?.kind !== kind || (key && p.at.key !== key)) continue;
      if (kind === 'quick' && !p.at.name && p.data.length < 2 * QUICK[p.at.quick].size) continue;
      if (!found.has(p.at.key)) { const d = new Uint8Array(size), have = new Set(); if (kind === 'quick') { d[0] = p.at.quick; have.add(0); for (let i = 1 + QUICK[d[0]].size; i < QUICK_NAME; i++) have.add(i); } found.set(p.at.key, { d, have }); }
      const x = found.get(p.at.key); content(p).forEach((b, i) => { const o = p.at.offset + i; if (o < size) { x.d[o] = b; x.have.add(o); } });
      if (x.have.size === size) return x.d;
    }
    return null;
  }

  // ------------------------------------------------------------------ reading
  /** Send one request and take its whole answer: `bytes` of data that `mine` recognises. */
  async function read(api, m, mine, bytes) {
    const got = []; let have = 0;
    try { await api.g.client.request(U8(m), { collect: (x, r) => { const raw = r ?? x.raw, p = own(raw); if (!p?.at || !mine(p.at)) return false; got.push(raw); have += p.data.length; return true; }, complete: () => have >= bytes, quiet: 700, resolveOnQuiet: true, timeout: 3000 }); } catch (e) { if (!got.length) throw new Error(`No answer from the ${UNITNAME}. ${HINT}`, { cause: e }); throw e; }
    if (!got.length) throw new Error(`No answer from the ${UNITNAME}. ${HINT}`);
    return got;
  }
  const whole = (d, what) => { if (!d) throw new Error(`The ${UNITNAME} sent ${what} incompletely. Read again.`); return d; };
  const patchRequest = (ctx, base) => ask(ctx, base, BLOCKS.length * 128);
  const fetchPatch = async (api, base, key) => whole(gather(await read(api, patchRequest(api.ctx, base), (at) => at.key === key, SIZE), 'patch', SIZE, key), 'the patch');
  const fetchTemp = (api) => fetchPatch(api, TEMP, 'temp'), fetchMemory = (api, bank, i) => fetchPatch(api, memory(bank, i), `${bank}:${i}`);
  async function fetchSystem(api) {
    const got = [], ms = systemRequests(api.ctx);
    for (const [i, p] of SY.PARTS.entries()) got.push(...await read(api, ms[i], (at) => at.kind === 'system' && at.offset >= p.offset && at.offset < p.offset + p.size, p.size));
    return whole(gather(got, 'system', SY.SYSTEM_SIZE), 'its system settings');
  }
  // the unit sends all quick settings or phrases whichever one is asked for: an answer serves the next few reads
  const areas = new WeakMap(), quickBytes = (set, name) => QUICK.reduce((n, q) => n + (set ? q.presets : quickUsers) * (name ? QUICK_SIZE - QUICK_NAME : 2 * q.size), 0);
  async function area(api, key, fresh, get) { const c = api.g.client; let m = areas.get(c); if (!m) areas.set(c, m = new Map()); const now = m.get(key); if (!fresh && now && Date.now() - now.at < 15000) return now.msgs; const msgs = await get(); m.set(key, { msgs, at: Date.now() }); return msgs; }
  const inSet = (set, name) => (at) => at.kind === 'quick' && at.name === name && (Number(at.key.slice(1).split(':')[0]) >= KINDS) === !!set;
  async function fetchQuick(api, bank, i, fresh = false) {
    const set = bank >= KINDS ? 1 : 0;
    const msgs = await area(api, `quick${set}`, fresh, async () => { const got = []; for (const [n, m] of quickRequests(api.ctx, set).entries()) got.push(...await read(api, m, inSet(set, n === 1), quickBytes(set, n === 1))); return got; });
    return whole(gather(msgs, 'quick', QUICK_SIZE, `q${bank}:${i}`), 'the setting');
  }
  const fetchPhrase = async (api, bank, i, fresh = false) => whole(gather(await area(api, 'phrases', fresh, () => read(api, phraseRequest(api.ctx), (at) => at.kind === 'phrase', PHRASE_SIZE * PHRASES)), 'phrase', PHRASE_SIZE, `p${i}`), 'the phrase');

  const sendAll = async (api, msgs) => { for (const m of msgs) await api.g.client.send(U8(m)); };
  /** Read a memory and play it (inside the ranges: a preset of the GT-3 is not). */
  async function open(api, bank, i) { const d = P.fit(await fetchMemory(api, bank, i)); await sendAll(api, playMessages(d, api.ctx)); return d; }
  let told = 0; // when the last refusal was shown
  const refused = () => `Not stored: the ${UNITNAME} has to show ${load}. See the Connect page.`;
  /** Compare with what the unit now holds; an answer that does not come counts as not stored. */
  const check = async (api, now, want) => { let ok = false; try { ok = same(await now(), want); } catch { /* it has left the page */ } if (!ok && Date.now() - told > 5000) { told = Date.now(); api.toast?.(refused(), 'warn', 8000); } return ok; };
  async function sendSystem(api) {
    if (api.confirm && !(await api.confirm(`Send to ${UNITNAME}`, `Replace all system settings, scales and the program map of the ${UNITNAME}? It must show ${load}.`, 'Send', true))) return;
    const d = Uint8Array.from(api.data);
    await fetchSystem(api); // nothing is written to a unit that does not answer
    await sendAll(api, systemMessages(d, api.ctx));
    if (!same(await fetchSystem(api), d)) throw new Error(refused());
    api.toast?.(`The ${UNITNAME} has taken the system settings. EXIT leaves ${load}`, 'good');
  }

  // ------------------------------------------------------------------ pictures, name, demo patches
  const drawChain = ({ data }) => blockChain(P.chainOf(data).map((n) => P.EFFECTS[n]).map((e) => ({ label: e.name, sub: e.on == null ? '' : !P.isOn(data, e) ? 'off' : P.kindOf(data, e)?.[1] ?? 'on' })), { perRow: 6, w: 92 });
  const nameField = { length: P.CHARS, chars: NAME_CHARS, label: 'Name', help: `Up to ${P.CHARS} letters, digits and signs; also ¥ → ←`, get: (d) => nameOf(d), set: (d, t) => setName(d, t), send: (d, ctx) => P.change(ctx, d, P.NAME, P.CHARS) };
  /** Patches of the demo unit, made here. */
  function demoPatch(i) {
    const d = P.blank(), [title, make] = demo[i % demo.length], put = (key, v) => { const p = P.byKey.get(key); if (p.set) p.set(d, v); else d[p.offset] = v; };
    make(put, (...keys) => keys.forEach((k) => put(`${k}_on`, 1))); return setName(d, `${title}${i < demo.length ? '' : ` ${i + 1}`}`);
  }
  const demoQuick = (bank, i) => setQuickName(QK.initQuick(bank % KINDS), bank < KINDS ? `MY ${i + 1}` : `PRESET ${i + 1}`);
  const demoPhrase = (i) => { const d = initPhrase(); for (let n = 0; n < 12; n++) [0, 4, 7, 12].forEach((x, s) => { d[16 * n + s] = 24 + (i % 2 ? [0, 3, 7, 10][s] : x); }); return d; };

  // ------------------------------------------------------------------ demo unit: answers and refuses as the OS does
  function simulate({ bulkLoad = true } = {}) {
    const ctx = { deviceId: 0 }, st = { user: range(users).map(demoPatch), temp: demoPatch(0), system: SY.initSystem(), quick: new Map(), phrases: range(PHRASES).map(demoPhrase), bulkLoad };
    QUICK.forEach((q, k) => { for (let i = 0; i < quickUsers; i++) st.quick.set(`q${k}:${i}`, demoQuick(k, i)); for (let i = 0; i < q.presets; i++) st.quick.set(`q${k + KINDS}:${i}`, demoQuick(k + KINDS, i)); });
    const patchAt = (bank, i) => (bank ? setName(demoPatch(i), PRESETS[i]) : st.user[i]);
    function answer(a) {
      const top = Math.floor(a / TOP), s = tops.quick.indexOf(top);
      if (PHRASES && a >= phrases && a < phrases + 256 * PHRASES) return st.phrases.map((x, i) => phraseMessage(x, ctx, i));
      const part = SY.PARTS.findLast((p) => a >= p.addr && CHUNKS.some((c) => c.part === p && a < c.addr + c.size)); if (part) return CHUNKS.filter((c) => c.part === part).map((c) => say(ctx, c.addr, st.system.slice(c.offset, c.offset + c.size)));
      if (s >= 0) return range(128).flatMap((i) => QUICK.filter((q) => i < (s % 2 ? q.presets : quickUsers)).map((q) => { const x = st.quick.get(`q${q.kind + KINDS * (s % 2)}:${i}`); return say(ctx, quickAt(s % 2, s >= 2, q.kind, i), s >= 2 ? x.slice(QUICK_NAME) : QK.encodeQuick(x)); }));
      if (top === tops.temp) return patchMessages(st.temp, ctx, TEMP);
      for (const bank of [1, 0]) { const i = Math.floor((a - memory(bank, 0)) / UNIT); if (i >= 0 && i < COUNT[bank]) return patchMessages(patchAt(bank, i), ctx, memory(bank, i)); }
      return [];
    }
    return {
      state: st,
      handle(raw) {
        if (raw[0] !== 0xf0 || raw[1] !== 0x41 || MODEL.some((b, i) => raw[3 + i] !== b) || (raw[2] !== 0 && raw[2] !== 0x7f)) return [];
        const cmd = 3 + MODEL.length; if (raw[cmd] === 0x11) return st.bulkLoad ? answer(addrToInt(Array.from(raw.slice(cmd + 1, cmd + 5)))).map(U8) : [];
        const p = own(raw); if (!p?.at || (p.at.kind !== 'live' && !st.bulkLoad)) return [];
        const { kind, key, offset } = p.at, into = (d) => content(p).forEach((b, i) => { if (offset + i < d.length) d[offset + i] = b; });
        if (kind === 'live' || key === 'temp') { into(st.temp); st.temp = P.fit(st.temp); }
        else if (kind === 'system') into(st.system); else if (kind === 'phrase') into(st.phrases[Number(key.slice(1))]);
        else if (kind === 'quick') { if (Number(key.slice(1).split(':')[0]) < KINDS) into(st.quick.get(key)); } else if (key[0] === '0') into(st.user[Number(key.slice(2))]);
        return [];
      },
    };
  }

  // ------------------------------------------------------------------ complete dump, descriptions
  const complete = (kind, size, key = null) => (got) => !!gather(got, kind, size, key), wait = { seconds: 0.7, timeout: 4000, quiet: 700 }, span = (bank) => `${patchLabel(users * bank)} to ${patchLabel(users * bank + COUNT[bank] - 1)}`;
  const patchStep = (bank) => (_, i) => ({ label: `${bank ? 'Preset' : 'User patch'} ${patchLabel(i + users * bank)}`, entry: `${bank ? 'Presets' : 'User patches'} ${span(bank)}`, ...(bank ? { group: 'Presets', optional: true } : {}), bytes: (ctx) => patchRequest(ctx, memory(bank, i)), accept: (raw) => own(raw)?.at?.key === `${bank}:${i}`, expect: complete('patch', SIZE), ...wait });
  const quickStep = (set) => ({ label: `Quick settings, ${set ? 'presets' : 'user'}`, entry: `Quick settings, ${set ? 'presets' : 'user'}`, ...(set ? { group: 'Presets', optional: true } : {}), bytes: (ctx) => quickRequests(ctx, set), accept: (raw) => { const at = own(raw)?.at; return !!at && (inSet(set, false)(at) || inSet(set, true)(at)); }, expect: (got) => QUICK.every((q) => range(set ? q.presets : quickUsers).every((i) => gather(got, 'quick', QUICK_SIZE, `q${q.kind + KINDS * set}:${i}`))), ...wait, seconds: set ? 5 : 1.5, timeout: 9000 });
  const FULL = [
    { label: 'System settings', entry: 'System settings', bytes: systemRequests, accept: (raw) => own(raw)?.at?.kind === 'system', expect: complete('system', SY.SYSTEM_SIZE), ...wait, seconds: 1.5 },
    ...(PHRASES ? [{ label: 'Auto riff phrases', entry: 'Auto riff phrases', bytes: phraseRequest, accept: (raw) => own(raw)?.at?.kind === 'phrase', expect: (got) => range(PHRASES).every((i) => gather(got, 'phrase', PHRASE_SIZE, `p${i}`)), ...wait, seconds: 1 }] : []),
    quickStep(0), ...range(users).map(patchStep(0)), quickStep(1), ...range(presets).map(patchStep(1)),
  ];
  const at0 = 3 + MODEL.length, isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && MODEL.every((b, i) => raw[3 + i] === b) && (raw[at0] === 0x11 || raw[at0] === 0x12);
  function describe(raw) {
    if (!isOwn(raw)) return null;
    const p = own(raw);
    if (p) return p.at ? `${UNITNAME} ${p.at.label}, ${p.data.length} bytes` : `${UNITNAME} data at ${p.addr.map((b) => b.toString(16).padStart(2, '0')).join(' ')}`;
    return raw[at0] === 0x11 ? `${UNITNAME} request ${place({ addr: Array.from(raw.slice(at0 + 1, at0 + 5)) })?.label ?? ''}`.trimEnd() : `${UNITNAME} message with a wrong checksum`;
  }
  function libraryItems(msgs) {
    const items = new Map();
    for (const raw of msgs) {
      const p = own(U8(raw)); if (!p) continue;
      const kind = p.at?.kind, key = p.at?.key ?? 'other';
      if (!items.has(key)) items.set(key, { key, label: p.at?.label ?? 'Other messages', object: objects.some((o) => o.key === kind) ? kind : null, name: '', msgs: [] });
      const x = items.get(key); x.msgs.push(raw);
      if (kind === 'patch' && p.at.offset === P.NAME) x.name = nameOf(p.data, 0);
      if (kind === 'quick' && p.at.name) x.name = readName(p.data, 0, p.data.length);
    }
    return [...items.values()];
  }

  // ------------------------------------------------------------------ objects
  const bands = (k) => ({ range: 20, bands: [{ type: 'lowshelf', freq: 100, gain: `${k}_low_eq`, label: 'Low' }, ...[['lo_mid', 'Lo-Mid'], ['hi_mid', 'Hi-Mid']].map(([x, label]) => ({ type: 'peak', freq: `${k}_${x}_f`, q: `${k}_${x}_q`, gain: `${k}_${x}_eq`, label })), { type: 'highshelf', freq: 10000, gain: `${k}_high_eq`, label: 'High' }] });
  const eqCard = P.EFFECTS.find((e) => e.tag === 'EQ')?.label, ASK = (what) => `Write ${what}? ${HINT} EXIT leaves it afterwards.`;
  const patch = {
    key: 'patch', page: 'Patch', icon: '◆', label: 'Patch', size: SIZE, autoLoad: true, cols: 3, generator: true, patchKinds: ['effect'],
    init: () => P.blank(), params: P.PARAMS, sections: P.SECTIONS, name: (d) => nameOf(d), setName: (d, t) => setName(d, t), nameField, category: () => 'none', toCommon: T.toCommon, fromCommon: T.fromCommon, fetch: async (api) => P.fit(await fetchTemp(api)),
    note: 'Changes are heard at once. Store keeps them: they are lost when another patch is chosen.',
    groupInfo: {
      'Effect Chain': { note: 'The guitar goes through the effects in this order.', draw: drawChain, wide: true }, ...(eqCard ? { [eqCard]: { eq: bands('eq') } } : {}),
      ...Object.fromEntries(P.CONTROLS.filter((c) => c.assign).map((_, n) => [`ASSIGN ${n + 1}`, { note: 'A pedal or MIDI controller moves one setting between Min and Max.' }])),
    },
    sendAll: { label: 'Send', title: 'Play this on the unit, without storing it', build: playMessages },
    toSyx: (d, ctx) => patchMessages(d, ctx, TEMP).flat(), fromSyx: (msgs) => { const d = gather(msgs, 'patch', SIZE); return d && P.fit(d); },
    slots: {
      label: 'Patches', banks: [[0, `User ${span(0)}`], [1, `Presets ${span(1)}`]], count: (bank) => COUNT[bank], slotLabel: (bank, i) => patchLabel(i + users * bank), name: (d) => nameOf(d), writable: (bank) => bank === 0, names: (bank) => (bank ? PRESETS : null),
      note: (bank) => `Edit opens a ${bank ? 'preset' : 'patch'} here and plays it. The unit must show ${load}.`,
      fetch: open, play: async (api, bank, i) => { await open(api, bank, i); }, fetchName: async (api, bank, i) => (bank ? PRESETS[i] : nameOf(await fetchMemory(api, 0, i))),
      store: (bank, i, ctx, d) => patchMessages(P.fit(d), ctx, memory(0, i)),
      storeQuestion: (bank, i, ctx, d) => { const now = ctx?.names?.patch?.get?.(`${bank}:${i}`); return ASK(`"${nameOf(d)}" into user patch ${patchLabel(i)}${now ? `, which holds "${now}"` : ', replacing what it holds'}`); },
      stored: (api, bank, i, d) => check(api, () => fetchMemory(api, 0, i), P.fit(d)),
    },
  };
  const quick = {
    key: 'quick', mainlib: false, page: 'Quick settings', icon: '❖', label: 'Quick setting', size: QUICK_SIZE, cols: 3, notLive: true,
    init: () => QK.initQuick(0), params: QK.QUICK_PARAMS, sections: [{ key: 'all', label: 'Quick setting' }], name: quickName, setName: setQuickName, nameField: { ...nameField, get: quickName, set: setQuickName, send: undefined },
    note: 'The settings U1, U2 ... and P1, P2 ... that the unit offers for each effect. Open one below, or take the patch\'s own.',
    actions: [
      { label: 'Use in the patch', title: 'Puts this setting into the patch in the editor and into the patch being played', run: async (api) => {
        const x = QK.fitQuick(api.data), d = api.ctx.data?.patch; if (!d) throw new Error('Open the Patch page first.');
        QK.layQuick(x, d); const b = BLOCKS.findLast((y) => y.offset <= QUICK[x[0]].first); await sendAll(api, [P.change(api.ctx, d, b.offset, b.size), ...(b.index > P.spec.name ? P.effectMessages(api.ctx, d) : [])]);
        api.toast?.(`${quickName(x)} is in the patch`, 'good');
      } },
      { label: 'Take from the patch', title: 'Fills this setting with what the patch in the editor has', run: async (api) => { const d = api.ctx.data?.patch; if (!d) throw new Error('Open the Patch page first.'); api.setData(QK.takeQuick(d, api.data[0], Uint8Array.from(api.data))); } },
    ],
    toSyx: (x, ctx) => quickMessages(x, ctx, 0).flat(), fromSyx: (msgs) => { const x = gather(msgs, 'quick', QUICK_SIZE); return x && QK.fitQuick(x); },
    slots: {
      label: 'Quick settings', banks: [...QUICK.map((q) => [q.kind, `${q.label}: user`]), ...QUICK.map((q) => [q.kind + KINDS, `${q.label}: presets`])], count: (bank) => (bank < KINDS ? quickUsers : QUICK[bank - KINDS].presets), slotLabel: (bank, i) => `${bank < KINDS ? 'U' : 'P'}${i + 1}`, name: quickName, writable: (bank) => bank < KINDS,
      note: (bank) => (bank < KINDS ? `The unit must show ${load}.` : `Presets are read only. The unit must show ${load}.`),
      fetch: (api, bank, i) => fetchQuick(api, bank, i), fetchName: async (api, bank, i) => quickName(await fetchQuick(api, bank, i)),
      store: (bank, i, ctx, x) => { const y = QK.fitQuick(x); return y[0] === bank ? quickMessages(y, ctx, i) : []; },
      storeQuestion: (bank, i, ctx, x) => (x[0] === bank ? ASK(`"${quickName(x)}" into ${QUICK[bank].label} U${i + 1}`) : `This is a setting of ${QUICK[x[0]].label}: it cannot go into ${QUICK[bank].label}. Nothing will be written.`),
      stored: async (api, bank, i, x) => { if (x[0] !== bank) { api.toast?.(`Not stored: a setting of ${QUICK[x[0]].label}`, 'warn'); return false; } return check(api, () => fetchQuick(api, bank, i, true), QK.fitQuick(x)); },
    },
  };
  const phrase = {
    key: 'phrase', mainlib: false, page: 'Phrases', icon: '♫', label: 'Auto riff phrase', size: PHRASE_SIZE, notLive: true, init: initPhrase, params: PHRASE_PARAMS, sections: PHRASE_SECTIONS,
    note: 'The phrases User1 to User10 of the auto riff. Open one below, then Store it.',
    groupInfo: Object.fromEntries(NOTES.map((t, n) => [`Playing ${t}`, { wide: true, steps: { lanes: { '': 'Semitones' }, zero: { '': 24 }, short: { '': [...range(49, -24).map((v) => (v > 0 ? `+${v}` : String(v))), 'Pause', 'End'] }, end: (d) => { const i = d.slice(16 * n, 16 * n + 16).indexOf(END); return i < 0 ? 16 : i + 1; } }, note: `The notes heard when ${t} is played, and how many semitones they are from it. Pause is silent; End ends the phrase.` }])),
    toSyx: (d, ctx) => phraseMessage(fitPhrase(d), ctx, 0), fromSyx: (msgs) => { const d = gather(msgs, 'phrase', PHRASE_SIZE); return d && fitPhrase(d); },
    slots: {
      label: 'Phrases', banks: [[0, 'User1 to User10']], count: () => PHRASES, slotLabel: (bank, i) => `User${i + 1}`, scannable: () => false, writable: () => true, note: `The unit must show ${load}.`, fetch: (api, bank, i) => fetchPhrase(api, bank, i),
      store: (bank, i, ctx, d) => [phraseMessage(fitPhrase(d), ctx, i)], storeQuestion: (bank, i) => ASK(`this phrase into User${i + 1}`), stored: (api, bank, i, d) => check(api, () => fetchPhrase(api, bank, i, true), fitPhrase(d)),
    },
  };
  const scaleNote = { note: 'For each note played, the note the harmonist plays with this scale (and how many semitones away), in the key of C. The other keys follow.' };
  const system = {
    key: 'system', mainlib: false, page: 'System', icon: '⚙', label: 'System settings', size: SY.SYSTEM_SIZE, autoLoad: true, cols: 4, namesFrom: ['patch'], notLive: true,
    init: SY.initSystem, params: SY.SYSTEM_PARAMS, sections: SY.SYSTEM_SECTIONS, fetch: fetchSystem,
    note: `Changes stay here until Send to ${UNITNAME}, with ${load} on the unit's display.`,
    groupInfo: { 'Manual mode': { note: 'What each pedal does while MANUAL is on.' }, ...Object.fromEntries(range(29, 1).map((n) => [`Scale${n}`, scaleNote])) },
    actions: [{ label: `Send to ${UNITNAME}`, title: 'Replaces the settings, scales and the program map, and reads them back', run: sendSystem }],
    toSyx: (d, ctx) => systemMessages(d, ctx).flat(), fromSyx: (msgs) => { const d = gather(msgs, 'system', SY.SYSTEM_SIZE); return d && SY.fitSystem(d); },
  };
  const objects = [patch, quick, ...(PHRASES ? [phrase] : []), system];
  const def = {
    identity: false, minGap: 5, sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0 }, speedTest: { target: { object: 'patch', label: 'Patch being played' } },
    describe, libraryItems, simulate, isOwn, recognise: (raw) => { const k = own(raw)?.at?.kind; return !!k && k !== 'live'; }, isRequest: (raw) => isOwn(raw) && raw[at0] === 0x11,
    fullDump: FULL, objects, requests: [{ label: 'Patch being played', bytes: (ctx) => patchRequest(ctx, TEMP) }, { label: 'System settings', bytes: systemRequests }], ...model.more,
  };
  return { def, _test: { patch, quick, phrase, system, patchMessages, playMessages, systemMessages, systemRequests, quickMessages, quickRequests, phraseMessage, phraseRequest, patchRequest, gather, own, memory, demoPatch, sendSystem, fetchSystem, fetchTemp, fetchMemory, fetchQuick, fetchPhrase, TEMP, LIVE, BLOCKS } };
}
