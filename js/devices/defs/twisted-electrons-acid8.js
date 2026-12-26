// Twisted Electrons ACID8 MKII (firmware 3.0): one voice of 200-sample waves with an analogue filter, 128 patterns, 5 chains,
// 4 user waves. MIDI reaches the patterns, chains, waves, the FX amount and the transposition; the sound knobs are
// analogue. All of it is from the unit's own program, run in an emulator (docs/devices/twisted-electrons-acid8.md,
// tests/twisted-electrons-acid8*.test.js), and the maker's web editor. The unit stores every change of a pattern at once.
import { toast } from '../../core/ui/dom.js';
import { partsDump } from '../generic/partsdump.js';
import * as A from './twisted-electrons-acid8-data.js';
import { simulate } from './twisted-electrons-acid8-sim.js';

const { NAME, MSG, STEP, STEPS, KIND, upTo } = A, FAMILY = 'twisted-electrons-acid8', ch = (ctx) => (ctx?.channel ?? 0) & 15;
const placeName = (n) => `Bank ${(n >> 4) + 1}, pattern ${(n & 15) + 1}`;
const ON_OFF = [[0, 'Off'], [1, 'On']];

// ------------------------------------------------------------------ what the unit does by itself
// skip, skipChain: whole answers still to come that are older than the page (until: no longer than this)
// pattern / chain: the ones it is on, as far as it has told (null: not known); shown / shownChain: the ones on the pages
const seen = { g: null, off: null, pattern: null, shown: null, chain: null, shownChain: null, moved: false, quiet: 0, skip: 0, skipChain: 0, until: 0 };
function follow(g) {
  if (seen.g === g) return;
  seen.off?.(); Object.assign(seen, { g, off: null, pattern: null, shown: null, chain: null, shownChain: null, moved: false, quiet: 0, skip: 0, skipChain: 0, until: 0 });
  if (!g?.transport?.on) return;
  let drawn = null;
  const show = () => { drawn ??= setTimeout(() => { drawn = null; for (const k of ['pattern', 'chain', 'playing']) g.emit?.('object', k); }, 80); };
  const off = g.transport.on('midi', (raw) => {
    const o = g.objectData;
    if (raw[0] === 0xb0 && raw[1] === 102 && raw[2] < 12) { if (o?.playing) { o.playing[1] = raw[2]; show(); } return; } // the unit sends it on channel 1
    if (raw[0] !== 0x8f || raw.length < 3) return;
    const [, n, v] = raw;
    if (n === MSG.chainDump) { if (v !== seen.pattern) { seen.pattern = v; seen.moved = seen.shown === null ? !seen.quiet : v !== seen.shown; } return; } // "pattern v now"
    if (n === MSG.chain) { if (v < A.CHAINS) seen.chain = v; return; }
    if (seen.quiet || g.client?.hold) return;
    if (performance.now() > seen.until) seen.skip = seen.skipChain = 0;
    if (seen.skip && A.isPatternNote(n)) { if (n === MSG.envPitch) seen.skip--; return; }
    if (seen.skipChain && n >= MSG.chainStep) { if (n === MSG.maskHigh) seen.skipChain--; return; }
    if (!seen.moved && o?.pattern && A.takePattern(o.pattern, n, v)) show();
    else if (seen.shownChain !== null && seen.chain === seen.shownChain && o?.chain && A.takeChain(o.chain, n, v)) show();
  });
  seen.off = () => { off?.(); clearTimeout(drawn); };
}

/** The unit answers a change of pattern / chain with what the place held: older than what the page sends after it. */
const old = (key, n) => { seen[key] += n; seen.until = performance.now() + 15000; };

