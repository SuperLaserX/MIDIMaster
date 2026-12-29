// The editor of the Poly-800 II, the Poly-800 with Korg's MIDI dump kit and the EX-800 (korg-poly800ii.js, korg-poly800.js, korg-ex800.js):
// the same machine three times. From their own programs, run in an emulator (tools/korg/poly800); docs/devices/korg-poly800.md.
//
// Over MIDI a unit sends and takes its memory as a whole, and nothing smaller. So everything is stored one way: read the memory, put the change in,
// send it back, read it again and compare. A dump that breaks off leaves the memory half written: the one read before stays here (Put back).
// The sound being played changes only when a program is selected. "Hear it" uses that: the sound goes in as program 88, is selected, and the memory
// as it was goes back; the unit plays on with the sound.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes } from './translate-helpers.js';
import * as P from './korg-poly800-params.js';
import { poly800Sim } from './korg-poly800-sim.js';
import { programFromCommon, programToCommon } from './korg-poly800-translate.js';

const { G, label, upTo } = P;
/** ms the unit needs after a dump and after a program change (20 is enough in the emulator). */
export const DUMP_GAP = 100, SELECT_GAP = 100;
const LAST = P.COUNT - 1, STEPS = 16;
const states = new WeakMap();
/** What is kept of a unit: the memory as read, the one before the last send (before), whether that send is unproven (broken). */
export function stateOf(x) {
  const key = x?.loadedKeys ?? x?.loaded ?? x;
  if (!states.has(key)) states.set(key, { copy: null, at: 0, before: null, broken: false, slot: 0, chain: Promise.resolve(), stores: new Map(), g: null });
  return states.get(key);
}
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const stageGraph = (n) => ({ times: ['attack', 'decay', 'slope', 'release'].map((k) => k + n), levels: [1, `bp${n}`, `sustain${n}`, 0], start: 0, sustain: 2 });

