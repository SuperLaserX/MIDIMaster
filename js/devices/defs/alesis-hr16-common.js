// Alesis HR-16 (1987) and HR-16:B (1989): 16 bit drum machines, 49 voices, 16 pads with touch, 100 patterns (each with
// its own drum set) and 100 songs. One definition for both, from their own code (HR-16 OS v1.07 / v1.09, HR-16:B
// OS v2.00, 8031), run in an emulator (tools/alesis/emu/hr16_units.mjs, check_hr16.mjs); docs/devices/alesis-hr16.md.
//
// Over MIDI (F0 00 00 0E 01 <op> ... F7, no channel, no checksum):
//   00 the whole memory, both ways: the unit writes it as it arrives and restarts. The HR-16 v1.x knows nothing else:
//      it sends its memory only from its panel (hold TAPE, <, RECORD), so the editor waits for that.
//   07 asks the HR-16:B for its memory, 09 whether it is there, 01 selects a pattern (it tells its own choices the
//      same way), 08 puts a drum set into the pattern that is selected, heard at once. Its page SYSTEM EXCL must be on.
//      An HR-16 that answers 09 is asked the same way.
// Everything that is stored goes as one memory: read, changes put in, sent, read again.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, hashBytes, nearestName, tidy } from './translate-helpers.js';
import { padLabel } from './drum-pads.js';
import * as M from './alesis-hr16-memory.js';
import * as S from './alesis-hr16-model.js';

const { msg, pp2, stateOf } = S;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const wireMs = (n) => n * 0.32; // DIN MIDI: 320 us a byte
export const RESTART_MS = 2500; // its start-up after it took a memory (1.7 s in the emulator)
export const SEND_STEPS = 'stop it, hold TAPE and press < once (SEND ALL PATTS & SONGS OUT MIDI), then press RECORD';
const SET = M.SET_SIZE, OBJ = SET + 1; // the drum set object: its bytes, then the pattern it is of (255: none yet)
const NONE = 255;
const at = (a) => a - M.BASE;
const setBytes = (d) => S.cleanSet(d.slice(0, SET));
const setObject = (set, n = NONE) => Uint8Array.from([...S.cleanSet(set), n]);