// ------------------------------------------------------------------ asking
/** Send msgs; take the unit's values until done(note, how many came with it) says so. */
function collect(g, msgs, done, timeout = 3000) {
  follow(g); seen.quiet++;
  const got = []; let off = null, timer = null;
  return new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`The ${NAME} did not answer. It needs firmware 3.0, and its MIDI OUT connected.`)), timeout);
    off = g.transport.on('midi', (raw) => { if (raw[0] !== 0x8f || raw.length < 3) return; got.push([raw[1], raw[2]]); if (done(raw[1], got)) resolve(got); });
    (async () => { for (const m of msgs) await g.client.send(Uint8Array.from(m)); })().catch(reject);
  }).finally(() => { seen.quiet--; clearTimeout(timer); off?.(); });
}
const until = (n) => (x) => x === n;
const isSample = ([n]) => n === MSG.low || n === MSG.high;
async function readPattern(g, msg) {
  for (let turn = 0; ; turn++) {
    const got = await collect(g, [msg], until(MSG.envPitch)), d = new Uint8Array(A.PATTERN_SIZE);
    if (new Set(got.filter(([n, v]) => A.takePattern(d, n, v)).map(([n]) => n)).size === STEPS * 6 + 3) return d;
    if (turn) throw new Error(`Part of the pattern did not arrive from the ${NAME}.`);
  }
}
const current = async (g) => { const d = await readPattern(g, A.note(MSG.patternDump, 0)); seen.shown = seen.pattern; seen.moved = false; return d; };
/** Select a pattern and read it. */
async function goTo(g, n) {
  follow(g);
  const [bank, slot] = A.selectPattern(n);
  if (seen.pattern === null || seen.pattern >> 4 !== n >> 4) { const d = await readPattern(g, bank); if (seen.pattern === n) return d; }
  return readPattern(g, slot);
}
async function readChain(g, c) {
  const got = await collect(g, [A.note(MSG.chain, c)], until(MSG.maskHigh)), d = A.initChain(); d[8] = 0;
  if (new Set(got.filter(([n, v]) => A.takeChain(d, n, v)).map(([n]) => n)).size !== 10) throw new Error(`Part of the chain did not arrive from the ${NAME}.`);
  seen.chain = c; return d;
}
/** A user wave. The unit then plays the wave it sent: `shape` puts the pattern's own back. */
async function readWave(g, w, shape = null) {
  const got = (await collect(g, [A.note(MSG.waveDump, w)], (n, all) => isSample([n]) && all.filter(isSample).length === A.WAVE, 5000)).filter(isSample);
  if (shape !== null) await g.client.send(Uint8Array.from(A.note(MSG.shape, shape)));
  return Uint8Array.from(got, ([n, v]) => (n === MSG.high ? v + 128 : v));
}
const shapeNow = async (g) => A.get(await readPattern(g, A.note(MSG.patternDump, 0)), 'shape');