export function poly800Def(L, texts) {
  const NAME = L.name, params = P.programParams(L), chOf = (ctx) => (ctx?.channel ?? 0) & 15, select = (ctx, i) => [0xc0 | chOf(ctx), i];
  const init = () => P.initProgram(L), image = () => P.initMemory(L), at = (m, i) => P.programAt(L, m, i);
  const rawOf = (m) => Uint8Array.from(m.raw ?? m);
  /** The unit's own mark, no part of what it holds. */
  const asKept = (m) => { const o = Uint8Array.from(m); if (!L.two) o[L.size - 1] = 0; return o; };

  // ------------------------------------------------------------------ read, change, send, compare
  const silent = (err) => /No reply/.test(err?.message ?? '');
  /** The memory. After a dump that broke off a unit refuses one request and misses the next: asked again. */
  async function request(api) {
    for (let k = 0, none = 0; k < 5; k++) {
      let got;
      try {
        const r = await api.g.client.request(P.request(L), { collect: (_m, raw) => ['dump', 'part', 'refusal'].includes(P.kindOf(raw, L)), complete: (list) => list.length > 0, timeout: 4000, quiet: 1000, resolveOnQuiet: true });
        got = rawOf((r.messages || []).at(-1) ?? []);
      } catch (err) {
        if (!silent(err)) throw err;
        if (++none > 1) throw new Error(`The ${NAME} did not answer. ${texts.noAnswer}`);
        continue;
      }
      const m = P.memoryOf(got, L);
      if (m) return asKept(m);
    }
    throw new Error(`The ${NAME}'s memory did not arrive whole. Read it again.`);
  }
  const redraw = (g) => g.emit?.('names', 'program');
  function take(g, m) {
    const st = stateOf(g);
    st.g = g; st.copy = m; st.at = Date.now();
    g.setObjectData?.('memory', Uint8Array.from(m));
    redraw(g);
    return m;
  }
  /** One job at a time: a read or a send never starts inside another. */
  const inTurn = (g, job) => { const st = stateOf(g), run = st.chain.then(job); st.chain = run.catch(() => {}); return run; };
  const readNow = async (api) => take(api.g, await request(api));
  const readMemory = (api) => inTurn(api.g, () => readNow(api));

  /**
   * The one way anything is stored. change(memory read) -> memory; after(g): what goes out once it is there. -> true when it read back the same.
   * whole: this replaces everything (Replace everything, Put back). Any other change builds on what the unit holds, so it is refused while that is
   * what a failed send left behind.
   */
  const rewrite = (api, { change, after = null, whole = false }) => inTurn(api.g, async () => {
    const g = api.g, st = stateOf(g);
    if (st.broken && !whole) throw new Error(`The last send to the ${NAME} did not read back as sent. First select Put back on the Memory page.`);
    try {
      g.setBusy?.(1, `Reading the ${NAME}`);
      const now = await request(api), next = asKept(change(now)), msg = P.dump(L, next);
      if (!st.broken) st.before = now;
      st.broken = true;
      let back = null;
      for (let k = 0; k < 2 && !(back && same(back, next)); k++) { // once more when it is not there as sent
        g.setBusy?.(1, `Sending to the ${NAME}: do not touch it`);
        await g.client.send(msg);
        g.setBusy?.(1, `Reading the ${NAME} again`);
        back = await request(api);
      }
      take(g, back);
      if (!same(back, next)) return false;
      st.broken = false;
      if (after) for (const b of after(next)) await g.client.send(Uint8Array.from(b));
      return true;
    } finally { g.setBusy?.(0); }
  });
  const different = `The ${NAME} read back different from what was sent. Select Put back on the Memory page.`;
  const say = (api, ok, text) => api.toast(ok ? text : different, ok ? 'good' : 'warn', ok ? 3000 : 9000);

  // ------------------------------------------------------------------ program
  /** The programs waiting to be stored go together: one read, one send. */
  function storeWaiting(g) {
    const st = stateOf(g);
    return (st.job ??= inTurn(g, () => {}).then(() => {
      const list = new Map(st.stores); st.stores.clear(); st.job = null;
      return rewrite({ g }, { change: (m) => [...list].reduce((o, [i, d]) => P.withProgram(L, o, i, d), m), after: () => [select(g.ctx, [...list.keys()].at(-1))] });
    }));
  }
  async function hear(api) {
    const g = api.g, d = P.tidyProgram(L, api.data), st = stateOf(g);
    if (st.broken) throw new Error(`The last send to the ${NAME} did not read back as sent. First select Put back on the Memory page.`);
    await inTurn(g, async () => {
      try {
        g.setBusy?.(1, `Reading the ${NAME}`);
        const now = await request(api), play = P.withProgram(L, now, LAST, d);
        if (L.two) play[0x3fb] = 1; // it takes the program change
        st.before = now; st.broken = true;
        g.setBusy?.(1, `Sending to the ${NAME}: do not touch it`);
        for (const m of [P.dump(L, play), Uint8Array.from(select(g.ctx, LAST)), P.dump(L, now)]) await g.client.send(m);
        g.setBusy?.(1, `Reading the ${NAME} again`);
        const back = await request(api);
        take(g, back);
        if (!same(back, now)) throw new Error(different);
        st.broken = false;
      } finally { g.setBusy?.(0); }
    });
    api.toast('The unit plays this sound now. Its memory is as it was.', 'good', 3000);
  }
  const program = {
    key: 'program', page: 'Program', icon: '◆', label: 'Program', size: L.one, init, params, cols: 3, name: () => '',
    get notLive() { return true; }, // (as a getter: undo stays)
    autoLoad: false, needs: ['sysex', 'reply'],
    layout: [G.dco1, G.dco2, G.dco, G.vcf, G.deg1, G.deg2, G.deg3, G.mg, ...(L.two ? [G.delay, G.eq] : [G.fx])].map((group) => ({ group })),
    groupInfo: {
      [G.dco2]: { note: 'Heard with Mode DOUBLE only.' },
      [G.deg1]: { envelope: stageGraph(1), note: 'The level of DCO 1.' }, [G.deg2]: { envelope: stageGraph(2), note: 'The level of DCO 2.' }, [G.deg3]: { envelope: stageGraph(3), note: 'The cutoff and the noise level.' },
      [G.mg]: { note: 'The modulation generator (LFO).' }, [G.vcf]: { note: 'One filter for all voices.' },
    },
    // (a function of the page's g: a store needs it before anything was read)
    note: (_ctx, g) => { if (g) stateOf(g).g = g; return `Changes stay here: the ${NAME} takes no single settings. Select Hear it to play the sound, Store to keep it.`; },
    actions: [{ label: 'Hear it', title: `Send the sound as program 88, select it, then send the memory back as it was. About ${L.two ? 8 : 5} seconds`, needs: ['sysex', 'reply', 'pc'], run: hear }],
    fetch: async (api) => at(await readMemory(api), stateOf(api.g).slot),
    slots: {
      label: 'Programs', banks: [[0, 'Programs']], count: P.COUNT, slotLabel: (_b, i) => label(i), needs: ['sysex', 'reply'], storeNeeds: ['sysex', 'reply'],
      names: () => Array.from({ length: P.COUNT }, () => ''),
      note: () => `Programs have numbers only. Edit reads the whole memory; Store reads it, puts the program in and sends it back (about ${L.two ? 6 : 4} seconds).`,
      recall: (_b, i, ctx) => [select(ctx, i)],
      fetch: async (api, _b, i) => { const m = await readMemory(api); stateOf(api.g).slot = i; return at(m, i); },
      storeQuestion: (_b, i) => `Store the sound into program ${label(i)}? The editor reads the memory of the ${NAME}, puts the program in and sends all of it back. Do not touch the ${NAME} meanwhile.`,
      // the messages depend on what the unit holds: the store runs by itself, and `stored` waits for it
      store(_b, i, ctx, d) {
        const st = stateOf(ctx); if (!st.g) throw new Error(`Read the ${NAME} first.`);
        st.stores.set(i, P.tidyProgram(L, d)); st.slot = i; st.failed = null;
        const g = st.g, job = storeWaiting(g).catch((err) => { st.failed = err; g.error?.(err, 'Store'); return false; });
        st.last = job;
        return [];
      },
      stored: async (api) => { const st = stateOf(api.g); if (await st.last) return true; if (st.failed) throw st.failed; return false; },
    },
    fromSyx: (msgs) => { const m = wholeOf(msgs); return m ? at(m, 0) : null; },
    generator: { send: 'none', parts: [{ key: 'osc', label: 'DCOs', groups: [G.dco1, G.dco2, G.dco] }, { key: 'vcf', label: 'Filter', groups: [G.vcf] }, { key: 'env', label: 'Envelopes', groups: [G.deg1, G.deg2, G.deg3] }, { key: 'mg', label: 'MG', groups: [G.mg] }, { key: 'fx', label: 'Effects', groups: L.two ? [G.delay, G.eq] : [G.fx] }] },
    toCommon: (d) => programToCommon(L, d), fromCommon: (c, base) => programFromCommon(L, c, base ?? init()),
  };

  // ------------------------------------------------------------------ settings and chord memory
  /** channel, SEQ MODE, SEQ CLK, PROG CHANGE, bend, then the 7 intervals. */
  const settingsOf = (m) => { const o = new Uint8Array(12); o[0] = m[0] & 15; if (L.two) for (let k = 0; k < 3; k++) o[1 + k] = m[0x3f9 + k] & 1; if (L.bend) o[4] = Math.min(64, m[L.bend]); o.set(P.chordOf(L, m).reverse(), 5); return o; };
  const withSettings = (m, d) => { const o = Uint8Array.from(m); o[0] = d[0]; if (L.two) for (let k = 0; k < 3; k++) o[0x3f9 + k] = d[1 + k]; if (L.bend) o[L.bend] = d[4]; o.set(P.chordBytes([...d.subarray(5, 12)]), L.chord); return o; };
  const S = (group, key, name, offset, extra) => ({ group, key, label: name, offset, size: 1, min: 0, ...extra });
  const settings = {
    key: 'settings', page: 'Settings', icon: '⚙', label: 'Settings', size: 12, init: () => settingsOf(image()), cols: 2, name: () => '', mainlib: false, // no sound
    get notLive() { return true; }, needs: ['sysex', 'reply'],
    params: [
      S('Settings', 'channel', 'MIDI Channel', 0, { options: upTo(16).map((c) => [c, String(c + 1)]), help: `Setting ${L.channelSetting}. After power on the unit takes all channels, until this setting is shown on it. Select the same channel on the Connect page.` }),
      ...(L.two ? [
        S('Settings', 'pc', 'Program Change', 3, { options: P.opts('0 disabled', '1 enabled'), help: 'Setting 88. Program changes in and out. The editor needs it enabled to play programs.' }),
        S('Settings', 'seqMode', 'Sequencer Mode', 1, { options: P.opts('1 once', '2 repeat'), help: 'Setting 85.' }),
        S('Settings', 'seqClock', 'Sequencer Clock', 2, { options: P.opts('1 INT', '2 EXT'), help: 'Setting 86. EXT: the sequencer follows the MIDI clock.' }),
      ] : []),
      ...(L.bend ? [S('Settings', 'bend', 'Bend Range', 4, { max: 64, help: 'Setting 87. How far pitch bend messages move the pitch: 7 semitones at 64.' })] : []),
      ...upTo(7).map((k) => S('Chord Memory', `chord${k}`, `Note ${k + 2}`, 5 + k, { options: [[0, '-'], ...upTo(48).map((n) => [n + 1, `+${n + 1}`])], control: 'list', help: 'Semitones above the key played.' })),
    ],
    groupInfo: { 'Chord Memory': { note: 'The chord that one key plays in CHORD mode: the key and up to 7 notes above it.' } },
    note: `Changes stay here until Send. ${texts.settingsNote ?? ''}`.trim(),
    fetch: async (api) => settingsOf(await readMemory(api)),
    actions: [{ label: 'Send', title: `Read the ${NAME}, put these settings in, send its memory back`, needs: ['sysex', 'reply'], sends: true, run: async (api) => {
      if (!api.g.loadedKeys.has('settings')) { api.toast('First select Get from device: these are only default values.', 'warn', 5000); return; }
      const d = Uint8Array.from(api.data), ok = await rewrite(api, { change: (m) => withSettings(m, d) });
      api.setData(settingsOf(stateOf(api.g).copy)); say(api, ok, 'Settings sent and read back.');
      return true; // (the page shows what was read back)
    } }],
    fromSyx: (msgs) => { const m = wholeOf(msgs); return m ? settingsOf(m) : null; },
  };

  // ------------------------------------------------------------------ the sequence: one pattern of sixteenth notes
  const part = { key: 'seq', label: 'Sequence', kind: 'melodic', channel: 1, range: [P.LOW, P.HIGH] };
  const PPQ = 4 * P.TICKS, T = P.TICKS;
  function toPattern(steps) {
    const events = []; let open = [];
    steps.forEach((s, i) => {
      if (s === 'tie') { for (const e of open) e.gate += T; return; }
      open = s.map((note) => ({ part: 'seq', tick: i * T, note, vel: 64, gate: T })); events.push(...open);
    });
    return { name: 'Sequence', ppq: PPQ, timeSig: [4, 4], tempo: 120, swing: 0.5, parts: [{ ...part }], length: (steps.length || STEPS) * T, events };
  }
  /** The steps of a pattern, and what a step cannot hold. */
  function toSteps(p) {
    const scale = T / ((p.ppq ?? PPQ) / 4), n = Math.max(1, Math.round((p.length * scale) / T)), steps = Array.from({ length: n }, () => []), ends = new Array(n).fill(0), lines = [];
    let moved = 0, many = 0, cut = 0;
    for (const e of p.events.filter((x) => x.note !== undefined && x.ctl === undefined).sort((a, b) => a.tick - b.tick)) {
      const i = Math.min(n - 1, Math.round((e.tick * scale) / T)); let note = e.note;
      while (note < P.LOW) note += 12; while (note > P.HIGH) note -= 12;
      if (note !== e.note) moved++;
      if (steps[i].includes(note)) continue;
      if (steps[i].length >= P.STEP_NOTES) { many++; continue; }
      steps[i].push(note); ends[i] = Math.max(ends[i], i + Math.max(1, Math.round(((e.gate ?? T) * scale) / T)));
    }
    for (let i = 0; i < n; i++) if (steps[i] !== 'tie' && steps[i].length) for (let k = i + 1; k < ends[i] && k < n; k++) { if (steps[k].length) { cut++; break; } steps[k] = 'tie'; }
    if (moved) lines.push(`${moved} note${moved > 1 ? 's' : ''} outside the keys of the unit moved by octaves.`);
    if (many) lines.push(`${many} note${many > 1 ? 's' : ''} left out: a step holds 8.`);
    if (cut) lines.push('Notes end where the next step with notes starts.');
    return { steps: p.events.some((e) => e.note !== undefined) ? steps : [], lines };
  }
  const groove = {
    pages: ['pattern'], labels: { pattern: 'Sequence' }, ppq: PPQ, parts: [part],
    patterns: {
      label: 'Sequence', banks: [['s', 'Sequence']], count: 1, slotLabel: () => 'Sequence', window: { bars: 4 },
      note: () => `The one sequence of the ${NAME}: up to ${P.roomOf(L)} places. A note, a rest or a tie takes one place. Velocity and tempo are not in it.`,
      empty: () => toPattern([]),
      open: (api) => { const m = stateOf(api.g).copy; return m ? toPattern(P.sequenceOf(L, m)) : null; },
      read: async (api) => toPattern(P.sequenceOf(L, await readMemory(api))),
      write: async (api, _b, _i, p) => {
        const { steps, lines } = toSteps(p); P.sequenceBytes(L, steps); // (too long: refused here)
        if (!steps.length && !(await api.confirm('Clear the sequence', `There are no notes here. Send clears the sequence of the ${NAME}.`, 'Clear', true))) throw Object.assign(new Error('Not sent.'), { quiet: true });
        const ok = await rewrite(api, { change: (m) => { const o = Uint8Array.from(m); o.set(P.sequenceBytes(L, steps), L.seq); return o; } });
        if (!ok) throw new Error(different);
        return lines;
      },
      writable: () => true,
      grids: [[T, '1/16'], [2 * T, '1/8'], [4 * T, '1/4']], lengthTicks: true,
      lengths: (p) => { const now = Math.round(p.length / T), list = new Set([...upTo(32).map((k) => k + 1), ...upTo(Math.floor(P.roomOf(L) / 16)).map((k) => 16 * (k + 1)), now]); return [...list].sort((a, b) => a - b).map((s) => [s * T, `${s} step${s > 1 ? 's' : ''}`]); },
      limits: { grid: T, velocity: [64, 64], range: [P.LOW, P.HIGH] },
    },
    transport: { tempo: { min: 40, max: 250, step: 1 }, clock: 'always', start: () => [[0xfa]], stop: () => [[0xfc]], cont: () => [[0xfb]], unitNote: texts.unitPlays },
    preview: { label: 'Editor plays', unitLabel: `${NAME} plays`, note: 'Editor plays: the sequence as it is here, as notes, with the sound the unit plays now.', prepare: async (api) => { shown = api.g; return false; }, channel: () => chOf(shown?.ctx) },
    audition: (_part, note, vel, ctx) => [[0x90 | chOf(ctx), note, vel], [0x80 | chOf(ctx), note, 0]],
  };
  let shown = null; // the preview gets no api: the device that is open

  // ------------------------------------------------------------------ the whole memory
  const wholeOf = (msgs) => { for (const raw of msgs) { const m = P.memoryOf(raw, L); if (m) return asKept(m); } return null; };
  const seqText = (m) => { const s = P.sequenceOf(L, m); return `${s.length} step${s.length === 1 ? '' : 's'}`; };
  const fact = (key, name, of, help) => ({ key, label: name, help, group: 'Memory', readOnly: true, offset: 0, size: 1, get: () => 0, set: () => {}, options: [[0, '']], dynamic: (d) => ({ options: [[0, String(of(d))]] }) });
  const ASK = { replace: [`Replace everything on the ${NAME}`, `This replaces all 64 programs, the sequence, the chord memory and the MIDI settings of the ${NAME}.`], back: ['Put back', `This replaces everything on the ${NAME} with the memory it had before the last send.`] };
  const replace = (what, of) => async (api) => {
    const m = of(api);
    if (!m) { api.toast(`Nothing was sent to the ${NAME} since it was connected.`, 'info', 4000); return; }
    if (!(await api.confirm(ASK[what][0], ASK[what][1], what === 'back' ? 'Put back' : 'Replace everything', true))) return;
    const ok = await rewrite(api, { whole: true, change: () => m });
    say(api, ok, 'Sent and read back: the same.');
    return ok;
  };
  const memory = {
    key: 'memory', page: 'Memory', icon: '▤', label: 'Whole memory', size: L.size, init: image, cols: 2, name: () => '', notLive: true, autoLoad: false, fetchOnOpen: false, needs: ['sysex', 'reply'],
    params: [
      fact('programs', 'Programs', (m) => `${new Set(upTo(P.COUNT).map((i) => at(m, i).join())).size} different of 64`), fact('sequence', 'Sequence', (m) => `${seqText(m)}, ${P.costOf(P.sequenceOf(L, m))} of ${P.roomOf(L)} places`),
      fact('chord', 'Chord Memory', (m) => { const c = P.chordOf(L, m).reverse(); return c.length ? c.map((v) => `+${v}`).join(' ') : 'empty'; }, 'Semitones above the key played.'), fact('channel', 'MIDI Channel', (m) => (m[0] & 15) + 1),
    ],
    note: `All 64 programs, the sequence, the chord memory and the MIDI settings, as read. Save it in the Branch Library before big changes.${texts.memoryNote ? ` ${texts.memoryNote}` : ''}`,
    fetch: readMemory,
    actions: [
      { label: `Replace everything on the ${NAME}`, title: 'Send this whole memory', needs: ['sysex', 'reply'], sends: true, run: replace('replace', (api) => P.tidyMemory(L, api.data)) },
      { label: 'Put back', title: `Send the memory the ${NAME} had before the last send from here`, needs: ['sysex', 'reply'], sends: false, run: replace('back', (api) => stateOf(api.g).before) },
    ],
    toSyx: (d) => P.dump(L, asKept(d)), fromSyx: wholeOf,
    // to another of the family: its programs, and the sequence as far as it fits
    toCommon: (d) => ({ model: COMMON_MODEL, kind: 'sequence', name: `${NAME} memory`, extra: { family: `${P.FAMILY}-memory`, model: L.key, memory: toBase64(d), match: hashBytes(d) } }),
    fromCommon: (c, base) => {
      const r = emptyReport(), from = c?.extra?.family === `${P.FAMILY}-memory` ? P.MODELS[c.extra.model] : null, m = from && fromBase64(c.extra.memory), out = Uint8Array.from(base?.length === L.size ? base : image());
      if (!m || m.length !== from.size) { r.dropped.push('the memory of another model (translate its programs one by one)'); return { data: out, report: r }; }
      if (from === L) { r.mapped.push('all of it'); return { data: asKept(m), report: r }; }
      for (let i = 0; i < P.COUNT; i++) out.set(P.convertProgram(from, L, P.programAt(from, m, i)), L.prog + i * L.one);
      out[0] = m[0] & 15; out.set(m.subarray(from.chord, from.chord + P.CHORD), L.chord); r.mapped.push('64 programs, the chord memory and the MIDI channel');
      if (from.two !== L.two) r.approximated.push(from.two ? 'the programs without the digital delay and the equalizer' : 'the programs without their chorus');
      const steps = P.sequenceOf(from, m); while (P.costOf(steps) > P.roomOf(L)) steps.pop();
      out.set(P.sequenceBytes(L, steps), L.seq); (steps.length < P.sequenceOf(from, m).length ? r.approximated : r.mapped).push(steps.length < P.sequenceOf(from, m).length ? `the first ${steps.length} steps of the sequence` : 'the sequence');
      return { data: out, report: r };
    },
  };

  // ------------------------------------------------------------------ monitor, files
  const WORD = { request: 'memory request', refusal: 'dump did not arrive whole', part: 'memory, incomplete' };
  const describe = (raw) => { const k = P.kindOf(raw, L); return k === null ? null : `${NAME} ${k === 'dump' ? (P.memoryOf(raw, L) ? 'whole memory' : 'memory, damaged') : WORD[k]}`; };
  const libraryItems = (msgs) => msgs.flatMap((raw, k) => {
    const kind = P.kindOf(raw, L); if (kind !== 'dump' && kind !== 'part') return [];
    const m = P.memoryOf(raw, L); if (!m) return [{ key: `x${k}`, label: 'Memory, damaged', name: '', object: null, msgs: [Uint8Array.from(raw)] }];
    return [{ key: `m${k}`, label: 'Whole memory', name: '', object: 'memory', data: asKept(m), msgs: [Uint8Array.from(raw)] }, ...upTo(P.COUNT).map((i) => ({ key: `m${k}p${i}`, label: `Program ${label(i)}`, name: '', object: 'program', data: P.tidyProgram(L, at(m, i)), msgs: [] }))];
  });
  const isDump = (raw) => ['dump', 'part'].includes(P.kindOf(raw, L));

  const def = {
    coverage: `Edits all ${params.length} settings of a program, the sequence, the chord memory and the MIDI settings of the ${NAME}. ${texts.coverage} The unit sends and takes only its whole memory, so a change is heard with Hear it or Store. Checked with its own program in an emulator, not on hardware.`,
    sysex: { manufacturer: [0x42] }, deviceId: false, identity: false, // no device number, and it does not name itself
    // its own data only: a unit refuses the dump of another model, and byte 10A of the EX-800 (bend range) means nothing on the Poly-800. Programs go
    // between the two through the translator, exactly.
    deviceIds: [L.id],
    minGap: 2, gapAfter: (b) => (isDump(b) ? DUMP_GAP : (b[0] & 0xf0) === 0xc0 ? SELECT_GAP : 0),
    unitSetup: texts.unitSetup, midiNotes: texts.midiNotes,
    simulate: () => poly800Sim(L),
    recognise: (raw) => P.kindOf(raw, L) !== null, isOwn: (raw) => P.kindOf(raw, L) !== null, isRequest: (raw) => P.kindOf(raw, L) === 'request',
    describe, libraryItems, groove,
    // a dump that is damaged or cut off would overwrite the memory all the same
    skipOnSend: (raw) => (isDump(raw) && !P.memoryOf(raw, L) ? 'damaged memory' : null),
    rewriteOnSend: (raw) => { const m = P.memoryOf(raw, L); return m ? [P.dump(L, P.tidyMemory(L, m))] : null; },
    sendQuestion: (msgs) => (msgs.some(isDump) ? { title: 'Replace everything', text: `${ASK.replace[1]} Read its memory first to keep it.`, ok: 'Replace everything' } : null),
    objects: [program, settings, memory],
    requests: [{ label: 'Whole memory', bytes: () => P.request(L) }],
    fullDump: [{ request: 'Whole memory', entry: 'Whole memory', expect: 1, accept: (raw) => !!P.memoryOf(raw, L), timeout: 5000, seconds: L.two ? 2.1 : 1.4 }],
    restore: async (g) => { stateOf(g).g = g; },
  };
  def._test = { L, stateOf, readMemory, rewrite, hear, storeWaiting, program, settings, memory, groove, settingsOf, withSettings, toPattern, toSteps, libraryItems };
  return def;
}