/** The definition of one of the two models (S.KINDS). */
export function hr16Definition(k) {
  const NAME = `the ${k.name}`, The = `The ${k.name}`;
  const VOICES = k.voices;
  const ownMemory = (raw) => { if (!M.isMemory(raw)) return false; try { const m = M.memoryOf(raw); M.parseMemory(m); return M.isB(m) === k.b; } catch { return false; } };

  // -------------------------------------------------------------- the whole memory: read, change, send, read back
  /** The unit follows and is followed: a pattern chosen on its panel, an edit undone. */
  function wire(g) {
    if (g.hr16Wired || !g.on) return;
    g.hr16Wired = true;
    const st = stateOf(g);
    g.client?.on?.('unsolicited', (_m, raw) => {
      const n = raw ? S.chosenOf(raw) : null;
      if (n === null || n > 99 || !st.copy || st.previewing) return;
      st.live = n;
      if (g.loadedKeys?.has('set')) g.setObjectData('set', setObject(S.setAt(k, st, n), n));
    });
    g.on('groove-batch', (what) => {
      const d = g.objectData?.set;
      if (!what?.reload || !st.copy || !g.loadedKeys?.has('set') || !(d?.[SET] < 100)) return;
      const next = setObject(S.setAt(k, st, d[SET]), d[SET]);
      if (!next.every((v, i) => v === d[i])) g.setObjectData('set', next);
    });
  }
  const ask = (api, bytes, match, timeout) => api.g.client.request(Uint8Array.from(bytes), { match: (_m, raw) => match(raw), timeout }).then((r) => r.raw ?? r);
  const wrongModel = (mem) => { if (M.isB(mem) !== k.b) throw new Error(`This memory is an ${k.b ? 'HR-16' : 'HR-16:B'}'s: choose that model on the front page.`); return mem; };
  /** Wait for the memory the unit sends from its panel; who asks meanwhile gets the same one. */
  function listen(api) {
    const st = stateOf(api.g);
    return (st.waiting ??= hear(api).finally(() => { st.waiting = null; }));
  }
  function hear(api, first = 120000) {
    const tr = api.g.transport;
    if (!tr?.on) return Promise.reject(new Error('No MIDI input is open.'));
    api.toast(`Now on ${NAME}: ${SEND_STEPS}.`, 'info', 15000);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { off?.(); reject(new Error(`Nothing arrived. On ${NAME}: ${SEND_STEPS}.`)); }, first);
      const off = tr.on('sysex', (raw) => { if (M.isMemory(raw)) { clearTimeout(timer); off?.(); resolve(Uint8Array.from(raw)); } });
      // demo mode: the simulated unit sends as if RECORD was pressed
      if (tr.sim?.panel && typeof tr._reply === 'function') tr.sim.panel().forEach((m) => tr._reply(m, 300));
    });
  }
  async function requestMemory(api) {
    const st = stateOf(api.g);
    if (!k.b && !st.remote) { try { await ask(api, msg.hello(), S.isHello, 700); st.remote = true; } catch (err) { if (err?.cancelled) throw err; } }
    if (!k.b && !st.remote) return wrongModel(M.memoryOf(await listen(api)));
    let raw;
    try { raw = await ask(api, msg.memory(), M.isMemory, 20000); } catch (err) {
      if (err?.cancelled) throw err;
      throw new Error(`${The} did not send its memory. Stop it, set MIDI/UTIL page 15, SYSTEM EXCL, to ON, and check that MIDI goes both ways.`);
    }
    return wrongModel(M.memoryOf(raw));
  }
  const setupData = (g) => (g.loadedKeys?.has('setup') ? g.objectData?.setup : null) ?? null;
  const redraw = (g) => g.emit?.('groove-batch', { reload: true });
  function take(g, copy, mem) {
    const st = stateOf(g), was = setupData(g);
    const setup = st.copy && was ? S.setupOf(S.merged(st, was, copy).head) : S.setupOf(copy.head);
    st.copy = copy; st.at = Date.now(); st.live = null;
    for (const what of ['patterns', 'songs']) for (const [i, b] of [...st[what]]) S.keep(st, what, i, b);
    g.setObjectData?.('setup', setup);
    g.setObjectData?.('memory', mem);
  }
  /** Read the memory; the changes not sent stay on top. */
  async function readMemory(api) {
    const g = api.g, st = stateOf(g);
    wire(g);
    const mem = await requestMemory(api);
    take(g, M.parseMemory(mem), mem);
    if (!(g.objectData?.set?.[SET] < 100)) { const n = M.selectedOf(st.copy.head); g.setObjectData?.('set', setObject(S.setAt(k, st, n), n)); }
    redraw(g);
    return st;
  }
  const needCopy = async (api) => { const st = stateOf(api.g); return st.copy ? st : readMemory(api); };

  /** Send a whole memory, wait for the restart, read it back: { back, diff }, or null when it was not checked. */
  async function putMemory(api, m) {
    const g = api.g, st = stateOf(g), mem = M.buildMemory(m);
    const bytes = M.memoryMessage(mem);
    await g.client.send(Uint8Array.from(bytes));
    await sleep(wireMs(bytes.length) + RESTART_MS);
    if (!k.b && !st.remote) {
      if (!(await api.confirm('Check it?', `Sent. ${The} shows SELECT SONG when it has started again. To check what arrived, choose Check, then on ${NAME}: ${SEND_STEPS}.`, 'Check'))) return null;
    } else {
      if (!m.head[at(0x82e6)]) return null; // SYSTEM EXCL goes off: it answers no more
      // (ECHO MIDI IN on: its answer can be lost, the question comes back)
      const there = (raw) => S.isHello(raw) || (M.isUnit(raw) && raw[5] === 0x09);
      let up = false;
      for (let i = 0; i < 12 && !up; i++) { try { await ask(api, msg.hello(), there, 1500); up = true; } catch (err) { if (err?.cancelled) throw err; } }
      if (!up) throw new Error(`${The} did not answer after it was sent its memory. Look at its display, then use Get all. Memory > Put back sends the memory it had before.`);
      await sleep(300);
    }
    const back = M.parseMemory(await requestMemory(api));
    return { back, diff: S.differences(m, back) };
  }
  /**
   * The one way anything is stored: read the memory (nothing is written when that fails), put in what changed, send,
   * read back. change(memory read) -> memory. -> { diff, checked } or null when it was cancelled.
   */
  async function rewrite(api, { title, text, button, change, whole = false }) {
    const g = api.g, st = stateOf(g);
    wire(g);
    if (st.playing || st.previewing) throw new Error(`Stop playing first: ${NAME} takes its memory only undisturbed.`);
    const panel = !k.b && !st.remote;
    const how = panel ? `${The} is read first: after this, ${SEND_STEPS}. Then the editor sends the whole memory back (up to 15 seconds) and it restarts in song mode.`
      : `${The} is read first, takes its whole memory (up to 35 seconds in all) and restarts in song mode.`;
    if (!(await api.confirm(title, `${text} ${how} Leave it alone while it receives, and send it no other MIDI.`, button))) return null;
    const busy = (t) => g.setBusy?.(1, t);
    try {
      busy(panel ? `Waiting for the ${k.name}: hold TAPE, press <, press RECORD` : `Reading ${NAME}`);
      const now = M.parseMemory(await requestMemory(api));
      const next = change(now);
      // (a memory somebody filled on the unit itself may be over it: then only what makes it worse is refused)
      if (!whole && M.heapFree(next) < Math.min(0, M.heapFree(now))) throw new Error(`Too full, nothing was sent: ${The} needs as much free memory as its longest pattern takes, or it spoils that pattern when it is selected. Clear or shorten patterns: ${-M.heapFree(next)} bytes too many.`);
      st.before = now;
      busy(`Sending to ${NAME}`);
      const r = await putMemory(api, next);
      const copy = r?.back ?? M.parseMemory(M.buildMemory(next)), diff = r?.diff ?? [];
      if (!diff.length) S.clearEdits(st);
      st.copy = copy; st.at = Date.now(); st.live = null;
      if (!diff.length) g.setObjectData?.('setup', S.setupOf(copy.head));
      g.setObjectData?.('memory', M.buildMemory(copy));
      redraw(g);
      return { diff, checked: !!r };
    } finally { g.setBusy?.(0); }
  }
  const outcome = (r) => (r.diff.length ? [`Read back different: ${r.diff.slice(0, 8).join(', ')}${r.diff.length > 8 ? ` and ${r.diff.length - 8} more` : ''}. The changes are kept here.`] : []);
  const said = (r, good) => (r.diff.length ? outcome(r)[0] : r.checked ? good : 'Sent, not read back.');
  const pending = (api) => {
    const st = stateOf(api.g);
    return S.pendingItems(st, setupData(api.g), () => api.g.setObjectData('setup', S.setupOf(st.copy.head)));
  };
  async function sendChanges(api) {
    const list = pending(api), st = stateOf(api.g);
    if (!list.length) { api.toast('No changes to send.', 'info', 2500); return null; }
    const setup = setupData(api.g);
    const r = await rewrite(api, { title: `Send to ${NAME}`, text: `${list.length} change${list.length === 1 ? '' : 's'}: ${list.slice(0, 6).map((x) => x.label).join(', ')}${list.length > 6 ? '...' : ''}. Everything else on it stays.`, button: 'Send', change: (now) => S.merged(st, setup, now) });
    if (!r) return null;
    if (!r.diff.length) api.toast(said(r, 'Sent and read back: the same.'), 'good', 3000);
    return outcome(r);
  }
  /** sendChanges for an object page: a difference is shown. */
  const sendAction = async (api) => { const lines = await sendChanges(api); if (lines?.length) api.toast(lines[0], 'warn', 9000); api.refresh(); };

  // -------------------------------------------------------------- the drum set of a pattern
  /** A pad changed: live into the selected pattern of an HR-16:B, else kept with the pattern until Send. */
  function sendSet(_v, ctx, d) {
    const st = stateOf(ctx), n = d[SET];
    if (!st.copy || n > 99) return null;
    const set = setBytes(d);
    const next = (b) => (b ? M.withSet(b, set) : M.encodePattern({ beats: 8, set, hits: [] }));
    if (st.live !== n || !st.copy.patterns[n]) { S.keep(st, 'patterns', n, next(S.patternAt(st, n))); return null; }
    if (st.patterns.has(n)) S.keep(st, 'patterns', n, next(st.patterns.get(n)));
    st.copy.patterns[n] = next(st.copy.patterns[n]);
    return msg.set(d.slice(0, SET));
  }
  const live = { send: sendSet, sendKey: 'set' };
  const VOICE_OPTIONS = VOICES.map((_, i) => [i, S.voiceText(k, i)]);
  const SET_PARAMS = S.PADS.map(([pad], p) => {
    const base = { group: pad, ...live }, l = (t) => `${pad} ${t}`;
    return [
      { ...base, key: `p${p}.voice`, label: l('voice'), offset: 3 * p, options: VOICE_OPTIONS },
      { ...base, key: `p${p}.vol`, label: l('volume'), offset: 3 * p + 1, bits: 7, shift: 0, min: 0, max: 99 },
      { ...base, key: `p${p}.pan`, label: l('pan'), offset: 3 * p + 2, shift: 5, bits: 3, options: S.PAN },
      { ...base, key: `p${p}.pitch`, label: l('pitch'), offset: 3 * p + 2, shift: 0, bits: 5, options: S.PITCH },
      { ...base, key: `p${p}.out`, label: l('output'), offset: 3 * p + 1, shift: 7, bits: 1, options: S.OUTPUTS },
    ];
  }).flat();
  const setParam = new Map(SET_PARAMS.map((p) => [p.key, p]));
  const setTitle = (d) => S.setTitle(k, d);
  const kitTable = {
    label: 'Pads', keepOrder: true, octave: -2,
    maps: (d, _ctx, g) => {
      const notes = g ? S.padNotes(stateOf(g)) : S.DEFAULT_NOTES;
      return [{ key: notes.join('.'), label: '16 pads', kit: { label: '', notes: S.PADS.map(([pad], p) => ({ note: notes[p], label: pad, title: VOICES[d[3 * p]] ?? '' })) } }];
    },
    columns: [
      { key: 'voice', label: 'Voice', help: 'The sound, by its number and name as the display shows them (VOICE)' },
      { key: 'vol', label: 'Volume', help: '00-99 (MIX)', dims: true },
      { key: 'pan', label: 'Pan', help: 'Seven places from left to right (MIX)' },
      { key: 'pitch', label: 'Pitch', help: 'Semitones, -16 to +15 (TUNE)' },
      { key: 'out', label: 'Output', help: 'Outputs 1 or 2 (MIX)' },
    ],
    param: (key, col, note) => { const p = key.split('.').indexOf(String(note)); return p < 0 ? null : setParam.get(`p${p}.${col}`); },
    channel: (_k, g) => S.channelOf(stateOf(g)),
    playTitle: `Play a pad on ${NAME} when its name is clicked (needs RECEIVE MIDI DRUM NOTES on)`,
  };
  async function putInto(api) {
    const st = await needCopy(api);
    const cur = api.data[SET] < 100 ? api.data[SET] : 0;
    const r = await api.form('Put into a pattern', [{ key: 'to', label: 'Pattern', type: 'select', value: String(cur), options: Array.from({ length: 100 }, (_, i) => ({ value: String(i), label: `${pp2(i)}  ${S.patternWord(S.patternAt(st, i))}` })) }], 'Put');
    if (!r) return;
    const n = Number(r.to), d = setObject(api.data, n);
    st.live = null;
    sendSet(0, { loaded: api.g.loadedKeys ?? api.g }, d);
    api.g.setObjectData('set', d);
    redraw(api.g);
    api.toast(`Drum set put into pattern ${pp2(n)} here. Send writes it.`, 'info', 4000);
  }

  // -------------------------------------------------------------- Head Library
  const FAMILY = k.id;
  function setToCommon(d) {
    return {
      model: COMMON_MODEL, kind: 'rhythm', name: setTitle(d),
      notes: S.PADS.map(([pad, note], p) => { const b = d[3 * p + 2]; return { note, label: pad, name: VOICES[d[3 * p]] ?? '', level: (d[3 * p + 1] & 0x7f) / 99, pan: (3 - (b >> 5)) / 3, coarse: (b & 31) - 16 }; }),
      extra: { family: FAMILY, model: FAMILY, set: toBase64(setBytes(d)), match: hashBytes(setBytes(d)) },
    };
  }
  // the notes (General MIDI) that suit each pad, and the voices of its kind (first, last, the usual one)
  const PAD_FROM = [[36, 35], [38, 40], [42], [44], [46], [39, 37], [54, 67, 56], [81, 80, 68], [48, 50], [45, 47], [41, 43], [63, 64], [51, 53, 59], [49, 57, 55, 52], [65, 66, 60, 61], [62, 69, 70, 75, 76]];
  const KIND = k.b ? [[0, 6, 0], [7, 18, 8], [19, 23, 19], [19, 23, 20], [19, 23, 21], [34, 35, 35], [29, 48, 39], [29, 48, 45], [24, 26, 24], [24, 26, 25], [24, 26, 25], [24, 26, 26], [28, 28, 28], [27, 27, 27], [29, 48, 41], [29, 48, 43]]
    : [[0, 9, 0], [10, 17, 11], [23, 27, 23], [23, 27, 25], [23, 27, 26], [46, 47, 46], [31, 48, 45], [31, 48, 44], [18, 22, 20], [18, 22, 21], [18, 22, 19], [18, 22, 22], [28, 29, 28], [30, 30, 30], [31, 48, 31], [31, 48, 33]];
  function setFromCommon(c, base) {
    const r = emptyReport();
    const n = base?.length === OBJ ? base[SET] : NONE;
    if (c?.extra?.family === FAMILY && c.extra.set) { r.mapped.push('the whole drum set'); return { data: setObject(fromBase64(c.extra.set), n), report: r }; }
    const d = setObject(base?.length === OBJ ? base.slice(0, SET) : k.newSet, n);
    const notes = (c?.notes ?? []).filter((x) => typeof x?.note === 'number');
    const used = new Set();
    let exact = 0, near = 0;
    // each pad's own note first, then what suits it
    PAD_FROM.forEach((want, p) => {
      const x = [...(c?.extra?.family?.startsWith?.('alesis-hr16') ? [S.PADS[p][1]] : []), ...want].map((q) => notes.find((y) => y.note === q)).find(Boolean);
      if (!x) return;
      used.add(x);
      const name = String(x.name || x.sound || x.label || x.wave || '').replace(/^rom:/, '');
      const all = VOICES.findIndex((s) => s.toLowerCase() === name.trim().toLowerCase());
      if (all >= 0) { d[3 * p] = all; exact++; } else {
        const [lo, hi, usual] = KIND[p];
        const q = nearestName(name, VOICES.slice(lo, hi + 1));
        d[3 * p] = q >= 0 ? lo + q : usual; near++;
      }
      if (typeof x.level === 'number') d[3 * p + 1] = (d[3 * p + 1] & 0x80) | clamp(x.level * 99, 0, 99);
      const pan = typeof x.pan === 'number' ? clamp(3 - x.pan * 3, 0, 6) : d[3 * p + 2] >> 5;
      const semis = (x.coarse || 0) + (x.fine || 0) / 100, pitch = clamp(semis, -16, 15) + 16;
      if (Math.abs(semis - (pitch - 16)) >= 0.5) r.approximated.push('pitches beyond -16 to +15 semitones');
      d[3 * p + 2] = (pan << 5) | pitch;
    });
    if (exact) r.mapped.push(`${exact} voice(s) by name`);
    if (near) r.approximated.push(`${near} voice(s) by the nearest name or kind: listen and choose`);
    if (used.size) r.mapped.push('volume, pan and pitch of each pad');
    if (notes.some((x) => x.muteGroup)) r.dropped.push('groups of pads that cut each other off (the hi-hats do it by themselves)');
    if (notes.length > used.size) r.dropped.push(`${notes.length - used.size} more notes (${NAME} has 16 pads)`);
    return { data: d, report: tidy(r) };
  }
  const counts = (m) => ({ patterns: m.patterns.filter(Boolean).length, songs: m.songs.filter(Boolean).length });
  const memoryTitle = (d) => { const c = counts(M.parseMemory(d)); return `${c.patterns} patterns, ${c.songs} songs`; };
  function memToCommon(d) {
    return { model: COMMON_MODEL, kind: 'sequence', name: memoryTitle(d), extra: { family: `${FAMILY}-memory`, model: FAMILY, memory: toBase64(d), match: hashBytes(d) } };
  }
  function memFromCommon(c, base) {
    const r = emptyReport();
    if (c?.extra?.family === `${FAMILY}-memory` && c.extra.memory) { r.mapped.push('the whole memory'); return { data: fromBase64(c.extra.memory), report: r }; }
    r.dropped.push('patterns and songs of another model (they do not translate)');
    return { data: Uint8Array.from(base?.length ? base : M.buildMemory(S.emptyMemory(k))), report: r };
  }

  // -------------------------------------------------------------- demo mode: a unit answering as its OS does
  function simulate() {
    const demo = S.emptyMemory(k);
    const beat = (list, beats = 4) => M.encodePattern({ beats, set: k.newSet, hits: list.flatMap(([pad, vel, ...ticks]) => ticks.map((tick) => ({ tick, pad, vel }))) });
    const eight = [0, 48, 96, 144, 192, 240, 288, 336];
    demo.patterns[0] = beat([[0, 6, 0, 192, 240], [1, 6, 96, 288], [2, 4, ...eight]]);
    demo.patterns[1] = beat([[0, 7, 0, 96, 192, 288], [5, 5, 96, 288], [4, 4, 48, 144, 240, 336], [14, 3, 72, 216]]);
    demo.patterns[2] = beat([[8, 6, 0, 24, 48], [9, 6, 96, 120, 144], [10, 7, 192, 216, 240], [11, 7, 288, 312, 336], [13, 7, 0]]);
    demo.songs[0] = M.encodeSong({ steps: [{ pattern: 0, bpm: 112 }, { pattern: 0, bpm: 0 }, { pattern: 1, bpm: 0 }, { pattern: 2, bpm: 0 }], tail: 0 });
    demo.head[at(0x82c9)] = 1;
    const st = { memory: demo, selected: 0, playing: false, refused: 0 };
    const dump = () => [M.memoryMessage(M.buildMemory(st.memory))];
    return {
      state: st,
      panel: k.b ? undefined : dump,
      handle(b) {
        if (b[0] === 0xfa || b[0] === 0xfb) { st.playing = true; return []; }
        if (b[0] === 0xfc) { st.playing = false; return []; }
        if ((b[0] & 0xf0) === 0xc0) { if (st.memory.head[at(0x82dd)]) st.selected = b[1] % 100; return []; }
        if (b[0] === 0xf0 && b[1] === 0x7e) return []; // it knows no identity request
        if (!M.isUnit(b)) return null;
        if (b[5] === 0x00) { try { st.memory = M.parseMemory(M.memoryOf(b)); } catch { st.memory = S.emptyMemory(k); st.refused++; } st.playing = false; return []; }
        if (!k.b || !st.memory.head[at(0x82e6)]) return [];
        if (b[5] === 0x07) return st.playing ? [] : dump();
        if (b[5] === 0x09 && b[6] === 0) return [[...M.HDR, 0x09, 0x01, 0xf7]];
        if (b[5] === 0x01 && b[6] === 0 && b[7] < 100) { st.selected = b[7]; return []; }
        if (S.isSet(b)) { const n = st.selected, p = st.memory.patterns[n]; st.memory.patterns[n] = p ? M.withSet(p, S.setOf(b)) : M.encodePattern({ beats: 8, set: S.setOf(b), hits: [] }); return []; }
        return [];
      },
    };
  }

  // -------------------------------------------------------------- monitor text, library
  function describe(raw) {
    if (!M.isUnit(raw)) return null;
    const two = (a, b) => `${k.name} ${raw[6] === 0 ? a : b} ${raw[7] ?? ''}`.trim();
    switch (raw[5]) {
      case 0x00: try { return `${k.name} memory: ${memoryTitle(M.memoryOf(raw))}`; } catch { return `${k.name} memory (damaged or cut short)`; }
      case 0x01: return two('selects pattern', 'selects song');
      case 0x05: return `${k.name} pattern or song`;
      case 0x07: return `${k.name} request: whole memory`;
      case 0x08: return S.isSet(raw) ? `${k.name} drum set ${setTitle(S.setOf(raw))}` : `${k.name} drum set`;
      case 0x09: return raw[6] ? `${k.name} is there` : `${k.name} request: are you there`;
      default: return `${k.name} message ${raw[5].toString(16)}`;
    }
  }
  function libraryItems(msgs) {
    return msgs.flatMap((raw, i) => {
      if (S.isSet(raw)) { const data = setObject(S.setOf(raw)); return [{ key: `c${i}`, label: 'Drum set', name: setTitle(data), object: 'set', data, msgs: [raw] }]; }
      if (!ownMemory(raw)) return M.isUnit(raw) ? [{ key: `x${i}`, label: describe(raw), name: '', object: null, msgs: [raw] }] : [];
      const data = M.memoryOf(raw), m = M.parseMemory(data), seen = new Set([hashBytes(k.newSet)]);
      // each drum set once, with the first pattern that has it
      const sets = m.patterns.map((b, n) => [n, b && S.cleanSet(M.decodePattern(b).set)]).filter(([, d]) => { if (!d) return false; const h = hashBytes(d); if (seen.has(h)) return false; seen.add(h); return true; });
      return [{ key: `m${i}`, label: 'Whole memory', name: memoryTitle(data), object: 'memory', data, msgs: [raw] },
        ...sets.map(([n, d]) => ({ key: `m${i}s${n}`, label: `Drum set of pattern ${pp2(n)}`, name: setTitle(d), object: 'set', data: setObject(d), msgs: [msg.set(d)] }))];
    });
  }

  // -------------------------------------------------------------- the groove pages
  const headOf = (g) => stateOf(g).copy?.head ?? null;
  /** The rows of the drum grid: the pads, with the voices of the pattern's drum set (its bytes are the kit's key). */
  function kits(kit, api) {
    let d = k.newSet;
    try { const x = fromBase64(String(kit)); if (x.length === SET) d = x; } catch { /* the set of a new pattern */ }
    const notes = S.padNotes(stateOf(api?.g ?? {}));
    return { key: String(kit), label: 'Drum set', map: S.PADS.map(([pad], p) => ({ note: notes[p], pad, sound: VOICES[d[3 * p]] ?? '', label: padLabel(pad, '', VOICES[d[3 * p]] ?? '').label })) };
  }
  async function prepare(api) {
    const st = await needCopy(api);
    if (!headOf(api.g)[at(0x82c9)]) throw new Error(`${The} plays no incoming notes: set RECEIVE MIDI DRUM NOTES to ON (MIDI/UTIL page 2, or the Setup page here).`);
    st.previewing = true; st.live = null;
    return true;
  }
  /** The messages that select pattern n, so that the pads get its drum set (pattern mode, stopped). */
  function selectPattern(n, st) {
    if (!(n >= 0 && n < 100)) return [];
    if (k.b || st.remote) return [msg.select(n)];
    return st.copy?.head[at(0x82dd)] ? [[0xc0 | S.channelOf(st), n]] : [];
  }
  // the pickers' names: slotLabel gets no api, so the pages' last opened device gives them (one is open at a time)
  let shown = null;
  const openState = (api) => (shown = stateOf(api.g));
  const model = (bytes, st, slot = null) => ({ ...S.patternModel(k, bytes, st), slot });
  const firstTempo = (st, s) => (s.steps[0]?.bpm ? S.playedTempo(st, s.steps[0].bpm) : S.tempoOf(st));
  const groove = {
    pages: ['pattern', 'song'], ppq: M.TICKS,
    parts: [{ key: 'M', label: 'Pads', kind: 'drum' }],
    kits, kitsLocal: true,
    patterns: {
      label: 'Pattern', banks: [['U', 'Patterns']], count: 100,
      slotLabel: (_b, i) => `${pp2(i)} ${shown ? S.patternWord(S.patternAt(shown, i)) : ''}`.trim(),
      empty: () => model(null, stateOf({})),
      open: (api, _b, i) => { const st = openState(api); return model(S.patternAt(st, i), st, i); },
      read: async (api, _b, i) => { const st = await readMemory(api); st.patterns.delete(i); return model(S.patternAt(st, i), st, i); }, // Get: as the unit has it
      writable: () => true,
      keep: (api, _b, i, p) => { const st = stateOf(api.g); if (p.tempo) st.tempo = p.tempo; S.keep(st, 'patterns', i, S.patternBytes(k, p, st)); },
      itemKey: (_b, i) => `pat:${i}`,
      write: async (api, _b, i, p) => { const st = stateOf(api.g); S.keep(st, 'patterns', i, S.patternBytes(k, p, st)); return (await sendChanges(api)) ?? []; },
      grids: S.QUANTIZE.slice(0, 9).map(([t, n]) => [n, t]),
      lengthTicks: true,
      lengths: Array.from({ length: M.MAX_BEATS }, (_, i) => [(i + 1) * M.TICKS, `${i + 1} beat${i ? 's' : ''}`]),
      limits: { grid: 1, length: M.MAX_BEATS * M.TICKS, velocity: [1, 127] },
      getTitle: () => `Read the memory of ${NAME} again; this pattern as it is there`,
      note: () => 'Hits have eight loudnesses. Each pattern has its own drum set: Drum set page. Patterns have no names; Pattern list copies and clears them.',
    },
    songs: {
      label: 'Song', count: 100, slotLabel: (i) => `${pp2(i)} ${shown ? S.songWord(S.songAt(shown, i)) : ''}`.trim(),
      read: async (api, i) => { const st = await readMemory(api); st.songs.delete(i); return S.songModel(S.songAt(st, i)); },
      open: (api, i) => S.songModel(S.songAt(openState(api), i)),
      keep: (api, i, s) => S.keep(stateOf(api.g), 'songs', i, S.songBytes(s)),
      itemKey: (i) => `song:${i}`,
      write: async (api, i, s) => { S.keep(stateOf(api.g), 'songs', i, S.songBytes(s)); if (!(await sendChanges(api))) throw new Error('Not sent.'); },
      patternChoices: (ctx) => { const st = stateOf(ctx); return Array.from({ length: 100 }, (_, v) => [v, `${pp2(v)} ${S.patternWord(S.patternAt(st, v))}`]); },
      pattern: (api, v) => { const st = stateOf(api.g), b = S.patternAt(st, v); return b ? model(b, st, v) : null; },
      // a step's tempo goes into the MIDI file; without one the tempo stays
      stepPattern: (step, p, prev) => (p ? { ...p, tempo: step.bpm ? S.playedTempo(shown ?? {}, step.bpm) : prev ? 0 : p.tempo } : p),
      maxSteps: M.MAX_STEPS,
      columns: [{ key: 'bpm', label: 'Tempo from here', options: [[0, 'as before'], ...Array.from({ length: M.TEMPO_MAX - M.TEMPO_MIN + 1 }, (_, i) => [M.TEMPO_MIN + i, `${M.TEMPO_MIN + i} BPM`])] }],
      tempo: (api, _i, s) => firstTempo(stateOf(api.g), s),
      note: 'A song plays its steps in order. A step can change the tempo from there on; the editor plays the whole song at its first tempo, the unit and the MIDI file follow the changes. Song tempo % is on the Setup page.',
    },
    transport: {
      tempo: { min: 20, max: 255, step: 1 },
      ready: (api) => { const st = stateOf(api.g); if (st.previewing) return false; st.playing = true; return true; },
      start: () => [0xfa], cont: () => [0xfb],
      stop: (ctx) => { stateOf(ctx).playing = false; return [0xfc]; },
      clock: 'always',
      unitNote: `${The} plays the pattern or song chosen on its panel, as stored in it, at the tempo here. It needs CLOCK SOURCE: MIDI & INTERNAL.`,
    },
    preview: {
      label: 'Editor plays', unitLabel: `${k.name} plays`,
      note: k.b ? `Editor plays: the pattern or song as it is here, sent as notes to the pads, with the drum set stored in ${NAME}.`
        : `Editor plays: the pattern or song as it is here, sent as notes to the pads, with the drum set of the pattern selected on ${NAME}. With PROGRAM PATT SELECT on and the unit showing SELECT PATT, the editor selects it.`,
      prepare,
      preparing: `Getting ${NAME} ready`,
      finish: async (api) => { stateOf(api.g).previewing = false; },
      channel: (part) => part.channel ?? 0,
      setup: (_part, pat, _ch, prev) => (prev && prev.slot === pat.slot ? [] : selectPattern(pat.slot, shown ?? {})),
    },
    batch: {
      pending,
      send: sendChanges,
      refresh: readMemory,
      age: (api) => { const st = stateOf(api.g); return st.copy ? { text: `Read at ${new Date(st.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`, title: `${The} says nothing when its memory changes. Send reads it again first and keeps what changed there.` } : null; },
      empty: (api) => (stateOf(api.g).copy ? null : k.b ? `Not read yet: Get all reads ${NAME} (up to 12 seconds).` : `Not read yet: press Get all, then on ${NAME} ${SEND_STEPS}.`),
      note: `Reads ${NAME}, puts your changes in and sends its whole memory back; it restarts.`,
    },
  };

  // -------------------------------------------------------------- the setup and memory pages
  const SETUP_PARAMS = S.SETTINGS.map(([, key, label, group, , help], i) => {
    const c = S.optionsOf(k, i), base = { key, label, group, help, offset: i };
    if (key === 'swing') return { ...base, min: 0, max: 24, options: S.swingOptions(4), dynamic: (d) => { const o = S.swingOptions(Math.min(9, d[S.settingIndex('quantize')])); return { options: o.some(([v]) => v === d[i]) ? o : [...o, [d[i], `${pp2(d[i])}: more than this grid takes`]] }; } };
    return { ...base, ...(Array.isArray(c[0]) ? { options: c, control: 'list' } : { min: c[0], max: c[1], control: 'number' }), ...(key === 'quantize' ? { relayout: true } : {}) };
  }).filter((p) => k.b || p.key !== 'sysex');
  const fact = (key, label, get, help) => ({ key, label, help, group: 'Memory', readOnly: true, offset: 0, size: 1, get: () => 0, set: () => {}, options: [[0, '']], dynamic: (d) => { let t = '?'; try { t = get(M.parseMemory(d)); } catch { /* shown as ? */ } return { options: [[0, String(t)]] }; } });
  const FACTS = [
    fact('patterns', 'Patterns', (m) => `${counts(m).patterns} of 100`, 'Patterns that are not empty'),
    fact('songs', 'Songs', (m) => `${counts(m).songs} of 100`, 'Songs that are not empty'),
    fact('free', 'Free', (m) => `${Math.max(0, M.heapFree(m))} bytes`, 'Room for patterns and songs, after as much as the longest pattern takes: the unit needs that to play it. A pattern takes 52 bytes and about 2 a hit, a song step 1'),
  ];
  const full = (m) => (M.heapFree(m) < 0 ? ` It is so full that ${NAME} can spoil its longest patterns when they are selected.` : '');
  async function replaceAll(api) {
    const m = M.parseMemory(wrongModel(api.data)), c = counts(m);
    const r = await rewrite(api, { title: 'Replace everything', text: `Replaces all patterns, songs and settings on ${NAME} with this memory (${c.patterns} patterns, ${c.songs} songs).${full(m)}`, button: 'Replace everything', change: () => m, whole: true });
    if (r) api.toast(said(r, 'Sent and read back: the same.'), r.diff.length ? 'warn' : 'good', 6000);
  }
  async function putBack(api) {
    const m = stateOf(api.g).before;
    if (!m) { api.toast(`Nothing was sent to ${NAME} since it was connected.`, 'info', 4000); return; }
    const r = await rewrite(api, { title: 'Put back', text: `Replaces everything on ${NAME} with the memory it had before the last send.`, button: 'Put back', change: () => m, whole: true });
    if (r) api.toast(said(r, 'Put back.'), r.diff.length ? 'warn' : 'good', 6000);
  }
  const listsPage = {
    key: 'hr16-lists', label: 'Pattern list', icon: '☰',
    view: (root, g) => {
      let v = null, gone = false;
      import('./alesis-hr16-lists.js').then((m) => { if (!gone) v = m.listsPage(root, g, def, k); }).catch((err) => g.error?.(err, 'Pattern list'));
      return { destroy: () => { gone = true; v?.destroy?.(); } };
    },
  };
  /** The drum set of pattern i as the page's object; on the HR-16:B the pattern is selected too, to hear the changes. */
  const setFetch = (st, i) => setObject(S.setAt(k, st, i), i);
  async function playSet(api, _b, i) {
    const st = await needCopy(api);
    const out = selectPattern(i, st);
    if (!out.length) throw new Error('Set PROGRAM PATT SELECT to ON first (MIDI/UTIL page 6, or the Setup page here).');
    api.send(out);
    st.live = k.b || st.remote ? i : null;
    api.g?.setObjectData?.('set', setFetch(st, i));
  }

  const def = {
    coverage: `Edits the ${k.name}'s patterns (hits, length, drum set of 16 pads: voice, volume, pan, pitch, output), songs with their tempo changes, and settings. ${k.b ? 'Drum set changes are heard at once in the pattern selected from the editor.' : 'It sends its memory only from its panel: the editor says when, and what to press.'} Checked against its own OS (${k.b ? 'v2.00' : 'v1.07 and v1.09'}) running in an emulator, not yet on a real ${k.name}.`,
    sysex: { manufacturer: [0x00, 0x00, 0x0e], model: 0x01 },
    minGap: 20,
    unitSetup: [
      ...(k.b ? [{ name: 'SYSTEM EXCL', value: 'ON', required: true, where: 'MIDI/UTIL, then the DATA slider to page 15', need: 'everything the editor reads or sends.' }] : []),
      { name: 'RECEIVE MIDI DRUM NOTES', value: 'ON', where: 'MIDI/UTIL, then the DATA slider to page 2 (or the Setup page here)', need: 'playing pads and patterns from the editor.' },
      { name: 'CLOCK SOURCE', value: 'MIDI & INTERNAL', where: 'MIDI/UTIL, then the DATA slider to page 7 (or the Setup page here)', need: 'Start and Stop from the editor.' },
    ],
    describe,
    recognise: (raw) => (k.b && S.isSet(raw)) || ownMemory(raw),
    isOwn: (raw) => M.isUnit(raw),
    isRequest: (raw) => M.isUnit(raw) && (raw[5] === 0x07 || (raw[5] === 0x09 && raw[6] === 0)),
    simulate,
    libraryItems,
    pages: [listsPage],
    groove,
    objects: [
      {
        key: 'set', page: 'Drum set', icon: '▦', label: 'Drum set', size: OBJ, autoLoad: k.b, init: () => setObject(k.newSet),
        fetch: async (api) => {
          const g = api.g, had = g.objectData?.set?.[SET];
          const st = await readMemory(api);
          const n = g.loadedKeys?.has('set') && had < 100 ? had : M.selectedOf(st.copy.head);
          return setFetch(st, n);
        },
        params: SET_PARAMS, kit: kitTable, cols: 3,
        name: (d) => `${d[SET] < 100 ? `Pattern ${pp2(d[SET])}: ` : ''}${setTitle(d)}`, category: () => 'none', patchKinds: ['rhythm'],
        toCommon: setToCommon, fromCommon: setFromCommon,
        note: k.b ? 'Every pattern has its own drum set. Play in the list selects a pattern on the unit: changes are then heard at once and stored in that pattern. Otherwise they wait here until Send changes.'
          : 'Every pattern has its own drum set. Changes wait here until Send changes.',
        actions: [
          { label: 'Put into a pattern', title: 'Give this drum set to a pattern', run: putInto },
          { label: 'Send changes', title: `Read ${NAME}, put in every change made here and on the other pages, send it back`, run: sendAction },
        ],
        toSyx: (d) => msg.set(d.slice(0, SET)),
        fromSyx: (msgs) => { const m = msgs.find(S.isSet); return m ? setObject(S.setOf(m)) : null; },
        slots: {
          label: 'Drum sets', banks: [['U', 'Patterns']], count: 100,
          slotLabel: (_b, i) => pp2(i),
          names: (_b, ctx) => { const st = stateOf(ctx); return st.copy ? Array.from({ length: 100 }, (_, i) => (S.patternAt(st, i) ? setTitle(S.setAt(k, st, i)) : 'empty')) : null; },
          note: () => 'Drum sets have no names on the unit: the list shows their kick and snare.',
          writable: () => false,
          name: setTitle,
          fetch: async (api, _b, i) => setFetch(await needCopy(api), i),
          play: playSet,
        },
      },
      {
        key: 'setup', page: 'Setup', icon: '⚙', label: 'Setup', size: S.SETUP_SIZE, init: () => S.setupOf(k.head), notLive: true,
        fetch: async (api) => { const st = stateOf(api.g); api.g.loadedKeys?.delete?.('setup'); await readMemory(api); return S.setupOf(st.copy.head); },
        params: SETUP_PARAMS,
        layout: [{ group: 'MIDI' }, { group: 'Playing' }, { group: 'Recording' }, { group: 'Click' }, { group: 'Pad notes', wide: true }], cols: 3,
        name: () => '',
        note: `The names are those of the unit's MIDI/UTIL pages and buttons. Changes wait here until Send changes: ${NAME} takes its settings only with its whole memory.`,
        actions: [{ label: 'Send changes', title: `Read ${NAME}, put in every change made here and on the other pages, send it back`, run: sendAction }],
      },
      {
        key: 'memory', page: 'Memory', icon: '▤', label: 'Whole memory', init: () => M.buildMemory(S.emptyMemory(k)), params: FACTS, cols: 3, notLive: true,
        name: () => '',
        fetch: async (api) => { await readMemory(api); return api.g.objectData.memory; },
        note: 'All patterns, songs and settings, as read. Save it in the Branch Library before big changes.',
        actions: [
          { label: `Replace everything on ${NAME}`, title: 'Send this whole memory: it replaces all patterns, songs and settings', run: replaceAll },
          { label: 'Put back', title: `Send the memory ${NAME} had before the last send from here`, run: putBack },
        ],
        toSyx: (d) => M.memoryMessage(d),
        fromSyx: (msgs) => { const m = msgs.find(ownMemory); return m ? M.memoryOf(m) : null; },
        toCommon: memToCommon, fromCommon: memFromCommon,
      },
    ],
    ...(k.b ? {
      requests: [{ label: 'Whole memory', bytes: () => msg.memory(), needs: 'reply' }],
      fullDump: [{ label: 'Whole memory', entry: 'Whole memory', bytes: () => msg.memory(), accept: M.isMemory, expect: 1, timeout: 20000, retry: 1, seconds: 8 }],
    } : { panelDump: { text: SEND_STEPS, quiet: 3000, expect: 1 } }),
    midiNotes: [
      'Notes play the 16 pads (RECEIVE MIDI DRUM NOTES on), with the pad notes of the Setup page, on the MIDI channel set there.',
      'Program change 0-99 selects a pattern (MIDI PROGRAM PATT SELECT on).',
      'Start, Stop, Continue and MIDI clock run it with CLOCK SOURCE: MIDI & INTERNAL.',
    ],
  };
  def._test = { SET_PARAMS, SETUP_PARAMS, simulate, libraryItems, setToCommon, setFromCommon, memToCommon, memFromCommon, rewrite, readMemory, sendChanges, pending, setTitle, prepare, setObject, sendSet, playSet };
  return def;
}
