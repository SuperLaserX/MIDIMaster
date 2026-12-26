// The 3rd Wave and 3rd Wave 8M editors: one definition for both, from the maker's MIDI specification 2.0 and the 8M's manual 1.9.
// No unit and no firmware has been looked at: docs/devices/groove-3rdwave.md says what is still to be seen on one.
//
// Live edits go as NRPN (number 0 first says which part). Programs, wavetables and samples go as SysEx, and the unit reports when it
// has taken each one: nothing else is sent before that.

import { charRange } from '../generic/namefield.js';
import * as X from './groove-3rdwave-codec.js';
import * as P from './groove-3rdwave-params.js';
import { programToCommon, programFromCommon } from './groove-3rdwave-translate.js';
import { waveTools } from './groove-3rdwave-wavetable.js';
import { samplesPage, sequencesPage, screenPage } from './groove-3rdwave-pages.js';
import { simulate } from './groove-3rdwave-sim.js';

const { C } = X;
const NRPN = 2;
const AT = 'GLOBAL button, the cursor soft knob to the line, then the edit soft knob';
/** What the panel shows and what later systems replaced: no part of a program's sound, so not compared. */
const PANEL = new Set([33, ...Array.from({ length: 8 }, (_, i) => 43 + i), 51, 52, 53, 54, 56, 65, 66, 67, 68, 69, 75, 424, 425, 426, 427, 428, 458, 459]);
const TEXT = Array.from({ length: X.NAME }, (_, i) => i + 1);
/** Same program: name, settings and number of events. The order of the list does not matter. */
export const sameProgram = (a, b) => X.nameOf(a) === X.nameOf(b) && X.events(a).length === X.events(b).length
  && X.PROGRAM_NUMBERS.every((n) => PANEL.has(n) || TEXT.includes(n) || X.get(a, n) === X.get(b, n)) && [0, 1, 2, 3].every((p) => X.PART_NUMBERS.every((n) => X.get(a, n, p) === X.get(b, n, p)));

/** ms a message of n bytes takes on this connection. */
const DIN = 3.125, USB = 40;
const rate = (g, n) => n / (g?.link?.key === 'usb' ? USB : DIN);
const PROGRAM_SIZE = 8000; // a program without sequences has 5 KB; one with many has more