// ------------------------------------------------------------------ patterns
const PITCH = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B', 'C+'].map((n, i) => [i, n]);
const WAVES = ['Square', 'Triangle', 'Sawtooth', 'Sine'];
const SHAPES = upTo(16).map((i) => [i, i % 4 === 3 ? `User wave ${(i >> 2) + 1}` : `${WAVES[i >> 2]} ${(i % 4) + 1}`]);
const lane = (key, label, options, more = {}) => upTo(STEPS).map((i) => ({ key: `${key}${i + 1}`, label: `Step ${i + 1} ${label}`, group: 'Steps', ...A.place[key](i), min: 0, max: options.length - 1, options, msg: [key, i], ...more }));
const patternParams = [
  ...lane('pitch', 'Pitch', PITCH), ...lane('octave', 'Octave', [[0, '-1'], [1, '0'], [2, '+1'], [3, '+2']]),
  ...lane('accent', 'Accent', ON_OFF), ...lane('slide', 'Slide', ON_OFF), ...lane('rest', 'Rest', ON_OFF), ...lane('skip', 'Skip', ON_OFF),
  { key: 'shape', label: 'Shape', group: 'Pattern', options: SHAPES, get: A.readShape, set: A.writeShape, msg: ['shape', 0], help: 'The wave of this pattern. User waves are drawn on the User waves page. If the unit is set to one shape for all patterns, the change counts for all and is not stored.' },
  { key: 'envPitch', label: 'Envelope to pitch', group: 'Pattern', ...A.place.envPitch(), options: ON_OFF, control: 'switch', msg: ['envPitch', 0], help: 'The filter envelope also moves the pitch.' },
  { key: 'swing', label: 'Swing', group: 'Pattern', ...A.place.swing(), min: 0, max: 7, msg: ['swing', 0], help: 'Delays every second step, by about 8 ms for each unit.' },
];
/** Messages that bring the unit back to the pattern on the page; null when nobody knows which one that is. */
const back = () => (!seen.moved ? [] : seen.shown === null ? null : A.selectPattern(seen.shown));
function edit(msgs) {
  const first = back();
  if (!first) { toast(`Not sent: the ${NAME} changed to another pattern. Press Get to read it.`, 'warn', 6000); return []; }
  if (first.length) { seen.pattern = seen.shown; seen.moved = false; old('skip', 2); }
  // the message in front does nothing: a list of two goes through the queue, which keeps the pause the unit needs
  return Object.assign([A.note(MSG.nothing, 0), ...first, ...msgs], first.length ? { sendKey: null } : {});
}
const STORES = `The ${NAME} stores every change at once.`;
const pattern = {
  key: 'pattern', page: 'Patterns', icon: '▦', label: 'Pattern', size: A.PATTERN_SIZE, cols: 3, needs: 'notes', mainlib: false, init: A.initPattern, name: () => '', params: patternParams,
  layout: [{ group: 'Steps' }, { group: 'Pattern' }],
  groupInfo: { Steps: { wide: true, note: 'Each step plays its pitch and octave. Slide glides into the next step. Rest is silent for one step, Skip leaves the step out, so the pattern is shorter.', steps: { height: 60 } } },
  note: () => `${seen.shown === null ? '' : `${placeName(seen.shown)}. `}${STORES} There is no undo on the unit.${seen.moved && seen.shown !== null ? ` It plays another pattern now: the next change here brings it back.` : ' The filter and the other sound knobs have no MIDI message.'}`,
  fetch: ({ g }) => { follow(g); return current(g); },
  sendParam: (p, _v, d) => edit([A.patternMessage(d, ...p.msg)]),
  sendAll: { label: 'Send', title: 'Replace the pattern the unit is on', memory: true, question: () => `This replaces ${seen.shown === null ? `the pattern the ${NAME} is on` : placeName(seen.shown)}. ${STORES}`, build: (d) => edit(A.patternMessages(d)) },
  toSyx: (d) => A.wrap(KIND.pattern, seen.shown, d),
  fromSyx: (msgs) => { for (const m of msgs) { const x = A.unwrap(m); if (x?.kind === KIND.pattern) return x.data; } return null; },
  slots: {
    label: 'Patterns', banks: upTo(8).map((b) => [b, `Bank ${b + 1}`]), count: A.PER_BANK, slotLabel: (_b, i) => `Pattern ${i + 1}`, writable: () => true, scannable: () => false, needs: 'reply', recallNeeds: 'notes', storeNeeds: 'notes',
    note: () => 'The patterns have no names. Edit selects the pattern on the unit and reads it.',
    recall: (b, i) => A.selectPattern(b * 16 + i),
    fetch: async ({ g }, b, i) => { const n = b * 16 + i, d = await goTo(g, n); Object.assign(seen, { pattern: n, shown: n, moved: false }); return d; },
    store: (b, i, _ctx, d) => { const n = b * 16 + i; old('skip', 2); Object.assign(seen, { pattern: n, shown: n, moved: false }); return [...A.selectPattern(n), ...A.patternMessages(d)]; },
    storeQuestion: (b, i) => `Store in ${placeName(b * 16 + i)}? The unit changes to that pattern and what it holds is replaced. This takes about 5 seconds.`,
  },
  actions: [{ label: 'Init', title: 'An empty pattern on this page only; Send stores it', run: (api) => api.setData(A.initPattern()) }],
};

