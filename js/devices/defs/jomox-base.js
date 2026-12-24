// Jomox AirBase 99 (1999-2001) and JazBase: a drum module with analogue Kick, Snare and toms, sampled HiHat, Clap, Rims,
// Crash and Ride, and two LFOs. The JazBase is the same board with other samples and a sample start for each. From
// their own OS (AirBase 1.15, JazBase 1.01; PIC17C43), run in an emulator (tools/jomox/airbase.mjs).
//
// Over MIDI, all on its one receive channel, the unit
//   takes a controller for nearly every knob and hears it at once (velocity, scale and protect have none);
//   sends its whole memory (F0 31 0E 56 <channel> F7: 65 478 bytes, 21 seconds, deaf meanwhile), never a single kit;
//   plays its 100 ROM kits but never sends their values (only a copy made on its panel can be read);
//   takes writes at any place of its memory (3E sounds, 3F kits) and then loads the current kit again.
// So the editor reads the memory once, edits by controllers, and stores a kit as its ten sounds and its record.
import { ROM_NAMES } from './jomox-airbase99-rom.js';
import { simulator } from './jomox-base-sim.js';
import { firmwarePresets, findRecords, withFirmware } from './firmware-presets.js';

/** The editor of one of them. P: its model (jomox-base-params.js); prefer: how well messages fit it, when both read them. */
export function baseEditor({ P, ID, NAME, OS, FILE, toCommon, fromCommon, prefer = null }) {
  const { PARTS, NUMBERS, RECORD, ROM, three } = P, { simulate } = simulator(P);
  const READ_MS = 21000, UNTITLED = 'Untitled';

  // ------------------------------------------------------------------ the ROM kits, from the user's own firmware
  // In the OS each instrument's 100 sounds, then the 100 kit records from 1900 on; in the low byte of each word.
  const RECORDS_AT = 0x1900, TABLES = RECORDS_AT + RECORD * P.ROM_COUNT;
  const fw = firmwarePresets({
    id: ID, unit: NAME, what: 'ROM kits', file: FILE, size: TABLES,
    find: (b) => { const at = findRecords(b, ROM_NAMES.slice(0, 8), RECORD); return at < RECORDS_AT ? null : b.slice(at - RECORDS_AT, at - RECORDS_AT + TABLES); },
  });
  /** ROM kit i, or null when the firmware was not opened. Its drums start where the unit's own sounds of the same number do. */
  function romKit(st, i) {
    const t = fw.tables();
    if (!t) return null;
    const d = new Uint8Array(P.SIZE); let from = 0;
    d.set(t.subarray(RECORDS_AT + RECORD * i, RECORDS_AT + RECORD * (i + 1)));
    for (const p of PARTS) {
      const n = d[NUMBERS + p.index];
      P.putSound(d, p, Uint8Array.from([...t.subarray(from + p.size * n, from + p.size * (n + 1)), p.startAt ? st.mem?.[p.startBase + n] ?? 0 : 0]));
      from += p.size * P.ROM_COUNT;
    }
    return d;
  }

  // ------------------------------------------------------------------ what was read, per open device
  const states = new WeakMap();
  /** x: the device's context (api.g) or ctx: both hold its data object. */
  function stateOf(x) {
    const key = x?.objectData ?? x?.data ?? x;
    if (!states.has(key)) states.set(key, { mem: null, version: 0, slot: null, rom: null, reading: null, snap: null, users: null, g: null });
    return states.get(key);
  }
  const changed = (st) => { st.version++; st.users = null; };
  const names = (st, bank) => (bank === ROM ? ROM_NAMES : st.mem ? Array.from({ length: P.KITS }, (_, i) => P.nameOf(st.mem.subarray(P.KIT_AREA + RECORD * (bank * P.KITS + i)))) : null);

  /** The kit the unit plays now; st.rom: a ROM kit, whose values the page does not show. */
  function at(st, bank, i, shown = false) { st.slot = { bank, i }; st.rom = bank === ROM && !shown ? i : null; }
  function take(st, raw) {
    st.mem = P.parse(raw).data;
    at(st, Math.min(ROM, st.mem[P.SYSTEM + 6]), st.mem[P.SYSTEM + 5]);
    changed(st);
  }
  /** Read the whole memory (one read, however many pages wait for it). */
  function readMemory(api) {
    const g = api.g, st = stateOf(g);
    st.g = g;
    st.reading ??= (async () => {
      const reply = await g.client.request(Uint8Array.from(P.ask(api.ctx)), { match: (_m, raw) => !!raw && P.isDump(raw), timeout: READ_MS + 9000 });
      take(st, reply.raw ?? reply);
      for (let bank = 0; bank < P.USER_BANKS; bank++) names(st, bank).forEach((n, i) => g.setSlotName?.('kit', bank, i, n));
      g.setObjectData?.('global', settingsOf(st));
      return st;
    })().finally(() => { st.reading = null; });
    return st.reading;
  }
  const needMemory = async (api) => { const st = stateOf(api.g); st.g = api.g; return st.mem ? st : readMemory(api); };
  const settingsOf = (st) => st.mem.slice(P.SYSTEM, P.SYSTEM + P.SYSTEM_SIZE);
  /** The kit the unit plays, out of the memory read; a ROM kit out of the firmware, else `d` (the kit on the page). */
  function playing(st, d) {
    if (st.slot.bank !== ROM) return P.kitFrom(st.mem, st.slot.bank, st.slot.i);
    const own = romKit(st, st.slot.i);
    if (own) st.rom = null;
    return own ?? Uint8Array.from(d ?? P.initKit());
  }

  // ------------------------------------------------------------------ sounds are shared by the kits
  /** For each instrument, which named kits use each of its 256 sounds: [part][number] -> [[bank, i, name]]. */
  function users(st) {
    if (st.users || !st.mem) return st.users;
    st.users = PARTS.map(() => Array.from({ length: 256 }, () => []));
    for (let bank = 0; bank < P.USER_BANKS; bank++) {
      names(st, bank).forEach((name, i) => {
        if (name === UNTITLED) return; // the unit's own name for a kit never made
        const at = P.KIT_AREA + RECORD * (bank * P.KITS + i) + NUMBERS;
        PARTS.forEach((p) => st.users[p.index][st.mem[at + p.index]].push([bank, i, name]));
      });
    }
    return st.users;
  }
  const { soundIn } = P;
  const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
  /** What Store into a place writes: a sound as it is stored keeps its number, a changed one goes into the number the
   *  place has already (else the kit's own number, as the unit does for a new kit). */
  function storePlan(st, bank, i, d) {
    const data = Uint8Array.from(d), had = st.mem ? st.mem.subarray(P.KIT_AREA + RECORD * (bank * P.KITS + i) + NUMBERS) : null, writes = [];
    for (const p of PARTS) {
      const n = d[NUMBERS + p.index];
      if (st.mem && same(P.soundFrom(st.mem, p, n), soundIn(d, p))) continue;
      const to = had ? had[p.index] : i;
      data[NUMBERS + p.index] = to;
      const others = (users(st)?.[p.index][to] ?? []).filter(([b, k]) => b !== bank || k !== i);
      writes.push({ p, to, others });
    }
    return { data, writes };
  }
  function storeQuestion(bank, i, ctx, d) {
    const st = stateOf(ctx), { writes } = storePlan(st, bank, i, d), shared = writes.filter((w) => w.others.length);
    const now = names(st, bank)?.[i];
    const head = `Replaces ${P.slotText(bank, i)}${now ? ` "${now}"` : ''} with "${P.nameOf(d)}".`;
    if (!st.mem) return `${head} Its ten sounds go to number ${three(i)}, which other kits may use: read the kit from the device first to see them.`;
    if (!shared.length) return head;
    return `${head} Other kits use the same sounds and change too: ${shared.map(({ p, to, others }) => `${p.label} ${three(to)} (${others.slice(0, 2).map(([, , n]) => n).join(', ')}${others.length > 2 ? ` and ${others.length - 2} more` : ''})`).join('; ')}.`;
  }
  /** Messages of ours that write the memory go into the copy as well. */
  function keep(st, msgs) {
    if (!st.mem) return;
    for (const m of msgs) { const w = P.parse(m); if (w?.op === P.LOW || w?.op === P.HIGH) st.mem.set(w.data, w.at); }
    changed(st);
  }
  function store(bank, i, ctx, d) {
    const st = stateOf(ctx), { data } = storePlan(st, bank, i, d);
    // a sample start as it is stored already is left out: each costs the unit's pause after a kit write
    const known = st.mem?.slice(), out = P.kitMessages(ctx, bank, i, data).filter((m) => { const w = P.parse(m); return !known || w.at < P.START_AREA || known[w.at] !== w.data[0]; });
    keep(st, out);
    at(st, bank, i);
    // the kit on the page now has these numbers
    if (ctx?.data?.kit?.length === P.SIZE) ctx.data.kit.set(data.subarray(NUMBERS, NUMBERS + 10), NUMBERS);
    if (st.g) { st.g.setSlotName?.('kit', bank, i, P.nameOf(d)); setTimeout(() => st.g.emit?.('object', 'kit'), 0); }
    return [...out, ...P.select(ctx, bank, i)];
  }

  // ------------------------------------------------------------------ the kit's parameters that need the memory
  function soundList(ctx, p) {
    const u = users(stateOf(ctx))?.[p.index];
    return Array.from({ length: 256 }, (_, v) => [v, u?.[v].length ? `${three(v)} ${u[v][0][2]}` : three(v)]);
  }
  const PARAMS = P.PARAMS.map((q) => {
    if (!q.key.endsWith('.no')) return q;
    const p = P.partOf(q.section);
    return {
      ...q,
      help: `${q.help}; each is shown with the first kit that uses it. A changed sound gets its number when the kit is stored`,
      dynamic: (_d, ctx) => ({ options: soundList(ctx, p) }),
      send: (v, ctx, d) => { const st = stateOf(ctx); if (!st.mem) return null; P.putSound(d, p, P.soundFrom(st.mem, p, v)); return P.controllers(ctx, d, p.key); },
      after: (_d, _v, ctx) => (stateOf(ctx).mem ? null : 'The stored sounds are not read yet: Get from device first.'),
    };
  });
  const KEYS = new Map(PARAMS.map((p) => [p.key, p]));

  // ------------------------------------------------------------------ following the unit's panel
  /** A run of the 60 controllers a kit chosen on the panel sends: the kit itself when the memory read has it. */
  function chosen(st, d, values) {
    const is = (k) => same(P.snapshotOf(k), values);
    for (let bank = 0; st.mem && bank < P.USER_BANKS; bank++) {
      for (let i = 0; i < P.KITS; i++) { const k = P.kitFrom(st.mem, bank, i); if (is(k)) { at(st, bank, i); return k; } }
    }
    for (let i = 0; fw.tables() && i < P.ROM_COUNT; i++) { const k = romKit(st, i); if (is(k)) { at(st, ROM, i, true); return k; } }
    st.rom = null;
    return P.fromSnapshot(d, values);
  }
  function receive(raw, d, ctx) {
    if (raw[0] === 0xf0) { // a dump started on the panel
      if (!P.isDump(raw)) return null;
      const st = stateOf(ctx); take(st, raw);
      return playing(st, d);
    }
    if (raw[0] !== (0xb0 | (ctx?.channel ?? 0) & 15)) return null;
    const st = stateOf(ctx), now = performance.now(), [, cc, v] = raw;
    let s = st.snap;
    if (s && now - s.at < 500 && P.SNAPSHOT[s.values.length]?.cc === cc) { s.values.push(v); s.at = now; } else s = cc === P.SNAPSHOT[0].cc ? { values: [v], at: now } : null;
    st.snap = s;
    if (s?.values.length === P.SNAPSHOT.length) { st.snap = null; return chosen(st, d, s.values); }
    if (s && s.values.length > 3) return null; // no hand turns four knobs in that order: wait for the rest
    const next = Uint8Array.from(d);
    return P.applyController(next, cc, v) ? next : null;
  }

  // ------------------------------------------------------------------ the pages
  const MIX = [
    ...PARTS.filter((p) => p.note).map((p) => ({ note: p.note, part: p.key, label: p.key === 'hh' ? 'HiHat closed' : p.label })),
  ];
  MIX.splice(5, 0, { note: 46, part: 'hh', label: 'HiHat open', open: true });
  const ALSO = { 42: 'Note 44 plays it longer', 49: 'Note 50 too', 52: 'Note 53 too' };
  const COLUMNS = [
    { key: 'level', label: 'Level' }, { key: 'tune', label: 'Tune' }, { key: 'decay', label: 'Decay' },
    { key: 'velocity', label: 'Velocity', help: 'A note\'s velocity sets the loudness. Heard after Store' },
  ];
  const kitTable = {
    label: 'Kit', section: 'mix', keepOrder: true, columns: COLUMNS,
    maps: (d) => [{ key: 'kit', label: 'Receive channel', kit: { label: P.nameOf(d), notes: MIX.map((m) => ({ note: m.note, label: m.label, title: ALSO[m.note] })) } }],
    param: (_m, col, note) => {
      const m = MIX.find((x) => x.note === note);
      if (!m || (m.open && col !== 'decay')) return null;
      return KEYS.get(`${m.part}.${col === 'decay' && m.part === 'hh' ? (m.open ? 'ohdecay' : 'chdecay') : col}`) ?? null;
    },
    channel: (_m, g) => g.ctx.channel,
    playTitle: 'Plays the instrument on the unit',
  };

  async function storeSound(api) {
    const st = await needMemory(api), d = api.data;
    const r = await api.form('Store sound', [
      { key: 'part', label: 'Instrument', type: 'select', value: 'bd', options: PARTS.map((p) => ({ value: p.key, label: p.label })) },
      { key: 'no', label: 'Number', type: 'select', value: '0', options: Array.from({ length: 256 }, (_, v) => ({ value: String(v), label: three(v) })) },
    ], 'Next', 'Puts one instrument of this kit into one of its 256 sounds. The kit then uses that number; Store the kit to keep that.');
    if (!r) return;
    const p = P.partOf(r.part), n = Number(r.no), by = users(st)[p.index][n];
    if (!(await api.confirm('Store sound', `Replaces ${p.label} ${three(n)}${by.length ? `, used by ${by.slice(0, 3).map(([, , x]) => x).join(', ')}${by.length > 3 ? ` and ${by.length - 3} more` : ''}` : ''}.`, 'Store', true))) return;
    const next = Uint8Array.from(d), m = P.soundMessages(api.ctx, p, n, d);
    next[NUMBERS + p.index] = n;
    keep(st, m);
    api.send([...m, ...P.controllers(api.ctx, next)]); // a write makes the unit load its stored kit again
    api.setData(next);
  }

  // CpyTo with a ROM kit playing copies all of it once its number is turned below 000, into the user banks (seen in the OS)
  const ROM_NOTE = 'Play only: the unit does not send ROM kits. To edit one, play it and copy it on the unit: turn CpyTo down past 000 to a user kit and answer YES. Then Get from device. Or use "Load from firmware…" on the Kit page: the editor then shows them.';
  const kit = {
    key: 'kit', page: 'Kit', icon: '▦', label: 'Kit', size: P.SIZE, autoLoad: true, cols: 4,
    init: P.initKit, params: PARAMS, sections: P.SECTIONS, layout: P.LAYOUT, groupInfo: P.GROUP_INFO, kit: kitTable,
    name: P.nameOf, category: () => 'drums', patchKinds: ['rhythm'],
    nameField: { length: 8, get: P.nameOf, set: P.setName, help: 'Kept by Store' },
    note: `Changes are heard at once and kept by Store. Reading takes 21 seconds: the ${NAME} sends its whole memory and plays no notes meanwhile.`,
    fetch: async (api) => { const st = await readMemory(api); return playing(st, api.data); },
    warning: (ctx) => { const { rom } = stateOf(ctx); return rom === null ? null : `The unit plays BankROM ${three(rom)} ${ROM_NAMES[rom] ?? ''}. It does not send ROM kits: this page shows another kit. ${fw.tables() ? 'Edit in the list of kits shows it.' : '"Load from firmware…" can show it.'}`; },
    sendAll: { label: 'Send', title: 'Send every setting that has a controller; nothing is stored', build: (d, ctx) => { stateOf(ctx).rom = null; return P.controllers(ctx, d); } },
    receive,
    actions: [{ label: 'Store sound', title: 'Put one instrument into one of its 256 stored sounds', run: storeSound }],
    toSyx: (d) => P.kitMessages({}, 0, d[NUMBERS], d),
    fromSyx: (msgs) => kitsIn(msgs)[0]?.data ?? null,
    slots: {
      label: 'Kits', banks: [...Array.from({ length: P.USER_BANKS }, (_, b) => [b, `Bank${three(b)}`]), [ROM, 'BankROM']],
      count: (b) => (b === ROM ? P.ROM_COUNT : P.KITS), slotLabel: (_b, i) => three(i), name: P.nameOf,
      names: (b, ctx) => names(stateOf(ctx), b), namesOnOpen: false,
      scanBank: async (api, b, onName) => { const st = await readMemory(api); names(st, b).forEach((n, i) => onName(i, n)); },
      writable: (b) => b !== ROM,
      note: (b) => (b === ROM && !fw.tables() ? ROM_NOTE : b === ROM ? 'Read from your firmware. Edit also selects the kit on the unit; store it into a user bank.' : 'Edit also selects the kit on the unit. Kits of all banks share the same sounds: 256 of each instrument.'),
      readable: (b) => b !== ROM || !!fw.tables(),
      recall: (b, i, ctx) => { const st = stateOf(ctx); at(st, b, i); if (st.g) setTimeout(() => st.g.emit?.('object', 'kit'), 0); return P.select(ctx, b, i); },
      fetch: async (api, b, i) => {
        if (b === ROM && !fw.tables()) throw new Error(ROM_NOTE);
        const st = await needMemory(api);
        if (b === ROM) { at(st, b, i, true); api.send(P.select(api.ctx, b, i)); return romKit(st, i); }
        at(st, b, i); api.send(P.select(api.ctx, b, i)); return P.kitFrom(st.mem, b, i);
      },
      storeQuestion, store,
    },
    generator: { exclude: ['Stored sound', 'Heard after Store'] },
    toCommon, fromCommon,
  };

  // ------------------------------------------------------------------ the unit's settings: shown only
  const show = (key, label, group, offset, o = {}) => ({ key, label, group, offset, size: 1, min: 0, max: 255, control: 'list', readOnly: true, ...o });
  const LAMP = { bits: 1, options: [[0, 'OFF'], [1, 'ON']] };
  const SETTINGS = [
    show('rx', 'RcvCh', 'MIDI', 1, { format: (v) => String((v & 15) + 1), help: 'Receive channel, for notes, controllers, program changes and SysEx' }),
    show('tx', 'TxmCh', 'MIDI', 2, { format: (v) => String((v & 15) + 1), help: 'Send channel' }),
    show('snap', 'SnpSh', 'MIDI', 0, { shift: 5, ...LAMP, help: 'A kit chosen on the panel sends its controllers' }),
    show('ctr', 'TxCtr', 'MIDI', 0, { shift: 4, ...LAMP, help: 'The panel\'s knobs send controllers' }),
    show('bpm', 'BPM', 'Tempo', 4, { format: (v) => (v ? String(v + 38) : 'MIDI clock'), help: 'The speed the LFO rates follow' }),
    show('clock', 'Clock', 'Tempo', 0, { shift: 3, bits: 1, options: [[0, 'Own'], [1, 'MIDI']] }),
    show('bank', 'Bank', 'Now', 6, { format: (v) => (v >= ROM ? 'ROM' : three(v)) }),
    show('no', 'KitNo', 'Now', 5, {
      options: Array.from({ length: P.KITS }, (_, v) => [v, three(v)]),
      dynamic: (d, ctx) => { const list = names(stateOf(ctx), Math.min(ROM, d[6])); return { options: Array.from({ length: P.KITS }, (_, v) => [v, list?.[v] ? `${three(v)} ${list[v]}` : three(v)]) }; },
    }),
    show('play', 'Play', 'Now', 7, { format: (v) => PARTS[Math.max(1, v) - 1]?.label ?? three(v), help: 'The instrument chosen on the panel' }),
    show('contrast', 'Contr', 'Display', 3, { format: three }),
    show('page', 'Menu', 'Display', 8, { format: three, help: 'The number of the menu shown last' }),
  ];
  const global = {
    key: 'global', page: 'Settings', icon: '⚙', label: 'Settings', size: P.SYSTEM_SIZE, cols: 4, notLive: true, mainlib: false,
    init: () => Uint8Array.from([0x30, 0, 0, 70, 62, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), params: SETTINGS,
    layout: ['MIDI', 'Tempo', 'Now', 'Display'].map((group) => ({ group })),
    name: () => '',
    note: `Shown only: the ${NAME} changes these on its panel, and keeps a change when a kit is chosen after it.`,
    fetch: async (api) => settingsOf(await (api.g.loadedKeys?.has?.('global') ? readMemory(api) : needMemory(api))),
  };

  // ------------------------------------------------------------------ files and the Branch Library
  /** The kits in a list of messages: every kit of a whole memory, or kits written with all their sounds. */
  function kitsIn(msgs) {
    const mem = new Uint8Array(P.MEMORY), have = new Uint8Array(P.MEMORY), out = [];
    for (const raw of msgs) {
      const w = P.parse(raw);
      if (!w?.data) continue;
      if (w.op === P.DUMP) {
        for (let bank = 0; bank < P.USER_BANKS; bank++) for (let i = 0; i < P.KITS; i++) { const data = P.kitFrom(w.data, bank, i); if (P.nameOf(data) !== UNTITLED) out.push({ bank, i, data }); }
        continue;
      }
      const n = Math.min(w.data.length, P.MEMORY - w.at);
      if (n <= 0) continue;
      mem.set(w.data.subarray(0, n), w.at); have.fill(1, w.at, w.at + n);
      if (w.op !== P.HIGH) continue;
      for (let k = Math.ceil((w.at - P.KIT_AREA) / RECORD); k < P.USER_BANKS * P.KITS && P.KIT_AREA + RECORD * (k + 1) <= w.at + n; k++) {
        const at = P.KIT_AREA + RECORD * k;
        if (PARTS.every((p) => have[p.base + p.size * mem[at + NUMBERS + p.index]])) out.push({ bank: k >> 8, i: k & 255, data: P.kitFrom(mem, k >> 8, k & 255) });
      }
    }
    return out;
  }
  function libraryItems(msgs) {
    const whole = msgs.filter(P.isDump).map((raw, n) => ({ key: `m${n}`, label: 'Whole memory', name: '', object: null, msgs: [raw] }));
    const kits = kitsIn(msgs).map(({ bank, i, data }, n) => ({ key: `k${n}`, label: P.slotText(bank, i), name: P.nameOf(data), object: 'kit', data, msgs: P.kitMessages({}, bank, i, data) }));
    return whole.length || kits.length ? [...whole, ...kits] : msgs.filter(P.isOurs).map((raw, n) => ({ key: `x${n}`, label: describe(raw).slice(NAME.length + 1), name: '', object: null, msgs: [raw] }));
  }
  const WHERE = (w) => {
    if (w.at >= P.SYSTEM) return 'settings';
    const from = PARTS.find((x) => x.startAt && w.at >= x.startBase && w.at < x.startBase + P.KITS);
    if (from) return w.data.length > 1 ? 'sample starts' : `${from.label} ${three(w.at - from.startBase)} sample start`;
    if (w.at >= P.KIT_AREA) { const k = Math.floor((w.at - P.KIT_AREA) / RECORD), n = Math.ceil(w.data.length / RECORD); return k >= P.USER_BANKS * P.KITS ? 'unused memory' : n > 1 ? `${n} kits from ${P.slotText(k >> 8, k & 255)}` : `${P.slotText(k >> 8, k & 255)}`; }
    const p = [...PARTS].reverse().find((x) => w.at >= x.base), n = Math.floor((w.at - p.base) / p.size), count = Math.ceil(w.data.length / p.size);
    return n > 255 ? 'unused memory' : count > 1 ? `${count} ${p.label} sounds from ${three(n)}` : `${p.label} ${three(n)}`;
  };
  function describe(raw) {
    if (!P.isOurs(raw)) return null;
    const w = P.parse(raw);
    if (!w) return `${NAME} message`;
    if (w.op === P.ASK) return `${NAME} request: whole memory`;
    return w.op === P.DUMP ? `${NAME} whole memory` : `${NAME} write: ${WHERE(w)}`;
  }
  // A whole dump is only taken while the panel waits for one (Bload): sent as writes instead, all but the settings. The
  // channel byte has to be the unit's receive channel.
  function rewriteOnSend(raw, ctx) {
    const w = P.parse(raw);
    if (!w?.data) return null;
    if (w.op === P.DUMP) return P.memoryMessages(ctx, w.data);
    return w.channel === (ctx.channel & 15) ? null : [P.write(ctx, w.at, w.data)];
  }
  function sendQuestion(msgs) {
    const w = msgs.map(P.parse).filter((m) => m?.op === P.LOW || m?.op === P.HIGH);
    if (!w.length) return null;
    const all = w.reduce((n, m) => n + m.data.length, 0) > 30000, kits = w.filter((m) => m.op === P.HIGH && m.at < P.START_AREA);
    return {
      title: 'Send', ok: 'Send',
      text: all ? `This replaces all 768 user kits and all their sounds in the ${NAME}. Its settings stay.` : `This replaces ${kits.length === 1 ? `${WHERE(kits[0])} and its sounds` : kits.length ? `${kits.length} kits and their sounds` : 'stored sounds'} in the ${NAME}.`,
      more: 'Sounds are shared: other kits that use the same numbers change too. A MIDI clock running in between spoils the messages, so stop it first.',
    };
  }
  const WHOLE = { label: 'Whole memory', bytes: (ctx) => P.ask(ctx) };

  const def = {
    coverage: `Edits every setting of the ${NAME}'s nine instruments and two LFOs with the names and texts of its display, live by its own controllers; reads, names and stores its 768 kits and their shared sounds, selects the 100 ROM kits by name (the unit does not send their values), and saves and restores the whole memory. For OS ${OS}.`,
    sysex: { manufacturer: [P.MAKER] },
    deviceId: false, identity: false, // its messages carry the receive channel, and it answers no identity request
    minGap: 20,
    // measured in its own OS: after a kit is loaded with SnpSh on it hears nothing for 250 ms; a sound takes 2 ms
    gapAfter: (b) => ((b[0] & 0xf0) === 0xc0 || (P.isOurs(b) && b[2] === P.HIGH) ? 300 : 0),
    unitSetup: [
      { name: 'RcvCh', value: 'the channel chosen here', need: 'everything this editor does.', required: true },
      { name: 'TxmCh', value: 'the same channel', need: 'the editor to follow the unit\'s panel.' },
      { name: 'TxCtr', value: 'ON', need: 'the editor to follow the unit\'s knobs.' },
      { name: 'SnpSh', value: 'ON', need: 'the editor to follow a kit chosen on the unit.' },
    ],
    ...(prefer ? { prefer } : {}),
    recognise: (raw) => { const w = P.parse(raw); return !!w && w.op !== P.ASK; },
    isOwn: P.isOurs,
    isRequest: (raw) => P.parse(raw)?.op === P.ASK,
    describe, simulate, libraryItems, rewriteOnSend, sendQuestion,
    objects: [kit, global],
    requests: [{ ...WHOLE, needs: 'reply' }],
    fullDump: [{ ...WHOLE, entry: 'Whole memory', accept: P.isDump, expect: 1, timeout: READ_MS + 9000, seconds: READ_MS / 1000 }],
    midiNotes: [
      'Notes on the receive channel: 36 Kick, 37 Rims, 39 Clap, 40 Snare, 41 LoTom, 43 HiTom, 42 HiHat closed (44 longer), 46 HiHat open, 49 and 50 Crash, 52 and 53 Ride.',
      'Controller 32 chooses the bank for the next program change: 0 and 1 for Bank000 (kits 0-127, 128-255), 2 and 3 for Bank001, 4 and 5 for Bank002, 6 for BankROM.',
      'Pitch bend up raises the Kick\'s tune. MIDI clock and Start drive the LFOs when the tempo is set to MIDI clock.',
    ],
  };
  const _test = { stateOf, storePlan, kitsIn, chosen, kit, global, take, readMemory, fw, romKit };
  withFirmware(def, fw, ['kit']);

  return { def, _test };
}
