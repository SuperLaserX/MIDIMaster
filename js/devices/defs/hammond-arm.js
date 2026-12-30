// The editor of a Hammond organ of the XK-4 / XK-7 / SK PRO generation, made from the tables of its own program: what plays (one page or
// several), settings, and the custom sets the unit takes but never sends. Shared by hammond-xk4.js, hammond-xk7.js, hammond-skpro.js and
// hammond-xk5.js; docs/devices/hammond-arm.md, hammond-xk5.md. All but the XK-5 have no message that stores a patch: RECORD on the unit does it.
// The XK-5 has its settings in the same dump as what plays (`inside`), and a dump of its whole memory (`memory`, hammond-arm-memory.js).
import { hammondMessages, hammondLink, stateOf, rest, upTo } from './hammond-packets.js';
import { groupsOf } from './hammond-organ-params.js';
import { armParams, wire, unwire, two, NOW, MANUAL, SYSTEM } from './hammond-arm-params.js';
import { armSim } from './hammond-arm-sim.js';
import { armTranslate } from './hammond-arm-translate.js';
import { armMemory, ALL } from './hammond-arm-memory.js';
import { armSets, setKeeper } from './hammond-arm-sets.js';

const clean = (d) => String.fromCharCode(...d).replace(/[^\x20-\x7e]/g, ' ').trimEnd();
const HANDS_OFF = 'Do not touch the unit meanwhile.';