// ------------------------------------------------------------------ chains
const PATTERN_LIST = upTo(A.PATTERNS).map((n) => [n, placeName(n)]);
const chosen = { chain: 0 };
function chainEdit(msgs) {
  const first = seen.chain === chosen.chain ? [] : [A.note(MSG.chain, chosen.chain)];
  old('skipChain', first.length + msgs.length); // the unit answers each one with the whole chain
  seen.chain = seen.shownChain = chosen.chain;
  return Object.assign([A.note(MSG.nothing, 0), ...first, ...msgs], first.length ? { sendKey: null } : {});
}
const chain = {
  key: 'chain', page: 'Chains', icon: '⛓', label: 'Chain', size: A.CHAIN_SIZE, cols: 2, needs: 'notes', mainlib: false, init: A.initChain, name: () => '',
  params: upTo(8).flatMap((i) => [
    { key: `pattern${i + 1}`, label: `${i + 1}`, group: 'Patterns', offset: i, bits: 7, options: PATTERN_LIST, step: i },
    { key: `on${i + 1}`, label: `${i + 1} plays`, group: 'Parts that play', get: (d) => (d[8] >> i) & 1, set: (d, v) => { d[8] = ((d[8] & ~(1 << i)) | (v ? 1 << i : 0)) || 1; }, options: ON_OFF, control: 'switch', relayout: true },
  ]),
  groupInfo: { Patterns: { note: 'Up to eight patterns, played one after the other.' }, 'Parts that play': { note: 'At least one part plays: with none, the unit plays part 1.' } },
  target: { label: 'Chain', title: 'The chain that Get reads and that takes the changes', options: () => upTo(A.CHAINS).map((c) => [c, `Chain ${c + 1}`]), value: () => chosen.chain, set: (v) => { chosen.chain = Number(v); } },
  note: `${STORES} Press Get after you choose another chain. Start the chain on the unit.`,
  fetch: async ({ g }) => { const d = await readChain(g, chosen.chain); seen.shownChain = chosen.chain; return d; },
  sendParam: (p, _v, d) => chainEdit(p.step === undefined ? A.maskMessages(d[8]) : [A.note(MSG.chainStep + p.step, d[p.step] & 127)]),
  sendAll: { label: 'Send', title: 'Replace the chain chosen above', memory: true, question: () => `This replaces chain ${chosen.chain + 1}. ${STORES}`, build: (d) => chainEdit(A.chainMessages(d)) },
  toSyx: (d) => A.wrap(KIND.chain, chosen.chain, d),
  fromSyx: (msgs) => { for (const m of msgs) { const x = A.unwrap(m); if (x?.kind === KIND.chain) return x.data; } return null; },
};

