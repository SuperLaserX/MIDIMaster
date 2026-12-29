// The editor of the Nord Lead 4 generation, from a model's tables: clavia-nordleada1.js, clavia-nordlead4.js.
//
// What the OS decides (docs/devices/clavia-nordleada1.md): a program edit buffer names its slot and works in both modes. A
// performance edit buffer sets all slots; the A1 in Program Mode half a second later loads the four programs it names from its
// memory: so the slots' sounds are sent again after it (a Lead 4 performance names no programs: it stays). Controllers on the global channel reach the slot in
// focus, which controller 119 chooses. Stores go straight into memory, silently ignored while Memory Protect is on.
import { range } from './clavia-nordlead4-core.js';
import { nordFiles } from './clavia-nordlead4-files.js';

const SLOTS = ['A', 'B', 'C', 'D'];
const NAME_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 -';
const NAME_HELP = 'Up to 16 characters: letters, digits, spaces and hyphens. The unit keeps the name but its display shows only the place.';

const place = (b, i) => `${b + 1}.${String(i + 1).padStart(2, ' ')}`;

/**
 * programs: { params, layout, info, sections, edits: [{ label, title, ask, change(data) -> data }] (buttons that change the
 * sound on the page) }; perfCount: performances of a bank where it is not `count`.
 */