export function armOrgan(u) {
  const NAME = u.name, IN = u.inside, SET = IN ? NOW : SYSTEM, size = { [NOW]: u.packets.now * 64, [SYSTEM]: IN ? IN.size : u.packets.system * 64 };
  const M = hammondMessages({ name: NAME, model: u.model, kinds: { [NOW]: { size: size[NOW], name: 'sound that plays' }, ...(IN ? { [ALL]: { size: u.packets.memory * 64, name: 'whole memory' } } : { [MANUAL]: { size: u.packets.manual * 64, name: u.manualName }, [SYSTEM]: { size: size[SYSTEM], name: 'settings' } }) } });
  if (!IN) M.follow = { [NOW]: MANUAL };
  M.wide = u.tables.wide;
  const count = M.wide ? 5 : 3; // numbers of an address
  const P = armParams(u.tables), L = hammondLink(M, { receiveOff: u.receiveOff ?? 'The unit refused it: set RECEIVE DUMP to Enable (menu SYSTEM, MIDI).' });
  const dev = (ctx) => ctx.deviceId, FROM = IN?.from ?? 0, id = (x) => (x ? P.all.get(x).offset - FROM : null);
  const at = { device: id(u.ids.device), receive: id(u.ids.receive), program: id(u.ids.program), regi: id(u.ids.regi), midiIn: id(u.ids.midiIn), individual: id(u.ids.individual), rx: u.ids.rx.map(id), tx: id(u.ids.tx) };
  const settingsNow = (x) => ((x.loadedKeys ?? x.loaded)?.has('settings') ? (x.objectData ?? x.data)?.settings : null) ?? null;
  const readFirst = (ctx) => { stateOf(ctx).api?.toast?.('Not sent: read the unit first (Get from device).', 'warn', 5000); return null; };
  const LAST = { [NOW]: u.packets.now - 1, [SYSTEM]: u.packets.system - 1 }, settingsOf = (m) => m.slice(FROM, FROM + size[SYSTEM]);

  // ------------------------------------------------------------------ what plays now
  const PAGES = u.pages.map((p) => ({ ...p, params: P.page(p.groups, p.from).concat(p.more ? P.page(p.more, p.from) : []) }));
  const slice = (page, m) => m.slice(page.from, page.from + page.size);
  /** The 'Now' dump, shown on every page. */
  async function readNow(api, fresh = false) {
    const { g } = api, m = await L.read(api, NOW, { fresh }), st = stateOf(g);
    st.now = Uint8Array.from(m); st.stale = false;
    remember(st);
    return st.now;
  }
  async function refresh(api, fresh = true) {
    const m = await readNow(api, fresh);
    for (const p of PAGES) api.g.setObjectData(p.key, slice(p, m));
    if (IN) api.g.setObjectData('settings', settingsOf(m));
    return m;
  }
  const readSettings = async (api) => (IN ? settingsOf(await readNow(api)) : Uint8Array.from(await L.read(api, SYSTEM, {})));
  const settingsFirst = async (api) => { if (!settingsNow(api.g)) api.g.setObjectData('settings', await readSettings(api)); return settingsNow(api.g); };
  const hold = (ctx, page, d) => { stateOf(ctx).now?.set(d, page.from); };
  const changed = (ctx, out) => { L.touched(ctx); return out; };
  const packetsOf = (ctx, kind, m, from, to) => [...new Set([...upTo(((to - 1) >> 6) - (from >> 6) + 1).map((i) => (from >> 6) + i), LAST[kind]])].map((n) => M.packet(dev(ctx), kind, n, m.subarray(n * 64, (n + 1) * 64)));
  /** The button that shows a set of the unit's memory on a page; the memory is read when it was not read lately. */
  function storedAction(from, fill) {
    return {
      label: 'Get stored set', title: `Show a set that is recorded in the ${NAME}`, run: async (api) => {
        const x = await api.form('Get stored set', [{ key: 'k', label: 'Set', type: 'select', value: '0', options: upTo(from.count).map((k) => ({ value: String(k), label: `U${k + 1}` })) }], 'Get', `The page shows this set. Nothing is sent. The whole memory is read first (about ${u.memoryTime}), unless that was done in the last ten minutes.`);
        if (!x) return;
        const m = await memory.read(api), d = fill(m, Number(x.k));
        api.setData(d); api.refresh?.();
      },
    };
  }
  const { keep, opened } = setKeeper(M, count, NAME), big = armSets({ M, dev, touched: (ctx) => L.touched(ctx), name: NAME, count, nameLength: u.setNameLength, storedAction }, u.sets ?? [], keep);
  const setMessage = (ctx, p, v) => { const [a, b, c, ...more] = p.address; return M.set(dev(ctx), a, b, c, ...more, ...wire(p, v)); };
  /** Some values bring others with them: the unit is read again a moment later. */
  function again(ctx) {
    const st = stateOf(ctx);
    if (!st.api) return;
    clearTimeout(st.after);
    st.after = setTimeout(() => refresh(st.api).catch((err) => st.api.g.error?.(err, 'Read')), st.api.g.demo ? 40 : 700);
  }
  const sendValue = (page) => (p, v, d, ctx) => {
    hold(ctx, page, d);
    // a one-byte message cannot carry more than 127 (waveform numbers): that goes as a packet
    if (p.address && (v < 128 || two(p))) { if (u.brings.has(p.id)) again(ctx); return changed(ctx, setMessage(ctx, p, v)); }
    const { now } = stateOf(ctx);
    return now ? changed(ctx, packetsOf(ctx, NOW, now, page.from + p.offset, page.from + p.offset + p.size)) : readFirst(ctx);
  };
  function sendPage(page, ctx, d) {
    const st = stateOf(ctx);
    if (!st.now) return readFirst(ctx);
    hold(ctx, page, d);
    return changed(ctx, packetsOf(ctx, NOW, st.now, page.from, page.from + page.size));
  }

  // ------------------------------------------------------------------ choosing a stored patch: by program change, then read
  const parts = u.programs, listens = (s) => s[at.midiIn] === u.sequence, hears = (s) => at.program === null || s[at.program];
  const SETUP = u.programSetup ?? 'For this the unit must take program changes: on the unit set MIDI IN to Sequence (menu SYSTEM, MIDI). On the Settings page set the receive channel to 1-16 and Program change to On.';
  async function choose(api, b, i) {
    const s = await settingsFirst(api), slot = parts[Number(b)], ch = s[at.rx[slot.part]];
    if (!(listens(s) && hears(s) && ch < 16)) throw new Error(SETUP);
    L.touched(api.g);
    for (const m of [[0xb0 | ch, 0, slot.bank], [0xb0 | ch, 0x20, 0], [0xc0 | ch, i]]) await api.g.client.send(Uint8Array.from(m));
    stateOf(api.g).chosen = [Number(b), i];
    await rest(api.g, api.g.demo ? 5 : 600);
  }
  const nameIn = (page, d, at_ = page.nameAt) => clean(d.subarray(at_, at_ + u.nameLength));
  /** The names of stored patches are only known from patches that were played. */
  function remember(st) {
    if (!st.chosen) return;
    const [b, i] = st.chosen, slot = parts[b];
    st.chosen = null;
    ((st.names ??= {})[b] ??= [])[i] = clean(st.now.subarray(slot.nameAt, slot.nameAt + u.nameLength));
    st.api?.g?.emit?.('names', slot.page);
  }
  /** All names of the stored patches, from the whole memory. */
  const names = (st, m) => { parts.forEach((x, b) => { if (!x.bank) (st.names ??= {})[b] = upTo(100).map((i) => memory.nameOf(m, x.part, i)); }); };
  async function play(api, b, i) { if (!stateOf(api.g).api) stateOf(api.g).api = api; await choose(api, b, i); return refresh(api); }
  async function scanBank(api, b, onName) {
    if (memory && !parts[Number(b)].bank) { const m = await memory.read(api, {}); names(stateOf(api.g), m); upTo(100).forEach((i) => onName(i, stateOf(api.g).names[Number(b)][i])); return; }
    const before = Uint8Array.from(await readNow(api, true)), st = stateOf(api.g);
    try {
      for (let i = 0; i < 100; i++) { await choose(api, b, i); await readNow(api, true); onName(i, st.names[Number(b)][i]); }
    } finally {
      st.chosen = null;
      await L.send(api, NOW, upTo(u.packets.now).map((n) => [n, before.subarray(n * 64, (n + 1) * 64)]), 'Putting back');
      await refresh(api);
    }
  }

  // storing (XK-5): started by store(), waited for by stored()
  const run = async (api, b, i, d) => { names(stateOf(api.g), await memory.store(api, parts[Number(b)].part, i, d)); api.g.emit?.('names', parts[Number(b)].page); return true; };
  const storing = {
    store: (b, i, ctx, d) => { const st = stateOf(ctx); st.job = st.api ? run(st.api, b, i, d) : null; st.job?.catch((err) => st.api.toast?.(err.message, 'warn', 9000)); return null; },
    stored: async (api, b, i, d) => { const st = stateOf(api.g), job = st.job ?? run(api, b, i, d); st.job = null; return job; },
  };

  // ------------------------------------------------------------------ what the unit sends when its panel is used
  const byAddress = new Map([...P.all.values()].filter((p) => p.address).map((p) => [p.address.join('.'), p])), byNrpn = new Map([...P.all.values()].filter((p) => p.nrpn).map((p) => [p.nrpn, p])), byCc = new Map([...P.all.values()].filter((p) => p.cc).map((p) => [p.cc, p]));
  /** A message from the panel -> [value description, value], or null. */
  function fromPanel(raw, ctx, who) {
    if (M.isSet(raw)) { const p = byAddress.get([...raw.slice(6, 6 + count)].join('.')); return p ? [p, unwire(p, raw.slice(6 + count, -1))] : null; }
    if ((raw[0] & 0xf0) !== 0xb0) return null;
    const s = settingsNow(ctx), ch = raw[0] & 15, [, cc, v] = raw;
    if (s && s[at.tx] < 16 && s[at.tx] !== ch) return null;
    if (u.barsCc?.[cc] !== undefined) { const p = P.all.get((u.barsCc[cc] + Math.floor(v / 9)).toString(16)); return p?.control === 'drawbar' ? [p, v % 9] : null; }
    if (byCc.has(cc)) return [byCc.get(cc), v === 127 ? 8 : v >> 4];
    const n = ((stateOf(ctx).nrpn[who] ??= {})[ch] ??= {});
    if (cc === (IN ? 98 : 99)) n.group = v; else if (cc === (IN ? 99 : 98)) n.index = v; else if (cc === 6) n.high = v;
    const p = cc === 6 || cc === 38 ? byNrpn.get(`${n.group}:${n.index}`) : null;
    if (!p || two(p) !== (cc === 38)) return null;
    return [p, unwire(p, cc === 38 ? [n.high, v] : [v])];
  }
  const write = (d, offset, p, v) => { const next = Uint8Array.from(d); next[offset] = v & 255; if (p.size === 2) next[offset + 1] = (v >> 8) & 255; return next; };
  /** A dump started on the unit, packet by packet. */
  function takeDump(raw, ctx, who, kind, get) {
    if (!M.isPacket(raw)) return null;
    const p = M.parse(raw), st = stateOf(ctx), all = M.count(p.kind);
    if (!p.data || p.kind !== kind || st.reader) return null;
    const got = (st.parts[who] ??= []);
    got[p.n] = p.data;
    if (p.n !== all - 1 || upTo(all).some((n) => !got[n])) return null;
    delete st.parts[who];
    const m = new Uint8Array(all * 64);
    got.forEach((x, n) => m.set(x, n * 64));
    return get(m, st);
  }
  const receivePage = (page) => (raw, d, ctx) => {
    const st = stateOf(ctx);
    if ((raw[0] & 0xf0) === 0xc0 && !st.reader) { st.stale = true; st.now = null; L.touched(ctx); st.api?.g?.emit?.('badge', page.key); return null; }
    if (M.isPacket(raw)) return takeDump(raw, ctx, page.key, NOW, (m) => { st.now = Uint8Array.from(m); st.stale = false; return slice(page, m); });
    const x = fromPanel(raw, ctx, page.key);
    if (!x || x[0].dump !== NOW || x[0].offset < page.from || x[0].offset >= page.from + page.size) return null;
    const next = write(d, x[0].offset - page.from, ...x);
    hold(ctx, page, next);
    return next;
  };
  const reread = (g) => { const { api } = stateOf(g); if (api) { g.setBusy?.(1, `Reading the ${NAME}`); refresh(api).catch((err) => g.error?.(err, 'Read')).finally(() => g.setBusy?.(0)); } };

  // ------------------------------------------------------------------ starting points, our own
  const put = (d, p, v, from = 0) => { d[p.offset - from] = v & 255; if (p.size === 2) d[p.offset - from + 1] = (v >> 8) & 255; };
  const text = (d, a, t, n = u.nameLength) => { for (let i = 0; i < n; i++) { const c = t.charCodeAt(i); d[a + i] = i < t.length && c >= 32 && c < 127 ? c : 32; } return d; };
  function start(kind, given = {}) {
    const d = new Uint8Array(size[kind]);
    for (const p of P.all.values()) {
      if (p.dump !== kind) continue;
      const v = given[p.id] ?? u.start[p.id] ?? neutral(p);
      put(d, p, v);
    }
    return d;
  }
  /** Zero, the middle or the top, by what a value is. */
  function neutral(p) {
    const lo = p.min ?? p.options[0][0], hi = p.max ?? p.options.at(-1)[0], centre = p.options?.find(([, t]) => t === '0' || t === '+0')?.[0];
    if (/High$|key range high|expression maximum|velocity range high/i.test(p.label)) return hi;
    if (p.format && p.format(64) === 'C') return 64;
    if (p.signed) return 0;
    if (/gain|depth|track|offset|tone control|key track/i.test(p.label) && centre !== undefined && centre !== lo) return centre;
    const half = (lo + hi) / 2 + (hi === 127 ? 0.5 : 0);
    if (p.format && Number.isInteger(half) && /^[+±]?0(\.0)?$/.test(p.format(half)) && /^-/.test(p.format(lo))) return half;
    if (/^volume$|patch volume|^amp level$/i.test(p.label)) return Math.min(hi, 100);
    return lo;
  }
  const buildNow = (name, values = {}) => { const d = start(NOW, values); PAGES.forEach((p, i) => text(d, p.from + p.nameAt, i && p.common?.bars === undefined && !p.named ? 'Init' : name)); return d; };
  const initPage = (page) => () => slice(page, buildNow('Init', u.first));
  const initSettings = () => (IN ? settingsOf(buildNow('Init', u.first)) : start(SYSTEM));
  const T = armTranslate({ M, u, PAGES, initPage, clean, text }), memory = u.memory ? armMemory({ M, L, u, PAGES, NAME, dev, refresh, readNow, buildNow }) : null;

  // ------------------------------------------------------------------ files
  const wholeNow = (ctx, page, d) => { const m = Uint8Array.from((ctx && stateOf(ctx).now) ?? buildNow('Init', u.first)); m.set(d, page.from); return m; };
  const nowIn = (page) => (msgs) => { const m = M.dumpsOf(msgs)[NOW]; return m ? slice(page, m) : null; };

  // ------------------------------------------------------------------ the pages
  const layout = (params) => groupsOf(params).map((group) => ({ group, ...(/^Drawbars (upper|lower)$/.test(group) ? { wide: true } : {}) }));
  const tabs = (page) => {
    const names = groupsOf(page.params), left = names.filter((n) => !page.tabs.some(([, , list]) => list.includes(n)));
    if (left.length) throw new Error(`${NAME} ${page.key}: no tab for ${left.join(', ')}`);
    const of = new Map(page.tabs.flatMap(([key, , list]) => list.map((n) => [n, key])));
    page.params = page.params.map((p) => ({ ...p, section: of.get(p.group) }));
    return page.tabs.map(([key, label]) => ({ key, label }));
  };
  const objects = PAGES.map((page, k) => {
    const sections = tabs(page), more = { ...(parts.some((x) => x.page === page.key) ? { slots: slots(page) } : {}) };
    return {
      key: page.key, page: page.title, icon: page.icon, label: page.label, size: page.size, init: initPage(page), params: page.params, sections, layout: layout(page.params), cols: 2,
      autoLoad: true, name: (d) => nameIn(page, d), category: () => page.category ?? 'none',
      nameField: { length: u.nameLength, get: (d) => nameIn(page, d), set: (d, t) => text(d, page.nameAt, t), help: `Up to ${u.nameLength} letters, digits and signs`, send: (d, ctx) => { hold(ctx, page, d); const { now } = stateOf(ctx); if (page.nameTo) return changed(ctx, M.set(dev(ctx), ...page.nameTo, ...d.subarray(page.nameAt, page.nameAt + u.nameLength))); return now ? changed(ctx, packetsOf(ctx, NOW, now, page.from + page.nameAt, page.from + page.nameAt + u.nameLength)) : readFirst(ctx); } },
      note: `${page.note}${memory ? '' : ' To keep it, press RECORD on the unit.'}`,
      warning: (ctx) => (stateOf(ctx).now ? null : 'Read the unit first (Get from device): until then a new name and Send stay here.'),
      groupInfo: u.groupInfo ?? {},
      fetch: async (api) => { stateOf(api.g).api = api; await settingsFirst(api); return slice(page, await readNow(api)); },
      sendParam: sendValue(page), receive: receivePage(page),
      badge: (g) => (stateOf(g).stale ? { text: 'Read again', kind: 'warn', title: 'Another patch was selected on the unit. Click to read it.', onclick: () => reread(g) } : null),
      sendAll: { label: `Send ${page.what}`, title: `Send this ${page.what} into what plays now (not stored)`, memory: false, build: (d, ctx) => sendPage(page, ctx, d) },
      toSyx: (d, ctx) => M.dump(dev(ctx), NOW, wholeNow(ctx, page, d)), fromSyx: nowIn(page),
      actions: [{ label: 'Init', title: 'A plain sound to start from', run: (api) => { const d = initPage(page)(); if (!stateOf(api.g).now) { api.toast('Read the unit first (Get from device).', 'warn', 4000); return; } api.setData(d); api.send(sendPage(page, api.ctx, d)); } }],
      generator: { exclude: groupsOf(page.params).filter((g) => /zone|key range|control|assign|split/i.test(g)) },
      ...more, ...T.page(page),
    };
  });
  function slots(page) {
    return {
      label: u.slotLabel, banks: parts.map((x, i) => [i, x.label, x.page]).filter(([, , k]) => k === page.key).map(([i, t]) => [i, t]), count: 100, slotLabel: (b, i) => u.tag(parts[Number(b)], i), name: (d) => nameIn(page, d), writable: (b) => !!memory && !parts[Number(b)].bank, ...(memory ? { storeQuestion: (b, i, ctx) => memory.storeQuestion(`patch ${u.tag(parts[Number(b)], i)}`, stateOf(ctx).names?.[Number(b)]?.[i]), ...storing } : {}),
      names: (b, ctx) => { const list = stateOf(ctx).names?.[Number(b)]; return list ? upTo(100).map((i) => list[i] ?? '') : null; }, namesOnOpen: false,
      scanBank, scanNote: () => (memory ? `User names come with the whole memory (about ${u.memoryTime}). For the factory names all 100 are played one after another, about 3 minutes. Then your sound is put back. ${HANDS_OFF}` : `The unit sends no list of names: all 100 are played one after another and read, about 3 minutes. Then your sound is put back. ${HANDS_OFF}`),
      fetch: async (api, b, i) => slice(page, await play(api, b, i)), play: async (api, b, i) => { await play(api, b, i); },
      note: memory ? memory.storeNote : 'Play or Edit selects one on the unit. The unit has no message that stores: press RECORD on it.',
    };
  }

  const sendSetting = (p, v, d, ctx) => {
    if (IN) stateOf(ctx).now?.set(d, FROM);
    if (p.address && !u.kept?.has(p.id)) return changed(ctx, setMessage(ctx, p, v));
    if (IN) { const { now } = stateOf(ctx); if (!now) return readFirst(ctx); now.set(d, FROM); return changed(ctx, packetsOf(ctx, NOW, now, FROM + p.offset, FROM + (p.twin ?? p.offset) + p.size)); }
    const now = p.address ? [setMessage(ctx, p, v)] : []; // heard at once, but the unit only keeps it from a dump
    return ctx.loaded?.has('settings') ? changed(ctx, [...now, ...packetsOf(ctx, SYSTEM, d, p.offset, p.offset + p.size)]) : readFirst(ctx);
  };
  const loads = u.loads.items.flatMap((t, i) => upTo(10).filter((b) => u.loads.at + 10 * i + b < FROM + size[SYSTEM]).map((b) => ({ key: `load${i}.${b}`, id: `load${i}.${b}`, label: u.loads.banks[b], group: `Bring: ${t}`, section: 'loads', offset: u.loads.at - FROM + 10 * i + b, size: 1, options: [[0, 'Off'], [1, 'On']], dump: SET, address: u.loads.address?.(b, i) ?? null })));
  const settingsPage = { key: 'settings', tabs: u.settingsTabs, params: [...P.page(u.settingsGroups, FROM), ...(u.moreSettings?.(FROM) ?? [])] };
  const settingsSections = [...tabs(settingsPage), { key: 'loads', label: 'What a patch brings' }], settingsParams = [...settingsPage.params, ...loads];
  for (const p of loads) if (p.address) byAddress.set(p.address.join('.'), { ...p, offset: p.offset + FROM });
  const settings = {
    key: 'settings', page: 'Settings', icon: '☰', label: 'Settings', size: size[SYSTEM], init: initSettings, params: settingsParams, sections: settingsSections, layout: groupsOf(settingsParams).map((group) => ({ group })), cols: 3,
    autoLoad: true, mainlib: false, name: () => '', category: () => 'none', note: 'For the whole unit. Changes count at once.',
    groupInfo: { ...(u.settingsInfo ?? { MIDI: { note: 'MIDI In, Device ID and Receive dump are set on the unit: menu SYSTEM, MIDI.' } }), [`Bring: ${u.loads.items[0]}`]: { note: u.loads.note ?? 'Off: this part stays as it is when a patch of the bank is selected.' } },
    fetch: async (api) => { stateOf(api.g).api = api; return readSettings(api); }, sendParam: sendSetting,
    receive: (raw, d, ctx) => {
      if (M.isPacket(raw)) return takeDump(raw, ctx, 'settings', SET, (m) => (IN ? settingsOf(m) : m));
      const x = fromPanel(raw, ctx, 'settings');
      if (!x || x[0].dump !== SET || x[0].offset < FROM || x[0].offset >= FROM + size[SYSTEM]) return null;
      const next = write(d, x[0].offset - FROM, ...x);
      if (IN) stateOf(ctx).now?.set(next, FROM);
      return next;
    },
    toSyx: (d, ctx) => (IN ? M.dump(dev(ctx), NOW, wholeNow(ctx, { from: FROM }, d)) : M.dump(dev(ctx), SYSTEM, d)), fromSyx: (msgs) => { const m = M.dumpsOf(msgs)[SET]; return m ? (IN ? settingsOf(m) : m) : null; },
  };

  // the custom sets: the unit takes each value but sends none
  const SETS = {
    cabinet: ['Cabinet', '◎', 'Custom Leslie cabinet', (p) => (/Horn$/.test(p.name) ? 'Horn' : /Drum$/.test(p.name) ? 'Drum' : 'Cabinet'), (p) => p.label.replace(/ (horn|drum)$/i, '')],
    pipes: ['Pipes', '♪', 'Custom pipes', (p) => (p.name === 'Assign' ? 'Stop' : p.label), null],
    wheels: ['Tone wheels', '⚙', 'Custom tone wheels', (p) => (p.many ? p.label : 'Wheels'), (p) => (p.many ? wheel(p.index) : p.label)],
    sub: ['Pedal drawbars', '▥', 'Custom pedal sub drawbars', () => 'Sub drawbars', null],
  };
  const FEET = ["16'", "5 1/3'", "8'", "4'", "2 2/3'", "2'", "1 3/5'", "1 1/3'", "1'"], wheel = (i) => (i < 12 ? String(i + 1) : i < 24 ? `F${i - 11}` : i < 103 ? String(i - 11) : `F${i - 11}`);
  const stop = (n) => (n < 9 ? `Upper ${FEET[n]}` : n < 18 ? `Lower ${FEET[n - 9]}` : `Pedal ${["16'", "8'"][n - 18]}`);
  const customs = Object.entries(P.custom).map(([key, list]) => {
    const [title, icon, label, group, named] = SETS[key], seen = {};
    const params = list.map((p) => {
      const n = (seen[p.name] ??= 0); seen[p.name]++;
      return { ...p, group: group(p), section: key === 'pipes' || key === 'wheels' ? group(p) : undefined, label: named ? named(p) : key === 'pipes' ? stop(n) : p.many ? (list.filter((x) => x.many).indexOf(p) < 8 ? "16' key: " : "8' key: ") + FEET[list.filter((x) => x.many).indexOf(p) % 8] : p.label };
    });
    const nameTo = u.setNames?.[key], letters = u.setNameLength ?? 16, nameAt = 2 * list.length, setName = (d) => clean(d.subarray(nameAt, nameAt + letters)), nameMessage = (d, ctx) => M.set(dev(ctx), ...nameTo, ...d.subarray(nameAt, nameAt + letters)), from = u.stored?.[key];
    const fill = (m, k) => { const d = init(), base = from.base(k); params.forEach((p, i) => { const at = base + from.at(i), x = p.wide ? m[at] | (m[at + 1] << 8) : p.signed ? (m[at] << 24) >> 24 : m[at], v = p.options ? x : Math.max(p.min ?? 0, Math.min(p.max, x)); d[p.offset] = v & 255; d[p.offset + 1] = (v >> 8) & 255; }); if (nameTo) d.set(m.subarray(base, base + letters), nameAt); return d; };
    const kept = (ctx, m) => { keep(ctx, `custom-${key}`, label, m); return changed(ctx, m); };
    const init = () => { const d = new Uint8Array(nameAt + (nameTo ? letters : 0)); d.fill(32, nameAt); for (const p of params) { const v = /^(level|volume)/i.test(p.name) && p.max > 77 ? p.max - (p.max === 193 ? 8 : 40) : /^level/i.test(p.name) ? p.max : p.name === 'High-pass' ? 127 : p.name === 'Mic. Distance Horn' || p.name === 'Mic. Distance Drum' ? 30 : p.name === 'Footage' ? 3 : neutral(p); d[p.offset] = v & 255; d[p.offset + 1] = (v >> 8) & 255; } return d; };
    return {
      key: `custom-${key}`, page: title, icon, label, size: nameAt + (nameTo ? letters : 0), init, params, ...(key === 'pipes' || key === 'wheels' ? { sections: groupsOf(params).map((g) => ({ key: g, label: g })) } : {}), layout: groupsOf(params).map((g) => ({ group: g, ...(key === 'cabinet' ? {} : { wide: true }) })), cols: 2,
      autoLoad: false, mainlib: false, name: (d) => (nameTo ? setName(d) : ''), category: () => 'none',
      ...(nameTo ? { nameField: { length: letters, get: setName, set: (d, t) => { for (let i = 0; i < letters; i++) { const c = t.charCodeAt(i); d[nameAt + i] = c >= 32 && c < 127 ? c : 32; } return d; }, help: `Up to ${letters} letters, digits and signs`, send: (d, ctx) => kept(ctx, [nameMessage(d, ctx)]) } } : {}),
      ...(from ? { fill, actions: [storedAction(from, fill)] } : {}),
      note: from ? 'The unit takes these values but does not send the set in use: the page starts with plain values of our own. Get stored set shows a set of its memory. A change is heard at once, and every value sent is kept in the Branch Library. Record the set on the unit to store it.' : 'The unit takes these values but never sends them back: the page starts with plain values of our own, not with those of the unit. A change is heard at once, and every value sent is kept in the Branch Library. Record the set on the unit to store it.',
      sendParam: (p, v, _d, ctx) => { const q = params.find((x) => x.key === p.key); return kept(ctx, [setMessage(ctx, q, v)]); },
      sendAll: { label: 'Send all', title: 'Send every value of this page into the set in use (not stored)', memory: false, build: (d, ctx) => kept(ctx, [...(nameTo && setName(d) ? [nameMessage(d, ctx)] : []), ...params.map((p) => setMessage(ctx, p, p.signed ? ((d[p.offset] | (d[p.offset + 1] << 8)) << 16) >> 16 : d[p.offset] | (d[p.offset + 1] << 8)))]) },
    };
  });

  // ------------------------------------------------------------------ library, requests, safety
  function libraryItems(msgs) {
    const own = msgs.filter(M.isPacket), got = M.dumpsOf(own), of = (k) => own.filter((m) => m[6] === k), items = memory && got[ALL] ? memory.items(got[ALL], of(ALL)) : [];
    for (const [kind, tail, from] of [[NOW, '', 0], ...(u.manual ?? [])]) if (got[kind]) for (const p of PAGES) { const m = new Uint8Array(size[NOW]); m.set(got[kind].subarray(from, from + size[NOW])); const d = slice(p, m); items.push({ key: `${kind}.${from}${p.key}`, label: `${p.label}${tail}`, name: nameIn(p, d), object: p.key, data: d, msgs: kind === NOW ? of(NOW) : M.dump(16, NOW, m) }); }
    if (got[SET]) items.push({ key: 'settings', label: 'Settings', name: '', object: 'settings', data: IN ? settingsOf(got[NOW]) : got[SYSTEM], msgs: of(SET) });
    // values of the custom sets, as they were sent from here
    const values = own.length ? [] : msgs.filter(M.isSet);
    if (values.length) {
      const found = big.load(values);
      for (const o of customs) {
        let x = null;
        for (const m of values) {
          const a = [...m.slice(6, 6 + count)], data = [...m.slice(6 + count, -1)], key = a.join('.'), p = o.params.find((q) => q.id === key), named = u.setNames?.[o.key.slice(7)]?.join('.') === key;
          if (!p && !named) continue;
          x ??= { object: o.key, label: o.label, data: o.init(), msgs: [] }; x.msgs.push(m);
          if (named) x.data.set(data.slice(0, u.setNameLength ?? 16), o.size - (u.setNameLength ?? 16)); else { const v = unwire(p, data); x.data[p.offset] = v & 255; x.data[p.offset + 1] = (v >> 8) & 255; }
        }
        if (x) found.push(x);
      }
      for (const x of found) items.push({ key: x.object, label: x.label, name: '', ...x });
    }
    return items;
  }
  /** What must never go out: damaged or unknown packets, other operations, resets. */
  const refusal = (raw) => {
    if (raw[0] !== 0xf0) return null;
    if (raw[1] === 0x7e || raw[1] === 0x7f) return raw[3] === 0x09 ? 'message that resets the unit' : null;
    if (!M.isOwn(raw)) return `message that is not for the ${NAME}`;
    if (M.isPacket(raw)) { const p = M.parse(raw); return M.kinds[p.kind] && p.data && p.n < M.count(p.kind) ? null : 'damaged or unknown packet'; }
    if (M.isAck(raw)) return raw[7] === 0 ? null : 'answer that makes the unit send on from another place';
    if (M.isSet(raw)) return raw.length > 7 + count ? null : 'incomplete value message';
    return raw[5] === 2 || (M.isAsk(raw) && (raw[6] === NOW || raw[6] === (IN ? ALL : SYSTEM))) ? null : `message the ${NAME} must not be sent`;
  };
  const REQUESTS = IN ? [[NOW, 'What plays and settings', 3], [ALL, 'Whole memory', u.memorySeconds]] : [[NOW, 'Sound that plays', 3], [SYSTEM, 'Settings', 2]], ends = IN ? { [NOW]: NOW, [ALL]: ALL } : { [NOW]: MANUAL, [SYSTEM]: SYSTEM };
  const def = {
    coverage: u.coverage, ...(u.credits ? { credits: u.credits } : {}),
    simulate: () => armSim({ M, P, IN, memory, big, setNames: Object.values(u.setNames ?? {}), patches: u.demo, build: buildNow, settings: initSettings, at, programs: parts }),
    sysex: { manufacturer: [0x55], deviceIdDefault: 16 },
    minGap: 2,
    gapAfter: (b) => (M.isPacket(b) ? 50 : b[0] === 0xf0 ? 5 : 0),
    answer: L.answer,
    unitSetup: u.unitSetup ?? [
      { name: 'DEVICE ID', value: 'the number shown here', required: true, where: 'Menu SYSTEM, MIDI', need: 'everything but notes and controllers.' },
      { name: 'RECEIVE DUMP', value: 'Enable', required: true, where: 'Menu SYSTEM, MIDI', need: 'names, Send, and settings without a message of their own.' },
      { name: 'MIDI IN', value: 'Sequence', where: 'Menu SYSTEM, MIDI', need: 'Play, Edit and reading names.' },
      { name: 'INDIVIDUAL PARAMETERS', value: 'Sys Ex', where: 'Menu SYSTEM, MIDI, or the Settings page here', need: 'seeing panel changes here.' },
      { name: 'PROGRAM CHANGE', value: 'On', where: 'Menu SYSTEM, MIDI, or the Settings page here', need: 'Play, Edit and reading names.' },
    ],
    describe: M.describe, recognise: M.isPacket, isOwn: M.isOwn, isRequest: (raw) => M.isAsk(raw) || M.isAck(raw),
    requests: REQUESTS.map(([kind, label]) => ({ label, bytes: (ctx) => M.ask(ctx.deviceId, kind), needs: 'reply' })),
    fullDump: REQUESTS.map(([kind, label, seconds]) => ({ request: label, accept: (m) => M.isPacket(m) && (m[6] === kind || m[6] === ends[kind]), expect: (got) => got.some((m) => m[6] === ends[kind] && ((m[7] << 7) | m[8]) === M.count(ends[kind]) - 1), timeout: 5000, quiet: 2000, seconds })),
    panelDump: u.panelDump ?? { text: 'On the unit: menu SYSTEM, MIDI. Choose the type under SEND DUMP TYPE, then SEND DUMP.', quiet: 3000 },
    libraryItems, skipOnSend: (raw) => refusal(raw) ?? (M.isAck(raw) ? 'answer to a packet' : null), neverSend: refusal,
    ...(memory ? { sendQuestion: memory.question } : {}),
    opened,
    objects: [...objects, ...customs, ...big.objects, settings, ...(memory ? [memory.object] : [])],
    midiNotes: u.midiNotes,
  };
  def._test = { M, P, T, L, big, storedOf: u.stored, brings: u.brings, PAGES, at, stateOf, refresh, buildNow, initSettings, packetsOf, put };
  return def;
}