// ------------------------------------------------------------------ playing, and the options of the unit
const option = (key, label, title, said) => ({ label, title, needs: 'notes', run: async (api) => { api.send([A.note(MSG.option, A.OPTION[key])]); api.toast?.(said, 'info', 5000); } });
async function readUnit(g, data) {
  const got = await collect(g, [A.note(MSG.firmware, 0)], until(MSG.minor), 1500), at = (n, v) => got.find((x) => x[0] === n && (v === undefined || x[1] === v))?.[1];
  if (at(MSG.firmware, A.MAGIC) === undefined) throw new Error(`The answer is not an ${NAME}'s.`);
  const d = Uint8Array.from(data ?? play.init()); d[2] = at(MSG.major) ?? 0; d[3] = at(MSG.minor) ?? 0;
  d[4] = got.some(([n, v]) => n === MSG.firmware && v === 0) ? 2 : 1; // with MIDI thru on, the question itself comes back
  return d;
}
const TURN = 'Turn the data wheel on the unit to choose the channel, then press the wheel.';
const play = {
  key: 'playing', page: 'Play and unit', icon: '⚙', label: 'Play and unit', size: 5, cols: 2, needs: 'cc', mainlib: false, init: () => new Uint8Array(5), name: () => '',
  params: [
    { key: 'fx', label: 'FX amount', group: 'Playing', offset: 0, min: 0, max: 127, cc: 1, help: 'The FX knob. It changes something while an effect is on (the effect keys of the unit).' },
    { key: 'transpose', label: 'Transpose', group: 'Playing', offset: 1, min: 0, max: 11, cc: 102, unit: ' semitones', help: 'All steps that play. The unit sends it when its own transposition changes.' },
    { key: 'firmware', label: 'Firmware', group: 'Unit', get: (d) => d[2] * 128 + d[3], set: () => {}, min: 0, max: 16383, readOnly: true, format: (v) => (v ? `${v >> 7}.${v & 127}` : 'not read') },
    { key: 'thru', label: 'MIDI thru', group: 'Unit', offset: 4, options: [[0, 'not read'], [1, 'Off'], [2, 'On']], readOnly: true, help: 'On: the unit also sends on what it receives.' },
  ],
  note: 'Not over MIDI: the filter and the other sound knobs, the effect keys, the tempo and the start of a chain. Use the panel for these. FX amount and Transpose are heard at once and not stored. Get reads the firmware and MIDI thru.',
  fetch: ({ g, data }) => { follow(g); return readUnit(g, data); },
  sendParam: (p, v, _d, ctx) => (p.cc ? [0xb0 | ch(ctx), p.cc, v] : null),
  sendAll: { label: 'Send', title: 'FX amount and Transpose', memory: false, build: (d, ctx) => [[0xb0 | ch(ctx), 1, d[0]], [0xb0 | ch(ctx), 102, d[1]]] },
  actions: [
    { label: 'Start', title: 'The pattern follows the MIDI clock (MIDI Start)', run: (api) => api.send([0xfa]) },
    { label: 'Stop', title: 'MIDI Stop', run: (api) => api.send([0xfc]) },
    { label: 'MIDI thru on / off', title: 'Changes MIDI thru to the other setting; the unit stores it', needs: 'notes', run: async (api) => { api.send([A.note(MSG.nothing, 0), A.note(MSG.option, A.OPTION.thru)]); const d = await readUnit(api.g, api.data); api.setData(d); api.toast?.(`MIDI thru is ${d[4] === 2 ? 'on' : 'off'}.`, 'good', 4000); } },
    option('syncOut', 'Sync out rate', 'Changes the sync output between one pulse a step and one pulse every second step; the unit stores it', 'The sync output has the other rate now: one pulse a step, or one every second step.'),
    option('bright', 'Bright lamps', 'Full brightness until the unit is switched off', 'The lamps have full brightness until the unit is switched off.'),
    option('channelIn', 'Choose MIDI IN channel', 'Starts the choice on the unit', `${TURN} Then set the same channel in the editor. Do not use channel 16.`),
    option('channelOut', 'Choose MIDI OUT channel', 'Starts the choice on the unit; it stops playing and starts from channel 3', TURN),
  ],
  toSyx: null,
};