export function thirdWave({ model, name, parts, voices, outputs, poly, desktop }) {
  const M = X.messages(model);
  const info = { model, parts, voices, outputs, poly, desktop };
  const isDone = (id) => (m) => m.id === id;
  async function ask(g, bytes, ok, timeout = 3000) {
    const r = await g.client.request(bytes, { match: (_m, raw) => { const id = X.idOf(raw); if (id === null) return false; const m = X.parse(raw); return !!m && ok(m); }, timeout });
    return X.parse(Uint8Array.from(r.raw ?? r));
  }
  const readProgram = async (g, b, n) => X.complete((await ask(g, M.programReq(b, n), (m) => m.id === C.program && m.bank === b && m.n === n, 4000 + 3 * rate(g, PROGRAM_SIZE))).body);
  const readEdit = async (g) => X.complete((await ask(g, M.editReq(), isDone(C.edit), 4000 + 3 * rate(g, PROGRAM_SIZE))).body);
  const readGlobal = async (g) => X.completeGlobal((await ask(g, M.globalReq(), isDone(C.global))).body);
  const sendEdit = (g, d) => ask(g, M.edit(d), isDone(C.editDone), 5000 + 2 * rate(g, d.length));

  // ---------------------------------------------------------------- single settings
  const offsets = (ctx) => !!(ctx?.data?.global && X.get(ctx.data.global, 462));
  /** The CCs of one setting. A part's: number 0 names the part, or the number itself does when the unit is set so. */
  function setting(ctx, n, v, part) {
    const ch = ctx?.channel ?? 0;
    if (!X.isPart(n)) return X.cc(ch, n, v);
    return offsets(ctx) ? X.cc(ch, n + 1000 * part, v) : [...X.cc(ch, 0, 1 << part), ...X.cc(ch, n, v)];
  }
  const sendParam = (p, _v, d, ctx) => { const part = p.which(d); return setting(ctx, p.nrpn, X.get(d, p.nrpn, part), part); };

  /** Puts what is turned on the unit into the page (MIDI Param Send on NRPN), drawn a few times a second. */
  const followed = new WeakSet();
  function followPanel(g) {
    if (!g?.transport?.on || followed.has(g)) return;
    followed.add(g);
    const at = { hi: 0, lo: 0, msb: 0, mask: 1 };
    let timer = null;
    const dirty = new Set();
    g.transport.on('midi', (raw) => {
      if ((raw[0] & 0xf0) !== 0xb0) return;
      const [, c, v] = raw;
      if (c === 99) at.hi = v; else if (c === 98) at.lo = v; else if (c === 6) at.msb = v; else if (c === 38) {
        let n = (at.hi << 7) | at.lo, mask = at.mask;
        const value = (at.msb << 7) | v;
        if (n === 0) { at.mask = value & 15; return; }
        if (n >= 1000 && n < 4000) { mask = 1 << Math.floor(n / 1000); n %= 1000; } else if (offsets(g.ctx)) mask = 1;
        const key = X.isGlobal(n) ? 'global' : 'program';
        const d = g.objectData?.[key];
        if (n > X.LAST || !d || !g.loadedKeys?.has(key)) return;
        if (X.isPart(n)) { for (let p = 0; p < X.PARTS; p++) if (mask & (1 << p)) X.put(d, n, value, p); } else X.put(d, n, value);
        dirty.add(key);
        timer ??= setTimeout(() => { timer = null; for (const k of dirty) g.emit('object', k); dirty.clear(); }, 200);
      }
    });
  }

  // ---------------------------------------------------------------- wavetable names
  async function waveName(g, t, i) {
    const m = await ask(g, M.waveNameReq(t, i), (x) => x.id === C.waveName && x.type === t && x.n === i, 1500);
    g.setSlotName('wave', t, i, m.text);
  }
  async function readCounts(g) { P.known.counts = (await ask(g, M.counts(), isDone(C.countsIs))).counts; return P.known.counts; }
  /** After a table or multisample was sent: how many there are now, and its name. */
  async function refresh(g, t, i, text) {
    P.known.counts = null;
    try { await readCounts(g); } catch (err) { if (err?.cancelled) throw err; /* an older OS */ }
    if (text !== undefined) g.setSlotName('wave', t, i, text);
  }
  const readWaves = {
    label: 'Wavetable names', needs: ['sysex', 'reply'],
    run: async ({ g }) => {
      P.known.counts = null;
      const counts = await readCounts(g);
      for (const t of [X.P, X.U, X.S]) for (let i = 0; i < Math.min(X.LIMITS[t], counts[t]); i++) { if (g.destroyed) return; await waveName(g, t, i); }
    },
  };

  // ---------------------------------------------------------------- program
  const params = P.programParams(info);
  const NAME_FIELD = { length: X.NAME, get: X.nameOf, set: X.setName, chars: charRange(32, 126), help: `${X.NAME} characters: letters, digits and signs`, keys: TEXT.map((n) => `n${n}`) };
  /** Opens stored program b, n, whose data is d: by bank and program change, so the unit shows it, else into the edit buffer. */
  async function openProgram(api, b, n, d) {
    const { g } = api, ch = api.ctx.channel ?? 0;
    api.send([[0xb0 | ch, 32, b], [0xc0 | ch, n]]);
    try { if (sameProgram(await readEdit(g), d)) return; } catch (err) { if (err?.cancelled) throw err; /* no answer: send it */ }
    await sendEdit(g, d);
  }
  const editMsgs = (d) => [M.edit(d)];
  const program = {
    key: 'program', page: 'Program', icon: '◆', label: 'Program', init: X.initProgram, anyLength: true, params, sections: P.SECTIONS, layout: P.programLayout(params), groupInfo: P.programInfo(params), cols: 3, autoLoad: true, namesFrom: ['wave'],
    warning: (ctx) => (ctx?.loaded?.has?.('global') && X.get(ctx.data.global, 447) !== NRPN ? 'Single changes are not heard: MIDI Param Receive must be NRPN (Global page). "Send to edit buffer" works either way.' : null),
    note: 'Changes play at once. Store keeps them.',
    name: X.nameOf, setName: X.setName,
    nameField: { ...NAME_FIELD, send: (d, ctx) => TEXT.flatMap((n) => setting(ctx, n, X.get(d, n), 0)) },
    fetch: async (api) => { followPanel(api.g); return readEdit(api.g); },
    sendParam,
    sendAll: { label: 'Send to edit buffer', title: 'Send the whole program; nothing is stored', build: editMsgs },
    toSyx: (d) => M.edit(d),
    fromSyx: (msgs) => { for (const r of msgs) { const m = X.parse(r); if (m && (m.id === C.edit || m.id === C.program)) return X.complete(m.body); } return null; },
    receive: (raw) => { const m = X.parse(raw); return m?.id === C.edit ? X.complete(m.body) : null; },
    actions: [
      { label: 'Init', title: 'One sawtooth, filters open', run: async (api) => { const d = X.initProgram(); api.setData(d); await sendEdit(api.g, d); } },
      { label: 'Copy part', title: 'Copies the settings of one part to another; the program is sent to the edit buffer', run: (api) => copyPart(api) },
      { label: 'Sequencer play', title: 'Presses PLAY', run: (api) => api.send([0xb0 | (api.ctx.channel ?? 0), 56, 127]) },
      { label: 'Sequencer stop', title: 'Releases PLAY', run: (api) => api.send([0xb0 | (api.ctx.channel ?? 0), 56, 0]) },
    ],
    slots: {
      label: 'Programs', banks: Array.from({ length: X.BANKS }, (_, b) => [b, `Bank ${b + 1}`]), count: X.SLOTS, slotLabel: X.slotLabel, name: X.nameOf, writable: () => true, autoNames: [0],
      recall: () => null,
      fetchName: async (api, b, i) => {
        if (api.g._noNames) return X.nameOf(await readProgram(api.g, b, i));
        try { return (await ask(api.g, M.nameReq(b, i), (m) => m.id === C.name && m.bank === b && m.n === i, 1500)).text; } catch (err) { if (err?.cancelled) throw err; const text = X.nameOf(await readProgram(api.g, b, i)); api.g._noNames = true; return text; } // before OS 2.0
      },
      play: async (api, b, i) => { api.setData(await program.slots.fetch(api, b, i)); },
      fetch: async (api, b, i) => { const d = await readProgram(api.g, b, i); await openProgram(api, b, i, d); return d; },
      store: (b, i, _ctx, d) => [M.program(b, i, d)],
      stored: async (api, b, i, d) => sameProgram(await readProgram(api.g, b, i), d),
    },
    toCommon: (d, ctx) => programToCommon(d, ctx?.names?.wave), fromCommon: programFromCommon,
    generator: { exclude: ['Not used', 'Name', 'Panel', 'Part shown', 'Metronome', 'Song', 'Pattern lengths', 'Sequencer', 'Output routing', 'MPE', 'Keyboard'] },
  };
  async function copyPart(api) {
    const list = Array.from({ length: parts }, (_, i) => ({ value: String(i), label: `Part ${i + 1}` }));
    const from0 = P.partOf(api.data, parts);
    const r = await api.form('Copy part', [{ key: 'from', label: 'From', type: 'select', options: list, value: String(from0) }, { key: 'to', label: 'To', type: 'select', options: list, value: String((from0 + 1) % parts) }], 'Copy');
    if (!r || r.from === r.to) return;
    const d = Uint8Array.from(api.data), [from, to] = [Number(r.from), Number(r.to)];
    for (const n of X.PART_NUMBERS) X.put(d, n, X.get(d, n, from), to);
    for (const n of [397, 401, 405, 409, 416, 429]) X.put(d, n + to, X.get(d, n + from));
    X.put(d, 69, to);
    api.setData(d);
    await sendEdit(api.g, d);
  }

  // ---------------------------------------------------------------- global
  const gParams = P.globalParams(info);
  /** The connection's own settings: never changed by a backup. */
  const CONNECTION = [445, 446, 447, 464, 465];
  const globalMsgs = (d, ctx) => X.GLOBAL_NUMBERS.filter((n) => !CONNECTION.includes(n)).flatMap((n) => X.cc(ctx?.channel ?? 0, n, X.get(d, n)));
  const global = {
    key: 'global', page: 'Global', icon: '⚙', label: 'Global', init: X.initGlobal, params: gParams, cols: 2, autoLoad: true, namesFrom: [],
    sections: [{ key: 'common', label: 'Settings' }, { key: 'parts', label: 'MIDI channels' }, ...Array.from({ length: parts }, (_, i) => ({ key: `part${i}`, label: `Part ${i + 1}` }))],
    multi: {
      tab: 'parts', label: 'Parts', count: parts, section: (i) => `part${i}`, partLabel: (i) => `Part ${i + 1}`,
      mode: { param: 'MIDI Multitimbral Mode', value: 1, note: 'Each part has a MIDI channel of its own only with MIDI Multitimbral Mode on. MIDI MPE Mode comes before it.' },
      channels: Array.from({ length: 16 }, (_, c) => [c, String(c + 1)]),
      columns: [{ label: 'Channel', params: ['MIDI Channel'], role: 'channel' }],
    },
    note: 'MIDI in and out channel, tuning, pedals, local control, brightness and the arpeggiator\'s notes over MIDI are set on the unit only.',
    fetch: (api) => { followPanel(api.g); return readGlobal(api.g); },
    sendParam,
    sendAll: { label: 'Send to unit', title: 'Send the settings, except those of the connection itself (SysEx, cables, parameter send and receive)', build: globalMsgs },
    toSyx: (d) => M.of(C.global, d),
    fromSyx: (msgs) => { for (const r of msgs) { const m = X.parse(r); if (m?.id === C.global) return X.completeGlobal(m.body); } return null; },
    receive: (raw) => { const m = X.parse(raw); return m?.id === C.global ? X.completeGlobal(m.body) : null; },
  };

  // ---------------------------------------------------------------- files and dumps
  const waveKind = (m) => (m.type === X.S ? 'multisample' : 'wavetable');
  function describe(raw) {
    if (!X.isOwn(raw)) return null;
    const m = X.parse(raw);
    if (!m) return `${name} message`;
    switch (m.id) {
      case C.program: return `${name} program ${X.slotLabel(m.bank, m.n)} "${X.nameOf(m.body)}"`;
      case C.edit: return `${name} program edit buffer "${X.nameOf(m.body)}"`;
      case C.name: return `${name} name of ${X.slotLabel(m.bank, m.n)}: "${m.text}"`;
      case C.wave: return `${name} ${waveKind(m)} ${X.waveLabel(m.type, m.n)} "${m.text}"`;
      case C.waveName: return `${name} name of ${X.waveLabel(m.type, m.n)}: "${m.text}"`;
      case C.sample: return `${name} sample of ${X.waveLabel(X.S, m.n)} "${m.sample.name}"`;
      case C.sampleParams: return `${name} sample settings "${m.sample.name}"`;
      case C.params: return `${name} settings of ${X.waveLabel(X.S, m.n)}: ${m.count} samples`;
      case C.countsIs: return `${name} wavetables: ${m.counts[X.P]} P, ${m.counts[X.U]} U, ${m.counts[X.S]} S`;
      case C.global: return `${name} global settings`;
      case C.programReq: case C.programShortReq: return `${name} request program ${X.slotLabel(m.bank, m.n)}`;
      case C.nameReq: return `${name} request the name of ${X.slotLabel(m.bank, m.n)}`;
      case C.waveReq: case C.waveNameReq: return `${name} request ${m.id === C.waveReq ? '' : 'the name of '}${X.waveLabel(m.type, m.n)}`;
      case C.programDone: return `${name} program ${X.slotLabel(m.bank, m.n)} stored`;
      case C.waveDone: return `${name} ${waveKind(m)} ${X.waveLabel(m.type, m.n)} stored`;
      case C.editDone: case C.sampleDone: case C.paramsReady: case C.sampleParamsDone: return `${name}: done`;
      case C.clearSamples: return `${name} clear the sample memory`;
      case C.deleteSlot: return `${name} delete ${X.waveLabel(X.S, m.n)}`;
      case C.screen[0]: case C.screen[1]: case C.screen[2]: return `${name} display text`;
      default: return `${name} request`;
    }
  }
  const REQUESTS = new Set([C.programReq, C.editReq, C.counts, C.programShortReq, C.waveNameReq, C.waveReq, C.nameReq, C.hashReq, C.findHash, ...C.screenReq, C.freeReq, C.paramsReq, C.globalReq]);
  const DUMPS = new Set([C.program, C.edit, C.global, C.wave, C.sample]);
  const isDump = (raw) => DUMPS.has(X.idOf(raw)) && !!X.parse(raw);
  function libraryItems(msgs) {
    const items = [];
    let multi = null;
    msgs.forEach((r, i) => {
      const m = X.parse(r), key = `${i}`;
      if (m?.id === C.program || m?.id === C.edit) items.push({ key, label: m.id === C.edit ? 'Edit buffer' : `Program ${X.slotLabel(m.bank, m.n)}`, name: X.nameOf(m.body), object: 'program', data: X.complete(m.body), msgs: [r] });
      else if (m?.id === C.global) items.push({ key, label: 'Global settings', name: 'Global settings', object: 'global', data: X.completeGlobal(m.body), msgs: [r] });
      else if (m?.id === C.wave) { multi = { key, label: `${m.type === X.S ? 'Multisample' : 'Wavetable'} ${X.waveLabel(m.type, m.n)}`, name: m.text, msgs: [r] }; items.push(multi); if (m.type !== X.S) multi = null; }
      else if (m?.id === C.sample && multi) multi.msgs.push(r);
      else items.push({ key, label: `Message ${i + 1}`, name: '', msgs: [r] });
    });
    return items;
  }
  // a backup sent back: each message waits for the unit's word that it is done
  const awaitOnSend = (bytes) => {
    const m = X.parse(bytes);
    const at = (id, ok = () => true, extra = 0) => ({ timeout: 8000 + extra + 2 * bytes.length / DIN, answer: (raw) => { const x = X.parse(raw); return x?.id === id && ok(x); }, ok: () => true });
    switch (m?.id) {
      case C.program: return at(C.programDone, (x) => x.bank === m.bank && x.n === m.n);
      case C.edit: return at(C.editDone);
      case C.wave: return at(C.waveDone, (x) => x.type === m.type && x.n === m.n, 15000);
      case C.sample: return at(C.sampleDone, undefined, 60000);
      default: return null;
    }
  };
  const rewriteOnSend = (bytes, ctx) => {
    const m = X.parse(bytes);
    if (m?.id === C.global) return globalMsgs(X.completeGlobal(m.body), ctx);
    if (X.isOwn(bytes) && m && bytes[4] !== model) { const b = Uint8Array.from(bytes); b[4] = model; return [b]; }
    return null;
  };
  const step = (entry, label, bytes, accept, more = {}) => ({ entry, label, group: entry, bytes: () => bytes, accept: (raw) => { const m = X.parse(raw); return !!m && accept(m); }, expect: 1, timeout: 12000, retry: 1, seconds: 1.7, ...more });
  const slotSteps = (t, title, more) => Array.from({ length: P.countOf(t) }, (_, i) => step(title, `${title} ${X.waveLabel(t, i)}`, M.waveReq(t, i), (m) => (m.id === C.wave && m.type === t && m.n === i) || (t === X.S && m.id === C.sample && m.n === i), { retry: 0, optional: true, ...more }));
  /** A multisample is complete with as many samples as its first message says. */
  const allSamples = (got) => { const head = got.map((r) => X.parse(r)).find((m) => m?.id === C.wave); return !!head && got.length > (head.count ?? 0); };
  const basic = [
    step('Global settings', 'Global settings', M.globalReq(), (m) => m.id === C.global, { seconds: 0.1 }),
    ...Array.from({ length: X.BANKS }, (_, b) => Array.from({ length: X.SLOTS }, (_x, n) => step(`Programs bank ${b + 1}`, `Program ${X.slotLabel(b, n)}`, M.programReq(b, n), (m) => m.id === C.program && m.bank === b && m.n === n))).flat(),
  ];
  let dump = null;
  /** The slots in use are asked for only, once the unit said how many there are. */
  const fullDump = () => {
    if (dump?.counts !== P.known.counts || !dump) {
      dump = { counts: P.known.counts, steps: [...basic, ...slotSteps(X.P, 'P wavetables', { seconds: 12, timeout: 30000 }), ...slotSteps(X.U, 'U wavetables', { seconds: 96, timeout: 200000 }), ...slotSteps(X.S, 'Multisamples', { seconds: 60, timeout: 15000, quiet: 300000, expect: allSamples })] };
    }
    return dump.steps;
  };

  const link = ({ output = '', input = '' } = {}) => {
    const can = ['sysex', 'cc', 'nrpn', 'pc', 'notes', 'reply'];
    return /3rd ?wave|groove ?synth/i.test(`${output} ${input}`)
      ? { key: 'usb', label: 'USB', short: 'USB', can, gap: 5, note: 'USB: every message, both ways.' }
      : { key: 'din', label: 'MIDI', short: 'DIN', can, gap: 10, note: 'MIDI: every message, both ways. A program takes about 2 s, a U wavetable a minute and a half.' };
  };
  /** How long to leave the unit alone after a message that has no answer of its own. Not measured on a unit. */
  function gapAfter(b) {
    if (b[0] !== 0xf0) return (b[0] & 0xf0) === 0xc0 ? 300 : 0;
    const id = X.idOf(b);
    return [C.program, C.edit, C.wave, C.sample].includes(id) ? b.length / DIN + 50 : id === C.waveName ? 100 : 0;
  }
  const pages = [
    { key: 'samples', label: 'Samples', icon: '∿', view: samplesPage({ M, ask, rate, refresh, waveName }) },
    { key: 'sequences', label: 'Sequences', icon: '♪', view: sequencesPage },
    ...(model === 1 ? [{ key: 'screen', label: 'Unit display', icon: '▭', view: screenPage({ M, ask }) }] : []),
  ];
  return {
    coverage: `Every program and global setting of the maker's MIDI specification 2.0, with the unit's own texts; the ${X.BANKS * X.SLOTS} programs read, opened and stored; wavetables and multisamples both ways.`,
    sysex: { manufacturer: X.FAMILY, model },
    deviceId: false,
    gapAfter, link, simulate: () => simulate(model),
    speedTest: { read: { probe: { label: 'Wavetable counts', bytes: () => M.counts(), match: (raw) => X.idOf(raw) === C.countsIs }, dump: 'program' } },
    unitSetup: [
      { name: 'MIDI Sysex Enable', value: 'on', where: AT, need: 'reading and storing programs.', required: true },
      { name: 'MIDI Param Receive', value: 'NRPN', where: AT, need: 'hearing changes made here at once.', required: true },
      { name: 'MIDI In Cable, MIDI Out Cable', value: 'the connection you use, or both', where: AT, need: 'messages to and from the unit.', required: true, more: 'USB alone moves large data such as wavetables fastest.' },
      { name: 'MIDI In Channel', value: 'the channel selected here', where: AT, need: 'single changes and program changes.', required: true },
      { name: 'MIDI Param Send', value: 'NRPN', where: AT, need: 'the page to follow the unit\'s knobs.' },
    ],
    describe, recognise: isDump, isOwn: isDump, isRequest: (raw) => REQUESTS.has(X.idOf(raw)),
    neverSend: (raw) => { const id = X.idOf(raw); return id === C.clearSamples ? 'it clears the sample memory' : id === C.deleteSlot ? 'it deletes a multisample' : null; },
    skipOnSend: (raw) => { const m = X.parse(raw); return m && [C.counts, C.countsIs, C.name, C.hash, C.hashOfIs, C.foundHash, C.free, ...C.screen, C.programDone, C.editDone, C.waveDone, C.sampleDone].includes(m.id) ? 'an answer of the unit' : null; },
    libraryItems, rewriteOnSend, awaitOnSend,
    wavetables: waveTools({ msgs: M, ask, refresh, rate }),
    objects: [program, global],
    connectTasks: [readWaves],
    pages,
    requests: [{ label: 'Edit buffer', bytes: () => M.editReq() }, { label: 'Global settings', bytes: () => M.globalReq() }, { label: 'Wavetable counts', bytes: () => M.counts() }],
    get fullDump() { return fullDump(); },
    _: { M, setting },
  };
}
