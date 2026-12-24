// The editor of the JoMoX XBase 999 (OS 1.45) and XBase 888 (OS 1.13): drum machines with analog kick, snare and toms and
// sampled cymbals, 256 kits, 64 patterns whose steps each keep their own sounds. From their OS (PIC17C7xx), run in an
// emulator (tools/jomox/xbase999.mjs); docs/devices/jomox-xbase999.md.
//
// Over MIDI: notes, controllers (nearly every setting of the kit that plays), program changes (kits, patterns), storing the
// kit, clock, and one SysEx message, a bank of memory (jomox-xbase999-memory.js). The unit takes a bank only after Midi,
// Bload, Enter. So patterns, and what of a kit has no controller, are kept in the editor's copy and go back a bank at a
// time. Songs are not in a bank: nothing reaches them.
import * as M from './jomox-xbase999-memory.js';
import * as G from './jomox-xbase999-groove.js';
import { xbaseParams } from './jomox-xbase999-params.js';
import { translator } from './jomox-xbase999-translate.js';
import { simulate as simulateUnit, PRODUCT } from './jomox-xbase999-sim.js';

const { stateOf } = M;
const SECONDS = 42;
export const DUMP_STEPS = 'press Midi, move the cursor to Bdump, press Enter';
export const LOAD_STEPS = 'press Midi, move the cursor to Bload, press Enter: BloadRDY shows';
const HERE = 'It stays in the editor until Send changes.';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const upTo = (n) => Array.from({ length: n }, (_, i) => i);
const BANKS = upTo(M.BANKS).map((b) => [b, `Bank ${b + 1} (${M.three(b * 16 + 1)}-${M.three(b * 16 + 16)})`]);
const bankName = (n) => `Bank ${n + 1}`;

