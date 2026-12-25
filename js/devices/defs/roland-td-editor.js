// Roland V-Drums modules with one program (TD-20, TD-12): the pages of the editor. From their own OS, run in an emulator (tools/roland/td/td20.mjs);
// docs/devices/roland-td20.md, docs/devices/roland-td12.md.
//
// Over MIDI they have bulk dumps only (roland-td-bulk.js): the unit sends when EXECUTE is pressed on its page BULK, answers no request, and takes a dump on
// nearly every page. There is no edit buffer and no single setting, so a kit is heard once it is stored.
import { byteName } from '../generic/namefield.js';
import { SETTLE } from './roland-td-bulk.js';

/** cfg: { os, model bytes, eqNote }; M, P, D, T: the unit's model, pattern, data and translator modules. */
export function tdEditor(cfg, { M, P, D, T }) {
  const { kitToCommon, kitFromCommon, percToCommon, percFromCommon } = T;
  const { NAME, B, upTo, USER } = M, { stateOf, objects: O } = B, SOUNDS = M.SOUNDS.length, PC = M.AT;
  const dev = (ctx) => (ctx?.deviceId ?? 0x10) & 31;
  const WHERE = 'SETUP, MIDI, BULK';
  const dumpSteps = (what) => `press ${WHERE}, choose Transmit Data ${what}, then EXECUTE`;
  const how = (what) => `On the ${NAME}: ${dumpSteps(what)}.`;
  const seconds = (n) => (n < 60 ? `${Math.max(1, Math.round(n))} seconds` : `${Math.floor(n / 60)}:${String(Math.round(n % 60)).padStart(2, '0')} minutes`);
  const sending = (key, count = 1) => seconds((B.blocks(key) * count) / 10);
  const sizeName = (d) => M.nameOf(d) || '(no name)';
  const KINDS = {
    kits: { one: '1 DRUM KIT', all: 'ALL DRUM KITS', object: 'kit', word: 'kit', label: (n) => `Kit ${n + 1}`, pages: ['kit', 'setup', 'chain'] },
    percs: { one: '1 PERC SET', all: 'ALL PERC SETS', object: 'perc', word: 'percussion set', label: (n) => `Set ${n + 1}`, pages: ['perc'] },
    trigs: { one: '1 TRIG BANK', all: 'ALL TRIG BANKS', object: 'trig', word: 'trigger bank', label: (n) => `Bank ${n + 1}`, pages: ['trig'] },
  };
  const redraw = (g) => ['kit', 'perc', 'trig', 'setup', 'chain', 'pattern'].forEach((k) => g.emit?.('names', k));

  // ------------------------------------------------------------------ reading: the unit sends when its panel says so
  async function hear(api, want, what) {
    api.toast?.(how(what), 'info', 20000);
    const st = await B.listen(api.g, want, how(what));
    redraw(api.g);
    return st;
  }
  const readAll = async (api, key) => { const n = O[key].count; await hear(api, { key }, KINDS[key].all); api.toast(`${n} ${KINDS[key].word}s read.`, 'good', 3000); api.refresh?.(); };
  const needSetup = async (api) => stateOf(api.g).setup.get(0) ?? (await hear(api, { key: 'setup', n: 0 }, 'SETUP')).setup.get(0);

  /** The slots, and reading and storing, of kits, percussion sets and trigger banks. */
  const slotsOf = (key, label, extra) => {
    const K = KINDS[key], { count } = O[key];
    return {
      label, banks: [[0, 'User']], count, slotLabel: (_b, i) => String(i + 1), name: sizeName,
      names: (_b, ctx) => { const s = stateOf(ctx)[key]; return s.size ? upTo(count).map((i) => (s.has(i) ? sizeName(s.get(i)) : '')) : null; },
      namesOnOpen: false, needs: 'reply', storeNeeds: 'sysex',
      scanNote: () => `After this, ${dumpSteps(K.all)} on the ${NAME}. It sends for ${sending(key, count)}.`,
      scanBank: async (api, _b, onName) => { const st = await hear(api, { key }, K.all); upTo(count).forEach((i) => onName(i, sizeName(st[key].get(i)))); },
      fetch: async (api, _b, i) => {
        const st = stateOf(api.g);
        st.place[key] = i;
        if (!st[key].has(i)) await hear(api, { key, n: i }, `${K.one} and ${K.label(i)}`);
        return Uint8Array.from(st[key].get(i));
      },
      store: (_b, i, ctx, d) => { const st = stateOf(ctx); B.keep(ctx, key, i, d); st.place[key] = i; return B.messages(key, i, d, dev(ctx)); },
      storeQuestion: (_b, i, ctx) => { const was = stateOf(ctx)[key].get(i); return `Store into ${K.label(i)}${was ? ` "${sizeName(was)}"` : ''} of the ${NAME}? This replaces what is there. It takes ${sending(key)}; the ${NAME} keeps it ${SETTLE / 1000} seconds later.`; },
      ...extra,
    };
  };
  const memoryObject = (key, o) => {
    const K = KINDS[key];
    return {
      key: K.object, size: O[key].size, notLive: true, fetchOnOpen: false, name: sizeName, nameField: NAME_FIELD,
      fetch: async (api) => {
        const st = await hear(api, { key, any: true }, K.one), n = st.last[key];
        st.place[key] = n;
        api.toast?.(`${K.label(n)} read.`, 'good', 3000);
        return Uint8Array.from(st[key].get(n));
      },
      toSyx: (d, ctx) => B.messages(key, stateOf(ctx).place[key] ?? 0, d, dev(ctx)),
      fromSyx: (msgs) => B.collect(msgs).find((x) => x.key === key)?.data ?? null,
      actions: [{ label: `Read all ${K.word}s`, title: `${how(K.all)} It sends for ${sending(key, O[key].count)}.`, needs: 'reply', run: (api) => readAll(api, key) }],
      generator: false,
      ...o,
    };
  };
  const field = (at, help, more) => ({ ...byteName({ at, length: 12 }), help, ...more });
  const NAME_FIELD = field(0, `12 characters of the ${NAME}'s display`);

  // ------------------------------------------------------------------ cards
  /** The graph of a three-band equalizer: keys of low frequency and gain, mid frequency, gain and Q, high frequency and gain. (The two master equalizers
   *  have none: their low and high bands change between shelf and peak.) */
  const eqCard = (keys) => ({ range: 15, bands: [{ type: 'lowshelf', freq: keys[0], gain: keys[1], label: 'Low' }, { type: 'peak', freq: keys[2], gain: keys[3], q: keys[4], label: 'Mid' }, { type: 'highshelf', freq: keys[5], gain: keys[6], label: 'High' }] });
  const card = (note, more) => ({ note, ...more });

  // ------------------------------------------------------------------ the drum kit
  const COLUMNS = [91, 93, 94, 95, 96, 97, 98, 105].map((i) => ({ key: String(i), label: { 91: 'Instrument', 95: 'Minimum', 96: 'Ambience', 97: 'MFX', 98: 'Note', 105: 'Hits' }[i] ?? M.padParam(0, i).label, help: M.padParam(0, i).help, ...(i === 93 ? { dims: true } : {}) }));
  const kitTable = {
    label: 'Instruments', keepOrder: true, places: true, section: 'pads',
    maps: (d) => [{ key: 'kit', label: `${SOUNDS} sounds`, kit: { label: '', notes: upTo(SOUNDS).map((s) => ({ note: s, label: M.SOUNDS[s], title: D.INSTS[M.u16(d, M.padAt(s) + 12)] ?? '' })) } }],
    columns: COLUMNS, param: (_k, col, s) => (s < SOUNDS ? M.padParam(s, Number(col)) : null), channel: () => null,
  };
  const NO_CURVE = { envelope: false };
  const kitCards = {
    Ambience: card('The room around the kit.'), 'Multi-effect': card(null, NO_CURVE), 'Master compressor': card('Over the whole kit, when the setup leaves it to the kit.', NO_CURVE),
    'Hi-hat pedal': card(null, NO_CURVE),
    ...Object.fromEntries(upTo(SOUNDS).flatMap((x) => M.PAD_GROUPS.map((g) => [M.padGroup(x, g), g === 'equalizer' ? { eq: eqCard([119, 120, 121, 122, 123, 124, 125].map((i) => `s${x}.${i}`)) } : NO_CURVE]))),
  };
  const setupNow = (ctx) => stateOf(ctx).setup.get(0);
  /** A kit is chosen by the program change the setup gives it, on the channel of the part DRUM; the first kit with the number wins. */
  const programOf = (ctx, at, count, i) => { const s = setupNow(ctx), pc = s ? s[at + i] : i; return s && s.subarray(at, at + count).indexOf(pc) !== i ? null : pc; };
  const channelOf = (ctx, part) => { const s = setupNow(ctx); return s ? s[0x312 + part] : [0, 1, 2, 3, 10, 9][part]; };
  const recall = (at, count, part) => (_b, i, ctx) => { const pc = programOf(ctx, at, count, i); return pc === null ? [] : [0xc0 | channelOf(ctx, part), pc]; };
  const kit = memoryObject('kits', {
    page: 'Drum kit', icon: '▦', label: 'Drum kit', init: M.firstKit, params: M.KIT_PARAMS, cols: 3, kit: kitTable, groupInfo: kitCards,
    sections: [{ key: 'pads', label: 'Instruments' }, { key: 'kit', label: 'Kit' }, { key: 'fx', label: 'Effects' }, { key: 'master', label: 'Master' }, ...M.PADS.map((label, i) => ({ key: `p${i}`, label }))],
    category: () => 'none', patchKinds: ['rhythm'], toCommon: kitToCommon, fromCommon: kitFromCommon,
    note: `The ${NAME} has no edit buffer over MIDI: Store puts the kit into it, then it is heard.`,
    slots: slotsOf('kits', 'Drum kits', { recall: recall(PC.kits, 50, 5), note: () => `Edit reads one kit: ${dumpSteps('1 DRUM KIT')}. Play uses the program changes of the setup.` }),
  });

  // ------------------------------------------------------------------ percussion set, trigger bank
  const percTable = {
    label: 'Notes', maps: (d) => [{ key: 'set', label: '128 notes', kit: { label: '', notes: upTo(128).flatMap((note) => { const i = M.u16(d, M.percAt(note)); return i >= M.OFF ? [] : [{ note, label: D.INSTS[i], title: `Note ${note}` }]; }) } }],
    columns: D.PERC.map(([i]) => ({ key: String(i), label: { 326: 'Chorus', 327: 'Reverb' }[i] ?? M.percParam(0, i).label, ...(M.percParam(0, i).help ? { help: M.percParam(0, i).help } : {}), ...(i === 323 ? { dims: true } : {}) })),
    param: (_k, col, note) => M.percParam(note, Number(col)), channel: (_k, g) => channelOf(g.ctx, 4),
    playTitle: `Play a note on the part PERC when its name is clicked: the set selected on the ${NAME}, as stored there`,
  };
  const perc = memoryObject('percs', {
    page: 'Percussion set', icon: '▤', label: 'Percussion set', init: M.firstPerc, params: M.PERC_PARAMS, cols: 3, kit: percTable,
    category: () => 'none', patchKinds: ['rhythm'], toCommon: percToCommon, fromCommon: percFromCommon,
    note: 'An instrument for each note of the part PERC. Heard once it is stored.',
    slots: slotsOf('percs', 'Percussion sets', { recall: recall(PC.sets, 8, 4) }),
  });
  const TABLED = 'Set with the trigger type';
  const trig = memoryObject('trigs', {
    page: 'Triggers', icon: '◎', label: 'Trigger bank', init: M.firstTrig, params: M.TRIG_PARAMS, cols: 3,
    sections: [{ key: 'bank', label: 'Bank' }, ...M.PADS.map((label, i) => ({ key: `t${i}`, label }))],
    groupInfo: { [TABLED]: { note: `The ${NAME} sets these with the trigger type and shows them on no page.`, table: true } },
    note: 'How the pads are read. Choose the trigger type of each pad first.',
    slots: slotsOf('trigs', 'Trigger banks'), mainlib: false,
  });

  // ------------------------------------------------------------------ setup
  const kitWord = (ctx, i) => { const k = ctx ? stateOf(ctx).kits.get(i) : null; return `${i + 1}${k ? ` ${sizeName(k)}` : ''}`; };
  const kitOptions = (ctx) => upTo(50).map((i) => [i, kitWord(ctx, i)]);
  /** The patterns, the user's with their names once read (off: a first entry OFF). */
  const patternOptions = (list, off) => (ctx) => { const st = ctx && stateOf(ctx); return !st?.headers.has(0) ? list : list.map(([v, t]) => (v >= USER + off ? [v, `${t} ${sizeName(slotOf(st, v - USER - off).head)}`] : [v, t])); };
  const SETUP_PARAMS = M.SETUP_PARAMS.map((p) => (p.key === 's372' ? { ...p, dynamic: (_d, ctx) => ({ options: patternOptions(p.options, 0)(ctx) }) } : p.key === 's370' ? { ...p, control: 'list', options: kitOptions(), dynamic: (_d, ctx) => ({ options: kitOptions(ctx) }) } : p));
  const sendSetup = (d, ctx) => { B.keep(ctx, 'setup', 0, d); return B.messages('setup', 0, d, dev(ctx)); };
  const setup = {
    key: 'setup', page: 'Setup', icon: '⚙', label: 'Setup', size: O.setup.size, init: M.firstSetup, params: SETUP_PARAMS, cols: 3, notLive: true, fetchOnOpen: false, name: () => '', namesFrom: ['kit'],
    nameField: field(PC.name, `The name of this ${NAME}, 12 characters`, { label: 'System name' }),
    sections: [['play', 'Playing'], ['out', 'Outputs'], ['pads-out', 'Pad outputs'], ['eq', 'Output EQ'], ['master', 'Master'], ['click', 'Click'], ['pads', 'Switches'], ['midi', 'MIDI'], ['pc', 'Program changes'], ...M.PARTS.map((label, i) => [`part${i}`, label])].map(([key, label]) => ({ key, label })),
    groupInfo: {
      'Master compressor': NO_CURVE,
      ...Object.fromEntries(M.EQ_NAMES.map((n, i) => [n, { ...(cfg.eqNote ? { note: cfg.eqNote } : {}), eq: eqCard([463, 464, 465, 466, 467, 468, 469].map((k) => `e${i}.${k}`)) }])),
      'Program change of each drum kit': { note: 'With the same number twice, the first kit is chosen.' },
    },
    multi: {
      page: 'MIDI channels', label: 'Parts', count: 6, section: (n) => `part${n}`, partLabel: (n) => M.PARTS[n],
      columns: [{ label: 'Receive', params: ['Receive'], role: 'on' }, { label: 'Channel', params: ['MIDI Channel'], role: 'channel' }],
      on: (n, d) => d[0x30c + n] === 1, note: 'Heard once the setup is sent.',
    },
    note: 'Get it first: Send setup replaces all of it. The pads\' own channels are in the drum kit.',
    fetch: async (api) => Uint8Array.from((await hear(api, { key: 'setup', n: 0 }, 'SETUP')).setup.get(0)),
    sendAll: { label: 'Send setup', title: `Replace the setup of the ${NAME}`, needs: 'sysex', build: sendSetup, question: (_d, ctx) => `This replaces the whole setup of the ${NAME}, its ${M.CHAINS} kit chains too.${setupNow(ctx) ? '' : ` The ${NAME}'s own setup has not been read: Get reads it.`} Its Device ID and LCD contrast stay. Go on?` },
    toSyx: (d, ctx) => B.messages('setup', 0, d, dev(ctx)), fromSyx: (msgs) => B.collect(msgs).find((x) => x.key === 'setup')?.data ?? null,
    generator: false,
  };

  // ------------------------------------------------------------------ what lives inside another object: a chain in the setup
  const partOf = ({ key, holder, need, at, size, count, word, how: what }) => {
    const read = (g, i) => { const d = stateOf(g)[holder].get(0); return d ? d.slice(at(i), at(i) + size) : null; };
    return {
      slots: {
        banks: [[0, 'User']], count, name: sizeName, writable: () => false,
        names: (_b, ctx) => (stateOf(ctx)[holder].has(0) ? upTo(count).map((i) => sizeName(read(ctx, i))) : null), namesOnOpen: false, needs: 'reply',
        scanNote: () => `After this, ${dumpSteps(what)} on the ${NAME}.`,
        scanBank: async (api, _b, onName) => { await need(api); upTo(count).forEach((i) => onName(i, sizeName(read(api.g, i)))); },
        fetch: async (api, _b, i) => { await need(api); stateOf(api.g).place[key] = i; return read(api.g, i); },
      },
      fetch: async (api) => { await need(api); return read(api.g, stateOf(api.g).place[key] ?? 0); },
      store: async (api) => {
        const st = stateOf(api.g);
        await need(api);
        const names = upTo(count).map((i) => ({ value: String(i), label: `${i + 1} ${sizeName(read(api.g, i))}` }));
        const r = await api.form(`Store ${word}`, [{ key: 'to', label: 'Place', type: 'select', value: String(st.place[key] ?? 0), options: names }], 'Store');
        if (!r) return false;
        const i = Number(r.to), all = Uint8Array.from(st[holder].get(0));
        all.set(api.data, at(i));
        if (!(await api.confirm(`Store ${word}`, `Stores ${word} ${i + 1} of the ${NAME}. They travel together, so all ${count} are sent again as read here: changes made on the ${NAME} since then are lost. It takes ${sending(holder)}.`, 'Store'))) return false;
        st.place[key] = i; B.keep(api.g, holder, 0, all);
        if (holder === 'setup') api.g.setObjectData?.('setup', Uint8Array.from(all));
        api.send(B.messages(holder, 0, all, dev(api.ctx ?? api.g.ctx)));
        redraw(api.g); api.toast(`Stored into ${word} ${i + 1}.`, 'good', 3000);
        return true;
      },
    };
  };
  const CHAIN_IN = partOf({ key: 'chain', holder: 'setup', need: needSetup, at: M.chainAt, size: M.CHAIN, count: M.CHAINS, word: 'chain', how: 'SETUP' });
  const storeAction = (where, word) => ({ label: 'Store...', title: `Store this ${word} in the ${NAME}`, needs: 'sysex', sends: true, run: async (api) => { const done = await where.store(api); api.refresh?.(); return done; } });
  const chain = {
    key: 'chain', page: 'Kit chains', icon: '⛓', label: 'Kit chain', size: M.CHAIN, init: M.firstChain, cols: 1, notLive: true, fetchOnOpen: false, name: sizeName, nameField: NAME_FIELD, namesFrom: ['kit'],
    params: M.CHAIN_PARAMS.map((p) => ({ ...p, control: 'list', dynamic: (_d, ctx) => ({ options: [...kitOptions(ctx), [50, 'END']] }) })),
    groupInfo: { Steps: { note: 'The kits in the order they are played. END: back to step 1.', steps: false } },
    fetch: CHAIN_IN.fetch, slots: { ...CHAIN_IN.slots, label: 'Kit chains', slotLabel: (_b, i) => String(i + 1) },
    actions: [storeAction(CHAIN_IN, 'chain')], mainlib: false, generator: false,
  };
  // ------------------------------------------------------------------ user patterns: settings and notes. All 100 come and go together; changes wait here until they are sent.
  const SENT_ALL = B.blocks('headers') + B.blocks('events');
  const editsOf = (st) => (st.edits ??= new Map());
  const blankHead = (i) => { const d = M.putName(M.firstPattern(), 0, `User Ptn ${i + USER + 1}`); d[0x2c] = i + USER + 1; return d; };
  const copyOf = (st, i) => { const h = st.headers.get(0), e = st.events.get(0); return h ? { head: P.headOf(h, i), file: e ? P.readFile(e, i + 1) : new Uint8Array(0) } : null; };
  /** A pattern as edited here, else as read, else an empty one: { head, file }. */
  const slotOf = (st, i) => editsOf(st).get(i) ?? copyOf(st, i) ?? { head: blankHead(i), file: new Uint8Array(0) };
  const equal = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
  const patternsRead = (st) => st.headers.has(0) && st.events.has(0);
  const readPatterns = async (api) => { const st = await hear(api, { key: 'events', n: 0 }, 'ALL PATTERNS'); if (!st.headers.has(0)) throw new Error(`The dump had no pattern settings. ${how('ALL PATTERNS')}`); return st; };
  const needPatterns = async (api) => { const st = stateOf(api.g); return patternsRead(st) ? st : readPatterns(api); };
  function keepPattern(g, i, next) {
    const st = stateOf(g), head = Uint8Array.from(next.head), was = copyOf(st, i);
    head[0x2c] = i + USER + 1;
    if (was && equal(was.head, head) && equal(was.file, next.file)) editsOf(st).delete(i); else editsOf(st).set(i, { head, file: next.file });
    if (st.place.pattern === i) g.setObjectData?.('pattern', Uint8Array.from(head));
  }
  const pendingPatterns = (api) => {
    const st = stateOf(api.g);
    return [...editsOf(st)].sort((a, b) => a[0] - b[0]).map(([i, e]) => ({ key: `pattern:${i}`, label: `U${i + USER + 1} ${sizeName(e.head)}`, detail: equal(e.file, copyOf(st, i)?.file ?? []) ? 'settings' : 'notes', undo: () => { editsOf(st).delete(i); if (st.place.pattern === i) api.g.setObjectData?.('pattern', slotOf(st, i).head); redraw(api.g); } }));
  };
  let hurry = false; // demo mode: no unit to wait for
  /** Everything that waits, in one go. -> lines for the page, null when it was not sent. */
  async function sendPatterns(api) {
    const g = api.g, st = stateOf(g);
    if (!editsOf(st).size) { api.toast('No changes to send.', 'info', 2500); return null; }
    await needPatterns(api);
    const list = pendingPatterns(api);
    if (!list.length) { api.toast(`The ${NAME} has these patterns already.`, 'info', 3000); return null; }
    const heads = Uint8Array.from(st.headers.get(0)), files = {};
    for (const [i, e] of editsOf(st)) { heads.set(e.head, i * M.HEADER_SIZE); if (!equal(e.file, copyOf(st, i).file)) files[i] = e.file; }
    const notes = Object.keys(files).length > 0, events = notes ? P.writeFiles(st.events.get(0), files) : null;
    const names = `${list.slice(0, 6).map((x) => x.label).join(', ')}${list.length > 6 ? ` and ${list.length - 6} more` : ''}`;
    if (!(await api.confirm('Store patterns', `Stores ${names} in the ${NAME}. All 100 user patterns are sent again as read here: patterns recorded on the ${NAME} since then are lost. It takes ${notes ? seconds(SENT_ALL * 0.06) : sending('headers')}. Stop its sequencer first.`, 'Store'))) return null;
    const msgs = [...B.messages('headers', 0, heads, dev(g.ctx)), ...(notes ? B.messages('events', 0, events, dev(g.ctx)) : [])];
    hurry = !!g.demo;
    try {
      for (let i = 0; i < msgs.length; i++) { if (i % 16 === 0) g.setBusy?.(1, `Sending the patterns: ${Math.round((100 * i) / msgs.length)}%`); await g.client.send(msgs[i]); }
    } finally { hurry = false; g.setBusy?.(0); }
    B.keep(g, 'headers', 0, heads); if (notes) B.keep(g, 'events', 0, events);
    editsOf(st).clear(); st.patternsAt = Date.now(); redraw(g);
    api.toast(list.length === 1 ? `Pattern ${list[0].label} stored.` : `${list.length} patterns stored.`, 'good', 3000);
    return [];
  }
  const pattern = {
    key: 'pattern', page: 'Pattern settings', icon: '♫', label: 'Pattern settings', size: M.HEADER_SIZE, init: M.firstPattern, params: M.PATTERN_PARAMS, cols: 3, notLive: true, fetchOnOpen: false, name: sizeName, nameField: NAME_FIELD,
    note: 'The notes are on the page Pattern.',
    fetch: async (api) => { const st = await needPatterns(api); return Uint8Array.from(slotOf(st, st.place.pattern ??= 0).head); },
    slots: {
      label: 'User patterns', banks: [[0, 'User']], count: 100, slotLabel: (_b, i) => `U${i + USER + 1}`, name: sizeName, writable: () => false,
      names: (_b, ctx) => { const st = stateOf(ctx); return st.headers.has(0) ? upTo(100).map((i) => sizeName(slotOf(st, i).head)) : null; }, namesOnOpen: false, needs: 'reply',
      scanNote: () => `After this, ${dumpSteps('ALL PATTERNS')} on the ${NAME}. It sends for ${seconds(SENT_ALL / 10)}.`,
      scanBank: async (api, _b, onName) => { const st = await needPatterns(api); upTo(100).forEach((i) => onName(i, sizeName(slotOf(st, i).head))); },
      fetch: async (api, _b, i) => { const st = await needPatterns(api); st.place.pattern = i; return Uint8Array.from(slotOf(st, i).head); },
    },
    actions: [
      { label: 'Store pattern', title: `Store these settings and every change of the page Pattern in the ${NAME}`, needs: 'sysex', sends: true, run: async (api) => {
        const st = stateOf(api.g), i = st.place.pattern;
        if (i === undefined) { api.toast('Edit a pattern of the list first: its settings go back to its own notes.', 'info', 5000); return false; }
        await needPatterns(api);
        keepPattern(api.g, i, P.fit(Uint8Array.from(api.data), slotOf(st, i).file));
        api.g.emit?.('groove-batch', { reload: true });
        const done = await sendPatterns(api);
        api.g.emit?.('groove-batch', { reload: true }); api.refresh?.();
        return done !== null;
      } },
      { label: 'Read patterns', title: how('ALL PATTERNS'), needs: 'reply', run: async (api) => { await readPatterns(api); api.g.emit?.('groove-batch', { reload: true }); api.refresh?.(); } },
    ],
    mainlib: false, generator: false,
  };

  // ------------------------------------------------------------------ the page Pattern
  let shown = null; // the state the slot labels read their names from
  const openState = (api) => (shown = stateOf(api.g));
  const channels = (st) => { const s = st.setup.get(0); return s ? [...s.subarray(0x312, 0x318)] : undefined; };
  const modelOf = (st, i) => { const x = slotOf(st, i); return P.toModel(x.head, x.file, channels(st)); };
  const kitNow = (st) => st.kits.get(st.place.kits ?? st.setup.get(0)?.[0] ?? 0) ?? null;
  const instAt = (d, at) => { const n = M.u16(d, at); return n < M.OFF ? D.INSTS[n] : 'OFF'; };
  function kitMap(key, api) {
    const st = stateOf(api.g);
    if (key === 'kit') {
      const d = kitNow(st);
      return { key, label: d ? sizeName(d) : 'Drum kit', map: P.DRUMS.map((label, i) => ({ note: P.DRUM_NOTES[i], pad: label, sound: d && i < SOUNDS ? instAt(d, M.padAt(i) + 12) : '', label: d && i < SOUNDS ? `${label}: ${instAt(d, M.padAt(i) + 12)}` : label })) };
    }
    const n = Number(key.slice(3)), d = st.percs.get(n) ?? null;
    return { key, label: d ? sizeName(d) : `Set ${n + 1}`, map: upTo(128).filter((v) => (d ? M.u16(d, M.percAt(v)) < M.OFF : v >= 36 && v < 84)).map((v) => ({ note: v, pad: M.noteText(v), sound: d ? instAt(d, M.percAt(v)) : '', label: d ? `${v} ${instAt(d, M.percAt(v))}` : M.noteText(v) })) };
  }
  /** The note a sound of the part DRUM answers to: the kit's own once the kit was read. */
  const DRUM_AT = [...upTo(SOUNDS).map((s) => M.padAt(s) + 0x18), 0x19, 0x1a, 0x18, 0x13, 0x14];
  const heard = (st, part, note) => { const i = part.key === 'drum' ? P.DRUM_NOTES.indexOf(note) : -1, d = i >= 0 && kitNow(st); const v = d ? d[DRUM_AT[i]] : note; return v < 128 ? v : note; };
  const MELODIC_CC = [[64, 'Hold pedal'], [1, 'Modulation'], [7, 'Volume'], [10, 'Pan'], [11, 'Expression']];
  const groove = {
    pages: ['pattern'], ppq: P.PPQ, parts: P.parts(), kits: kitMap, kitsLocal: true,
    patterns: {
      label: 'Pattern', banks: [[0, 'User']], count: 100,
      slotLabel: (_b, i) => `U${i + USER + 1} ${shown?.headers.has(0) || editsOf(shown ?? {}).has(i) ? sizeName(slotOf(shown, i).head) : ''}`.trim(),
      empty: (_b, i) => P.toModel(blankHead(i ?? 0), new Uint8Array(0)),
      open: (api, _b, i) => { const st = openState(api); return patternsRead(st) || editsOf(st).has(i) ? modelOf(st, i) : null; },
      read: async (api, _b, i) => { const st = await readPatterns(api); openState(api); editsOf(st).delete(i); st.patternsAt = Date.now(); return modelOf(st, i); },
      writable: () => true,
      keep: (api, _b, i, p) => { const st = openState(api), was = slotOf(st, i), file = P.toFile(p); keepPattern(api.g, i, { head: P.toHead(was.head, p, file), file }); },
      itemKey: (_b, i) => `pattern:${i}`,
      write: async (api, b, i, p) => { groove.patterns.keep(api, b, i, p); return (await sendPatterns(api)) ?? []; },
      grids: [[192, '1/4'], [128, '1/4T'], [96, '1/8'], [64, '1/8T'], [48, '1/16'], [32, '1/16T'], [24, '1/32'], [16, '1/32T']],
      lengths: (p) => { const now = Math.round(p.length / (768 * p.timeSig[0] / p.timeSig[1])); return [...new Set([...upTo(32).map((i) => i + 1), 48, 64, 96, 128, 999, now])].sort((a, b) => a - b).map((n) => [n, `${n} measure${n > 1 ? 's' : ''}`]); },
      window: { bars: 8 },
      limits: { grid: 1, velocity: [1, 127], maxGate: 65535 },
      getTitle: () => `Read all user patterns again; this one as the ${NAME} has it`,
      note: () => 'Name, beats, reverb, chorus and the backing instruments: Pattern settings page.',
    },
    motion: { controls: (_pattern, part) => (part?.key === 'drum' ? P.PAD_CC.map(([key, cc, label]) => ({ key, cc, label, min: 0, max: 127 })) : MELODIC_CC.map(([key, label]) => ({ key, cc: key, label, min: 0, max: 127 }))) },
    audition: (part, note, vel, ctx) => { const st = stateOf(ctx), ch = part.channel & 15, n = heard(st, part, note); return [[0x90 | ch, n, vel], [0x80 | ch, n, 0]]; },
    transport: {
      tempo: { min: 20, max: 260, step: 1 },
      start: () => [0xfa], stop: () => [0xfc], cont: () => [0xfb], clock: 'always',
      unitNote: `The ${NAME} plays the pattern chosen on it, as stored in it. Sync Mode (Setup, MIDI) must be EXTERNAL or AUTO.`,
    },
    preview: {
      label: 'Editor plays', unitLabel: `${NAME} plays`,
      note: `Editor plays: the pattern as it is here, sent as notes, with the kit, the percussion set and the backing instruments chosen on the ${NAME}.`,
      prepare: async () => true, finish: async () => {},
      channel: (part) => part.channel ?? 0,
      knob: (_part, ctl, value, ch) => { if (ctl === 'bend') return [[0xe0 | ch, value & 127, (value >> 7) & 127]]; const c = P.PAD_CC.find((x) => x[0] === ctl); const n = c && (shown?.setup.get(0)?.[c[3]] ?? c[1]); return n ? [[0xb0 | ch, n, value & 127]] : []; },
    },
    ctlLabel: (ctl) => (ctl === 'bend' ? 'Pitch bend' : ctl === 'other' ? `Kept as the ${NAME} wrote it` : P.PAD_CC.find((x) => x[0] === ctl)?.[2] ?? `CC ${ctl}`),
    ctlRange: (ctl) => ({ min: 0, max: ctl === 'bend' ? 16383 : ctl === 'other' ? 255 : 127 }),
    batch: {
      pending: pendingPatterns, send: sendPatterns, refresh: (api) => readPatterns(api),
      age: (api) => { const st = stateOf(api.g); return patternsRead(st) ? { text: 'Read', title: `The ${NAME} says nothing when a pattern is recorded on it. Read them again first if one was.` } : null; },
      empty: (api) => (patternsRead(stateOf(api.g)) ? null : `Not read yet. Press Get all, then ${dumpSteps('ALL PATTERNS')} on the ${NAME} (${seconds(SENT_ALL / 10)}).`),
      note: `The ${NAME} takes all 100 user patterns together: changes wait here until you send them.`,
    },
  };

  // ------------------------------------------------------------------ demo mode: a unit whose EXECUTE is pressed when the editor waits
  /** Two measures of our own: kick, snare, hi-hat and a bass line. */
  function demoPattern(n) {
    const hit = (step, note, vel, part = 'drum', gate = 24) => ({ part, tick: step * 48, note, vel, gate }), kicks = [[0, 8, 16, 24, 26], [0, 6, 16, 22], [0, 10, 16, 26], [0, 3, 8, 16, 19, 24]][n];
    return { ...P.toModel(blankHead(n), new Uint8Array(0)), length: 1536, tempo: 96 + 12 * n, events: [
      ...upTo(16).map((i) => hit(i * 2, i % 8 === 7 ? 46 : 42, i % 2 ? 70 : 100)), ...[4, 12, 20, 28].map((s) => hit(s, 38, 110)), ...kicks.map((s) => hit(s, 36, 120)),
      ...kicks.map((s, i) => hit(s, 36 + [0, 0, 7, 5, 3, 7][i], 96, 'bass', 80)), ...upTo(5).map((i) => ({ part: 'drum', tick: i * 384 - (i === 4 ? 48 : 0), ctl: 'pedal', value: i === 4 ? 20 : 120 }))] };
  }
  function simulate() {
    const own = { ...Object.fromEntries(B.keys.map((k) => [k, []])) };
    own.setup.push(M.firstSetup());
    for (let i = 0; i < 4; i++) own.trigs.push(M.putName(M.firstTrig(), 0, `Bank ${i + 1}`));
    for (let i = 0; i < 50; i++) { const d = M.putName(M.firstKit(), 0, `Demo Kit ${i + 1}`); for (const [pad, first, n] of [['KICK', 0, 42], ['SNARE', 70, 38], ['TOM1', 150, 118], ['TOM2', 151, 117], ['HIHAT', 292, 18], ['RIDE', 349, 34]]) M.setInst(d, 2 * M.PADS.indexOf(pad), first + ((i * 7) % n)); own.kits.push(d); }
    for (let i = 0; i < 8; i++) own.percs.push(M.putName(M.firstPerc(), 0, `Demo Set ${i + 1}`));
    const heads = new Uint8Array(O.headers.size);
    for (let i = 0; i < 100; i++) heads.set(M.putName(blankHead(i), 0, `Demo ${i + USER + 1}`), i * M.HEADER_SIZE);
    const files = {};
    for (let i = 0; i < 4; i++) { const p = demoPattern(i), head = P.headOf(heads, i); files[i] = P.toFile(p); heads.set(P.toHead(head, p, files[i]), i * M.HEADER_SIZE); }
    own.headers.push(heads); own.events.push(P.writeFiles(P.emptyMemory(), files));
    const st = { memory: own, device: 0x10, kit: 0, perc: 0, errors: 0 }, c = B.collector();
    return {
      state: st,
      /** What EXECUTE sends for an object, or for all of a kind. */
      panel: (key, n) => (key === 'events' ? [...B.messages('headers', 0, own.headers[0], st.device), ...B.messages('events', 0, own.events[0], st.device)] : (n === undefined ? upTo(O[key].count) : [n]).flatMap((i) => B.messages(key, i, own[key][i], st.device))),
      all: () => B.keys.flatMap((key) => upTo(O[key].count).flatMap((i) => B.messages(key, i, own[key][i], st.device))),
      handle(b) {
        const s = own.setup[0];
        if (b[0] >> 4 === 12 && s[0x319]) {
          const find = (at, n) => s.subarray(at, at + n).indexOf(b[1]);
          if (s[0x311] && (b[0] & 15) === s[0x317]) { const k = find(PC.kits, 50); if (k >= 0) st.kit = s[0] = k; }
          if (s[0x310] && (b[0] & 15) === s[0x316]) { const k = find(PC.sets, 8); if (k >= 0) st.perc = k; }
          return [];
        }
        if (!B.isOwn(b) || b[2] !== st.device) return null;
        const o = c.feed(Uint8Array.from(b));
        if (o) { if (o.key === 'setup') { o.data[9] = s[9]; o.data[0x323] = s[0x323]; } own[o.key][o.n] = o.data; }
        return [];
      },
    };
  }

  // ------------------------------------------------------------------ monitor text, library
  const objectText = (o, name = '') => (o.key === 'setup' ? 'Setup' : o.key === 'headers' ? `Pattern settings U${USER + 1}-U${USER + 100}` : o.key === 'events' ? 'Pattern notes' : `${KINDS[o.key].label(o.n)}${name ? ` ${name}` : ''}`);
  function describe(raw) {
    if (!B.isOwn(raw)) return null;
    const p = B.parse(raw);
    return p ? `${NAME} ${objectText(p)}, part ${p.block + 1} of ${B.blocks(p.key)}` : `${NAME} data (damaged)`;
  }
  function libraryItems(msgs) {
    const items = [], c = B.collector();
    let from = 0;
    msgs.forEach((raw, i) => {
      const p = B.parse(raw);
      if (p?.block === 0) from = i;
      const o = c.feed(raw);
      if (!o) return;
      const part = msgs.slice(from, i + 1), K = KINDS[o.key];
      items.push({ key: `${o.key}${o.n}`, label: objectText(o), name: K ? sizeName(o.data) : '', object: K ? K.object : o.key === 'setup' ? 'setup' : null, data: o.data, msgs: part });
      if (o.key === 'headers') for (let n = 0; n < 100; n++) { const d = o.data.slice(n * M.HEADER_SIZE, (n + 1) * M.HEADER_SIZE); items.push({ key: `pattern${n}`, label: `Pattern U${n + USER + 1}`, name: sizeName(d), object: 'pattern', data: d, msgs: [] }); }
    });
    return items;
  }
  /** What a send from outside the pages replaces. */
  function sendQuestion(msgs) {
    const got = B.collect(msgs), kinds = new Map();
    for (const o of got) kinds.set(o.key, [...(kinds.get(o.key) ?? []), o]);
    const lines = [...kinds].map(([key, list]) => (list.length === 1 ? objectText(list[0]) : list.length === O[key].count ? `all ${list.length} ${O[key].word}s` : `${list.length} ${O[key].word}s (${list.slice(0, 8).map((o) => o.n + 1).join(', ')}${list.length > 8 ? ' ...' : ''})`));
    return lines.length ? `This replaces on the ${NAME}: ${lines.join(', ')}. Go on?` : null;
  }

  const def = {
    simulate,
    coverage: `Edits the ${NAME}'s drum kits, percussion sets, trigger banks, setup, kit chains and user patterns with their notes, and stores them. The ${NAME} sends only from its page BULK: the editor says what to press. Checked with its own OS ${cfg.os} in an emulator, not on hardware.`,
    sysex: { manufacturer: [0x41], model: cfg.model, deviceIdDefault: 0x10 },
    identity: false,
    gapAfter: (raw) => (hurry ? 0 : B.gapAfter(raw)),
    unitSetup: [
      { name: 'BULK', value: 'EXECUTE when the editor asks', where: 'SETUP, MIDI, BULK', need: 'reading: Edit, Get and the names.', required: true, more: `The ${NAME} answers no request. Storing needs nothing on it.` },
      { name: 'Device ID', value: '17', where: 'SETUP, MIDI', need: 'storing.', required: true, more: 'Another number works too: set it on the Connect page, counted from 0 (17 is 16).' },
      { name: 'Rx PC Sw', value: 'RX ON', where: 'SETUP, MIDI', need: 'Play: choosing a kit from the editor.', more: 'The part DRUM must receive too. Its channel is read with the setup; until then the editor uses 10.' },
    ],
    recognise: (raw) => !!B.parse(raw), isOwn: B.isOwn, isRequest: () => false,
    panelDump: { text: `${dumpSteps('ALL')} (${seconds(B.total / 10)})`, quiet: 4000, expect: B.total },
    describe, libraryItems, sendQuestion, groove,
    objects: [kit, perc, trig, chain, pattern, setup],
    midiNotes: [
      'Each pad sends and is played by its own note and channel, set in the drum kit.',
      'Program changes on the channel of the part DRUM select a kit, on the channel of PERC a percussion set, with the numbers of the setup.',
      'The parts MELODY, BASS, BACK 1 and BACK 2 play the backing instruments.',
      `The ${NAME} takes a bulk dump on nearly every page and keeps an object about one second after its last message.`,
    ],
  };
  const _test = { hear, partOf, CHAIN_IN, channelOf, programOf, slotOf, editsOf, sendPatterns, kitMap };
  return { def, simulate, dumpSteps, _test };
}
