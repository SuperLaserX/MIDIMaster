// The editor of the MFB Tanzmaus and the Tanzbär Lite (two drum machines with one kind of program inside): the sounds live by their controllers, the
// patterns with the sounds of every step, and the notes and channels. Built from the units' own programs, checked by running them in an emulator
// (tools/mfb/check_tanz.py). docs/devices/mfb-tanzmaus.md, mfb-tanzbar-lite.md.
//
// The unit answers nothing. It sends a bank of 16 patterns when Shift + Step 9 is pressed, and stores a pattern that arrives at once, in the bank
// that is selected; a program change selects the pattern and its bank. Both only while it does not play.
import * as D from './mfb-tanz-data.js';
import { groove as makeGroove } from './mfb-tanz-groove.js';
import { simulator } from './mfb-tanz-sim.js';
import { soundsToCommon, soundsFromCommon, native } from './mfb-tanz-translate.js';

const u8 = (b) => Uint8Array.from(b), same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const DUMP = 'hold Shift and press Step 9', PER_BANK = 22;

export function tanz(M) {
  const CC = D.controllers(M), NAME = M.name, slotText = (n) => `Bank ${(n >> 4) + 1}, pattern ${(n & 15) + 1}`;
  // ------------------------------------------------------------------ what belongs to one unit: the patterns read, and those changed
  const states = new WeakMap();
  const stateOf = (g) => {
    let st = states.get(g); if (!st) { st = { g, tr: null, copy: new Map(), edits: new Map(), at: new Map(), tempo: 120, said: '', place: 0 }; states.set(g, st); }
    const tr = g.transport ?? null; if (tr !== st.tr) { st.tr = tr; st.copy.clear(); st.at.clear(); } // another port: what was read belongs to the unit before
    return st;
  };
  const patternAt = (st, n) => st.edits.get(n) ?? st.copy.get(n) ?? D.sealed(M, D.initPattern(M), n & 15);

  // ------------------------------------------------------------------ notes and channels, as they were learned
  const MAPS = M.sounds.length, SETUP = MAPS * 2;
  const initSetup = () => u8([...D.upTo(MAPS).map(() => 0), ...D.upTo(MAPS).map((i) => 36 + i)]);
  const setupOf = (ctx) => (ctx?.data?.midi?.length === SETUP ? ctx.data.midi : initSetup());
  const chanOf = (ctx, i) => { const c = setupOf(ctx)[i]; return c ? c - 1 : (ctx?.channel ?? 0) & 15; }, noteAt = (ctx, i) => setupOf(ctx)[MAPS + i];
  const mapOf = M.tracks.map((t) => M.sounds.findIndex(([, k]) => k === t.index));
  const select = (ctx, n) => [0xc0 | chanOf(ctx, 0), n & 63];

  // ------------------------------------------------------------------ messages from the panel
  /** Waits for the 16 patterns of a bank. */
  function listen(api, first = 90000, quiet = 4000) {
    const tr = api.g?.transport; if (!tr?.on) throw new Error('No MIDI input is open to receive from the unit.');
    return new Promise((resolve, reject) => {
      const msgs = []; let off = null, timer = null;
      const end = () => { clearTimeout(timer); off?.(); api.g.setBusy?.(0); const list = D.patternsIn(M, msgs); if (list.length) resolve(list); else reject(new Error(msgs.length ? `The bank arrived damaged. Send it again: ${DUMP}.` : `Nothing arrived. Stop the ${NAME}, then ${DUMP}. Check the cable from its MIDI OUT.`)); };
      timer = setTimeout(end, first);
      off = tr.on('sysex', (raw) => { const m = D.parse(M, raw); if (m?.type !== 3) return; msgs.push(u8(raw)); clearTimeout(timer); api.g.setBusy?.(1, `Reading pattern ${Math.min(16, Math.ceil(msgs.length / M.blocks))} of 16`); if (msgs.length >= M.blocks * D.SLOTS) end(); else timer = setTimeout(end, quiet); });
      if (tr.sim?.dump && typeof tr._reply === 'function') tr.sim.dump().forEach((x) => tr._reply(x, 100)); // demo mode: as if the keys were pressed
    });
  }
  async function readBank(api, b) {
    const st = stateOf(api.g); await api.g.client?.send?.(u8(select(api.g.ctx ?? api.ctx, b * D.SLOTS)));
    api.toast?.(`Stop the ${NAME}. When it shows bank ${b + 1}, ${DUMP}. It sends for ${PER_BANK} seconds.`, 'info', 20000);
    const list = await listen(api); list.forEach((x) => st.copy.set(b * D.SLOTS + x.number, x.bytes)); st.at.set(b, Date.now());
    api.g.emit?.('groove-batch', { reload: true }); api.g.emit?.('names', 'pattern');
    if (list.length < D.SLOTS) api.toast?.(`Only ${list.length} of 16 patterns arrived whole.`, 'warn', 6000);
    return st;
  }
  /** The bank and the place, the pattern, and the place again: so the unit loads what it stored. */
  const storeMessages = (ctx, n, d) => [select(ctx, n), ...D.patternMessages(M, d, n & 15), select(ctx, n)].map(u8);
  async function sendAll(api) {
    const g = api.g, st = stateOf(g), list = [...st.edits.keys()].sort((a, b) => a - b);
    if (!list.length) { api.toast('No changes to send.', 'info', 2500); return null; }
    if (!(await api.confirm(`Store in the ${NAME}`, `This replaces ${list.slice(0, 5).map((n) => slotText(n).toLowerCase()).join('; ')}${list.length > 5 ? ` and ${list.length - 5} more` : ''}. Stop the ${NAME} first: it ignores patterns while it plays, and does not say so.`, 'Store'))) return null;
    try { for (const [k, n] of list.entries()) { g.setBusy?.(1, `Storing pattern ${k + 1} of ${list.length}`); const d = st.edits.get(n); for (const m of storeMessages(g.ctx, n, d)) await g.client.send(m); st.copy.set(n, D.sealed(M, d, n & 15)); if (st.edits.get(n) === d) st.edits.delete(n); } } finally { g.setBusy?.(0); }
    g.emit?.('groove-batch', { reload: true }); g.emit?.('names', 'pattern'); api.toast(`${list.length === 1 ? 'The pattern was' : `${list.length} patterns were`} sent.`, 'good', 3000); return [];
  }

  // ------------------------------------------------------------------ the sounds
  const at = new Map(CC.map((c, i) => [c.key, i]));
  const own = (q) => (q.texts ? q.texts.slice(0, q.own) : null);
  const soundParam = (c, i) => {
    const { q } = c, base = { group: c.t.name, key: c.key, label: c.label, offset: i, size: 1, min: 0, cc: c.cc, help: q.help }, names = own(q);
    if (names) return { ...base, options: names.map((x, k) => [k, x]), get: (d) => Math.min(names.length - 1, q.of(d[i])), set: (d, v) => { d[i] = D.toCC(q, v); } };
    if (q.n <= 16) return { ...base, max: q.n - 1, get: (d) => q.of(d[i]), set: (d, v) => { d[i] = D.toCC(q, v); } };
    return { ...base, max: 127 };
  };
  const initSounds = () => u8(CC.map((c) => D.toCC(c.q, c.key.endsWith('.alt') ? 1 : c.q.first && c.q.start < c.q.first ? c.q.first : c.q.start))), hear = new Map(CC.map((c, i) => [c.cc, i]));
  const ccMessage = (c, d, ctx) => [0xb0 | chanOf(ctx, c.map), c.cc, d[at.get(c.key)] & 127];
  /** The sounds of the page into every step of a pattern. */
  const intoSteps = (d, s, only = null) => { const o = Uint8Array.from(d); for (const c of CC) { if (c.key.endsWith('.alt') || (only && c.t.key !== only)) continue; const v = c.q.raw(c.q.of(s[at.get(c.key)])), pos = c.q.pos(v); D.upTo(D.STEPS).forEach((k) => D.setParam(c.t, c.q, o, k, pos)); } return o; };
  const fromStep = (d, s, was) => { const o = Uint8Array.from(was); for (const c of CC) if (!c.key.endsWith('.alt')) o[at.get(c.key)] = D.toCC(c.q, Math.min(D.getParam(c.t, c.q, d, s), (own(c.q)?.length ?? 1e9) - 1)); return o; };
  const live = (raw, ctx) => { const i = (raw[0] & 0xf0) === 0xb0 ? hear.get(raw[1]) : undefined; if (i === undefined) return -1; const c = CC[i], ch = raw[0] & 15, pair = c.t.key.startsWith('SP') ? [c.t.key === 'SP1' ? 5 : 7, c.t.key === 'SP1' ? 6 : 8] : [c.map]; return pair.some((m) => chanOf(ctx, m) === ch) ? i : -1; };
  const sounds = {
    key: 'sounds', page: 'Sounds', icon: '▦', label: 'Sounds', size: CC.length, init: initSounds, params: CC.map(soundParam), cols: 4, name: () => '', autoLoad: false, fetchOnOpen: false, category: () => 'drums', patchKinds: ['rhythm'], needs: 'cc',
    layout: M.tracks.filter((t) => t.params.length).map((t) => ({ group: t.name })), groupInfo: Object.fromEntries(M.tracks.filter((t) => t.params.length).map((t) => [t.name, { envelope: false }])),
    note: `Heard at once in Manual mode: Shift + Step 11, its light off. In Step mode each step brings its own sounds. The ${NAME} never says how its knobs stand.`,
    sendParam: (p, _v, d, ctx) => { const c = CC.find((x) => x.key === p.key); return c ? [ccMessage(c, d, ctx)] : []; },
    sendAll: { label: 'Send to the unit', title: 'All settings of this page as controllers. Nothing is stored', memory: false, build: (d, ctx) => CC.map((c) => ccMessage(c, d, ctx)) },
    receive: (raw, d, ctx) => { const i = live(raw, ctx); if (i < 0 || d[i] === raw[2]) return null; const o = Uint8Array.from(d); o[i] = raw[2]; return o; },
    actions: [{ label: 'Into the pattern', title: 'Put these sounds into all 32 steps of the Pattern steps page. Nothing is sent', run: async (api) => {
      const g = api.g; if (!(await api.confirm('Sounds into the pattern', 'These sounds replace those of all steps on the Pattern steps page. Its hits stay.', 'Replace'))) return;
      g.setObjectData('pattern', intoSteps(g.objectData?.pattern ?? D.initPattern(M), api.data)); api.toast('Done. Store the pattern on its page.', 'good', 4000);
    } }],
    generator: { exclude: [], parts: M.tracks.filter((t) => t.params.length).map((t) => ({ key: t.key, label: t.name, groups: [t.name] })) },
    toCommon: (d) => soundsToCommon(M, CC, at, d), fromCommon: (c, base) => soundsFromCommon(M, CC, at, c, base?.length === CC.length ? base : initSounds()),
  };

  // ------------------------------------------------------------------ a pattern
  const lanes = (t) => ({ height: 34, zero: t.params.some((q) => q.key === 'pan') ? { Pan: 1 } : {}, end: (d) => D.lengthOf(M, d), hints: { Level: 'Off, accents 1 to 4, or the loudness that was played', Flam: 'More hits after the first, each softer' },
    short: { Level: t.down ? ['-', '1', '2', '3', '4'] : ['-', ...D.upTo(128 - D.lowest(t)).map((i) => { const k = t.levels.findIndex((x) => x >> 5 === i + D.lowest(t)); return k >= 0 ? String(k + 1) : '~'; })], Flam: D.FLAMS.map((_x, i) => (i ? String(i) : '-')), Pan: ['L', 'C', 'R'] } });
  const params = D.patternParams(M), TABS = [{ key: 'all', label: 'Pattern' }, ...M.tracks.map((t) => ({ key: t.key, label: t.key })), { key: 'LFO', label: 'LFO' }];
  const pattern = {
    key: 'pattern', page: 'Pattern steps', icon: '♫', label: 'Pattern', size: M.size, init: () => D.initPattern(M), params, cols: 4, name: () => '', notLive: true, autoLoad: false, fetchOnOpen: false, category: () => 'none', needs: 'sysex',
    sections: TABS, layout: [{ group: 'Pattern' }, { group: 'Last step' }, { group: 'Mute' }, ...M.tracks.map((t) => ({ group: t.name })), ...M.lfos.map(([, n]) => ({ group: `LFO ${n}` }))],
    groupInfo: {
      'Last step': { note: 'Where each track starts again. With 32 steps it counts for both halves.', envelope: false },
      ...Object.fromEntries(M.tracks.map((t) => [t.name, { envelope: false, steps: lanes(t), note: t.params.length ? 'Each step plays with the sounds below it.' : 'Whether each step plays, and how loud.' }])),
      ...Object.fromEntries(M.lfos.map(([, n]) => [`LFO ${n}`, { envelope: false, note: `A step with Start on begins one LFO cycle that moves the ${n === 'CP' ? 'filter' : 'pitch'}. Speed is the length of the cycle.`, steps: { height: 34, end: (d) => D.lengthOf(M, d), short: { Start: ['-', '•'], Speed: ['-', '1', '/2', '4T', '4', '8T', '8', '16T', '16', '32T', '32', '64T', '64'].slice(0, M.lfoSpeeds + 1), Wave: ['S+', 'S-', 'W+', 'W-'] } } }])),
    },
    note: 'All of one pattern: which steps play, and the sounds of each step. Store puts it into the unit.',
    slots: {
      label: 'Patterns', banks: D.upTo(D.BANKS).map((b) => [b, `Bank ${b + 1}`]), count: D.SLOTS, slotLabel: (_b, i) => String(i + 1), writable: () => true, namesOnOpen: false, needs: ['sysex', 'reply'], storeNeeds: 'sysex', recallNeeds: 'pc',
      names: (b, ctx) => { const st = states.get(ctx?.g) ?? last; return st && (st.at.has(b) || [...st.edits.keys()].some((n) => n >> 4 === b)) ? D.upTo(D.SLOTS).map((i) => D.patternWord(M, patternAt(st, b * D.SLOTS + i)) + (st.edits.has(b * D.SLOTS + i) ? ' (not sent)' : '')) : null; },
      note: 'Patterns have no names: the list shows the hits.', scanNote: () => `The ${NAME} sends a bank only from its panel: stop it, then ${DUMP}.`,
      recall: (b, i, ctx) => [select(ctx, b * D.SLOTS + i)],
      scanBank: async (api, b, onName) => { const st = last = await readBank(api, b); D.upTo(D.SLOTS).forEach((i) => onName?.(i, D.patternWord(M, patternAt(st, b * D.SLOTS + i)))); },
      fetch: async (api, b, i) => { const n = b * D.SLOTS + i; let st = last = stateOf(api.g); if (!st.copy.has(n) && !st.edits.has(n)) st = last = await readBank(api, b); if (!st.copy.has(n) && !st.edits.has(n)) throw new Error('This pattern did not arrive. Read the bank again.'); return Uint8Array.from(patternAt(st, n)); },
      storeQuestion: (b, i) => `Store it as ${slotText(b * D.SLOTS + i).toLowerCase()}? This replaces the pattern there. Stop the ${NAME} first: it ignores patterns while it plays, and does not say so.`,
      store: (b, i, ctx, d) => { const n = b * D.SLOTS + i; if (last) { last.copy.set(n, D.sealed(M, d, i)); last.edits.delete(n); last.g.emit?.('groove-batch', { reload: true }); } return storeMessages(ctx, n, d); },
    },
    actions: [
      { label: 'Step 1 to Sounds', title: 'Put the sounds of step 1 on the Sounds page, and send them', needs: 'cc', sends: true, run: async (api) => { const g = api.g, d = fromStep(api.data, 0, g.objectData?.sounds ?? initSounds()); g.setObjectData('sounds', d); await api.send(CC.map((c) => ccMessage(c, d, g.ctx))); api.toast('The Sounds page has the sounds of step 1.', 'good', 3000); return true; } },
    ],
    generator: { exclude: params.filter((p) => p.section === 'all' || p.section === 'LFO' || p.label.endsWith(' Level') || p.label.endsWith(' Flam')).map((p) => p.key) },
    toSyx: (d) => D.patternMessages(M, d, d[0]).reduce((a, m) => u8([...a, ...m]), new Uint8Array(0)), fromSyx: (msgs) => D.patternsIn(M, msgs)[0]?.bytes ?? null,
    ...native(M, 'pattern', M.size, () => D.initPattern(M), (d) => D.patternWord(M, d)),
  };
  let last = null; // names() gets no g: one device is open at a time

  // ------------------------------------------------------------------ notes and channels
  const midi = {
    key: 'midi', page: 'MIDI setup', icon: '⚙', label: 'Notes and channels', size: SETUP, init: initSetup, cols: 4, name: () => '', notLive: true, autoLoad: false, fetchOnOpen: false, mainlib: false,
    params: M.sounds.flatMap(([name], i) => { const full = M.tracks.find((t) => t.key === name)?.name ?? `${name} (second sound of SP${name.at(-1)})`; return [
      { group: full, key: `note${i}`, label: 'Note', offset: MAPS + i, size: 1, min: 0, options: D.upTo(128).map((n) => [n, `${n} ${['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][n % 12]}${Math.floor(n / 12) - 1}`]) },
      { group: full, key: `ch${i}`, label: 'Channel', offset: i, size: 1, min: 0, options: [[0, 'As selected'], ...D.upTo(16).map((c) => [c + 1, String(c + 1)])], help: 'As selected: the channel of the Connect page' }]; }),
    layout: M.sounds.map(([name]) => ({ group: M.tracks.find((t) => t.key === name)?.name ?? `${name} (second sound of SP${name.at(-1)})` })),
    note: `Set here what the ${NAME} has learned; the other pages use it. It cannot be read. To set the unit from this page, use Teach the unit.`,
    actions: [{ label: 'Teach the unit', title: 'Play all notes in order while MIDI Learn waits for them', needs: 'notes', sends: true, run: async (api) => {
      if (!(await api.confirm('Teach the unit', `On the ${NAME}: stop it, press Shift + Step 16 (Setup), then Step 1 (MIDI learn). The first light flashes. Then select Send: the editor plays ${MAPS} notes, one for each sound. At the end press Select on the ${NAME}.`, 'Send'))) return false;
      for (const i of D.upTo(MAPS)) { const c = chanOf({ ...api.g.ctx, data: { midi: api.data } }, i), n = api.data[MAPS + i]; await api.g.client.send(u8([0x90 | c, n, 100])); await wait(api.g.transport?.sim ? 1 : 250); await api.g.client.send(u8([0x80 | c, n, 0])); await wait(api.g.transport?.sim ? 1 : 150); }
      api.toast(`Now press Select on the ${NAME}.`, 'info', 8000); return true;
    } }],
    ...native(M, 'midi', SETUP, initSetup, () => 'Notes and channels'),
  };
  const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

  // ------------------------------------------------------------------ monitor, files
  const isOwn = (raw) => D.parse(M, raw) !== null;
  const describe = (raw) => { const m = D.parse(M, raw); if (!m) return null; return m.type === 3 ? `${NAME} pattern, part ${m.block + 1} of ${M.blocks}${m.ok ? '' : ', damaged'}` : m.type === 5 ? `${NAME} sample, data` : m.type === 6 ? `${NAME} sample, start` : m.type === 7 ? `${NAME} sample, end` : `${NAME} message ${m.type}`; };
  const libraryItems = (msgs) => D.patternsIn(M, msgs).map((x) => ({ key: `m${x.at}`, label: `Pattern ${x.number + 1}`, name: D.patternWord(M, x.bytes), object: 'pattern', data: x.bytes, msgs: x.msgs }));
  const U = { stateOf, patternAt, readBank, sendAll, slotText, select, notes: (ctx) => mapOf.map((i) => noteAt(ctx, i)), chans: (ctx) => mapOf.map((i) => chanOf(ctx, i)) };
  const def = {
    simulate: (o) => simulator(M, CC, at, initSounds, o), describe, libraryItems, recognise: isOwn, isOwn, isRequest: () => false, groove: makeGroove(M, U),
    sysex: { manufacturer: [0, 0x21, 0x0b] }, deviceId: false, identity: false, defaultChannel: 0, minGap: 1,
    // a program change right behind the last part of a pattern keeps that part from being stored (seen in the emulator)
    gapAfter: (b) => { if ((b[0] & 0xf0) === 0xc0) return 150; const m = D.parse(M, b); return m?.type === 3 ? (m.block === M.blocks - 1 ? 100 : 25) : 0; },
    panelDump: { text: `Stop the ${NAME}, then ${DUMP}. It sends the 16 patterns of the selected bank`, quiet: 4000, expect: M.blocks * D.SLOTS },
    // blocks are for its pattern memory; everything else of its own SysEx writes somewhere in the memories
    skipOnSend: (raw) => { const m = D.parse(M, raw); if (!m || (m.type === 3 && m.ok)) return null; return m.type === 3 ? 'damaged part of a pattern' : m.type === 1 || m.type === 0 ? 'program update' : m.type === 2 ? 'writes to the memory' : m.type >= 5 && m.type <= 7 && M.model === 4 ? null : 'not a pattern'; },
    sendQuestion: (msgs) => { const l = D.patternsIn(M, msgs); return l.length ? { title: 'Replace patterns', text: `This replaces ${l.length === 1 ? `pattern ${l[0].number + 1}` : `${l.length} patterns`} of the bank that is selected on the ${NAME}. Stop it first.` } : null; },
    restore: async (g) => { last = stateOf(g); },
    objects: [sounds, pattern, midi],
  };
  return { def, T: { CC, at, stateOf, readBank, sendAll, storeMessages, intoSteps, fromStep, U, initSounds, initSetup, sounds, pattern, midi } };
}
/** What both units need set. */
export const setup = (M, more = []) => [
  { name: 'Manual mode', value: 'Light off', where: 'Shift + Step 11', need: 'hearing the Sounds page.', more: 'In Step mode the unit ignores controllers, as each step has its own sounds.' },
  { name: 'Sequencer', value: 'Stopped', where: 'Play', when: 'To read or store', need: 'patterns.', more: 'While it plays it sends and takes none.' },
  { name: 'MIDI learn', value: 'The notes of the MIDI setup page', where: 'Shift + Step 16, then Step 1', need: 'notes and controllers on other channels.', more: `Factory: channel 1, notes 36 to 44. ${M.model === 5 ? 'The hi-hats have none until they are learned.' : ''}`.trim() },
  { name: 'MIDI Ctrl send', value: 'On', where: 'Shift + Step 16, then Step 3', need: 'the knobs to move the Sounds page.' },
  { name: 'MIDI Clk receive', value: 'On', where: 'Shift + Step 16, then Step 6', need: 'Start, Stop and the tempo from the editor.' }, ...more,
];
