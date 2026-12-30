// The editor of the Korg electribe 2 and electribe sampler (korg-electribe2.js, korg-electribe-sampler.js): one definition for
// both, from what korg-e2-data.js says of a unit. docs/devices/korg-electribe2.md. korg-e2-pages.js: the pages Pattern files
// and (sampler) Samples.
//
// How a pattern is stored: whole, straight into its memory (4C); the pattern being edited stays. The unit has also a "write"
// message (11), but its system 2.02 then stores what was there before: it is never sent.
import { toast } from '../../core/ui/dom.js';
import * as B from './korg-e2-data.js';
import { translator } from './korg-e2-translate.js';
import { e2Sim } from './korg-e2-sim.js';
import { choosePattern } from '../generic/groove/keep.js';

const { upTo, PATTERNS, PARTS, MOTIONS, MFX_SLOT, patternLabel } = B;
const TAKEN = 0x23, REFUSED = 0x24, WRONG = 0x26, BAD = [REFUSED, WRONG], DUMPS = [0x40, 0x4c, 0x51];
const same = (a, b) => !!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]);

export function e2Def(D, texts) {
  const { M, fnOf, is, name: NAME, numberOf } = D, T = translator(D);

  // ---------------------------------------------------------------- what the editor holds of a unit
  const states = new WeakMap(), nowhere = {};
  /** x: the device or its ctx. patterns: number -> bytes as read; edits: changed here, not sent; saved: replaced patterns that the Branch Library has. */
  function stateOf(x) {
    const key = x?.loadedKeys ?? x?.loaded ?? nowhere;
    if (!states.has(key)) states.set(key, { patterns: new Map(), edits: new Map(), at: 0, told: 0, saved: new Set() });
    return states.get(key);
  }
  const patternAt = (st, i) => st.edits.get(i) ?? st.patterns.get(i) ?? null, keepEdit = (st, i, d) => { if (same(d, st.patterns.get(i))) st.edits.delete(i); else st.edits.set(i, d); };

  // ---------------------------------------------------------------- reading and writing
  const clientOf = (api) => api.g?.client ?? api.client;
  const REFUSED_TEXT = `The ${NAME} refused the data.`;
  /** One message and the unit's answer. */
  async function ask(api, bytes, want, timeout = 14000, opts = {}) {
    let r;
    try { r = await clientOf(api).request(bytes, { match: (_m, raw) => is(want, ...BAD)(raw), timeout, ...opts }); } catch (err) {
      if (/No reply/.test(err?.message ?? '')) throw new Error(`The ${NAME} did not answer. Check its MIDI channel (Global) and both MIDI connections.`);
      throw err;
    }
    if (r?.superseded) return null;
    const raw = Uint8Array.from(r.raw ?? r), fn = fnOf(raw);
    if (fn === want) return raw;
    throw new Error(fn === REFUSED ? REFUSED_TEXT : `The ${NAME} did not understand the message.`);
  }
  const read = async (api, bytes, want) => { const d = D.dump(await ask(api, bytes, want)); if (!d) throw new Error(`The answer of the ${NAME} was damaged. Read it again.`); return d; };
  const readEdit = (api) => read(api, M.askPattern(api.ctx), 0x40), sendEdit = (api, d) => ask(api, M.pattern(api.ctx, d), TAKEN);
  /** Pattern i from its memory. The unit goes on with the pattern it has. */
  async function readPattern(api, i) { const d = await read(api, M.askStored(api.ctx, i), 0x4c); stateOf(api.g).patterns.set(i, d); return d; }
  async function readAll(api) {
    const st = live(api);
    try { for (const i of upTo(PATTERNS)) { api.g.setBusy?.(1, `Reading pattern ${patternLabel(i)} of ${PATTERNS}`); await readPattern(api, i); } st.at = Date.now(); } finally { api.g.setBusy?.(0); }
  }
  /** Pattern i written into the unit and read back. */
  async function writePattern(api, i, d) { await ask(api, M.store(api.ctx, i, d), TAKEN); return same(await readPattern(api, i), d); }

  // ---------------------------------------------------------------- a copy of what a store replaces (def.beforeWrite)
  const MANY = 32, storesIn = (msgs) => [...new Set(msgs.filter(is(0x4c)).map(numberOf))];
  async function beforeWrite(api, msgs, { dumpAsked = false } = {}) {
    const st = stateOf(api.g), all = storesIn(msgs).filter((i) => !st.saved.has(i)), kept = [];
    if (!all.length || dumpAsked && all.length > MANY) return true;
    try {
      for (const [k, i] of all.entries()) { api.g.setBusy?.(1, `Copying pattern ${patternLabel(i)} first: ${k + 1} of ${all.length}`); const d = await read(api, M.askStored(api.ctx, i), 0x4c); if (!B.isEmpty(d)) kept.push([i, d]); }
    } catch (err) {
      api.g.setBusy?.(0); if (err?.cancelled) throw err;
      if (!(await api.confirm('Store without a copy?', `${err.message} What is in the memory will be lost.`, 'Store without a copy'))) return false;
    } finally { api.g.setBusy?.(0); }
    if (!kept.length || !api.g.host?.library?.put) return true;
    const one = kept.length === 1, bytes = new Uint8Array(kept.flatMap(([i, d]) => [...M.store(api.ctx, i, d)]));
    await api.g.host.library.put({ device: api.g.entry.id, name: `Backup of ${one ? `pattern ${patternLabel(kept[0][0])} ${B.nameOf(kept[0][1])}` : `${kept.length} patterns`} before a store`, bytes, kind: 'sysex', notes: `${NAME}, ${new Date().toLocaleString()}: what the unit held before it was replaced. Send it to put it back.` });
    kept.forEach(([i]) => st.saved.add(i)); api.g.emit?.('library');
    return true;
  }

  // ---------------------------------------------------------------- changes waiting for Send
  const pending = (api) => { const st = stateOf(api.g); return [...st.edits].sort((a, b) => a[0] - b[0]).map(([i, d]) => ({ key: `pattern:${i}`, label: `Pattern ${patternLabel(i)}`, detail: st.patterns.has(i) ? B.patternWord(d) : 'the unit\'s own was not read', undo: () => st.edits.delete(i) })); };
  async function sendChanges(api) {
    const st = stateOf(api.g), list = pending(api), lines = [];
    if (!list.length) { api.toast('No changes to send.', 'info', 2500); return null; }
    const names = list.slice(0, 8).map((x) => x.label).join(', ');
    if (!(await api.confirm(`Send to the ${NAME}`, `This replaces ${names}${list.length > 8 ? ` and ${list.length - 8} more` : ''} on the ${NAME}.`, 'Send'))) return null;
    if (!(await beforeWrite(api, [...st.edits].map(([i, d]) => M.store(api.ctx, i, d))))) return null;
    try {
      for (const [i, d] of [...st.edits]) { api.g.setBusy?.(1, `Writing pattern ${patternLabel(i)}`); if (await writePattern(api, i, d)) st.edits.delete(i); else lines.push(`Pattern ${patternLabel(i)} read back different.`); }
    } finally { api.g.setBusy?.(0); }
    if (!lines.length) api.toast('Written and read back: the same. Select a pattern again on the unit to hear its new version.', 'good', 5000);
    return lines;
  }

  // ---------------------------------------------------------------- pattern
  const sayRefused = (st) => { if (typeof document === 'undefined' || Date.now() - st.told < 5000) return; st.told = Date.now(); toast(REFUSED_TEXT, 'warn', 6000); };
  const edits = (ctx) => { if (ctx) stateOf(ctx).unitEdited = true; };
  const whole = (ctx, d) => edits(ctx) ?? Object.assign([M.pattern(ctx, d)], { sendKey: 'pattern:all' }); // only the latest waits in the queue
  const lastStep = (d) => 16 * ((d[0x25] & 3) + 1);
  const LANES = { '': 'Step', 'Note 1': 'Note 1', 'Note 2': 'Note 2', 'Note 3': 'Note 3', 'Note 4': 'Note 4', Gate: 'Gate', Velocity: 'Velocity', Trigger: 'Trigger' };
  const HINTS = { '': 'On: the part plays at this step.', 'Note 1': 'Up to four notes at once.', Gate: 'How long, in 96ths of a step. TIE: into the next step.', Trigger: 'After a tied step. On: the note starts again. Off: it goes on.' };
  const steps = (group) => [0, 32].map((s) => ({ group: D.half(group, s), wide: true })), groupsOf = (n) => [`Part ${n + 1}`, ...['Oscillator', 'Filter', 'Modulation', 'Amp', 'Insert FX'].map((g) => `Part ${n + 1} ${g}`)];
  const cards = (l) => Object.fromEntries(l.flatMap(([k, v]) => [[D.half(k, 0), v], [D.half(k, 32), v]]));
  const pattern = {
    key: 'pattern', page: 'Pattern settings', icon: '▦', label: 'Pattern', size: B.PATTERN, init: B.initPattern, autoLoad: true, params: D.PATTERN_PARAMS, cols: 2, name: (d) => B.nameOf(d), category: () => 'none', patchKinds: ['rhythm'],
    nameField: { length: 16, get: (d) => B.nameOf(d), set: B.setName, help: 'Up to 16 letters, digits and signs.' },
    sections: [{ key: 'pattern', label: 'Pattern' }, ...upTo(PARTS).map((n) => ({ key: `p${n}`, label: `Part ${n + 1}` })), ...[0, 1, 2].map((i) => ({ key: `m${i}`, label: `Motion ${8 * i + 1}-${8 * i + 8}` }))],
    layout: [{ group: 'Pattern' }, { group: 'Chain' }, { group: 'Master FX' }, ...upTo(PARTS).flatMap((n) => [...groupsOf(n).map((group) => ({ group })), ...steps(`Steps Part ${n + 1}`)]), ...upTo(MOTIONS).flatMap((i) => steps(`Motion ${i + 1}`))],
    groupInfo: {
      ...cards(upTo(PARTS).map((n) => [`Steps Part ${n + 1}`, { note: 'Step: the part plays its notes for the time of Gate.', steps: { lanes: LANES, hints: HINTS, end: lastStep } }])),
      ...cards(upTo(MOTIONS).map((i) => [`Motion ${i + 1}`, { note: 'Each step sets a value of Setting. None: it stays. Heard with Motion Seq on in that part.', steps: { lanes: { '': 'Value' }, end: lastStep, zero: { '': -1 } } }])),
    },
    note: `The pattern being edited on the ${NAME}. Knobs are heard at once; a change of steps or motion sends the whole pattern (6 seconds on a MIDI cable). Store keeps it.`,
    needs: ['sysex', 'reply'],
    fetch: readEdit,
    sendParam: (p, _v, d, ctx) => { const m = p.live && D.liveOf(ctx, d, p.live); edits(ctx); return m ? (m.length === 1 ? m[0] : Object.assign(m, { sendKey: `pattern:${p.key}` })) : whole(ctx, d); },
    sendAll: { label: `Send to the ${NAME}`, title: 'Send the whole pattern as the pattern being edited (not stored)', memory: false, build: (d, ctx) => whole(ctx, d) },
    toSyx: (d, ctx) => M.pattern(ctx, d),
    fromSyx: (msgs) => { const m = msgs.find(is(0x40, 0x4c)); return m ? D.dump(m) : null; },
    receive: (raw, d, ctx) => {
      if ((raw[0] & 0xf0) === 0xc0) { ctx?.loaded?.delete?.('pattern'); if (ctx) stateOf(ctx).unitEdited = false; return null; } // another pattern was selected at its dial
      if (fnOf(raw) === 0x40) return D.dump(raw);
      return heard(raw, d);
    },
    actions: [{ label: 'Init', title: 'An empty pattern to start from (not sent until you change something or select Send)', run: (api) => { api.setData(B.initPattern()); } }],
    multi: {
      page: false, label: 'Parts', mixerLabel: 'Mixer', mixerNote: `The pattern being edited on the ${NAME}. Mutes are kept in it.`, count: PARTS, section: (i) => `p${i}`, partLabel: (i) => `Part ${i + 1}`,
      columns: [{ label: D.S ? 'Sample / Osc' : 'Oscillator', params: [D.S ? 'Sample / Osc' : 'Oscillator'], role: 'patch' }, { label: 'Pitch', params: ['Pitch'] }, { label: 'Insert FX', params: ['Insert FX'] }, { label: 'MFX Send', params: ['MFX Send'] }, { label: 'Pan', params: ['Pan'], role: 'pan' }, { label: 'Level', params: ['Level'], role: 'level' }, { label: 'Mute', params: ['Mute'], role: 'mute' }],
    },
    slots: {
      label: 'Patterns', banks: [[0, 'Patterns']], count: PATTERNS, slotLabel: (_b, i) => patternLabel(i), name: B.patternWord, needs: ['sysex', 'reply'], storeNeeds: ['sysex', 'reply'],
      note: () => `Store writes into the memory of the ${NAME} at once. It goes on with the pattern it has: select the number again there to hear the stored one.`,
      recall: (_b, i, ctx) => { ctx?.loaded?.delete?.('pattern'); return [M.select(ctx, i)]; },
      fetch: (api, _b, i) => readPattern(api, i),
      scanNote: () => `The names come with the whole patterns: about ${texts.minutes} minutes on a MIDI cable, less over USB.`,
      scanBank: async (api, _b, onName) => { for (const i of upTo(PATTERNS)) onName(i, B.patternWord(await readPattern(api, i))); stateOf(api.g).at = Date.now(); },
      store: (_b, i, ctx, d) => { stateOf(ctx).patterns.set(i, Uint8Array.from(d)); return Object.assign([M.store(ctx, i, d)], { sendKey: null }); },
    },
    toCommon: T.patternToCommon, fromCommon: T.patternFromCommon,
  };
  /** A knob of the unit: a control change on the channel of its part. */
  function heard(raw, d) {
    if ((raw[0] & 0xf0) !== 0xb0 || !d) return null;
    const e = Uint8Array.from(d); return D.takeCC(e, raw[0] & 15, raw[1], raw[2]) && !same(e, d) ? e : null;
  }

  // ---------------------------------------------------------------- global settings
  const global = {
    key: 'global', page: 'Global', icon: '⚙', label: 'Global', size: B.GLOBAL, init: D.initGlobal, autoLoad: true, notLive: true, params: D.GLOBAL_PARAMS, cols: 2, name: () => '', mainlib: false,
    sections: [{ key: 'main', label: 'Settings' }, { key: 'sets', label: 'Pattern Set' }],
    layout: [{ group: 'MIDI and sync' }, { group: 'Playing' }, { group: 'Unit' }, ...upTo(4).map((i) => ({ group: `Pattern Set ${i + 1}`, wide: true }))],
    groupInfo: Object.fromEntries(upTo(4).map((i) => [`Pattern Set ${i + 1}`, { note: 'The patterns that pads 1 to 16 select.', steps: false }])),
    note: `Send stores these settings in the ${NAME} at once.`,
    needs: ['sysex', 'reply'],
    fetch: (api) => read(api, M.askGlobal(api.ctx), 0x51),
    sendAll: { label: `Send to the ${NAME}`, title: 'Send the global settings: the unit stores them at once', memory: true, build: (d, ctx) => [M.global(ctx, d)] },
    toSyx: (d, ctx) => M.global(ctx, d), fromSyx: (msgs) => { const m = msgs.find(is(0x51)); return m ? D.dump(m) : null; },
    receive: (raw) => (fnOf(raw) === 0x51 ? D.dump(raw) : null),
  };

  // ---------------------------------------------------------------- the groove pages: Pattern, Mixer
  const EDIT = 'E', BANKS = [[EDIT, 'Being edited'], [0, '001-125'], [1, '126-250']], slotOf = (bank, i) => bank * 125 + i;
  const editData = (api) => api.g.objectData?.pattern ?? B.initPattern();
  let left = '';
  const bytesOf = (p, base) => {
    const r = D.fromModel(p, base), said = [r.other ? `${r.other} notes that no part has are left out.` : '', r.more ? `${r.more} notes left out: a step has room for four.` : ''].filter(Boolean).join(' ');
    if (said && said !== left && typeof document !== 'undefined') toast(said, 'warn', 5000);
    left = said; return r.data;
  };
  let shown = null; // the pickers get no api: the state of the device whose pages are open
  const live = (api) => { shown = stateOf(api.g); return shown; };
  const open = (api, bank, i) => { const d = bank === EDIT ? editData(api) : patternAt(stateOf(api.g), slotOf(bank, i)); return d ? D.toModel(d) : null; };
  /** The pattern sent as the one being edited: a few values alone, else whole (only the latest waits). */
  function sendLive(api, d) { edits(api.g);
    const was = api.g.objectData?.pattern, few = was && api.g.loadedKeys?.has?.('pattern') ? D.changesOf(api.ctx, was, d) : null;
    api.g.setObjectData('pattern', d);
    if (few) { for (const m of few) clientOf(api).send(m); return; }
    ask(api, M.pattern(api.ctx, d), TAKEN, 14000, { key: 'pattern:all' }).catch((err) => { if (!err?.cancelled && api.g.connected !== false) sayRefused(stateOf(api.g)); });
  }
  const played = { before: null, dests: [] };
  // it is not proven that the unit tells when its dial chooses another pattern: the message goes at every Start.
  // stateOf().unitEdited: the editor changed the pattern being edited since
  const play = choosePattern({
    slot: (bank, i) => (bank === EDIT ? null : slotOf(bank, i)), edited: (api) => !!stateOf(api.g).unitEdited,
    text: (n) => `The ${NAME} goes to ${patternLabel(n)} as it is stored there. Changes to its pattern that were not stored there are lost.`,
    select: async (api, n) => { api.ctx.loaded?.delete?.('pattern'); await api.g.client.send(M.select(api.ctx, n)); stateOf(api.g).unitEdited = false; },
  });
  const groove = {
    pages: ['pattern', 'mixer'], ppq: 4 * B.TICKS,
    parts: D.modelParts(null),
    patterns: {
      label: 'Pattern', banks: BANKS, count: (bank) => (bank === EDIT ? 1 : 125),
      slotLabel: (bank, i) => { if (bank === EDIT) return `On the ${NAME} now`; const n = slotOf(bank, i), d = shown ? patternAt(shown, n) : null; return `${patternLabel(n)}${d ? ` ${B.patternWord(d)}` : ''}`; },
      empty: () => D.toModel(B.initPattern()),
      autoRead: 'groove-read', autoKey: (bank, i) => `${bank}:${i}`, play,
      open: (api, bank, i) => { live(api); return open(api, bank, i); },
      read: async (api, bank, i) => {
        const st = live(api);
        if (bank === EDIT) { api.g.setObjectData('pattern', await readEdit(api), { fromUnit: true }); return open(api, bank, i); }
        await readPattern(api, slotOf(bank, i)); st.edits.delete(slotOf(bank, i)); return open(api, bank, i);
      },
      keep: (api, bank, i, p) => {
        const st = live(api); if (bank === EDIT) { sendLive(api, bytesOf(p, editData(api))); return; }
        const n = slotOf(bank, i); keepEdit(st, n, bytesOf(p, patternAt(st, n) ?? B.initPattern()));
      },
      itemKey: (bank, i) => (bank === EDIT ? 'edit' : `pattern:${slotOf(bank, i)}`),
      write: async (api, bank, i, p) => { groove.patterns.keep(api, bank, i, p); return bank === EDIT ? [] : (await sendChanges(api)) ?? []; },
      writable: () => true,
      grids: [[B.TICKS, 'Step'], [B.TICKS / 4, '1/4 step (gate)']], lengths: () => upTo(4).map((n) => [(n + 1) * 16 * B.TICKS, `${n + 1} (${16 * (n + 1)} steps)`]), lengthTicks: true, window: { bars: 1 },
      limits: { grid: B.TICKS, velocity: [1, 127], maxGate: 64 * B.TICKS },
      getTitle: (bank) => (bank === EDIT ? `Read the pattern being edited on the ${NAME}` : `Read this pattern from the memory of the ${NAME}. It plays on`),
      note: (bank) => (bank === EDIT ? `Every change goes to the ${NAME}: a new step takes 6 seconds on a MIDI cable. Store keeps it (Pattern settings).` : 'Changes wait here until Send. Sounds, effects, Last Step and what each motion sequence moves: Pattern settings.'),
    },
    mixer: 'pattern',
    transport: {
      tempo: { min: 20, max: 300, step: 0.1 }, clock: 'always', start: () => [[0xfa]], stop: () => [[0xfc]], cont: () => [[0xfb]],
      unitNote: `The ${NAME} goes to the pattern shown here, as stored in it. With "Being edited" it plays the one on its display. It follows Start, Stop and the tempo here with Clock Mode at Auto (Global).`,
    },
    preview: {
      label: 'Editor plays', unitLabel: `${NAME} plays`, preparing: 'Sending the pattern',
      note: `Editor plays: the steps go to the ${NAME} as notes, with motion. Swing and grooves are not heard. Keep the ${NAME} stopped.`,
      prepare: async (api, p) => { played.before = await readEdit(api); played.dests = p.dests ?? []; const d = p.bytes ?? bytesOf(p, p.looks?.data ?? editData(api)); if (!same(d, played.before)) await sendEdit(api, d); },
      finish: async (api) => { if (played.before) await sendEdit(api, played.before); played.before = null; },
      setup: (_part, p) => { played.dests = p.dests ?? []; return []; },
      channel: (part) => part.channel,
      knob: (_part, ctl, v) => { const x = played.dests[/^m(\d+)$/.exec(ctl)?.[1]]; if (!x?.key || x.part === MFX_SLOT) return []; const sign = D.settings[x.key]?.[4]?.signed, m = D.ccOf(x.part - 1, x.key, sign ? v - 64 : v); return m ? [m] : []; },
    },
    motion: { perStep: true, controls: (p, part) => D.controls(p, part) },
    record: { live: true, tracker: true },
    batch: {
      pending, send: sendChanges, refresh: readAll,
      age: (api) => { const st = live(api); return st.at ? { text: `All read ${new Date(st.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`, title: 'The editor holds all patterns as read then' } : null; },
      empty: (api) => { const st = stateOf(api.g); return st.at ? null : st.patterns.size ? `${st.patterns.size} of ${PATTERNS} patterns read` : 'Patterns not read yet'; },
      refreshTitle: `Read all ${PATTERNS} patterns (about ${texts.minutes} minutes on a MIDI cable, less over USB). The ${NAME} may play on`,
      note: `Write every change into the ${NAME} and read it back`,
    },
  };

  // ---------------------------------------------------------------- monitor texts, files, complete dump
  const WORDS = { 0x10: 'request the pattern being edited', 0x0e: 'request the global settings', 0x40: 'pattern', 0x51: 'global settings', 0x23: 'taken', 0x24: 'refused', 0x26: 'message not understood' };
  const setNames = new Map(D.PATTERN_PARAMS.filter((p) => p.live?.[0] === 'p').map((p) => [p.live[1][0], p.label])), partNames = new Map(Object.values(D.settings).filter((x) => x[3] !== null).map((x) => [x[3], x[0]]));
  function describe(raw) {
    const fn = fnOf(raw); if (fn === null) return null;
    if (DUMPS.includes(fn) && !D.dump(raw)) return `${WORDS[fn] ?? 'pattern'}, damaged`;
    if (fn === 0x1c) return `request pattern ${patternLabel(numberOf(raw))}`; if (fn === 0x4c) return `pattern ${patternLabel(numberOf(raw))}`;
    if (fn === 0x41) { const bank = numberOf(raw), v = (raw[11] | raw[12] << 7 | raw[13] << 14) << 11 >> 11; return raw[9] === 2 ? `motion ${3 + (raw[10] >> 6)}, step ${(raw[10] & 63) + 1}: ${v ? v - 1 : 'none'}` : `${bank ? `part ${bank - 15} ${partNames.get(raw[10]) ?? raw[10]}` : setNames.get(raw[10]) ?? raw[10]}: ${v}`; }
    return WORDS[fn] ?? `${NAME} message`;
  }
  const goodSet = (b) => { if (b.length !== 15) return false; const bank = numberOf(b), v = (b[11] | b[12] << 7 | b[13] << 14) << 11 >> 11; if (b[9] === 2) return !bank && v >= 0 && v <= 128; if (b[9] || bank > 31 || bank > 0 && bank < 16) return false; return inRange(bank, b[10], v); };
  // a value outside its range stops the unit (seen with Chord Set): such a message is not sent
  const RANGES = new Map(D.PATTERN_PARAMS.filter((p) => p.live && p.live[0] !== 'm' && (p.live[0] === 'p' || p.live[0] === 0)).map((p) => { const l = p.options?.map((o) => o[0]); return [p.live[0] === 'p' ? `0/${p.live[1][0]}` : `1/${D.settings[p.live[1]][3]}`, l ? [Math.min(...l), Math.max(...l)] : [p.min, p.max]]; }));
  const inRange = (bank, id, v) => { const r = RANGES.get(`${bank ? 1 : 0}/${id}`); return !!r && v >= r[0] && v <= r[1]; };
  const goodStore = (b) => numberOf(b) < PATTERNS;
  function libraryItems(msgs) {
    return msgs.flatMap((raw, k) => {
      const fn = fnOf(raw), d = DUMPS.includes(fn) ? D.dump(raw) : null; if (!d) return [];
      if (fn === 0x51) return [{ key: `m${k}`, label: 'Global settings', name: '', object: 'global', data: d, msgs: [raw] }];
      return [{ key: `m${k}`, label: fn === 0x4c ? `Pattern ${patternLabel(numberOf(raw))}` : 'Pattern', name: B.patternWord(d), object: 'pattern', data: d, msgs: [raw] }];
    });
  }
  /** Pattern files of the memory card (.e2pat, .e2allpat; sampler .e2spat, .e2sallpat). */
  function readFile(_name, bytes) {
    const f = D.file.open(bytes); if (!f) return null; const one = f.patterns.length === 1;
    return f.patterns.map((d, i) => ({ label: one ? 'Pattern' : `Pattern ${patternLabel(i)}`, name: B.patternWord(d), object: 'pattern', data: d, msgs: [one ? M.pattern({}, d) : M.store({}, i, d)] }));
  }
  const page = (key, label, icon, name) => ({
    key, label, icon,
    view: (root, g) => {
      let v = null, gone = false;
      import('./korg-e2-pages.js').then((m) => { if (!gone) v = m[name](root, g, def); }).catch((err) => g.error?.(err, label));
      return { destroy: () => { gone = true; v?.destroy?.(); } };
    },
  });
  const seconds = 18735 / 3125;
  const def = {
    simulate: () => e2Sim(D),
    coverage: texts.coverage,
    sysex: { manufacturer: [0x42], model: [0x00, 0x01, D.id] },
    deviceId: false, sds: false, // the messages carry the MIDI channel; no sample dump
    identity: (raw) => raw?.[1] === 0x7e && raw[3] === 6 && raw[4] === 2 && raw[5] === 0x42 && raw[6] === D.id && raw[7] === 1,
    describeIdentity: (raw) => (raw?.[5] === 0x42 && raw[6] === D.id && raw[7] === 1 ? D.full : null),
    recognise: (raw) => fnOf(raw) !== null, isOwn: D.isOurs, isRequest: is(0x10, 0x1c, 0x0e),
    unitSetup: [
      { name: 'MIDI Channel', where: 'Global', value: 'the channel selected here', required: true, need: 'every message.' },
      { name: 'MIDI RX Filter', where: 'Global', value: 'Off', required: true, need: 'notes, knobs and pattern changes.', more: 'Off means that nothing is filtered. Dumps work with every setting.' },
      { name: 'Clock Mode', where: 'Global', value: 'Auto', need: 'Start, Stop and the tempo from the editor.' },
    ],
    gapAfter: (raw) => ((raw[0] & 0xf0) === 0xc0 || raw.length === 8 && (raw[6] & 0xf0) === 0xc0 ? 100 : { 0x40: 30, 0x4c: 60, 0x51: 60, 0x41: 1 }[fnOf(raw)] ?? 0),
    awaitOnSend: (raw) => (DUMPS.includes(fnOf(raw)) ? { answer: is(TAKEN, ...BAD), ok: is(TAKEN), timeout: 14000 } : null),
    skipOnSend: (raw) => {
      if (raw[0] !== 0xf0) return null;
      const fn = fnOf(raw);
      if (fn === null) return raw[1] === 0x42 ? `not a message of the ${NAME} editor` : null; // other Korg models, hidden messages of the unit
      if (BAD.includes(fn) || fn === TAKEN) return 'answer of the unit';
      if (fn === 0x41) return goodSet(raw) ? null : 'value outside its range';
      if (![...DUMPS, 0x10, 0x1c, 0x0e].includes(fn)) return `message the ${NAME} editor does not send`;
      if (DUMPS.includes(fn) && !D.dump(raw)) return 'damaged dump';
      return (fn === 0x4c || fn === 0x1c) && !goodStore(raw) ? 'pattern outside the memory' : null;
    },
    // a file's messages are on the channel they were read on
    rewriteOnSend: (raw, ctx) => { if (!DUMPS.includes(fnOf(raw)) || (raw[2] & 15) === B.chOf(ctx)) return null; const m = Uint8Array.from(raw); m[2] = 0x30 | B.chOf(ctx); return [m]; },
    sendQuestion: (msgs) => {
      const l = storesIn(msgs).map(patternLabel), what = [l.length ? `pattern${l.length > 1 ? 's' : ''} ${l.length > 6 ? `${l[0]} to ${l.at(-1)} (${l.length})` : l.join(', ')}` : '', msgs.some(is(0x51)) ? 'the global settings' : ''].filter(Boolean);
      return what.length ? { title: `Send to the ${NAME}`, text: `This replaces ${what.join(' and ')} on the ${NAME}.`, ok: 'Send', ...(l.length > MANY ? { dumpFirst: true } : {}) } : null;
    },
    beforeWrite, describe, libraryItems, readFile, groove,
    objects: [pattern, global],
    pages: [page('files', 'Pattern files', '🗎', 'filesPage'), ...(D.S ? [page('samples', 'Samples', '∿', 'samplesPage')] : [])],
    requests: [...upTo(PATTERNS).map((i) => ({ label: `Pattern ${patternLabel(i)}`, bytes: (ctx) => M.askStored(ctx, i) })), { label: 'Global settings', bytes: (ctx) => M.askGlobal(ctx) }, { label: 'Pattern being edited', bytes: (ctx) => M.askPattern(ctx) }],
    fullDump: [
      ...upTo(PATTERNS).map((i) => ({ request: `Pattern ${patternLabel(i)}`, entry: 'Patterns', expect: 1, accept: (raw) => fnOf(raw) === 0x4c && numberOf(raw) === i, timeout: 14000, seconds })),
      { request: 'Global settings', entry: 'Global settings', expect: 1, accept: is(0x51), timeout: 4000, seconds: 0.1 },
    ],
    midiNotes: [
      'Part 1 plays and sends on MIDI channel 1, part 2 on channel 2, and so on to 16: notes and knobs.',
      'Bank select 0 / 0 and program change 0-127 on the global channel: patterns 001-128. Bank select 0 / 1 and 0-121: patterns 129-250.',
      ...texts.midi,
      `MIDI cable: one pattern takes ${seconds.toFixed(0)} seconds, all of them ${texts.minutes} minutes. USB is much faster.`,
    ],
  };
  def.e2 = { D, stateOf, patternAt, keepEdit }; // for korg-e2-pages.js
  def._test = { D, pattern, global, groove, pending, sendChanges, readPattern, readAll, writePattern, heard, patternAt, beforeWrite, readFile };
  return def;
}
