// The editor of the Jomox Alpha Base, made for the Mk II (jomox-alphabase-mk2.js) and the first model (jomox-alphabase.js):
// their OSs take the same messages but for the product byte, on the same channels, with the same panel steps.
//
// Over MIDI (DIN and USB alike): notes, controllers, program changes, and a kit or a pattern as one SysEx message into the
// edit buffer. Nothing can be asked for: a kit or pattern is sent from the unit's panel. A kit can be stored by MIDI (into
// its memory, not yet its flash), a pattern only on the panel. The channels are fixed: 1-11 the instruments, 12 kits,
// 13 multi kits, 14 patterns, 16 the key map, effects and pans.
import * as G from './jomox-alphabase-mk2-groove.js';

const upTo = (n) => Array.from({ length: n }, (_, i) => i);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PAGE = 'press BPM/MIDI, move the cursor right to the page with DumpKit';
const press = (what) => `${PAGE}, choose ${what}, press Enter`;
const STORE_PATTERN = 'press Shift/Cancel and Step 3, then Enter';
const KEEP_KITS = 'It is then in the unit\'s memory until it is switched off. To keep it for good, on the unit: Shift/Cancel and Step 1, Enter; or Shift/Cancel and Step 16 for everything.';

/**
 * NAME: the unit's; LOCK: its word for a setting held by a step; M: messages and layout; X: settings; T: translator.
 * seqAll: its DumpAllSeq works; without it patterns are read one after the other. kitsNote: a word on what DumpAllKits sends.
 */