export function nordEditor({ D, model, banks, perfBanks, count, perfCount = count, perfPlace, programs: P, performance: Q, translate, simulate, unitSetup, coverage, protectAt, perfCC, link, fileKinds }) {
  const unit = { slot: 0 };
  const live = new WeakMap(); // the open device (ctx.data) -> { api, tail, focus, names }
  const L = (ctx) => { const k = ctx?.data; if (!k) return { names: [] }; if (!live.has(k)) live.set(k, { api: null, tail: Promise.resolve(), focus: null, names: [] }); return live.get(k); };
  const channel = (ctx) => (ctx?.channel ?? 0) & 15;
  const named = D.nL > 0; // a performance names the four programs its sounds came from
  const KIND = {
    program: { label: 'Program', ask: 3, place, is: (r, b, i) => D.isProgram(r) && r[6] === 4 && r[7] === b && r[8] === i, decode: D.decodeProgram, name: D.BODY, banks, count },
    performance: { label: 'Performance', ask: 7, place: perfPlace, is: (r, b, i) => D.isPerf(r) && r[6] === 8 && r[7] === b && r[8] === i, decode: D.decodePerf, name: D.PERF_NAME, banks: perfBanks, count: perfCount },
  };

  const files = nordFiles({ D, kinds: fileKinds, places: { program: [banks, count], performance: [perfBanks, perfCount] }, place: (k, b, i) => KIND[k].place(b, i) });

  // ---- what the two pages know of each other
  const perfOf = (ctx) => (ctx?.loaded?.has?.('performance') && ctx.data?.performance) || null;
  const soundAt = (s) => D.PERF_SOUND + s * D.BODY;
  const mirror = (ctx, s, d) => { L(ctx).names[s] = D.nameAt(d, D.BODY); perfOf(ctx)?.set(d.subarray(0, D.BODY), soundAt(s)); };
  const slotSound = (ctx, d, s) => { const o = D.slotProgram(d, s), n = L(ctx).names[s]; return n ? D.withName(o, D.BODY, n) : o; };
  const editPerf = (ctx, d) => (!named ? [D.encodePerf(d)] : [D.encodePerf(d), ...range(4).map((s) => D.encodeProgram(s, slotSound(ctx, d, s)))]);

  /** Controllers for slot s: always after a slot focus, as the panel may have moved it without a word. */
  const focused = (ctx, s, ...msgs) => {
    const ch = 0xb0 | channel(ctx), p = perfOf(ctx);
    L(ctx).focus = s; if (p) p[1] = s;
    return [[ch, 119, D.toCC(s, 4)], ...msgs];
  };
  /** More morphs than the unit keeps: said once, when it happens. */
  const morphLimit = (ctx, d) => {
    const over = D.morphUse(d)?.findIndex((x) => x.used > x.most) ?? -1, me = L(ctx);
    if (over >= 0 && !me.over) me.api?.toast(`The unit keeps ${D.morphUse(d)[over].most} morphs of ${over ? 'the effects' : 'the sound'}: the last ones are left out.`, 'warn');
    me.over = over >= 0;
  };
  const change = (ctx, s, p, d) => {
    if (p.view) return []; // what the page shows, not a setting
    if (p.morph) morphLimit(ctx, d);
    const cc = p.field == null ? null : D.ccOf(p.field);
    if (cc == null) return D.encodeProgram(s, d);
    return focused(ctx, s, [0xb0 | channel(ctx), cc, D.toCC(d[p.field], D.ccTop(p.field))]);
  };

  // ---- stored sounds. An empty place gives no answer, so one is asked for with a short wait
  const stored = (api, kind, b, i) => { const K = KIND[kind]; return api.request(D.ask(K.ask, b, i), (r) => K.is(r, b, i), (r) => K.decode(r)); };
  const noReply = (err) => /no (reply|answer|response)|timed? ?out/i.test(err?.message || '');
  const alive = (api) => api.request(D.ask(1, 0), (r) => D.isProgram(r) && r[6] === 2, () => true);
  async function fetchStored(api, kind, b, i) {
    try { return await stored(api, kind, b, i); } catch (err) {
      if (!noReply(err)) throw err;
      await alive(api);
      throw new Error(`${KIND[kind].label} ${KIND[kind].place(b, i)} is empty.`);
    }
  }
  async function fetchName(api, kind, b, i) {
    try { return D.nameAt(await stored(api, kind, b, i), KIND[kind].name) || '(no name)'; } catch (err) {
      if (!noReply(err)) throw err;
      await alive(api);
      return '(empty)';
    }
  }
  function job(ctx, run) {
    const me = L(ctx);
    if (!me.api) return null;
    me.tail = me.tail.then(() => run(me.api)).catch((err) => { if (me.api.g?.error) me.api.g.error(err, 'Store'); else me.api.toast(err.message, 'bad'); });
    return me.tail;
  }
  const same = (a, b) => a.length === b.length && b.every((v, i) => v === a[i]);
  /** The dump that names its place, then a read back: the unit says nothing when Memory Protect kept it out. */
  function store(kind, b, i, ctx, d) {
    const want = kind === 'program' ? D.clean(d) : Uint8Array.from(d);
    setTimeout(() => job(ctx, async (api) => {
      let got = null;
      try { got = await stored(api, kind, b, i); } catch (err) { if (!noReply(err)) throw err; }
      if (!got || !same(got, want)) throw new Error(`${KIND[kind].place(b, i)} was not stored: turn Memory Protect off (${protectAt}).`);
    }), 0);
    return kind === 'program' ? D.encodeStored(b, i, want) : D.encodeStoredPerf(b, i, want);
  }
  const storeQuestion = (kind) => (b, i) => `Store as ${kind} ${KIND[kind].place(b, i)}? This replaces what is there. Memory Protect must be off.`;
  const bankList = (kind) => range(KIND[kind].banks).map((b) => [b, kind === 'program' ? `Bank ${b + 1}` : `Bank ${perfPlace(b, 0)[0]}`]);
  const slots = (kind, more) => ({
    label: `${KIND[kind].label}s`, banks: bankList(kind), count: KIND[kind].count, slotLabel: KIND[kind].place, needs: 'reply',
    fetch: (api, b, i) => fetchStored(api, kind, b, i), fetchName: (api, b, i) => fetchName(api, kind, b, i), name: (d) => D.nameAt(d, KIND[kind].name),
    store: (b, i, ctx, d) => store(kind, b, i, ctx, d), storeQuestion: storeQuestion(kind), ...more,
  });
  const programChange = (ctx, b, i) => { const ch = channel(ctx); return [[0xb0 | ch, 0, 0], [0xb0 | ch, 32, b], [0xc0 | ch, i]]; };
  const programPlaces = (api) => range(banks * count).map((n) => { const b = Math.floor(n / count), i = n % count, name = api.g?.slotNames?.program?.get(`${b}:${i}`); return { value: String(n), label: `${place(b, i)}${name ? `  ${name}` : ''}` }; });

  const editButton = ({ label, title, ask, change: edit }) => ({
    label, title, run: async (api) => {
      const q = typeof ask === 'function' ? ask() : ask;
      if (q && !await api.confirm(label, q)) return;
      const d = edit(api.data); api.setData(d); mirror(api.ctx, unit.slot, D.clean(d)); api.send(D.encodeProgram(unit.slot, d));
    },
  });

  const program = {
    key: 'program', page: 'Program', icon: '◆', label: 'Program', size: D.SIZE, init: D.initProgram, params: P.params, cols: 3, layout: P.layout, groupInfo: P.info, sections: P.sections,
    name: (d) => D.nameAt(d, D.BODY), target: { label: 'Slot', title: 'The slot this page reads and edits', options: () => SLOTS.map((l, i) => [i, l]), value: () => unit.slot, set: (v) => { unit.slot = Number(v); } }, generator: true,
    nameField: { length: 16, chars: NAME_CHARS, get: (d) => D.nameAt(d, D.BODY), set: (d, t) => D.withName(d, D.BODY, t), help: NAME_HELP, send: (d, ctx) => { mirror(ctx, unit.slot, d); return D.encodeProgram(unit.slot, d); } },
    request: () => D.ask(1, unit.slot), match: (r) => D.isProgram(r) && r[6] === 2 && r[7] === unit.slot,
    decode: (raw, ctx) => { const d = D.decodeProgram(raw); mirror(ctx, unit.slot, d); return d; },
    sendParam: (p, v, d, ctx) => { if (!p.view) mirror(ctx, unit.slot, d); return change(ctx, unit.slot, p, d); },
    sendAll: { label: 'Send to the slot', build: (d, ctx) => { mirror(ctx, unit.slot, D.clean(d)); return D.encodeProgram(unit.slot, d); } },
    receive: (raw, data, ctx) => {
      if (D.isProgram(raw) && raw[6] === 2 && raw[7] === unit.slot && D.known(raw)) return D.decodeProgram(raw);
      if (raw[0] !== (0xb0 | channel(ctx))) return null;
      const me = L(ctx);
      if (raw[1] === 119) { me.focus = D.fromCC(raw[2], 4); return null; }
      if (me.focus !== null && me.focus !== unit.slot) return null;
      const d = Uint8Array.from(data);
      return D.applyCC(d, raw[1], raw[2]) ? D.clean(d) : null;
    },
    toSyx: (d) => D.encodeProgram(unit.slot, d),
    fromSyx: (msgs) => { for (const m of msgs) if (D.isProgram(m)) return D.decodeProgram(m); return null; },
    note: 'Changes are heard at once in the selected slot.', actions: [...(P.edits || []).map(editButton), files.action],
    slots: slots('program', {
      recall: (b, i, ctx) => focused(ctx, unit.slot, ...programChange(ctx, b, i)),
      play: async (api, b, i) => { const d = await fetchStored(api, 'program', b, i); mirror(api.ctx, unit.slot, d); api.send(D.encodeProgram(unit.slot, d)); },
      note: () => 'Play puts a program into the selected slot. Store writes into the memory at once.',
    }),
    toCommon: translate.programToCommon, fromCommon: translate.programFromCommon,
  };

  const performance = {
    key: 'performance', page: 'Performance', icon: '▦', label: 'Performance', size: D.PERF_SIZE, init: D.initPerf, params: Q.params, cols: 3, autoLoad: true, layout: Q.layout, groupInfo: P.info, sections: Q.sections,
    name: (d) => D.nameAt(d, D.PERF_NAME),
    nameField: { length: 16, chars: NAME_CHARS, get: (d) => D.nameAt(d, D.PERF_NAME), set: (d, t) => D.withName(d, D.PERF_NAME, t), help: NAME_HELP, send: (d, ctx) => editPerf(ctx, d) },
    request: () => D.ask(5, 0), match: (r) => D.isPerf(r) && r[6] === 6, decode: (raw, ctx) => { const d = D.decodePerf(raw), me = L(ctx); me.focus = d[1]; return d; },
    sendParam: (p, v, d, ctx) => {
      if (p.perf != null) {
        const cc = perfCC[p.perf];
        if (cc == null) return editPerf(ctx, d);
        if (cc === 119) L(ctx).focus = d[2 * p.perf + 1];
        return [0xb0 | channel(ctx), cc, D.toCC(d[2 * p.perf + 1], p.top ?? { 119: 4, 115: 16, 58: 2 }[cc])];
      }
      if (p.offset < D.PERF_SOUND) return editPerf(ctx, d);
      const s = Math.floor((p.offset - D.PERF_SOUND) / D.BODY), one = slotSound(ctx, d, s);
      if (s === unit.slot && ctx?.loaded?.has?.('program') && ctx.data?.program) ctx.data.program.set(one.subarray(0, D.BODY));
      return change(ctx, s, p, one);
    },
    sendAll: { label: 'Send to the slots', build: (d, ctx) => { L(ctx).focus = d[1]; return editPerf(ctx, d); } },
    receive: (raw, data, ctx) => {
      const me = L(ctx);
      if (D.isPerf(raw) && raw[6] === 6 && D.known(raw)) { const p = D.decodePerf(raw); me.focus = p[1]; return p; }
      if (raw[0] !== (0xb0 | channel(ctx))) return null;
      const d = Uint8Array.from(data), id = Object.keys(perfCC).find((k) => perfCC[k] === raw[1]);
      if (raw[1] === 119) me.focus = D.fromCC(raw[2], 4); else if (me.focus !== null) d[1] = me.focus;
      if (id != null) { d[2 * id + 1] = D.fromCC(raw[2], { 119: 4, 115: 16, 58: 2 }[raw[1]]); return d; }
      const one = d.subarray(soundAt(d[1]), soundAt(d[1]) + D.BODY);
      return D.applyCC(one, raw[1], raw[2]) ? d : null;
    },
    toSyx: (d) => D.encodePerf(d),
    fromSyx: (msgs) => { for (const m of msgs) if (D.isPerf(m)) return D.decodePerf(m); return null; },
    note: named ? 'The four slots and what they share. In Program Mode a change of a shared setting takes a second, as the unit first loads the slots\' programs again.' : 'The four slots and what they share.',
    actions: [
      { label: 'Load a program into a slot...', title: 'Copy a stored program into one of the four slots', run: async (api) => {
        const r = await api.form('Load into a slot', [
          { key: 's', label: 'Slot', type: 'select', value: '0', options: SLOTS.map((l, i) => ({ value: String(i), label: l })) },
          { key: 'n', label: 'Program', type: 'select', value: '0', options: programPlaces(api) },
        ], 'Load');
        if (!r) return;
        const s = Number(r.s), n = Number(r.n), p = await fetchStored(api, 'program', Math.floor(n / count), n % count);
        const d = Uint8Array.from(api.data); d.set(p.subarray(0, D.BODY), soundAt(s)); if (named) { d[D.slotAt(s)] = n >> 8; d[D.slotAt(s) + 1] = n & 255; }
        L(api.ctx).names[s] = D.nameAt(p, D.BODY); api.setData(d); api.send(D.encodeProgram(s, p));
      } },
      files.action,
    ],
    multi: {
      page: 'Slots', label: 'Slots', count: 4, section: (i) => `slot${SLOTS[i]}`, partLabel: (i) => `Slot ${SLOTS[i]}`,
      columns: [{ label: 'On', params: ['On'], role: 'on' }, ...(named ? [{ label: 'Program', params: ['Program'], role: 'patch' }] : [])],
      note: 'The slots\' own MIDI channels are set on the unit only: Shift + Slot B, items A to D. This editor needs only the global channel.',
    },
    slots: slots('performance', {
      play: async (api, b, i) => { const d = await fetchStored(api, 'performance', b, i); L(api.ctx).names = []; L(api.ctx).focus = d[1]; api.send(editPerf(api.ctx, d)); },
      note: () => 'Play puts a performance into the four slots. Store writes into the memory at once.',
    }),
    toCommon: translate.perfToCommon, fromCommon: translate.perfFromCommon,
  };

  const step = (kind, b, i) => ({
    label: `${KIND[kind].label} ${KIND[kind].place(b, i)}`, entry: `${KIND[kind].label}s bank ${kind === 'program' ? b + 1 : perfPlace(b, 0)[0]}`, expect: 1, timeout: 600, silentOk: true, seconds: kind === 'program' ? 0.08 : 0.2,
    bytes: () => D.ask(KIND[kind].ask, b, i), accept: (raw) => KIND[kind].is(raw, b, i),
  });
  const fullDump = [
    { label: 'Slots now', expect: 1, timeout: 3000, seconds: 0.3, bytes: () => D.ask(5, 0), accept: (raw) => D.isPerf(raw) && raw[6] === 6 },
    ...range(4).map((s) => ({ label: `Slot ${SLOTS[s]} now`, expect: 1, timeout: 1500, seconds: 0.1, bytes: () => D.ask(1, s), accept: (raw) => D.isProgram(raw) && raw[6] === 2 && raw[7] === s })),
    ...range(banks).flatMap((b) => range(count).map((i) => step('program', b, i))), ...range(perfBanks).flatMap((b) => range(perfCount).map((i) => step('performance', b, i))),
  ];
  const kindOf = (m) => (D.isProgram(m) ? 'program' : D.isPerf(m) ? 'performance' : null);
  const def = {
    simulate, sysex: { manufacturer: [0x33], model: D.model, deviceIdDefault: 0x7f }, deviceId: false, identity: false,
    minGap: 2,
    // The OS works through a program in 2 to 4 ms and a performance in 16 to 18 (instructions counted in the emulator, taken at 100
    // million a second); a stored one also waits for the flash memory, whose time is not known: allowed generously. After a
    // performance the A1 in Program Mode loads its four programs 0.4 to 0.7 s later: the slots' sounds follow only then.
    gapAfter: (b) => (b[0] !== 0xf0 ? ((b[0] & 0xf0) === 0xc0 ? 200 : 0) : !D.isOurs(b) || D.isAsk(b) ? 0 : { 2: 20, 4: 250, 6: named ? 900 : 150, 8: 400 }[b[6]] ?? 0),
    unitSetup, ...(link ? { link } : {}),
    recognise: (raw) => D.isProgram(raw) || D.isPerf(raw), isOwn: D.isOurs, isRequest: D.isAsk,
    describe: (raw) => {
      if (!D.isOurs(raw)) return null;
      if (D.isAsk(raw)) return `${model} request`;
      const kind = kindOf(raw); if (!kind) return null;
      const old = D.known(raw) ? (D.versionOf(raw) < D.newest(raw) ? ' (older OS)' : '') : ' (another OS version)';
      return `${model} ${kind} ${D.isStored(raw) ? KIND[kind].place(raw[7], raw[8]) : kind === 'program' ? `in slot ${SLOTS[raw[7] & 3]}` : 'in the slots'}${old}`;
    },
    libraryItems: (msgs) => msgs.flatMap((m, i) => {
      const kind = kindOf(m); if (!kind || !D.known(m)) return [];
      let data; try { data = KIND[kind].decode(m); } catch { return []; }
      return [{ key: String(i), label: D.isStored(m) ? `${KIND[kind].label} ${KIND[kind].place(m[7], m[8])}` : kind === 'program' ? `Slot ${SLOTS[m[7] & 3]}` : 'Slots', name: D.nameAt(data, KIND[kind].name), object: kind, data, msgs: [m] }];
    }),
    skipOnSend: (raw) => (D.isAsk(raw) ? 'requests' : null),
    sendQuestion: (msgs) => {
      const n = (k) => msgs.filter((m) => kindOf(m) === k && D.isStored(m)).length, a = n('program'), b = n('performance');
      if (!a && !b) return null;
      return { title: 'Store', ok: 'Send', text: `This writes ${[a && `${a} program${a > 1 ? 's' : ''}`, b && `${b} performance${b > 1 ? 's' : ''}`].filter(Boolean).join(' and ')} into the memory, each to its own place.`, more: `Memory Protect must be off (${protectAt}); otherwise the unit ignores them and changes nothing.` };
    },
    fullDump,
    connectTasks: [{ label: 'Getting ready', run: async (api) => {
      const me = L(api.ctx); me.api = api; me.focus = null; me.off?.();
      // the panel can move the slot focus while another page is open
      me.off = api.g?.transport?.on?.('midi', (raw) => { if (raw[0] === (0xb0 | channel(api.ctx)) && raw[1] === 119) me.focus = D.fromCC(raw[2], 4); });
    } }],
    objects: [program, performance],
    requests: [{ label: 'The four slots', bytes: () => D.ask(5, 0), needs: 'reply' }],
    coverage, readFile: files.readFile,
  };
  def._test = { unit, live: L, files };
  return def;
}