export function xbaseEditor({ unit, OS }) {
  const NAME = `XBase ${unit}`, product = PRODUCT[unit], X = xbaseParams(unit), T = translator(unit);
  const itemAt = (st, what, i) => M.itemAt(st, what, i, unit), initKit = () => M.initKit(unit), initPattern = () => M.initPattern(unit);
  const isDump = (raw) => M.isDump(raw, product), isOwn = (raw) => M.isOurs(raw, product);
  const channelOf = (ctx) => (ctx?.channel ?? 0) & 15;

  // ---------------------------------------------------------------- a bank of memory: read, change, send
  function listen(api, n, note) {
    const st = stateOf(api.g);
    if (st.waiting) return st.waiting.n === n ? st.waiting.job : st.waiting.job.catch(() => {}).then(() => listen(api, n, note));
    const job = hear(api, n, note).finally(() => { st.waiting = null; });
    st.waiting = { n, job };
    return job;
  }
  function hear(api, n, note = '', first = 180000) {
    const { g } = api, tr = g.transport, ch = channelOf(g.ctx);
    if (!tr?.on) return Promise.reject(new Error('No MIDI input is open.'));
    api.toast(`${bankName(n)}${note}: the ${NAME} sends for ${SECONDS} seconds. If nothing starts, on the stopped unit: ${DUMP_STEPS}.`, 'info', 20000);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { off?.(); reject(new Error(`Nothing arrived. On the ${NAME}: ${DUMP_STEPS}.`)); }, first);
      const off = tr.on('sysex', (raw) => {
        if (!M.isBank(raw, product)) return;
        clearTimeout(timer); off?.();
        if (!isDump(raw)) { reject(new Error(`${bankName(n)} arrived incomplete. Nothing was changed. Read it again.`)); return; }
        resolve(M.bankOf(raw));
      });
      // the bank that is sent is the one the chosen pattern is in
      (async () => { for (const m of [...M.selectPattern(n * 16, ch), M.request(product, ch)]) await g.client.send(Uint8Array.from(m)); })().catch((err) => { clearTimeout(timer); off?.(); reject(err); });
    });
  }
  const EMPTY = initPattern(), START_KIT = initKit();
  const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
  const patternsIn = (d) => d.subarray(M.PATTERN_AREA, M.PATTERN_AREA + M.BANK * M.PATTERN);
  const anyPattern = (d) => upTo(M.BANK).some((i) => G.holds(M.partFrom(d, 'patterns', i)));
  /** The known bank whose patterns these are, when they were to be those of bank n; else -1. */
  const twinOf = (st, n, d) => (anyPattern(d) ? st.banks.findIndex((b, i) => i !== n && b && same(patternsIn(b), patternsIn(d))) : -1);
  const redraw = (g) => { g.emit?.('groove-batch', { reload: true }); ['kit', 'pattern'].forEach((k) => g.emit?.('names', k)); };
  function take(g, n, d) {
    const st = stateOf(g);
    st.g = g; st.banks[n] = d; st.at = Date.now();
    M.settle(st);
    if (!n) { const s = M.settingsOf(d); g.setObjectData?.('global', s); if (!g.loadedKeys?.has('mix')) g.setObjectData?.('mix', X.mixFrom(s, g.objectData?.mix ?? X.initMix())); }
    if (st.banks.every(Boolean)) g.setObjectData?.('memory', M.memoryOf(st.banks, unit));
    redraw(g);
    return st;
  }
  /** Bank n as the unit sends it. Its message is not known to say for sure which bank it is: patterns that are another bank's are asked about. */
  async function fetchBank(api, n, note) {
    const d = await listen(api, n, note), twin = twinOf(stateOf(api.g), n, d);
    if (twin >= 0 && !(await api.confirm('The same patterns', `Bank ${n + 1} arrived with the patterns of bank ${twin + 1}. Take them as bank ${n + 1} only if both banks really hold the same. If not, cancel, choose pattern ${M.three(n * 16 + 1)} on the ${NAME} and read again.`, 'They are the same'))) throw new Error(`Bank ${n + 1} was not read. Nothing was changed.`);
    return d;
  }
  /** Read bank n; the changes not sent stay on top. */
  const readBank = async (api, n, note) => take(api.g, n, await fetchBank(api, n, note));
  async function readAll(api) {
    const { g } = api;
    try { for (const n of upTo(M.BANKS)) { g.setBusy?.(1, `Reading ${bankName(n).toLowerCase()} of 4`); await readBank(api, n, ' of 4'); } } finally { g.setBusy?.(0); }
    return stateOf(g);
  }
  const need = async (api, n) => { const st = stateOf(api.g); st.g = api.g; return st.banks[n] ? st : readBank(api, n); };

  /**
   * The one way a bank is stored: read it (nothing is sent when that fails), put in what changed, send it once the unit
   * waits for it. change(n, bank read) -> bank. A bank that would not change is not sent.
   * -> { diff, checked, sent }, or null when it was cancelled before anything was sent.
   */
  async function rewrite(api, { title, text, button, banks, change }) {
    const { g } = api, st = stateOf(g), diff = [], sent = []; let checked = true;
    const size = banks.length > 1 ? `${banks.length} banks, one after the other. For each the` : 'The';
    if (!(await api.confirm(title, `${text} ${size} ${NAME} first sends the bank (${SECONDS} seconds), then takes the new one (${SECONDS} seconds). Stop its sequencer before.`, button))) return null;
    try {
      for (const n of banks) {
        g.setBusy?.(1, `Reading ${bankName(n).toLowerCase()}`);
        const now = await fetchBank(api, n), next = change(n, now);
        if (same(now, next)) { M.clearEdits(st, n); take(g, n, now); continue; }
        for (const m of M.selectPattern(n * 16, channelOf(g.ctx))) await g.client.send(Uint8Array.from(m));
        if (!(await api.confirm(`Now the way back: ${bankName(n).toLowerCase()}`, `On the ${NAME} ${LOAD_STEPS}. Then choose Send, and leave it alone for ${SECONDS} seconds.`, 'Send'))) { take(g, n, now); return sent.length ? { diff, checked, sent } : null; }
        st.before[n] = now;
        g.setBusy?.(1, `Sending ${bankName(n).toLowerCase()} to the ${NAME}: do not touch it`);
        const bytes = M.dumpOf(next, product, n, channelOf(g.ctx));
        await g.client.send(bytes);
        await sleep(g.transport?.sim ? 50 : bytes.length * 0.32 + 1500);
        sent.push(n);
        let copy = next, wrong = [];
        if (await api.confirm('Check it?', `Sent. Check reads ${bankName(n).toLowerCase()} back (${SECONDS} seconds) and compares it.`, 'Check')) { copy = await listen(api, n); wrong = M.differences(n, next, copy); } else checked = false;
        diff.push(...wrong);
        if (!wrong.length) M.clearEdits(st, n);
        take(g, n, copy);
      }
      return { diff, checked, sent };
    } finally { g.setBusy?.(0); }
  }
  const outcome = (r) => (r.diff.length ? [`Read back different: ${r.diff.slice(0, 8).join(', ')}${r.diff.length > 8 ? ` and ${r.diff.length - 8} more` : ''}. The changes are kept here.`] : []);
  const said = (r, good) => (r.diff.length ? outcome(r)[0] : !r.sent.length ? `The ${NAME} already holds this.` : r.checked ? good : 'Sent, not read back.');
  const kitWord = (d) => M.nameOf(d) || '--';
  const pending = (api) => M.pendingItems(stateOf(api.g), (what, b) => (what === 'patterns' ? G.patternWord(b) : kitWord(b)));
  async function sendChanges(api) {
    const list = pending(api), st = stateOf(api.g);
    if (!list.length) { api.toast('No changes to send.', 'info', 2500); return null; }
    const r = await rewrite(api, { title: `Send to the ${NAME}`, text: `${list.length} change${list.length === 1 ? '' : 's'}: ${list.slice(0, 6).map((x) => x.label).join(', ')}${list.length > 6 ? '...' : ''}. Everything else on it stays.`, button: 'Continue', banks: M.changedBanks(st), change: (n, now) => M.merged(st, n, now) });
    if (!r) return null;
    if (!r.diff.length) api.toast(said(r, 'Sent and read back: the same.'), 'good', 3000);
    return outcome(r);
  }
  /** sendChanges for an object page: a difference is shown. */
  const sendAction = async (api) => { const lines = await sendChanges(api); if (lines?.length) api.toast(lines[0], 'warn', 9000); api.refresh(); };
  const SEND = { label: 'Send changes', title: `Read each changed bank of the ${NAME}, put in every change made here and on the other pages, send it back`, run: sendAction };
  /** Keep a part in the copy, and say so on the pages. */
  function keep(st, what, i, d) { M.keep(st, what, i, d); if (st.g) redraw(st.g); }
  const names = (st, what, list, word) => (list.some((i) => M.isKnown(st, what, i)) ? list.map((i) => (M.isKnown(st, what, i) ? `${word(itemAt(st, what, i))}${st[what].has(i) ? ' (not sent)' : ''}` : '')) : null);

  // ---------------------------------------------------------------- the kit
  const HALF = 128, kitOf = (b, i) => Number(b) * HALF + i;
  const kit = {
    key: 'kit', page: 'Kit', icon: '▦', label: 'Kit', size: M.REC, init: initKit, autoLoad: false, params: X.KIT_PARAMS, sections: X.KIT_SECTIONS, layout: X.KIT_LAYOUT, groupInfo: X.KIT_INFO, cols: 2,
    name: M.nameOf, category: () => 'none', patchKinds: ['rhythm'],
    nameField: { length: 8, get: M.nameOf, set: M.setName, help: 'Kept by Store and Send changes: no controller carries the name' },
    note: `Heard live in PERF mode. The ${NAME} never says how its knobs stand: read a kit under Kits first. What a control's tooltip says has no controller is heard after Store and Send changes.`,
    receive: (raw, d, ctx) => {
      if ((raw[0] & 0xf0) !== 0xb0 || (raw[0] & 15) !== channelOf(ctx)) return null;
      const next = Uint8Array.from(d);
      return X.applyController(next, raw[1], raw[2]) ? next : null;
    },
    sendAll: { label: 'Send kit', build: (d, ctx) => X.controllers(d, ctx) },
    actions: [SEND],
    slots: {
      label: 'Kits', banks: [[0, 'Kits 000-127'], [1, 'Kits 128-255']], count: HALF, slotLabel: (b, i) => M.three(kitOf(b, i)),
      names: (b, ctx) => names(stateOf(ctx), 'kits', upTo(HALF).map((i) => kitOf(b, i)), kitWord), namesOnOpen: false, name: kitWord,
      scanBank: async (api, b, onName) => { const st = await readBank(api, 0); upTo(HALF).forEach((i) => onName(i, kitWord(itemAt(st, 'kits', kitOf(b, i))))); },
      scanNote: `Reads bank 1 of the ${NAME}: ${SECONDS} seconds, stopped. If nothing starts, ${DUMP_STEPS}.`,
      note: `Edit chooses the kit on the ${NAME} too. Store writes it there at once; what has no controller (the name, Velocity${unit === 888 ? ', Pitch Envelope, Metal Noise' : ', Gain'}, half steps) follows with Send changes.`,
      fetch: async (api, b, i) => {
        const n = kitOf(b, i), st = await need(api, 0), d = Uint8Array.from(itemAt(st, 'kits', n));
        api.send([...M.selectKit(n, channelOf(api.g.ctx)), ...(st.kits.has(n) ? X.controllers(d, api.g.ctx) : [])]);
        return d;
      },
      recall: (b, i, ctx) => M.selectKit(kitOf(b, i), channelOf(ctx)),
      storeQuestion: (b, i, ctx) => { const st = stateOf(ctx), n = kitOf(b, i); return `Store this kit as ${M.three(n)}${M.isKnown(st, 'kits', n) ? `, in place of "${kitWord(itemAt(st, 'kits', n))}"` : ''}? The name and what else has no controller follow with Send changes.`; },
      store: (b, i, ctx, d) => {
        const st = stateOf(ctx), n = kitOf(b, i), out = X.controllers(d, ctx);
        if (st.banks[0]) { const now = M.partFrom(st.banks[0], 'kits', n); out.forEach((m) => X.applyController(now, m[1], m[2])); st.banks[0].set(now, n * M.REC); } // as the unit has it now
        keep(st, 'kits', n, d);
        return [...M.selectKit(n, channelOf(ctx)), ...out, [0xb0 | channelOf(ctx), 62, 64]];
      },
    },
    generator: true,
    toCommon: T.toCommon, fromCommon: T.fromCommon,
  };

  // ---------------------------------------------------------------- a pattern's steps, each with its own sounds
  async function kitIntoSteps(api) {
    const from = api.g.loadedKeys?.has('kit') ? api.g.objectData?.kit : null;
    if (!from) { api.toast('Read a kit on the Kit page first.', 'info', 4000); return; }
    if (!(await api.confirm('Kit into all steps', `The sounds of the Kit page ("${kitWord(from)}") replace those of all 16 steps here. What the steps play stays.`, 'Copy'))) return;
    const d = Uint8Array.from(api.data);
    for (let k = 0; k < M.STEPS; k++) M.kitIntoStep(d, k, from, unit);
    api.g.setObjectData('pattern', d);
    api.refresh();
  }
  const placeIn = (b, i) => Number(b) * M.BANK + i;
  const pattern = {
    key: 'pattern', page: 'Pattern steps', icon: '♫', label: 'Pattern steps', size: M.PATTERN, init: initPattern, autoLoad: false, notLive: true,
    params: X.PATTERN_PARAMS, sections: X.PATTERN_SECTIONS, layout: X.PATTERN_LAYOUT, groupInfo: X.PATTERN_INFO, cols: 2,
    name: () => '', category: () => 'none',
    note: 'Everything a pattern holds, 16 steps at a time. Edit a pattern from the list, Store it, then Send changes. The steps\' own sounds play in PATT mode.',
    actions: [{ label: 'Kit into all steps', title: 'Copy the Kit page\'s sounds into the 16 steps shown', run: kitIntoSteps }, SEND],
    slots: {
      label: 'Patterns', banks: BANKS, count: M.BANK, slotLabel: (b, i) => M.three(placeIn(b, i) + 1),
      names: (b, ctx) => names(stateOf(ctx), 'patterns', upTo(M.BANK).map((i) => placeIn(b, i)), G.patternWord), namesOnOpen: false, name: G.patternWord,
      scanBank: async (api, b, onName) => { const st = await readBank(api, Number(b)); upTo(M.BANK).forEach((i) => onName(i, G.patternWord(itemAt(st, 'patterns', placeIn(b, i))))); },
      scanNote: `Reads this bank of the ${NAME}: ${SECONDS} seconds, stopped. If nothing starts, ${DUMP_STEPS}.`,
      note: 'Patterns have no names: the list shows the length and the hits.',
      fetch: async (api, b, i) => Uint8Array.from(itemAt(await need(api, Number(b)), 'patterns', placeIn(b, i))),
      recall: (b, i, ctx) => M.selectPattern(placeIn(b, i), channelOf(ctx)),
      storeQuestion: (b, i) => `Put these steps into ${M.three(placeIn(b, i) + 1)}? ${HERE}`,
      store: (b, i, ctx, d) => { keep(stateOf(ctx), 'patterns', placeIn(b, i), d); return null; },
    },
    ...T.native('pattern', G.patternWord, M.PATTERN, initPattern, 'Patterns of another model: their notes come as a MIDI file on the Pattern page'),
  };

  // ---------------------------------------------------------------- the groove page
  let shown = null; // the pickers get no api: the state of the device whose page is open
  let drumCh = 0;
  const openState = (api) => { shown = stateOf(api.g); shown.g = api.g; drumCh = channelOf(api.g.ctx); return shown; };
  const tempoOf = (st) => { const v = st.banks[0]?.[M.SETTINGS + M.H(2)]; return v ? v + 38 : 120; };
  const openPattern = (st, n) => { st.place.patterns = n; return G.patternModel(itemAt(st, 'patterns', n), tempoOf(st)); };
  const LOST = [['dropped', 'on a step that holds one already'], ['second', 'of a Midi Track in part B, which plays those of part A'], ['foreign', 'outside the notes it has']];
  const groove = {
    pages: ['pattern'], ppq: M.TICKS,
    parts: G.patternModel(EMPTY).parts,
    kits: () => G.KIT, kitsLocal: true,
    audition: (part, note, vel, ctx) => (part?.key === 'D' ? [[0x90 | channelOf(ctx), note, vel], [0x80 | channelOf(ctx), note, 0]] : []),
    patterns: {
      label: 'Pattern', banks: BANKS, count: M.BANK,
      slotLabel: (b, i) => { const n = placeIn(b, i); return `${M.three(n + 1)} ${shown && M.isKnown(shown, 'patterns', n) ? G.patternWord(itemAt(shown, 'patterns', n)) : ''}`.trim(); },
      empty: () => G.patternModel(EMPTY),
      open: (api, b, i) => openPattern(openState(api), placeIn(b, i)),
      read: async (api, b, i) => { const st = openState(api), n = placeIn(b, i); await readBank(api, Number(b)); st.patterns.delete(n); return openPattern(st, n); },
      writable: () => true,
      keep: (api, b, i, p) => {
        const st = openState(api), n = placeIn(b, i), r = G.patternBytes(p, itemAt(st, 'patterns', n));
        M.keep(st, 'patterns', n, r.d);
        const word = LOST.filter(([k]) => r[k]).map(([k, t]) => `${r[k]} ${t}`).join(', ');
        if (word && word !== st.said) api.toast(`Not kept: ${word}.`, 'warn', 5000);
        st.said = word;
      },
      itemKey: (b, i) => `patterns:${placeIn(b, i)}`,
      write: async (api, b, i, p) => { groove.patterns.keep(api, b, i, p); return (await sendChanges(api)) ?? []; },
      grids: G.gridsOf(), lengthTicks: true, lengths: G.lengthsOf,
      limits: { grid: 1, length: 32 * 16, maxEvents: 32 * 10 + 16 * 4, velocity: [1, 127] },
      getTitle: () => `Read this bank of the ${NAME} again; this pattern as it is there`,
      note: 'A hit goes to the nearest step; loud hits (96 and up) are accents. Up to 16 steps the pattern is one part (FIX), longer it is A and then B (ALT); the Midi Tracks play the same in both. Each step\'s sounds, shuffle and Scale: Pattern steps. Songs are only on the unit: no message carries them.',
    },
    transport: {
      tempo: { min: 39, max: 293, step: 1 }, clock: 'always',
      start: (ctx) => [...M.selectPattern(stateOf(ctx).place.patterns, channelOf(ctx)), [0xfa]],
      stop: () => [[0xfc]], cont: () => [[0xfb]],
      unitNote: `The ${NAME} plays what it has stored, with Clock Source on MID.`,
    },
    preview: {
      label: 'Editor plays',
      note: `The drums as notes to the ${NAME} (Split Mode SM1), with the kit it has now. The steps' own sounds, their shuffle and the Midi Tracks are not played.`,
      prepare: async (api) => { openState(api); return false; },
      channel: (part) => (part.key === 'D' ? drumCh : null),
    },
    batch: {
      pending, send: sendChanges, refresh: readAll,
      age: (api) => { const st = stateOf(api.g), known = upTo(4).filter((n) => st.banks[n]); return known.length ? { text: `${known.length < 4 ? `Bank ${known.map((n) => n + 1).join(', ')}` : 'All banks'} read, last at ${new Date(st.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`, title: `The ${NAME} says nothing when its memory changes. Send reads a bank again first and keeps what changed there.` } : null; },
      empty: (api) => (stateOf(api.g).banks.some(Boolean) ? null : `Not read yet: Get reads the pattern's bank (${SECONDS} seconds), Get all all four (3 minutes).`),
      note: `For each changed bank: reads it, puts your changes in, sends it back: twice ${SECONDS} seconds.`,
    },
  };

  // ---------------------------------------------------------------- pans and mutes, settings, the whole memory
  const mix = {
    key: 'mix', page: X.FULL ? 'Pans, mutes' : 'Pans', icon: '↔', label: X.FULL ? 'Pans and mutes' : 'Pans', size: X.MIX_SIZE, init: X.initMix, autoLoad: false, params: X.MIX_PARAMS, layout: X.MIX_LAYOUT, cols: 4, name: () => '', mainlib: false,
    note: `The stereo mix, live. It belongs to no kit and the ${NAME} never says how it stands; reading bank 1 shows the pans kept there.`,
    receive: (raw, d, ctx) => {
      if ((raw[0] & 0xf0) !== 0xb0 || (raw[0] & 15) !== channelOf(ctx)) return null;
      const i = raw[1] - 33, next = Uint8Array.from(d);
      if (i >= 0 && i < X.PANNED.length) next[i] = raw[2]; else if (X.FULL && raw[1] === 93 && raw[2] >= 31 && raw[2] <= 48) next[X.PANNED.length + (raw[2] - 31 >> 1)] = raw[2] - 31 & 1; else return null;
      return same(next, d) ? null : next;
    },
    sendAll: { label: 'Send all', build: (d, ctx) => X.MIX_PARAMS.map((p) => p.send(d[p.offset], ctx)) },
  };
  const global = {
    key: 'global', page: 'Settings', icon: '⚙', label: 'Settings', size: M.SETTINGS_SIZE, init: M.initSettings, autoLoad: false, notLive: true, readOnly: true, mainlib: false,
    params: X.SETTINGS, layout: X.SETTINGS_LAYOUT, cols: 3, name: () => '',
    note: `As they were when bank 1 was read. They are set on the ${NAME} only.`,
    fetch: async (api) => { await readBank(api, 0); return api.g.objectData.global; }, fetchOnOpen: false,
  };
  const counts = (d) => ({ patterns: upTo(M.PATTERNS).filter((i) => G.holds(M.fromMemory(d, 'patterns', i))).length, kits: new Set(upTo(M.KITS).map((i) => String(M.fromMemory(d, 'kits', i)))).size });
  const memoryTitle = (d) => { const c = counts(d); return `${c.patterns} patterns, ${c.kits} kits`; };
  const fact = (key, label, of, help) => ({ key, label, help, group: 'Memory', readOnly: true, offset: 0, size: 1, get: () => 0, set: () => {}, options: [[0, '']], dynamic: (d) => ({ options: [[0, String(of(counts(d)))]] }) });
  async function replace(api, title, text, of, good) {
    const banks = upTo(4).filter((n) => of(n));
    if (!banks.length) { api.toast(`Nothing was sent to the ${NAME} since it was connected.`, 'info', 4000); return; }
    const r = await rewrite(api, { title, text, button: 'Continue', banks, change: (n, now) => of(n, now) });
    if (r) api.toast(said(r, good), r.diff.length ? 'warn' : 'good', 6000);
  }
  const replaceAll = (api) => { const d = Uint8Array.from(api.data); return replace(api, 'Replace everything', `Replaces all patterns and kits on the ${NAME} with this memory (${memoryTitle(d)}). Its songs and settings stay.`, (n, now) => M.bankFrom(d, n, now), 'Sent and read back: the same.'); };
  const putBack = (api) => { const was = [...stateOf(api.g).before]; return replace(api, 'Put back', `Puts back each bank as it was before the last send from here.`, (n) => was[n], 'Put back.'); };
  const memory = {
    key: 'memory', page: 'Memory', icon: '▤', label: 'Whole memory', size: M.MEMORY, init: () => M.initMemory(unit), autoLoad: false, notLive: true, cols: 3, name: () => '',
    params: [fact('patterns', 'Patterns', (c) => `${c.patterns} of 64`, 'Patterns with hits or notes'), fact('kits', 'Kits', (c) => `${c.kits} different of 256`, 'Kits 000-255')],
    fetch: async (api) => { await readAll(api); return api.g.objectData.memory; }, fetchOnOpen: false,
    note: 'All patterns and kits, as read: four banks, 3 minutes. Save it in the Branch Library before big changes. Songs stay on the unit.',
    actions: [
      { label: `Replace everything on the ${NAME}`, title: 'Send this whole memory: it replaces all patterns and kits', run: replaceAll },
      { label: 'Put back', title: `Send the banks the ${NAME} had before the last send from here`, run: putBack },
    ],
    toSyx: (d) => upTo(4).map((n) => M.dumpOf(M.bankFrom(d, n, undefined, true), product, n)),
    fromSyx: (msgs) => { const banks = [null, null, null, null]; msgs.filter(isDump).forEach((m) => { banks[M.bankIn(m)] = M.bankOf(m); }); return banks.some(Boolean) ? M.memoryOf(banks, unit) : null; },
    ...T.native('memory', memoryTitle, M.MEMORY, () => M.initMemory(unit), 'Patterns and kits of another model (they do not translate as a whole)'),
  };

  // ---------------------------------------------------------------- monitor text, library
  const bankTitle = (n, d) => { const p = upTo(M.BANK).filter((i) => G.holds(M.partFrom(d, 'patterns', i))).length; return `${bankName(n)}: ${p} patterns${n ? '' : ', 256 kits'}`; };
  const describe = (raw) => (!isOwn(raw) ? null : isDump(raw) ? `${NAME} ${bankTitle(M.bankIn(raw), M.bankOf(raw))}` : M.isRequest(raw, product) ? `${NAME} bank request` : M.isBank(raw, product) ? `${NAME} bank, incomplete` : `${NAME} SysEx`);
  /** The whole memory where all four banks are there; each different kit and each pattern that holds something. */
  const libraryItems = (msgs) => {
    const own = msgs.filter((m) => isOwn(m) && !M.isRequest(m, product)), dumps = own.filter(isDump), seen = new Set([String(START_KIT)]), items = [];
    if (new Set(dumps.map(M.bankIn)).size === 4) { const d = memory.fromSyx(dumps); items.push({ key: 'all', label: 'Whole memory', name: memoryTitle(d), object: 'memory', data: d, msgs: dumps }); }
    own.forEach((raw, m) => {
      if (!isDump(raw)) { items.push({ key: `x${m}`, label: describe(raw).slice(NAME.length + 1), name: '', object: null, msgs: [raw] }); return; }
      const n = M.bankIn(raw), d = M.bankOf(raw);
      items.push({ key: `b${m}`, label: bankName(n), name: bankTitle(n, d).slice(8), object: null, msgs: [raw] });
      if (!n) upTo(M.KITS).forEach((i) => { const b = M.partFrom(d, 'kits', i), k = String(b); if (!seen.has(k) && b.some(Boolean)) { seen.add(k); items.push({ key: `m${m}k${i}`, label: `Kit ${M.three(i)}`, name: kitWord(b), object: 'kit', data: b, msgs: [raw] }); } });
      upTo(M.BANK).forEach((i) => { const b = M.partFrom(d, 'patterns', i); if (G.holds(b)) items.push({ key: `m${m}p${i}`, label: `Pattern ${M.three(n * 16 + i + 1)}`, name: G.patternWord(b), object: 'pattern', data: b, msgs: [raw] }); });
    });
    return items;
  };
  const step = (n) => ({
    label: `${bankName(n)} (if nothing starts: Midi, Bdump, Enter)`, entry: bankName(n), seconds: SECONDS + 2, timeout: 180000, quiet: 3000, expect: 1, accept: isDump,
    bytes: (ctx) => [...M.selectPattern(n * 16, channelOf(ctx)), M.request(product, channelOf(ctx))],
  });

  const def = {
    coverage: `Edits the ${NAME}'s kits live by its controllers and stores them, and edits its 256 kits and 64 patterns with every step's own sounds, accents, shuffle and Midi Tracks in the editor's copy of its memory, a bank at a time. It takes a bank only from its panel: the editor says when, and what to press. Songs are only on the unit. For OS ${OS}; checked against that OS running in an emulator, not on a real ${NAME}.`,
    sysex: { manufacturer: [0x31] },
    deviceId: false, identity: false, // the MIDI channel is its number; it answers no identity request
    unitSetup: [
      { name: 'Bload RDY', value: 'chosen when the editor asks', required: true, where: 'Midi, cursor to Bload, Enter', need: 'sending patterns and kits.', more: 'It waits for one bank, then has to be chosen again. With the sequencer stopped.' },
      { name: 'Bdump', value: 'only if a read does not start by itself', where: 'Midi, cursor to Bdump, Enter', need: 'reading patterns and kits.', more: 'It sends the bank the chosen pattern is in.' },
      { name: 'RcvCh', value: 'the channel chosen here', where: 'Midi, cursor to RcvCh, Data', need: 'everything but the clock.' },
      { name: 'PERF', value: 'lit', need: 'hearing a kit\'s knobs.', more: 'In PATT the steps bring their own sounds.' },
      { name: 'Split Mode', value: 'SM1', where: 'Shift/Cancel + Step 10, Data, Enter', need: 'playing the drums from the editor.', more: 'In SM2 notes 36 to 71 play the Kick at their pitch.' },
      { name: 'Clock Source', value: 'MID', where: 'Shift/Cancel + Step 11, Data, Enter', need: 'Start, Stop and the tempo from the editor.' },
      { name: 'TxCtr', value: 'ON', where: 'Midi, cursor to TxCtr, Data', need: 'seeing the unit\'s knobs move here.' },
    ],
    describe, recognise: isDump, isOwn, isRequest: (raw) => M.isRequest(raw, product),
    rewriteOnSend: (raw, ctx) => (isDump(raw) ? [...M.selectPattern(M.bankIn(raw) * 16, channelOf(ctx)), raw] : null), // a bank goes to the bank of the chosen pattern
    simulate: () => simulateUnit(unit), libraryItems, groove,
    objects: [kit, pattern, mix, global, memory],
    fullDump: upTo(4).map(step),
    fullDumpPace: `With the sequencer stopped. If a bank does not start by itself, on the unit: ${DUMP_STEPS}.`,
    midiNotes: [
      'Split Mode SM1: 36 Kick, 40 Snare, 41 LoTom, 43 HiTom, 42 and 44 HiHat closed, 46 HiHat open, 39 Clap, 37 Rims, 49 and 50 Crash, 52 and 53 Ride.',
      `Sending a bank back from the Branch Library: on the ${NAME} ${LOAD_STEPS}, once for each bank.`,
      'Controller 32 then a program change: 0 or 1 chooses kits 000-127 or 128-255, 8 patterns 001-064. Controller 62 with 64 stores the kit that plays, also with MemPr on.',
    ],
  };
  def._test = { X, T, stateOf, kit, pattern, mix, global, memory, groove, listen, hear, readBank, readAll, rewrite, sendChanges, pending, libraryItems, simulate: def.simulate, kitIntoSteps, replaceAll, putBack };
  return def;
}