// ------------------------------------------------------------------ user waves: 200 samples, shown as frames of 256
const FRAME = 256;
const stretch = (a, n) => Float32Array.from({ length: n }, (_, i) => { const x = (i * a.length) / n, k = Math.floor(x), f = x - k; return a[k] * (1 - f) + a[(k + 1) % a.length] * f; });
export const waveToTable = (w, name) => ({ name, frameLength: FRAME, frames: [stretch(A.waveToFrame(w), FRAME)], device: { wave: Array.from(w) } });
export function tableToWave(t) {
  const f = t.frames[0], own = t.device?.wave;
  if (own?.length === A.WAVE) { const x = stretch(A.waveToFrame(own), FRAME); if (x.every((v, i) => Math.abs(v - f[i]) < 0.012)) return Uint8Array.from(own, A.waveSample); } // not changed since it was read
  return A.frameToWave(stretch(f, A.WAVE));
}
const waveName = (w) => `User wave ${w + 1}`;
async function sendWave(g, table, w) {
  follow(g);
  const want = tableToWave(table), shape = await shapeNow(g); let only = null;
  for (let turn = 0; turn < 3; turn++) {
    for (const m of A.waveMessages(want, w, only)) await g.client.send(Uint8Array.from(m));
    const got = await readWave(g, w, shape);
    only = upTo(A.WAVE).filter((i) => got[i] !== want[i]);
    if (!only.length) return;
  }
  throw new Error(`${only.length} samples of the wave did not arrive. Stop the ${NAME} and send it again.`);
}
const wavetables = {
  page: 'User waves', frameLength: FRAME, frames: 1, depth: 8, names: null,
  note: 'One cycle for each of the four user waves. The unit keeps 200 samples of 8 bits.',
  help: 'Choose the wave as the shape of a pattern (User wave 1 to 4). Send stores it in the unit and reads it back to check, which takes about 7 seconds. The highest sample value MIDI carries is one below the highest of the unit.',
  slots: upTo(A.WAVES).map((w) => ({ id: w, label: waveName(w) })),
  toDevice: (t, { slot = 0 } = {}) => A.waveMessages(tableToWave(t), slot),
  fromDevice: (raw) => { const x = A.unwrap(raw); return x?.kind === KIND.wave ? waveToTable(x.data, waveName(x.place ?? 0)) : null; },
  read: async (g, w = 0) => { follow(g); const shape = await shapeNow(g); return waveToTable(await readWave(g, w, shape), waveName(w)); },
  send: sendWave,
  files: [{ ext: '.syx', label: `${NAME} user wave`, read: (buf) => split(new Uint8Array(buf)).map(wavetables_from).filter(Boolean), write: (t, { slot = 0 } = {}) => A.wrap(KIND.wave, slot, tableToWave(t)) }],
};
const wavetables_from = (m) => wavetables.fromDevice(m);
function split(b) { const out = []; for (let i = b.indexOf(0xf0); i >= 0; i = b.indexOf(0xf0, i + 1)) { const e = b.indexOf(0xf7, i); if (e < 0) break; out.push(b.slice(i, e + 1)); } return out; }

// ------------------------------------------------------------------ files and the complete dump
const title = (x) => (x.kind === KIND.pattern ? (x.place === null ? 'Pattern' : placeName(x.place)) : x.kind === KIND.chain ? `Chain${x.place === null ? '' : ` ${x.place + 1}`}` : waveName(x.place ?? 0));
/** What a file message is to the unit: it goes to the place it came from. */
function messagesOf(x) {
  if (x.place === null) return null;
  return x.kind === KIND.pattern ? [...A.selectPattern(x.place), ...A.patternMessages(x.data)] : x.kind === KIND.chain ? [A.note(MSG.chain, x.place), ...A.chainMessages(x.data)] : A.waveMessages(x.data, x.place);
}
const rewriteOnSend = (raw) => { const x = A.unwrap(raw); if (!x) return null; Object.assign(seen, { pattern: null, chain: null, shownChain: null, moved: true }); return messagesOf(x); };
function sendQuestion(msgs) {
  const n = msgs.filter((m) => m[0] === 0x8f).length;
  return n ? { title: `Send to the ${NAME}`, text: `This replaces the patterns, chains or waves of the same numbers in the unit. ${STORES}`, more: `It takes about ${Math.max(1, Math.round(n * 0.03))} seconds.` } : null;
}
const libraryItems = (msgs) => msgs.flatMap((raw, k) => { const x = A.unwrap(raw); return x ? [{ key: String(k), label: title(x), name: '', ...(x.kind === KIND.wave ? {} : { object: x.kind === KIND.pattern ? 'pattern' : 'chain', data: x.data }), msgs: [raw] }] : []; });
const dumpSpec = (g) => {
  let first = null;
  return {
    text: `The 128 patterns, 5 chains and 4 user waves. The ${NAME} shows each pattern while it is read. Stop it first.`, name: 'Complete dump', what: 'the patterns, chains and user waves', notes: 'Patterns, chains and user waves.',
    around: async (run) => { follow(g); first = seen.pattern; try { await run(); } finally { if (!g.destroyed) await goTo(g, first ?? 0).then(() => { seen.moved = seen.shown !== seen.pattern; }).catch((err) => { if (err?.cancelled) throw err; }); } },
    plan: async () => [
      ...upTo(A.PATTERNS).map((n) => ({ label: placeName(n), read: async () => A.wrap(KIND.pattern, n, await goTo(g, n)) })),
      ...upTo(A.CHAINS).map((c) => ({ label: `Chain ${c + 1}`, read: async () => A.wrap(KIND.chain, c, await readChain(g, c)) })),
      ...upTo(A.WAVES).map((w) => ({ label: waveName(w), read: async () => A.wrap(KIND.wave, w, await readWave(g, w)) })),
    ],
  };
};
function describe(b) {
  const x = A.unwrap(b); if (x) return `${NAME}: ${title(x)}`;
  if (b?.[0] !== 0x8f || b.length < 3) return null;
  const [, n, v] = b, p = patternParams.find((q) => (q.msg[0] in STEP ? STEP[q.msg[0]] + q.msg[1] : MSG[q.msg[0]]) === n);
  return p ? `${NAME} ${p.label}` : n === MSG.chainDump ? `${NAME}: ${placeName(v)}` : n >= MSG.chainStep && n < MSG.chainStep + 8 ? `${NAME} chain part ${n - MSG.chainStep + 1}` : null;
}
/** The unit handles a change of a step in about 25 ms (it stores it) and one of a chain in 65 ms (it answers with the chain); it holds
 *  64 bytes and takes nothing while it sends: a pattern takes it 0.6 s, a wave 1.4 s. */