export function editorOf({ NAME, LOCK, coverage, M, X, T: { toCommon, fromCommon, native }, simulate, seqAll = true, kitsNote = '' }) {
  const { stateOf, three, INSTRUMENTS, BANK } = M;

  // ------------------------------------------------------------------ messages
  const selectKit = (n) => [0xcb, n & 127], selectPattern = (n) => [0xcd, n & 63], STORE_KIT = [0xbf, 62, 64];

  /**
   * Wait for `count` dumps of a type (1 kits, 2 patterns) that the user starts on the unit. first: messages that choose what it
   * will send. -> [data]. Nothing is taken when fewer arrive.
   */
  function listen(api, type, what, { count = 1, first = [], label = '' } = {}) {
    const st = stateOf(api.g), run = () => hear(api, type, what, count, first, label);
    const job = st.waiting ? st.waiting.catch(() => {}).then(run) : run();
    st.waiting = job;
    job.finally(() => { if (st.waiting === job) st.waiting = null; }).catch(() => {});
    return job;
  }
  function hear(api, type, what, count, first, label) {
    const { g } = api, tr = g.transport;
    if (!tr?.on) return Promise.reject(new Error('No MIDI input is open.'));
    const asked = api.toast(`${label ? `${label}: ` : ''}on the ${NAME}, ${press(what)}.`, 'info', 20000);
    return new Promise((resolve, reject) => {
      const got = []; let timer, off;
      const end = (err) => { clearTimeout(timer); off?.(); if (!seqAll) asked?.remove?.(); /* sixteen in a row */ if (err) reject(err); else resolve(got); };
      const wait = (ms) => { clearTimeout(timer); timer = setTimeout(() => end(new Error(got.length ? `Only ${got.length} of ${count} arrived. Nothing was changed. Try again.` : `Nothing arrived. On the ${NAME}: ${press(what)}.`)), ms); };
      wait(180000);
      off = tr.on('sysex', (raw) => {
        if (M.typeOf(raw) !== type) return;
        if (!M.isDump(raw, type)) { end(new Error('It arrived incomplete. Nothing was changed. Try again.')); return; }
        got.push(M.dataOf(raw));
        if (got.length === count) end(); else wait(15000);
      });
      (async () => {
        for (const m of first) await g.client.send(Uint8Array.from(m));
        if (tr.sim?.panel && typeof tr._reply === 'function') tr.sim.panel(what).forEach((m, i) => tr._reply(m, 200 + i * 10)); // demo mode: pressed at once
      })().catch(end);
    });
  }
  const changed = (g, key) => { g.emit?.('names', key); if (key === 'pattern') g.emit?.('groove-batch', { reload: true }); };

  // ------------------------------------------------------------------ the kit
  const BANKS = upTo(M.KITS / BANK).map((b) => [b, `Kits ${three(b * BANK)}-${three(b * BANK + BANK - 1)}`]);
  const PATTERN_BANKS = upTo(M.PATTERNS / BANK).map((b) => [b, `Bank ${b + 1}`]);
  const placeIn = (b, i) => Number(b) * BANK + i;
  const kitWord = (d) => M.nameOf(d) || '--';
  const namesOf = (map, b, word) => { const list = upTo(BANK).map((i) => map.get(placeIn(b, i))); return list.some(Boolean) ? list.map((d) => (d ? word(d) : '')) : null; };
  async function readFirst(api, type, what, map, key) {
    const list = await listen(api, type, what, { count: M.DUMPED });
    list.forEach((d, i) => map.set(i, d));
    changed(api.g, key);
    return list;
  }
  const kit = {
    key: 'kit', page: 'Kit', icon: '▦', label: 'Kit', size: M.KIT, init: M.initKit, autoLoad: false,
    params: X.KIT_PARAMS, sections: X.KIT_SECTIONS, layout: X.KIT_LAYOUT, groupInfo: X.KIT_INFO, cols: 2,
    name: M.nameOf, category: () => 'none', patchKinds: ['rhythm'],
    nameField: { length: 16, get: M.nameOf, set: M.setName, help: 'Up to 16 letters, digits and signs' },
    sendParam: (_p, _v, d) => X.wholeKit(d), // the name
    note: `Heard live. The ${NAME} never says how its knobs stand: read a kit under Kits first, else the first change that needs the whole kit replaces what plays there.`,
    receive: (raw, d) => {
      if (raw[0] === 0xf0) return M.isDump(raw, 1) ? M.dataOf(raw) : null;
      if ((raw[0] & 0xf0) !== 0xb0) return null;
      const next = Uint8Array.from(d);
      return X.takeFromUnit(next, raw[0] & 15, raw[1], raw[2]) ? next : null;
    },
    sendAll: { label: 'Send kit', build: (d) => [M.kitDump(d)] },
    toSyx: (d) => [M.kitDump(d)], fromSyx: (msgs) => { const m = msgs.find((b) => M.isDump(b, 1)); return m ? M.dataOf(m) : null; },
    slots: {
      label: 'Kits', banks: BANKS, count: BANK, slotLabel: (b, i) => three(placeIn(b, i)),
      names: (b, ctx) => namesOf(stateOf(ctx).kits, b, kitWord), namesOnOpen: false, name: kitWord,
      scanBank: async (api, b, onName) => {
        if (Number(b)) throw new Error(`Only kits 000-015 come at once. Edit reads one of the others.`);
        (await readFirst(api, 1, 'DumpAllKits', stateOf(api.g).kits, 'kit')).forEach((d, i) => onName(i, kitWord(d)));
      },
      scanNote: `For kits 000-015. On the ${NAME}: ${press('DumpAllKits')}.${kitsNote}`,
      note: `Edit selects the kit; then on the unit: ${press('DumpKit')}. In Single Mode. Store writes it into the unit's memory; Shift/Cancel and Step 1 there keeps it for good.`,
      fetch: async (api, b, i) => {
        const n = placeIn(b, i), [d] = await listen(api, 1, 'DumpKit', { first: [selectKit(n)], label: `Kit ${three(n)}` });
        stateOf(api.g).kits.set(n, Uint8Array.from(d));
        changed(api.g, 'kit');
        return d;
      },
      recall: (b, i) => [selectKit(placeIn(b, i))],
      storeQuestion: (b, i, ctx) => { const n = placeIn(b, i), d = stateOf(ctx).kits.get(n); return `Store this kit as ${three(n)}${d ? `, in place of "${kitWord(d)}"` : ''}? ${KEEP_KITS}`; },
      store: (b, i, ctx, d) => { const n = placeIn(b, i); stateOf(ctx).kits.set(n, Uint8Array.from(d)); return [selectKit(n), M.kitDump(d), STORE_KIT]; },
    },
    generator: { exclude: ['Input', 'Volume'] },
    toCommon, fromCommon,
  };

  // ------------------------------------------------------------------ sixteen kits
  const KITBANK = M.KIT * BANK;
  const kitOf = (d, i) => d.subarray(i * M.KIT, (i + 1) * M.KIT);
  const bankOf = (list) => { const d = new Uint8Array(KITBANK); upTo(BANK).forEach((i) => d.set(list[i] ?? M.initKit(), i * M.KIT)); return d; };
  const bankWord = (d) => { const n = new Set(upTo(BANK).map((i) => kitWord(kitOf(d, i)))); return `${[...n].slice(0, 3).join(', ')}${n.size > 3 ? ' ...' : ''}`; };
  const kitbank = {
    key: 'kitbank', page: '16 kits', icon: '▤', label: 'Bank of 16 kits', size: KITBANK, init: () => bankOf([]), autoLoad: false, notLive: true, cols: 4, name: bankWord, category: () => 'none',
    params: upTo(BANK).map((i) => ({ key: `kit${i}`, label: `Kit ${i + 1}`, group: 'Kits', readOnly: true, offset: i * M.KIT, size: 1, get: () => 0, set: () => {}, options: [[0, '']], dynamic: (d) => ({ options: [[0, kitWord(kitOf(d, i))]] }) })),
    note: `Sixteen kits in one piece, to save in the Branch Library and to put back. Reading brings kits 000-015: on the ${NAME}, ${press('DumpAllKits')}.${kitsNote}`,
    fetch: async (api) => bankOf(await readFirst(api, 1, 'DumpAllKits', stateOf(api.g).kits, 'kit')), fetchOnOpen: false,
    slots: {
      label: 'Banks of kits', banks: [[0, 'Kits 000-127']], count: M.KITS / BANK, slotLabel: (_b, i) => BANKS[i][1], namesOnOpen: false, name: bankWord,
      storeQuestion: (_b, i) => `Store these sixteen kits as ${BANKS[i][1].slice(5)}, in place of what is there? ${KEEP_KITS}`,
      store: (_b, i, ctx, d) => upTo(BANK).flatMap((k) => { const n = i * BANK + k, one = Uint8Array.from(kitOf(d, k)); stateOf(ctx).kits.set(n, one); return [selectKit(n), M.kitDump(one), STORE_KIT]; }),
    },
    toSyx: (d) => upTo(BANK).map((i) => M.kitDump(kitOf(d, i))),
    fromSyx: (msgs) => { const list = msgs.filter((m) => M.isDump(m, 1)); return list.length === BANK ? bankOf(list.map(M.dataOf)) : null; },
    ...native('kitbank', bankWord, KITBANK, () => bankOf([]), 'Banks of another model (take their kits one by one)'),
  };

  // ------------------------------------------------------------------ a pattern
  const patternAt = (st, n) => st.kept.get(n) ?? st.patterns.get(n) ?? M.initPattern();
  const known = (st, n) => st.kept.has(n) || st.patterns.has(n);
  const patternName = (n) => `Bank ${(n >> 4) + 1}, ${String((n & 15) + 1).padStart(2, '0')}`;
  const patternWordAt = (st, n) => (known(st, n) ? `${G.patternWord(patternAt(st, n))}${st.kept.has(n) ? ' (not sent)' : ''}` : '');
  /**
   * A program change chooses the pattern but, with the sequencer stopped, not its bank: the OS then loads from the bank the Bank
   * key chose. So the user sets the bank first. (Running, the bank changes too, at the end of the pattern.)
   */
  async function onBank(api, n) {
    const st = stateOf(api.g), b = n >> 4;
    if (st.bank !== b && !(await api.confirm(`Bank ${b + 1}`, `Stop the sequencer, then press Bank on the ${NAME} until only Bank LED ${b + 1} is lit. No message can select the bank.`, 'Done'))) return false;
    st.bank = b;
    api.g.transport?.sim?.bank?.(b); // demo mode: pressed at once
    return true;
  }
  const readPattern = async (api, n, keepEdits = false) => {
    if (!(await onBank(api, n))) throw new Error('Not read.');
    const [d] = await listen(api, 2, 'DumpSeq', { first: [selectPattern(n)], label: `${patternName(n)}, Bank LED ${(n >> 4) + 1} lit` }), st = stateOf(api.g);
    st.patterns.set(n, Uint8Array.from(d)); if (!keepEdits) st.kept.delete(n);
    changed(api.g, 'pattern');
    return d;
  };
  /** The sixteen patterns of a bank, for units without a working DumpAllSeq: chosen from here, each sent by a press there. */
  const readOneByOne = async (api, b, onEach) => { for (let i = 0; i < BANK; i++) { const d = await readPattern(api, placeIn(b, i), true); onEach?.(i, d); } };
  /** Send kept patterns, each into the edit buffer after choosing its place; storing is done on the panel. -> [text] to show. */
  async function sendPatterns(api, list = [...stateOf(api.g).kept.keys()].sort((a, b) => a - b)) {
    const { g } = api, st = stateOf(g);
    if (!list.length) { api.toast('No changes to send.', 'info', 2500); return []; }
    for (const [k, n] of list.entries()) {
      const word = `${patternName(n)}${list.length > 1 ? ` (${k + 1} of ${list.length})` : ''}`;
      if (!(await api.confirm(`Send ${word}`, `It replaces the pattern that plays, in the edit buffer. Stop the sequencer first.`, 'Send')) || !(await onBank(api, n))) return ['Not sent. The changes are kept here.'];
      const d = Uint8Array.from(patternAt(st, n));
      await g.client.send(Uint8Array.from(selectPattern(n)));
      await g.client.send(M.patternDump(d));
      await sleep(g.transport?.sim ? 20 : 1700);
      if (!(await api.confirm(`Store ${word}`, `Now on the ${NAME}: ${STORE_PATTERN}. If its LEDs do not show ${patternName(n)}, turn the Data wheel to it before Enter. No message can do that. Without it the pattern is gone when another one is selected.`, 'Stored'))) return ['Sent, not stored. The changes are kept here.'];
      st.patterns.set(n, d); st.kept.delete(n);
      changed(g, 'pattern');
    }
    return [];
  }
  const sendAction = async (api) => { const said = await sendPatterns(api); if (said.length) api.toast(said[0], 'warn', 6000); api.refresh?.(); };
  const pattern = {
    key: 'pattern', page: 'Pattern steps', icon: '♫', label: 'Pattern steps', size: M.PATTERN, init: M.initPattern, autoLoad: false, notLive: true,
    params: X.PATTERN_PARAMS, sections: X.PATTERN_SECTIONS, layout: X.PATTERN_LAYOUT, groupInfo: X.PATTERN_INFO, cols: 1,
    name: () => '', category: () => 'none',
    note: `Everything of a pattern a message carries. Send pattern plays it at once on the ${NAME}, in place of the one selected there; there ${STORE_PATTERN} to keep it.`,
    receive: (raw) => (M.isDump(raw, 2) ? M.dataOf(raw) : null),
    sendAll: { label: 'Send pattern', build: (d) => [M.patternDump(d)] },
    toSyx: (d) => [M.patternDump(d)], fromSyx: (msgs) => { const m = msgs.find((b) => M.isDump(b, 2)); return m ? M.dataOf(m) : null; },
    actions: [{ label: 'Send changes', title: 'Send every stored change, one pattern after the other', run: sendAction }],
    slots: {
      label: 'Patterns', banks: PATTERN_BANKS, count: BANK, slotLabel: (_b, i) => String(i + 1).padStart(2, '0'),
      names: (b, ctx) => { const st = stateOf(ctx), list = upTo(BANK).map((i) => patternWordAt(st, placeIn(b, i))); return list.some(Boolean) ? list : null; }, namesOnOpen: false, name: G.patternWord,
      scanBank: async (api, b, onName) => {
        if (!seqAll) { await readOneByOne(api, b, (i, d) => onName(i, G.patternWord(d))); return; }
        if (Number(b)) throw new Error('Only bank 1 comes at once. Edit reads one pattern of the others.');
        (await readFirst(api, 2, 'DumpAllSeq', stateOf(api.g).patterns, 'pattern')).forEach((d, i) => onName(i, G.patternWord(d)));
      },
      scanNote: seqAll ? `For bank 1. On the ${NAME}: ${press('DumpAllSeq')}.` : `One pattern after the other. On the ${NAME}, sixteen times: ${press('DumpSeq')}. Its DumpAllSeq does not send them all.`,
      note: `Edit asks for the bank, selects the pattern, then on the unit: ${press('DumpSeq')}. Patterns have no names: the list shows the length and the hits.`,
      fetch: async (api, b, i) => { const st = stateOf(api.g), n = placeIn(b, i); return Uint8Array.from(st.kept.has(n) ? st.kept.get(n) : await readPattern(api, n)); },
      recall: (b, i) => [selectPattern(placeIn(b, i))],
      storeQuestion: (b, i) => `Put these steps into ${patternName(placeIn(b, i))}? They stay in the editor until Send changes.`,
      store: (b, i, ctx, d) => { const st = stateOf(ctx); st.kept.set(placeIn(b, i), Uint8Array.from(d)); if (st.g) changed(st.g, 'pattern'); return null; },
    },
    ...native('pattern', G.patternWord, M.PATTERN, M.initPattern, 'Patterns of another model: their notes come as a MIDI file on the Pattern page'),
  };

  // ------------------------------------------------------------------ the instruments: channels, mutes, kits in Multi Mode
  const KIT_NONE = 128;
  const parts = {
    key: 'parts', page: 'Mutes', icon: '⇶', label: 'Instruments', size: 22, init: () => Uint8Array.from({ length: 22 }, (_, i) => (i < 11 ? 0 : KIT_NONE)), autoLoad: false, mainlib: false, cols: 3, name: () => '',
    params: INSTRUMENTS.flatMap(({ key, label }, i) => [
      { section: key, group: label, key: `${key}.mute`, label: 'Mute', offset: i, options: [[0, 'off'], [1, 'on']], control: 'switch', send: (v) => [[0xbf, 93, i * 2 + v]] },
      { section: key, group: label, key: `${key}.kit`, label: 'Kit', offset: 11 + i, options: [[KIT_NONE, '- (as on the unit)'], ...upTo(M.KITS).map((n) => [n, three(n)])], dynamic: (_d, ctx) => ({ options: [[KIT_NONE, '- (as on the unit)'], ...upTo(M.KITS).map((n) => [n, X.kitText(ctx, n)])] }), help: 'Multi Mode only: the instrument as in this kit', send: (v) => (v < M.KITS ? [[0xc0 | i, v]] : []) },
      { section: key, group: label, key: `${key}.channel`, label: 'MIDI channel', offset: 0, readOnly: true, get: () => i, set: () => {}, options: [[i, String(i + 1)]], help: 'Fixed' },
    ]),
    layout: INSTRUMENTS.map(({ label }) => ({ group: label })),
    note: `Live, and not told by the ${NAME}: it starts here with nothing muted.`,
    multi: {
      page: 'MIDI channels', label: 'Instruments', count: 11, section: (i) => INSTRUMENTS[i].key, partLabel: (i) => INSTRUMENTS[i].label,
      on: (i, d) => !d[i],
      columns: [{ label: 'MIDI channel', params: ['MIDI channel'], role: 'channel' }, { label: 'Kit (Multi Mode)', params: ['Kit'], role: 'patch' }, { label: 'Mute', params: ['Mute'] }],
      note: 'The channels are fixed. Notes 36-97 play an instrument at a pitch, 36 at its own. Channel 16 plays them all, four notes each from 36.',
    },
  };

  // ------------------------------------------------------------------ the groove page
  let shown = null; // the pickers get no api: the state of the device whose page is open
  const openState = (api) => { shown = stateOf(api.g); shown.g = api.g; return shown; };
  const openPattern = (st, n) => { st.place = n; return G.patternModel(patternAt(st, n)); };
  const LOST = [['dropped', 'on a step that holds one already'], ['beyond', 'past the Last Step of their track (Pattern steps)'], ['foreign', 'outside the notes it has']];
  const groove = {
    pages: ['pattern'], ppq: M.TICKS,
    parts: G.patternModel(M.initPattern()).parts,
    kits: () => G.KIT, kitsLocal: true,
    audition: (part, note, vel) => (part?.key === 'D' ? [[0x90 | G.MAP_CHANNEL, note, vel], [0x80 | G.MAP_CHANNEL, note, 0]] : []),
    patterns: {
      label: 'Pattern', banks: PATTERN_BANKS, count: BANK,
      slotLabel: (b, i) => `${String(i + 1).padStart(2, '0')} ${shown ? patternWordAt(shown, placeIn(b, i)) : ''}`.trim(),
      empty: () => G.patternModel(M.initPattern()),
      open: (api, b, i) => openPattern(openState(api), placeIn(b, i)),
      read: async (api, b, i) => { const st = openState(api), n = placeIn(b, i); await readPattern(api, n); return openPattern(st, n); },
      writable: () => true,
      keep: (api, b, i, p) => {
        const st = openState(api), n = placeIn(b, i), r = G.patternBytes(p, patternAt(st, n));
        if (st.patterns.has(n) && M.same(st.patterns.get(n), r.d)) st.kept.delete(n); else st.kept.set(n, r.d);
        const word = LOST.filter(([k]) => r[k]).map(([k, t]) => `${r[k]} ${t}`).join(', ');
        if (word && word !== st.said) api.toast(`Not kept: ${word}.`, 'warn', 5000);
        st.said = word;
      },
      itemKey: (b, i) => `patterns:${placeIn(b, i)}`,
      write: async (api, b, i, p) => { groove.patterns.keep(api, b, i, p); return stateOf(api.g).kept.has(placeIn(b, i)) ? sendPatterns(api, [placeIn(b, i)]) : []; },
      grids: G.gridsOf(), lengthTicks: true, lengths: G.lengthsOf,
      limits: { grid: 1, length: M.STEPS * 16, maxEvents: M.STEPS * M.TRACKS, velocity: [1, 127] },
      getTitle: () => `Choose this pattern on the ${NAME} and wait until it is sent there: ${press('DumpSeq')}`,
      note: `A hit goes to the nearest step; loud hits (96 and up) are accents. The length is that of the longest track. Pitch, Roll/Flam, Shuffle, ${LOCK}s and each track's Last Step: Pattern steps.`,
    },
    transport: {
      tempo: { min: 30, max: 300, step: 1 }, clock: 'always', start: () => [[0xfa]], stop: () => [[0xfc]], cont: () => [[0xfb]],
      unitNote: `The ${NAME} plays the pattern it has in its edit buffer. It follows the editor's clock when it is started from here.`,
    },
    preview: { label: 'Editor plays', note: `The hits as notes to the ${NAME}, with the kit it has now. Pitch, Roll/Flam, Shuffle and ${LOCK}s are not played.`, prepare: async (api) => { openState(api); return false; }, channel: () => G.MAP_CHANNEL },
    batch: {
      pending: (api) => [...stateOf(api.g).kept].sort((a, b) => a[0] - b[0]).map(([n, d]) => ({ key: `patterns:${n}`, label: patternName(n), name: G.patternWord(d) })),
      send: sendPatterns,
      refresh: async (api) => { const st = openState(api); if (seqAll) await readFirst(api, 2, 'DumpAllSeq', st.patterns, 'pattern'); else await readOneByOne(api, st.place >> 4); return st; },
      age: () => null,
      empty: (api) => (stateOf(api.g).patterns.size ? null : `Not read yet: Get reads one pattern, Get all the sixteen of ${seqAll ? 'bank 1. Both are' : 'the bank, each'} started on the ${NAME}.`),
      note: `One pattern after the other: sent, then stored by you on the ${NAME}.`,
    },
  };

  // ------------------------------------------------------------------ monitor text, library
  const describe = (raw) => {
    if (!M.isOurs(raw)) return null;
    if (M.isDump(raw, 1)) return `${NAME} kit "${kitWord(M.dataOf(raw))}"`;
    if (M.isDump(raw, 2)) return `${NAME} pattern, ${G.patternWord(M.dataOf(raw))}`;
    return `${NAME} ${raw[2] === 0x7f ? 'OS update' : { 1: 'kit, incomplete', 2: 'pattern, incomplete', 3: 'sample' }[M.typeOf(raw)] ?? 'SysEx'}`;
  };
  const libraryItems = (msgs) => {
    const own = msgs.filter(M.isOurs), kits = own.filter((m) => M.isDump(m, 1)), items = [];
    if (kits.length === BANK) { const d = kitbank.fromSyx(kits); items.push({ key: 'bank', label: '16 kits', name: bankWord(d), object: 'kitbank', data: d, msgs: kits }); }
    let k = 0, p = 0;
    own.forEach((raw, m) => {
      if (M.isDump(raw, 1)) { const d = M.dataOf(raw); items.push({ key: `m${m}`, label: kits.length > 1 ? `Kit ${three(k)}` : 'Kit', name: kitWord(d), object: 'kit', data: d, msgs: [raw] }); k++; } else if (M.isDump(raw, 2)) { const d = M.dataOf(raw); items.push({ key: `m${m}`, label: `Pattern ${String(p + 1).padStart(2, '0')}`, name: G.patternWord(d), object: 'pattern', data: d, msgs: [raw] }); p++; } else items.push({ key: `x${m}`, label: describe(raw).slice(NAME.length + 1), name: '', object: null, msgs: [raw] });
    });
    return items;
  };

  const def = {
    coverage,
    sysex: { manufacturer: [0x31] },
    deviceId: false, identity: false, // no number in its messages, no answer to an identity request; the channels are fixed
    unitSetup: [
      { name: 'DumpKit, DumpSeq', value: 'when the editor asks', required: true, where: 'BPM/MIDI, cursor right to the third page, Enter', need: 'reading kits and patterns.', more: `The unit cannot be asked for them. DumpAllKits sends kits 000-015${seqAll ? ', DumpAllSeq the patterns of bank 1' : '. DumpAllSeq is not used: it does not send all patterns'}.` },
      { name: 'RxTrig', value: 'on', where: 'BPM/MIDI, second page', need: 'playing the drums from the editor.' },
      { name: 'TxCC', value: 'on', where: 'BPM/MIDI, second page', need: 'seeing the unit\'s knobs move here.', more: 'The effects and pan knobs, FM3-4 and the accents are not sent by the unit.' },
      { name: 'Single Mode', value: 'chosen', where: 'Shift/Cancel and Step 14', need: 'selecting and storing kits from the editor.', more: 'In Multi Mode a kit is stored to the places the multi kit points to.' },
      { name: 'SEQ', value: 'lit', need: `hearing the steps' Pitch and ${LOCK}s.` },
    ],
    describe, recognise: (raw) => M.isDump(raw), isOwn: M.isOurs, isRequest: () => false,
    // a sample or an OS in a file: they are written to flash and are not this editor's business
    skipOnSend: (raw) => (M.isOurs(raw) && !M.isDump(raw) ? 'only kits and patterns are sent' : null),
    simulate, libraryItems, groove,
    objects: [kit, pattern, parts, kitbank],
    panelDump: seqAll
      ? { text: `${press('DumpAllKits')}; when it is finished, DumpAllSeq. That is kits 000-015 and the patterns of bank 1: all it sends at once`, quiet: 20000, expect: 32 }
      : { text: `${press('DumpAllKits')}. That is kits 000-015: all it sends at once. Patterns are read on their own page`, quiet: 20000, expect: 16 },
    gapAfter: (b) => (b[0] === 0xf0 ? 60 : 0),
    midiNotes: [
      'Channels: 1 Kick Drum, 2 MBrane, 3 Closed HH, 4 Open HH, 5 Clap, 6 Rim, 7 Crash, 8 Ride, 9 X1, 10 X2, 11 FM, 12 kits, 13 multi kits, 14 patterns, 16 key map, effects and pans.',
      'A program change on channel 14 selects a pattern: at the end of the pattern when running, at once when stopped, but then in the bank selected with the Bank key.',
      'Where a controller would not store the exact value, the editor sends the whole kit (a quarter of a second over DIN).',
    ],
  };
  def._test = { stateOf, kit, kitbank, pattern, parts, groove, listen, sendPatterns, libraryItems, simulate };
  return def;
}
