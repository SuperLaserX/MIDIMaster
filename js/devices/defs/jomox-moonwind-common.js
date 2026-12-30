// Jomox MoonWind (OS 1.11) and MoonWind Mk II (OS 1.12): one editor for both. From their own programs, run in an emulator
// (tools/jomox/moonwind.mjs); docs/devices/jomox-moonwind.md.
//
// Over MIDI: controllers into the preset that is chosen, program change with bank select, and dumps of presets and sequences:
// sent from the panel only (no request), taken only while Rcv is On, and stored in their place at once. So changes are heard by
// controllers and kept by Store. Faults of the Mk II's program: its dumps lose the upper bits of some settings, and some
// controllers clear another setting that shares their word; the editor does not send those while the other one is in use.
import * as F from './jomox-moonwind-format.js';
import * as P from './jomox-moonwind-params.js';
import { simulate } from './jomox-moonwind-sim.js';
import { translators } from './jomox-moonwind-translate.js';

const { upTo, MODELS } = F;
const three = (i) => String(i).padStart(3, '0'), two = (i) => String(i).padStart(2, '0');
const chOf = (ctx) => (ctx?.channel ?? 0) & 15, same = (a, b) => a?.length === b?.length && a.every((v, i) => v === b[i]);
const STORE_PAUSE = 500; // the maker asks for 300 ms at least: the unit hears nothing while it writes its flash memory

/** The editor's copy of what was read, one per open device. */
const states = new WeakMap();
export function stateOf(x) {
  const key = x?.loadedKeys ?? x?.loaded ?? x;
  if (!states.has(key)) states.set(key, { singles: new Map(), seqs: new Map(), read: { singles: new Map(), seqs: new Map() }, waiting: {}, latch: {} });
  return states.get(key);
}