export function gapAfter(b) {
  if (b[0] !== 0x8f) return 0;
  const n = b[1];
  if (A.isPatternNote(n)) return 30; if (n >= MSG.chainStep) return 100;
  if (n === MSG.nothing) return 0; if (n === MSG.slot || n === MSG.bank || n === MSG.patternDump) return 750;
  return { [MSG.chain]: 300, [MSG.waveDump]: 1600, [MSG.option]: 1800, [MSG.indexLow]: 4, [MSG.indexHigh]: 4, [MSG.valueLow]: 16, [MSG.valueHigh]: 16 }[n] ?? 30;
}
const isOwn = (raw) => !!A.unwrap(raw);
export default {
  simulate, gapAfter,
  coverage: `Edits all 128 patterns, the 5 chains and the 4 user waves, and sets the FX amount, the transposition and the MIDI and sync options. The sound knobs and effect keys of the ${NAME} do not send or receive MIDI. Checked with its own firmware in an emulator, not yet on hardware.`,
  unitSetup: [
    { name: 'Firmware', value: '3.0 or later', where: "the maker's update", need: 'patterns, chains and waves.', required: true, more: 'The Play and unit page shows the version after Get.' },
    { name: 'MIDI IN channel', value: 'the one you choose above, not 16', where: 'the Play and unit page: Choose MIDI IN channel', need: 'notes, FX amount and Transpose.', required: true, more: 'Channel 16 carries the messages of the editor: a key released there changes a pattern.' },
  ],
  link: ({ output = '' } = {}) => ({ key: 'din', label: `MIDI ("${output}")`, short: 'MIDI', can: ['notes', 'cc', 'pc', 'reply', 'sysex'] }),
  ports: { output: /acid ?8/i, input: /acid ?8/i }, deviceId: false, identity: false, deviceIds: [FAMILY],
  status: (g) => { follow(g); return []; },
  isOwn, recognise: isOwn, isRequest: () => false, describe, libraryItems, rewriteOnSend, sendQuestion,
  skipOnSend: (b) => (b[0] === 0xf0 ? `not a pattern, chain or wave of the ${NAME}` : null),
  completeDump: (g) => partsDump(g, dumpSpec(g)), missingParts: (g, entry) => partsDump(g, dumpSpec(g), entry),
  wavetables, objects: [pattern, chain, play],
};
export const _test = { seen, chosen, follow, goTo, readChain, readWave, readUnit, sendWave, pattern, chain, play, wavetables, dumpSpec, messagesOf, edit };