export function makeDef(which) {
  const m = MODELS[which], NAME = m.name, mk2 = which === 'mk2', presets = P.presetParams(m), T = translators(m, presets);
  for (const s of P.presetSections(m)) for (const p of presets) if (s.groups.includes(p.group)) p.section = s.key;
  const label = (seq, n) => (seq ? two(n) : three(n)), last = { single: 0, seq: 0 };
  // the first MoonWind starts a dump with Knob Lock (Up does nothing there), the Mk II with Up or Enter
  const KEY = mk2 ? 'Up' : 'Knob Lock', GO = { singles: 'SgAllGo', seqs: 'SeqGo' }, MENU = 'press Midi, go right to the SysEx Dump page';
  const RCV = `Rcv is On (${MENU[0].toUpperCase()}${MENU.slice(1)}; it is Off again after each power on)`;

  // ---------------------------------------------------------------- reading: the unit sends when its menu says so
  function take(g, x) { const st = stateOf(g), k = x.seq ? 'seqs' : 'singles'; st[k].set(x.n, x.data); st.read[k].set(x.n, x.data); }
  function listen(api, what) {
    const st = stateOf(api.g);
    return (st.waiting[what] ??= hear(api, what).finally(() => { st.waiting[what] = null; }));
  }
  function hear(api, what, first = 180000) {
    const g = api.g, tr = g.transport, end = what === 'seqs' ? F.SEQS - 2 : m.singles - 1;
    if (!tr?.on) return Promise.reject(new Error('No MIDI input is open.'));
    const steps = `${MENU}, to ${GO[what]}, and press ${KEY}`;
    api.toast(`Now on the ${NAME}: ${steps}. It sends for about ${what === 'seqs' ? 11 : mk2 ? 10 : 55} seconds.`, 'info', 20000);
    return new Promise((resolve, reject) => {
      let timer, off, count = 0;
      const stop = (f, x) => { clearTimeout(timer); off?.(); g.setBusy?.(0); f(x); };
      const wait = (ms, f) => { clearTimeout(timer); timer = setTimeout(f, ms); };
      const done = () => { g.emit?.('names', what === 'seqs' ? 'sequence' : 'preset'); stop(resolve, count); };
      wait(first, () => stop(reject, new Error(`Nothing arrived. On the ${NAME}: ${steps}.`)));
      off = tr.on('sysex', (raw) => {
        const x = F.parse(m, raw);
        if (!x || x.seq !== (what === 'seqs')) return;
        take(g, x); count++;
        g.setBusy?.(Math.min(0.99, (x.n + 1) / (end + 1)), `Reading ${label(x.seq, x.n)}`);
        if (x.n === end) done(); else wait(4000, done);
      });
      if (tr.sim?.panel && typeof tr._reply === 'function') tr.sim.panel(what).forEach((r) => tr._reply(r, 300)); // demo mode: the key pressed
    });
  }
  const need = async (api, what, n) => {
    const st = stateOf(api.g);
    if (!st[what].has(n)) await listen(api, what);
    if (!st[what].has(n)) throw new Error(what === 'seqs' && n === F.SEQS - 1 ? 'The unit never sends sequence 31 (a fault of its OS).' : `The ${NAME} did not send ${label(what === 'seqs', n)}.`);
    return Uint8Array.from(st[what].get(n));
  };
  const scan = (what) => async (api, b, onName) => { await listen(api, what); const st = stateOf(api.g), at = what === 'seqs' ? 0 : 128 * b; for (const i of upTo(what === 'seqs' ? F.SEQS : 128)) onName(i, titleOf(st[what].get(at + i))); };
  const seqTitle = (d) => (mk2 ? `${P.stepsUsed(d)} steps, preset ${three(F.word(d, F.AT.clock) >> 8 & 63)}` : F.readName(d, F.SOUND_AT));
  const titleOf = (d) => (!d ? null : d.length === F.SEQ ? seqTitle(d) : F.readName(d));
  const known = (what) => (b, ctx) => { const st = stateOf(ctx), at = what === 'seqs' ? 0 : 128 * b; return st[what].size ? upTo(what === 'seqs' ? F.SEQS : 128).map((i) => titleOf(st[what].get(at + i)) ?? '') : null; };

  // the fault of the Mk II that a backup meets: said where a dump is saved, stored and put back
  const PART = 'The Mk II sends some values only in part, so a backup is not exact.';
  const LOST = `${PART} In a preset these are both envelopes, the noise and its volume, the amounts of CV1, CV3 and CV5, and the targets of CV4 and CV6. An envelope value or noise volume of 64 or higher arrives 64 too low: 70 as 6. "36 or 100" means that the unit can hold either. Look at the unit and set the value here before you store.`;

  // ---------------------------------------------------------------- storing
  const cutWords = (d) => { const l = F.broken(m, d); return l.length ? ` These go as the highest value that MIDI can carry: ${l.join(', ')}.` : ''; };
  /** Mk II: what a store can change in a sound that came out of the unit. Known when this copy was read; else said as a condition. */
  function doubt(ctx, what, d) {
    if (!mk2) return '';
    const from = [...(ctx ? stateOf(ctx).read[what].values() : [])].filter((r) => F.alike(r, d)), left = from.length ? F.doubtful(from[from.length - 1], d) : null;
    if (!left) return ` ${PART} If this came from a dump of the unit, storing it back can change it.`;
    return left.length ? ` This was read from the unit, which sends some values only in part. Storing it back can change: ${left.join(', ')}.` : '';
  }
  const question = (what, d, ctx) => `Its place on the ${NAME} is overwritten at once, if ${RCV}.${cutWords(d)}${doubt(ctx, what, d)}`;
  function store(ctx, what, n, d) {
    const out = F.sendable(m, d), st = stateOf(ctx);
    st[what].set(n, out); st.read[what].delete(n); st.g?.emit?.('names', what === 'seqs' ? 'sequence' : 'preset');
    return F.message(m, n, out);
  }
  const program = (n, ctx) => [[0xb0 | chOf(ctx), 32, n >> 7], [0xc0 | chOf(ctx), n & 127]];
  /** Every setting that has a controller. */
  const live = (d, ctx) => presets.flatMap((p) => { const r = p.send?.(p.get(d), ctx, d); return !r ? [] : Array.isArray(r[0]) ? r : [r]; });

  const preset = {
    key: 'preset', page: 'Preset', icon: '◐', label: 'Preset', size: F.SINGLE, init: () => F.initSingle(m), autoLoad: false,
    params: presets, sections: P.presetSections(m).map(({ key, label: l }) => ({ key, label: l })), layout: P.presetSections(m).flatMap((s) => s.groups.map((group) => ({ group }))), cols: 3,
    name: (d) => F.readName(d), nameField: { length: F.NAME, allow: F.nameChar, help: 'Letters, digits and signs', get: (d) => F.readName(d), set: (d, t) => F.writeName(d, t) },
    note: `Heard live in the preset chosen on the ${NAME}; settings without a controller after Store.`,
    groupInfo: {
      ...(mk2 ? {
        [P.G.fil]: { note: 'By MIDI 0-31 only.' }, [P.G.cv]: { note: 'What the six CV inputs move, and how much.' },
        [P.G.vca]: { note: 'By MIDI 0-31 only. While it is in use, LFO rate, intensity and wave wait for Store: their controllers would clear it.' },
        [P.G.noise]: { note: 'While it is in use, Effect and Filter routing wait for Store: their controllers would switch it off.' },
      } : { [P.G.noise]: { note: 'While it is on, Effect waits for Store: its controller would switch the noise off.' } }),
    },
    receive: (raw, d, ctx) => { if (raw[0] !== (0xb0 | chOf(ctx))) return null; const o = Uint8Array.from(d); return F.control(m, o, stateOf(ctx).latch, raw[1], raw[2]) && !same(o, d) ? o : null; },
    sendAll: { label: 'Send', title: 'Every setting that has a controller, into the preset chosen on the unit. Nothing is stored.', memory: false, build: live },
    slots: {
      label: 'Presets', ...(mk2 ? { note: LOST } : {}), banks: upTo(m.singles / 128).map((b) => [b, `Presets ${three(128 * b)}-${three(128 * b + 127)}`]), count: 128, slotLabel: (b, i) => three(128 * b + i),
      names: known('singles'), namesOnOpen: false, name: (d) => F.readName(d), scanBank: scan('singles'),
      scanNote: () => `After this, on the ${NAME}: ${MENU}, to SgAllGo, and press ${KEY}. It sends all ${m.singles} presets.`,
      fetch: async (api, b, i) => { const n = 128 * b + i, d = await need(api, 'singles', n); last.single = n; api.send(program(n, api.g.ctx)); return d; },
      recall: (b, i, ctx) => program(128 * b + i, ctx),
      storeQuestion: (b, i, ctx, d) => `Store this in preset ${three(128 * b + i)}? ${question('singles', d, ctx)}`,
      store: (b, i, ctx, d) => { last.single = 128 * b + i; return store(ctx, 'singles', last.single, d); },
    },
    toSyx: (d) => F.message(m, last.single, F.sendable(m, d)), fromSyx: (msgs) => msgs.map((r) => F.parse(m, r)).find((x) => x && !x.seq)?.data ?? null,
    toCommon: T.toCommon, fromCommon: T.fromCommon,
  };

  // ---------------------------------------------------------------- sequences
  const presetChoices = (ctx) => { const st = ctx ? stateOf(ctx) : null; return upTo(F.SEQS).map((i) => [i, `${three(i)} ${st?.singles.has(i) ? F.readName(st.singles.get(i)) : ''}`.trim()]); };
  const sound = mk2 ? [] : P.presetParams(m, F.SOUND_AT, false).map((p) => ({ ...p, key: `s.${p.key}`, section: 'sound' }));
  const sequence = {
    key: 'sequence', page: 'Sequence', icon: '▦', label: 'Sequence', size: F.SEQ, init: () => F.initSeq(m), autoLoad: false, notLive: true, cols: 3, namesFrom: ['preset'],
    params: [...P.seqParams(m, presetChoices).map((p) => ({ ...p, section: 'steps' })), ...sound], sections: [{ key: 'steps', label: 'Steps' }, ...(mk2 ? [] : [{ key: 'sound', label: 'Sound' }])],
    layout: [{ group: P.SG.play }, { group: P.SG.steps, wide: true }, ...(mk2 ? [] : [...new Set(sound.map((p) => p.group))].map((group) => ({ group })))],
    groupInfo: { [P.SG.steps]: { note: 'What each step sets, 0-511: cutoff, Q and resonance of both filters.', steps: { end: P.stepsUsed, height: 40, lanes: Object.fromEntries(P.TRACK_NAMES.map((t) => [t, t])) } } },
    name: (d) => (mk2 ? '' : F.readName(d, F.SOUND_AT)),
    ...(mk2 ? {} : { nameField: { length: F.NAME, allow: F.nameChar, help: 'Letters, digits and signs', get: (d) => F.readName(d, F.SOUND_AT), set: (d, t) => F.writeName(d, t, F.SOUND_AT) } }),
    note: `Heard after Store.${mk2 ? ' It plays with the preset named here.' : ' It keeps its own sound.'}`,
    actions: mk2 ? [] : [{ label: 'Take the sound of the Preset page', title: 'Copy the preset in the editor into this sequence. Nothing goes to the unit yet.', run: (api) => {
      const from = api.g.objectData?.preset;
      if (!from) { api.toast('Open a preset first.', 'info', 3000); return; }
      const d = Uint8Array.from(api.data); d.set(from, F.SOUND_AT); api.setData(d);
    } }],
    slots: {
      label: 'Sequences', banks: [[0, 'Sequences 00-31']], count: F.SEQS, slotLabel: (_b, i) => two(i), names: known('seqs'), namesOnOpen: false, name: seqTitle, scanBank: scan('seqs'),
      scanNote: () => `After this, on the ${NAME}: ${MENU}, to SeqGo, and press ${KEY}.`,
      note: `${mk2 ? `${PART} In a sequence this is the linked preset: 064 arrives as 000. ` : ''}The unit never sends sequence 31 (a fault of its OS); it can be stored. The play button selects one while the unit is in SEQ mode.`,
      fetch: async (api, _b, i) => { const d = await need(api, 'seqs', i); last.seq = i; return d; },
      recall: (_b, i, ctx) => [[0xc0 | chOf(ctx), i]],
      storeQuestion: (_b, i, ctx, d) => `Store this in sequence ${two(i)}? ${question('seqs', d, ctx)}`,
      store: (_b, i, ctx, d) => { last.seq = i; return store(ctx, 'seqs', i, d); },
    },
    toSyx: (d) => F.message(m, last.seq, F.sendable(m, d)), fromSyx: (msgs) => msgs.map((r) => F.parse(m, r)).find((x) => x?.seq)?.data ?? null,
    toCommon: T.seqToCommon, fromCommon: T.seqFromCommon,
  };

  // ---------------------------------------------------------------- monitor text, library, what must not go out
  const ours = (raw) => F.isOwn(raw) && raw[3] === m.product;
  function describe(raw) {
    if (raw[0] === 0xf0 && raw[1] === 0x31 && raw[2] === 0x7f && raw[3] === m.product) return `${NAME} operating system, a part`;
    if (!ours(raw)) return null;
    const x = F.parse(m, raw);
    return !x ? `${NAME}: ${raw[4] === 0x55 ? 'effect programs' : 'damaged data'}` : `${NAME} ${x.seq ? 'sequence' : 'preset'} ${label(x.seq, x.n)}: ${titleOf(x.data)}`;
  }
  const libraryItems = (msgs) => msgs.filter(ours).map((raw, k) => {
    const x = F.parse(m, raw);
    return !x ? { key: `x${k}`, label: 'Damaged data', name: '', object: null, msgs: [raw] } : { key: `${x.seq ? 's' : 'p'}${k}`, label: `${x.seq ? 'Sequence' : 'Preset'} ${label(x.seq, x.n)}`, name: titleOf(x.data), object: x.seq ? 'sequence' : 'preset', data: x.data, msgs: [raw] };
  });
  /** The unit checks neither the place nor the length. */
  function neverSend(raw) {
    if (raw[0] !== 0xf0 || raw[1] !== 0x31) return null;
    if (raw[2] === 0x7f || (F.isOwn(raw) && raw[4] === 0x55)) return `a part of an operating system or of effect programs: it can make the ${NAME} unusable`;
    if (!ours(raw)) return null;
    const x = F.parse(m, raw);
    if (!x) return `damaged data for the ${NAME}: it would be stored as it is`;
    if (x.n >= F.placesOf(m, raw[4])) return `a place the ${NAME} does not have: it would write over something else`;
    const cut = F.broken(m, x.data);
    return cut.length ? `a dump that lost part of these settings: ${cut.join(', ')}. Open it in the editor, set them and store it` : null;
  }
  const sendQuestion = (msgs) => {
    const l = msgs.filter((r) => ours(r) && !neverSend(r)).map((r) => F.parse(m, r)); if (!l.length) return null;
    const p = l.filter((x) => !x.seq).length, s = l.length - p, words = [p && `${p} preset${p > 1 ? 's' : ''}`, s && `${s} sequence${s > 1 ? 's' : ''}`].filter(Boolean).join(' and ');
    return { title: `Store in the ${NAME}`, ok: 'Store', text: `This writes ${words} over what is in those places, if ${RCV}. It takes about ${Math.ceil((p * 0.53 + s * 0.8))} seconds.${mk2 ? ` ${PART} What came from the unit can come back changed.` : ''}` };
  };

  const def = {
    coverage: `Edits all ${m.singles} presets and 32 sequences${mk2 ? '' : ', each with its own sound'}, with the texts of its display. Settings with a controller are heard at once; the others after Store. The unit sends only from its Midi menu, and the editor says what to press.${mk2 ? ' A fault of its OS: MIDI carries the envelopes and the noise volume only from 0 to 31, and the noise only up to 511.' : ''} Its MIDI settings and Link are on the unit only. Checked with its own OS ${m.os} in an emulator, not on hardware.`,
    sysex: { manufacturer: [0x31] }, deviceId: false, identity: false,
    gapAfter: (b) => (b[0] === 0xf0 ? (F.isOwn(b) ? STORE_PAUSE : 0) : (b[0] & 0xf0) === 0xc0 ? 60 : 0),
    unitSetup: [
      { name: 'RxCh', value: 'the channel selected here', where: 'Midi button, Midi Setup page', required: true, need: 'live editing and selecting presets.' },
      { name: 'Rcv', value: 'On', where: 'Midi button, SysEx Dump page', required: true, need: 'storing presets and sequences.', more: 'It is Off again after each power on. Turn it Off before you update the OS.' },
      { name: `SingGo, SgAllGo, SeqGo`, value: `press ${KEY} when the editor asks`, where: 'Midi button, SysEx Dump page', required: true, need: 'reading presets and sequences.', more: 'Nothing on MIDI can ask for them.' },
      { name: 'ClkSync', value: 'On to follow this tempo', where: 'Midi button, Midi Setup page', need: 'the tempo of the editor.' },
    ],
    describe, recognise: (raw) => !!F.parse(m, raw), isOwn: ours, isRequest: () => false, neverSend, skipOnSend: neverSend, sendQuestion, libraryItems,
    simulate: () => simulate(m), objects: [preset, sequence],
    status: (g) => { stateOf(g).g = g; return []; },
    panelDump: { text: `${MENU[0].toUpperCase()}${MENU.slice(1)}, then press ${KEY} on SgAllGo, and later on SeqGo${mk2 ? `. ${PART.slice(0, -1)}` : ''}`, quiet: 8000, expect: m.singles + F.SEQS - 1 },
    midiNotes: [
      `Controller 32 selects the bank (0-${m.singles / 128 - 1}), then program change 0-127 the preset. In SEQ mode program change 0-31 selects a sequence.${mk2 ? ' Banks 2 and 3 are read as well, and give nonsense: do not use them.' : ''}`,
      'Notes set the cutoff of both filters. The running sequencer sends the cutoff as notes.',
      `Cutoff 16+17 left and 18+19 right (0-511), or 14 and 15 in steps of 4; Q ${mk2 ? '22 and 24' : '1 and 2'}, resonance ${mk2 ? '23 and 25' : '7 and 3'}; LFOs 100-105; envelope amounts 106-109, or 20 and 21; effect 110-114; shapes 115 and 116; routings 117 and 118. The manual names 119 for noise: this OS ignores it.`,
      ...(mk2 ? ['Faults of OS 1.12: controllers 100-105 clear the VCA envelope, 110 the noise, 115 and 116 the CV amounts 3 to 6, 117 the noise volume. The editor sends them only while those are 0. Values of 32 and higher in the envelopes arrive broken by SysEx.'] : ['A fault of OS 1.11: controller 110 switches the noise off. The editor sends it only while the noise is off.']),
      'Do not send 5 to 127 on controller 117: the unit takes routings that do not exist.',
    ],
  };
  def._test = { stateOf, preset, sequence, listen, live, neverSend, libraryItems, sendQuestion, model: m, F, P };
  return def;
}
