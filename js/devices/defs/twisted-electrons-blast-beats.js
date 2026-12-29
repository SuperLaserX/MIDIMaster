// Twisted Electrons Blast Beats (R2 boards, firmware 7.1): six FM drums and four FM synths with a sequencer of 16 patterns. Over MIDI:
// the steps and notes of the pattern, the settings, all faders but three, program changes. Songs and kits: files of its card
// (-card.js). All of it is from the unit's own program, run in an emulator (docs/devices/twisted-electrons-blast-beats.md).
import { h, clear, toast, confirmDialog, downloadBlob } from '../../core/ui/dom.js';
import { ask } from './black-corporation-kx.js';
import { algorithmCard, algorithmGallery } from './yamaha-dx-draw.js';
import * as D from './twisted-electrons-blast-beats-data.js';
import * as M from './twisted-electrons-blast-beats-params.js';
import * as C from './twisted-electrons-blast-beats-card.js';
import { ALGORITHMS, toCommon, fromCommon, kitToCommon, kitFromCommon } from './twisted-electrons-blast-beats-translate.js';
import { liveMessage, simulate } from './twisted-electrons-blast-beats-sim.js';

const { upTo, P } = D, FAMILY = 'twisted-electrons-blast-beats', USB = /blast ?beats/i, u8 = (m) => Uint8Array.from(m), now = () => (typeof performance !== 'undefined' ? performance.now() : 0);
const editors = new WeakMap(), editorOf = (ctx) => (ctx?.data ? editors.get(ctx.data) ?? null : null); // an editor's objectData -> the editor
const live = new WeakMap(), stateOf = (g) => { let s = live.get(g); if (!s) { s = { unit: null, edits: new Map(), cc: new Map(), own: 0, asked: false, tool: false, send: null, again: null, told: 0 }; live.set(g, s); } return s; };
let shown = null;
/** Something that goes on after a button: its errors are said by the editor. */
const over = (ctx, what, f) => { const g = editorOf(ctx); if (g) { g.setBusy?.(1, what); Promise.resolve(f(g)).catch((err) => g.error(err, what)).finally(() => g.setBusy?.(0)); } return []; };

// ------------------------------------------------------------------ the unit
/** A MIDI channel out of the settings when they were read, else as the unit leaves the factory (the drums: this editor's channel). */
const channel = (ctx, n) => (ctx?.data?.setup && ctx.loaded?.has('setup') ? ctx.data.setup[D.settingAt(n)] : n === 9 ? ctx?.channel ?? 9 : D.SETTINGS[D.settingAt(n)][2]) & 15;
const synthChannel = (ctx, s) => channel(ctx, 0x0a + s), PROGRAM = 0x48;
/** From the first settings message until it is switched off, the unit takes every note off as an order to change a setting. */
const TOOL = 'After this, the unit takes every note off as a change of a setting, until you switch it off and on. This editor then sends no notes to it. Do not play notes into it from other gear either.';
function setTool(g, on) { const s = stateOf(g); s.tool = on; g.host?.device?.update?.({ blastbeatsTool: on }); g.emit?.('badge', 'setup'); g.emit?.('refresh'); }
function guard(g) {
  const s = stateOf(g), t = g.transport; if (s.send || !t?.send) return; s.tool = !g.demo && !!g.host?.device?.value?.blastbeatsTool; const send = t.send; s.send = send;
  t.send = function guarded(b, ...more) {
    const k = b[0] & 0xf0; if (s.tool && (k === 0x80 || k === 0x90)) { if (now() - s.told > 8000) { s.told = now(); toast('No note was sent. The unit is in its settings mode: switch it off and on, then press "The unit was switched off and on" on the Settings page.', 'warn', 8000); } return undefined; }
    const m = k === 0xf0 && D.parse(b); if (m && !s.tool && (m.kind === 'set' || (m.kind === 'ask' && m.what === 'settings'))) setTool(g, true); return send.call(this, b, ...more);
  };
  g.on?.('destroyed', () => { t.send = send; });
}
const reading = async (g, f) => { const s = stateOf(g); s.own++; try { return await f(); } finally { s.own--; } };
const NO_ANSWER = 'The Blast Beats did not answer. It answers over USB only, with firmware 6.2 or later.';
async function askUnit(g, msg, kind, timeout = 1500) { try { return await reading(g, () => ask(g, msg, (raw) => { const m = D.parse(raw); return m?.kind === kind ? m : null; }, timeout)); } catch (err) { if (err?.cancelled) throw err; throw new Error(NO_ANSWER); } }
const patternOf = (m) => D.putLive(D.initPattern(m.n), m);
async function readPattern(g) { const m = await askUnit(g, D.ASK_PATTERN, 'pattern'), s = stateOf(g); s.edits.clear(); s.unit = patternOf(m); return Uint8Array.from(s.unit); }
/** The unit sends its pattern after every change: on its panel, by MIDI, and when another pattern starts. */
function takePattern(g, m) {
  const s = stateOf(g), was = s.unit, d = g.objectData?.pattern, x = patternOf(m); for (const [k, t] of s.edits) if (now() - t.at > 700) s.edits.delete(k);
  if (was && was[P.place] === x[P.place]) for (const { t, i, note } of s.edits.values()) { if (note) D.setNote(x, t - 6, i, D.note(was, t - 6, i)); else D.setHit(x, t, i, D.hit(was, t, i)); } // (an older state than the last changes here)
  s.unit = x; if (s.edits.size) { clearTimeout(s.again); s.again = setTimeout(() => { if (!g.destroyed) g.transport?.send?.(D.ASK_PATTERN); }, 800); s.again.unref?.(); }
  if (!d || !g.loadedKeys?.has('pattern') || (was && !D.equal(d, was)) || D.equal(d, x)) return; d.set(x); g.emit?.('object', 'pattern'); // (another pattern on the page, from a file or a library, stays)
}
function takeCc(g, b) {
  const c = b[0] & 15, v = b[2] >> 3, put = (key, at) => { const d = g.objectData?.[key]; if (!d || !g.loadedKeys?.has(key) || d[at] === v || now() - (stateOf(g).cc.get(`${key}${at}`) ?? -1e9) < 700) return; d[at] = v; g.emit?.('object', key); };
  if (c === channel(g.ctx, 9) && D.DRUM_OUT.has(b[1])) put('drums', D.DRUM_OUT.get(b[1])); const s = g.objectData?.synth?.[D.PART] ?? 0; if (c === synthChannel(g.ctx, s) && b[1] >= D.SYNTH_CC && b[1] < D.SYNTH_CC + D.SYNTH) put('synth', b[1] - D.SYNTH_CC);
}
function follow(g) {
  shown = g; if (!g?.objectData) return; editors.set(g.objectData, g); guard(g); const s = stateOf(g); if (s.off || !g.transport?.on) return;
  const a = g.transport.on('sysex', (raw) => { const m = !s.own && D.parse(raw); if (m?.kind === 'pattern') takePattern(g, m); }), b = g.transport.on('midi', (raw) => { if ((raw[0] & 0xf0) === 0xb0) takeCc(g, raw); });
  s.off = () => { a?.(); b?.(); clearTimeout(s.again); }; g.on?.('destroyed', s.off);
}

// ------------------------------------------------------------------ the pattern of the unit
const drumLanes = { steps: { height: 24 } }, synthLanes = (note) => ({ note, steps: { lanes: { on: 'On', note: 'Note' }, height: 24 } });
const stepInfo = { Drums: { wide: true, note: 'The drums that play on each step.', ...drumLanes }, ...Object.fromEntries(D.TRACKS.slice(6).map((n, i) => [n, { wide: true, ...synthLanes(i ? '' : 'The steps that play, and their notes.') }])) };
async function sendPattern(g, want) {
  const s = stateOf(g), is = await readPattern(g), list = D.changes(is, want); await g.host.library.put({ device: g.entry.id, name: `${D.PATTERN_NAMES[is[P.place]]} before Send, ${new Date().toLocaleString()}`, bytes: liveMessage(is), kind: 'sysex', notes: 'Steps and notes of the unit' });
  await reading(g, async () => { for (const m of list) await g.client.send(m); }); const back = await readPattern(g);
  if (back[P.place] !== is[P.place]) throw new Error('The unit went to another pattern while the steps were sent. Stop it and send again.'); if (D.changes(back, want).length) throw new Error('The unit does not hold all of the steps. Send again.');
  const d = Uint8Array.from(back); for (const i of upTo(D.STEPS)) for (const x of upTo(4)) D.setNote(d, x, i, D.note(back, x, i)); s.unit = d; g.setObjectData('pattern', d, { fromUnit: true }); toast(`Sent to ${D.PATTERN_NAMES[d[P.place]].toLowerCase()}: ${list.length} changes, read back.`, 'good', 3000);
}
const pattern = {
  key: 'pattern', page: 'Pattern', icon: '▦', label: 'Pattern', size: D.PATTERN_SIZE, init: () => D.initPattern(), params: M.stepParams(), cols: 1, needs: 'sysex', mainlib: false, name: () => '',
  layout: ['Drums', ...D.TRACKS.slice(6)].map((group) => ({ group, wide: true })), groupInfo: stepInfo,
  note: (ctx) => `${D.PATTERN_NAMES[ctx?.data?.pattern?.[P.place] ?? 0]}. The unit takes each step at once and keeps it until it is switched off. To store it, save the song on the unit (Function, Save). Shows whole pages of 16 steps: the unit does not send the last step. Lengths, delays and recorded faders are on the page Card pattern.`,
  fetch: ({ g }) => readPattern(g),
  sendParam: (p, _v, d, ctx) => {
    const g = editorOf(ctx), s = g && stateOf(g), { t, i, note } = p.at, on = D.hit(d, t, i); if (note && !on) return null; // (the unit takes a note with its step only)
    if (s) { s.edits.set(`${t}:${i}`, { t, i, at: now() }); if (t > 5) s.edits.set(`${t}:${i}n`, { t, i, note: true, at: now() }); if (s.unit) { D.setHit(s.unit, t, i, on); if (t > 5) D.setNote(s.unit, t - 6, i, D.note(d, t - 6, i)); } }
    return t < 6 ? D.drumStep(t, i, on) : D.synthStep(t - 6, i, on, D.note(d, t - 6, i));
  },
  sendAll: { label: 'Send', title: 'The steps and notes of this page into the pattern that is selected on the unit', needs: ['sysex', 'reply'], question: () => 'Replace the steps and notes of the pattern that is selected on the unit? A copy of them goes into the Branch Library first.', build: (d, ctx) => { const x = u8(d); return over(ctx, 'Send', (g) => sendPattern(g, x)); } },
  toSyx: (d) => [liveMessage(d)], fromSyx: (msgs) => { const m = msgs.map((b) => D.parse(b)).find((x) => x?.kind === 'pattern'); return m ? patternOf(m) : null; },
  slots: {
    label: 'Patterns', banks: [[0, 'Patterns 1-16']], count: D.PATTERNS, slotLabel: (_b, i) => D.PATTERN_NAMES[i], needs: ['pc', 'reply'], recallNeeds: 'pc', writable: () => false, scannable: () => false,
    note: 'Play and Edit select the pattern on the unit. While it plays, it changes at the end of its pattern.', recall: (_b, i, ctx) => [0xc0 | channel(ctx, PROGRAM), i],
    fetch: async ({ g, ctx }, _b, i) => { await g.client.send(u8([0xc0 | channel(ctx, PROGRAM), i])); for (const _ of upTo(5)) { const d = await readPattern(g); if (d[P.place] === i) return d; await new Promise((r) => { setTimeout(r, 200); }); } throw new Error(`The unit did not go to ${D.PATTERN_NAMES[i].toLowerCase()}. Stop it first. The program change channel is 16, or as the Settings page says.`); },
  },
  actions: [{ label: 'Start', title: 'MIDI Start', run: (api) => api.send([0xfa]) }, { label: 'Stop', title: 'MIDI Stop', run: (api) => api.send([0xfc]) }],
};

// ------------------------------------------------------------------ the kit playing: drums and synths
const cc = (c, n, v) => [0xb0 | c, n, v << 3];
const sent = (ctx, key, at) => { const g = editorOf(ctx); if (g) stateOf(g).cc.set(`${key}${at}`, now()); };
const drumMessages = (d, ctx) => [...D.DRUM_CC].filter(([at]) => at < 36).map(([at, n]) => cc(channel(ctx, 9), n, d[at] & 15)), synthMessages = (d, ctx) => upTo(D.SYNTH).map((i) => cc(synthChannel(ctx, d[D.PART] & 3), D.SYNTH_CC + i, d[i] & 15));
const kitName = (b, i) => `Kit ${i + 1}`, VARIATION = upTo(D.VARIATIONS).map((v) => [v, `Kits, variation ${v + 1}`]), KIT_NOTE = 'Edit and Store use the card that is open on the Card page. Play gives the kit to the pattern that is selected on the unit.';
/** Store on the card: written by store, waited for by stored. */
const cardStore = (key, write, read) => ({
  store: (b, i, ctx, d) => { const g = editorOf(ctx), x = u8(d); if (g) { const job = Promise.resolve().then(() => write(g, b, i, x)); job.catch(() => {}); stateOf(g).job = job; } return []; },
  stored: async ({ g }, b, i, d) => { const s = stateOf(g), job = s.job; s.job = null; try { if (job) await job; return D.equal(await read(g, b, i), d); } catch (err) { g.error(err, 'Store'); throw err; } },
});
const readDrums = (g, v, k) => C.readKit(g, 'DRUM', v, k), readSynth = async (g, v, n) => D.sound((await C.readKit(g, 'SYNT', v, n >> 2)).subarray(D.SYNTH * (n & 3)), n & 3);
const press = (ctx, api, c, n) => { api.send([0x90 | c, n, 100]); setTimeout(() => api.send([0x80 | c, n, 0]), 150); };
const drums = {
  key: 'drums', page: 'Drums', icon: '◍', label: 'Drums', size: D.DRUM_FILE, init: D.initDrums, params: M.drumParams, cols: 4, needs: 'cc', name: () => '', category: 'drums', patchKinds: ['rhythm'],
  layout: ['BD', 'BD modulator', 'SD', 'TOM', 'Hats', 'CY'].map((group) => ({ group })), groupInfo: Object.fromEntries(['BD', 'BD modulator', 'SD', 'TOM', 'Hats', 'CY'].map((n) => [n, { envelope: false }])),
  note: 'The kit that plays. The unit takes each change at once, but does not say where its faders stand: only moves on its panel show here. Multiplier, Tune and Fall of the hats go to the card only, as no control of the unit changes them.',
  sendParam: (p, _v, d, ctx) => { const n = D.DRUM_CC.get(p.offset); if (n === undefined || p.offset > 35) return null; sent(ctx, 'drums', p.offset); return cc(channel(ctx, 9), n, d[p.offset] & 15); },
  sendAll: { label: 'Send', title: 'All faders of this page to the kit playing. The unit stores a kit only when you save it there', needs: 'cc', memory: false, build: drumMessages },
  toSyx: null, toCommon: kitToCommon, fromCommon: kitFromCommon,
  slots: { label: 'Kits on the card', banks: VARIATION, count: D.KITS, slotLabel: kitName, local: true, needs: [], recallNeeds: 'pc', storeNeeds: [], writable: () => true, scannable: () => false, note: KIT_NOTE, recall: (_b, i, ctx) => [0xc0 | channel(ctx, PROGRAM), 16 + i], fetch: ({ g }, b, i) => readDrums(g, b, i), ...cardStore('drums', (g, b, i, d) => C.storeKit(g, 'DRUM', b, i, d), readDrums), storeQuestion: (b, i) => `Replace the drums of kit ${i + 1}, variation ${b + 1} on the open card? The synths of the kit stay.` },
  actions: [...D.TRACKS.slice(0, 6).map((label, t) => ({ label, title: `Play ${label}`, needs: 'notes', run: (api) => press(api.ctx, api, channel(api.ctx, 9), api.ctx.loaded?.has('setup') ? api.ctx.data.setup[D.settingAt(0x1e + t)] : D.SETTINGS[D.settingAt(0x1e + t)][2]) })), { label: 'Save as file', title: 'DRUM1.BB, as on the card', run: (api) => downloadBlob(D.nibbles(api.data), 'DRUM1.BB') }],
};
const level = (d, op) => d[[0, 7, 0xe, 0x15][op - 1]] / 15, ALG_NOTE = 'The operators on the output line are heard. The others change the operator below them.';
const synth = {
  key: 'synth', page: 'Synths', icon: '◆', label: 'Synth', size: D.SOUND, init: () => D.sound(D.initSynth()), cols: 4, needs: 'cc', name: () => '',
  params: [{ key: 'part', label: 'Synth', group: 'Algorithm', offset: D.PART, options: upTo(4).map((s) => [s, `Synth ${s + 1}`]), control: 'list', generator: false, help: 'The synth of the unit that the changes go to.' }, ...M.synthParams],
  layout: ['Algorithm', 'OP1', 'OP2', 'OP3', 'OP4'].map((group) => ({ group, ...(group === 'Algorithm' ? { wide: true } : {}) })), galleries: [algorithmGallery({ algorithms: ALGORITHMS, param: 's3', level, note: ALG_NOTE })],
  groupInfo: { Algorithm: { wide: true, note: ALG_NOTE, draw: ({ data }) => algorithmCard({ algorithms: ALGORITHMS, current: D.algorithm(data), level: (op) => level(data, op) }) }, ...Object.fromEntries(upTo(4).map((i) => [`OP${i + 1}`, { envelope: false }])) },
  note: 'One synth of the kit that plays. The unit takes each change at once, but does not say where its faders stand: only moves on its panel show here.',
  sendParam: (p, _v, d, ctx) => { if (p.key === 'part') return null; sent(ctx, 'synth', p.offset); return cc(synthChannel(ctx, d[D.PART] & 3), D.SYNTH_CC + p.offset, d[p.offset] & 15); },
  sendAll: { label: 'Send', title: 'The whole sound to this synth of the kit playing. The unit stores a kit only when you save it there', needs: 'cc', memory: false, build: synthMessages },
  toSyx: null, toCommon, fromCommon: (c, base) => { const r = fromCommon(c); return { ...r, data: D.sound(r.data, base?.[D.PART] ?? 0) }; }, generator: { exclude: (p) => p.key === 'part' },
  slots: { label: 'Synths on the card', banks: VARIATION, count: 4 * D.KITS, slotLabel: (_b, i) => `Kit ${(i >> 2) + 1}, synth ${(i & 3) + 1}`, local: true, needs: [], storeNeeds: [], writable: () => true, scannable: () => false, note: 'Edit and Store use the card that is open on the Card page.', fetch: ({ g }, b, i) => readSynth(g, b, i),
    ...cardStore('synth', async (g, b, i, d) => { const all = await C.readKit(g, 'SYNT', b, i >> 2); all.set(d.subarray(0, D.SYNTH), D.SYNTH * (i & 3)); return C.storeKit(g, 'SYNT', b, i >> 2, all); }, async (g, b, i) => D.sound(await readSynth(g, b, i), g.objectData?.synth?.[D.PART] ?? 0)), storeQuestion: (b, i) => `Replace synth ${(i & 3) + 1} of kit ${(i >> 2) + 1}, variation ${b + 1} on the open card?` },
  actions: [{ label: 'Play C4', title: 'A short note', needs: 'notes', run: (api) => press(api.ctx, api, synthChannel(api.ctx, api.data[D.PART] & 3), 60) }],
};

// ------------------------------------------------------------------ the settings
const agreed = async (g, confirm = confirmDialog) => stateOf(g).tool || g.demo || confirm('Settings', TOOL, 'Go on', true);
const setup = {
  key: 'setup', page: 'Settings', icon: '⚙', label: 'Settings', size: D.SETUP, init: D.initSetup, params: M.setupParams, cols: 2, needs: 'sysex', mainlib: false, name: () => '',
  get notLive() { return !(shown && shown.loadedKeys?.has('setup') && stateOf(shown).tool); },
  layout: ['MIDI channels', 'Drum notes', 'Outputs', 'Sound', 'Recording', 'MIDI'].map((group) => ({ group })), groupInfo: { Outputs: { note: 'The outputs 1 to 4 of each sound. Snare and hats share theirs, as do tom and cymbal.' } }, warning: (ctx) => { const g = editorOf(ctx); return g && stateOf(g).tool && !g.demo ? 'The unit is in its settings mode: a note off changes a setting. Switch it off and on when you are done, then press "The unit was switched off and on".' : ''; },
  note: 'Read or change these only when you do not play: the unit then takes every note off as a change of a setting, until you switch it off and on. This editor then sends no notes to it. Do not play notes into it from other gear either. Get from device reads the settings. The unit stores each change after a second.',
  fetchOnOpen: false, fetch: async ({ g, confirm }) => { if (!(await agreed(g, confirm))) throw Object.assign(new Error('Nothing was read.'), { cancelled: true }); return D.setupOf((await askUnit(g, D.ASK_SETTINGS, 'settings')).list); },
  sendParam: (p, _v, d) => D.setSettings([[p.number, d[p.offset]]]),
  sendAll: { label: 'Send', title: 'Replace every setting of the unit', question: () => `Replace the settings of the unit with the ones shown here? The unit stores them. ${TOOL}`, build: (d) => [D.setSettings(D.settingPairs(d))] },
  toSyx: (d) => [D.setSettings(D.settingPairs(d))], fromSyx: (msgs) => { const l = msgs.map((b) => D.parse(b)).filter((m) => m?.kind === 'settings' || m?.kind === 'set'); return l.length ? D.setupOf(l.flatMap((m) => m.list)) : null; },
  actions: [{ label: 'The unit was switched off and on', title: 'Notes go to the unit again', available: (g) => stateOf(g).tool, run: async (api) => { if (await api.confirm('Notes', 'Was the unit switched off and on since the settings were read or changed? If not, notes change its settings.', 'It was')) setTool(api.g, false); } }],
};

// ------------------------------------------------------------------ files of the card
const placed = async (g, _b, i) => { const d = await C.readPattern(g, i); d[P.place] = i; return d; }, seen = (d) => { const x = u8(d); for (const at of [P.shown, P.scene, P.place]) x[at] = 0; x.fill(0, P.moves); return x; };
/** The same pattern: what the page shows (fader, scene) and the order of the movements do not count; pattern 1 has no waveforms. */
const samePattern = (a, b, i) => { const [x, y] = [a, b].map(seen); if (!i) for (const z of [x, y]) z[P.tremoloWave] = z[P.vibratoWave] = 0; const l = (d) => D.movesOf(d).map((m) => `${m.fader} ${m.step} ${m.value}`).sort().join(); return D.equal(x, y) && l(a) === l(b); };
const wideLane = (note, more = {}) => ({ wide: true, note, steps: { height: 24, ...more } });
const cardPattern = {
  key: 'cardPattern', page: 'Card pattern', icon: '▤', label: 'Pattern on the card', size: D.PATTERN_SIZE, init: () => D.initPattern(), params: M.cardParams, sections: M.SECTIONS, cols: 3, notLive: true, mainlib: false, name: () => '', toSyx: null,
  groupInfo: { ...stepInfo, 'Synth 3, second voice': wideLane('A second note of synth 3 on the same step.', { lanes: { second: 'On', secondNote: 'Note' } }), 'Delay of the steps': wideLane('How much later a step plays: 0 to 9 parts of a step.'), Tricks: wideLane('Stutter repeats the step, Bend and Freeze play as their buttons do.'), Changes: wideLane('A rate, a kit or a level that changes at this step and then stays.'), 'Key changes': wideLane('Synths only, in semitones. Firmware 7.1 loses these in steps 1 to 32 when it loads the song, and plays 14 semitones 32 steps later instead: use steps 33 to 64 only.'), Outputs: wideLane('The outputs of a sound from this step on.'), Fader: { wide: true, note: 'The moves of one fader, recorded with REC. The list gives how many each fader has. The song has room for 1000.', steps: { height: 60 } } },
  note: (ctx) => { const g = editorOf(ctx), s = g && C.stateOf(g); return s?.card ? `${C.songName(s.bank, s.song)}, ${D.PATTERN_NAMES[ctx.data.cardPattern?.[P.place] ?? 0].toLowerCase()}. Store writes to the card at once. The unit reads the card when it loads the song.` : 'Open the card on the Card page, then select a pattern here.'; },
  slots: { label: 'Patterns of the open song', banks: [[0, 'Patterns 1-16']], count: D.PATTERNS, slotLabel: (_b, i) => D.PATTERN_NAMES[i], local: true, needs: [], storeNeeds: [], writable: () => true, scannable: () => false, fetch: ({ g }, b, i) => placed(g, b, i), ...cardStore('cardPattern', (g, _b, i, d) => C.storePattern(g, i, d)), stored: async ({ g }, b, i, d) => { const s = stateOf(g), job = s.job; s.job = null; try { if (job) await job; return samePattern(await placed(g, b, i), d, i); } catch (err) { g.error(err, 'Store'); throw err; } }, storeQuestion: (_b, i, ctx) => { const g = editorOf(ctx), s = g && C.stateOf(g); return `Replace ${D.PATTERN_NAMES[i].toLowerCase()} of ${s ? C.songName(s.bank, s.song).toLowerCase() : 'the song'} on the open card?`; } },
  actions: [{ label: 'Clear', title: 'An empty pattern on this page only', run: (api) => api.setData(D.initPattern(api.data?.[P.place] ?? 0)) }, { label: 'From the unit', title: 'The steps and notes of the pattern that is selected on the unit, into this page', needs: ['sysex', 'reply'], run: async (api) => { const m = await askUnit(api.g, D.ASK_PATTERN, 'pattern'), d = u8(api.data), at = d[P.place], len = upTo(10).map((t) => D.lengthOf(d, t)); D.putLive(d, m); d[P.place] = at; upTo(10).forEach((t) => { if (Math.ceil(len[t] / 16) === m.pages[t]) D.setLength(d, t, len[t]); }); api.setData(d); } }],
};
const cardSong = {
  key: 'cardSong', page: 'Card song', icon: '≣', label: 'Song on the card', size: D.SONG.size, init: () => D.readSong(null, null), params: M.songParams, cols: 4, notLive: true, mainlib: false, name: () => '', toSyx: null,
  layout: [{ group: 'Song' }, { group: 'Chain', wide: true }, ...upTo(10).map((k) => ({ group: `Kit ${k + 1}` }))], groupInfo: { 'Kit 1': { note: 'How often a track plays its steps while this kit plays.' }, Chain: { wide: true, note: 'The patterns, played one after the other and then from the start.' } },
  note: (ctx) => { const g = editorOf(ctx), s = g && C.stateOf(g); return s?.card ? `${C.songName(s.bank, s.song)}. Store writes to the card at once.` : 'Open the card on the Card page, then select a song here.'; },
  slots: { label: 'Songs on the card', banks: upTo(10).map((b) => [b, `Bank ${b + 1}`]), count: 16, slotLabel: (_b, i) => `Song ${i + 1}`, local: true, needs: [], storeNeeds: [], writable: () => true, scannable: () => false, note: 'Edit opens the song for the page Card pattern too.', fetch: async ({ g }, b, i) => { await C.openSong(g, b, i); return C.readSong(g); }, ...cardStore('cardSong', async (g, b, i, d) => { await C.openSong(g, b, i); return C.storeSong(g, d); }, (g) => C.readSong(g)), storeQuestion: (b, i) => `Replace the tempo, the chain and the chances of bank ${b + 1}, song ${i + 1} on the open card? Its patterns stay.` },
};

// ------------------------------------------------------------------ the definition
const TEXT = { pattern: 'pattern', play: 'positions of the tracks', drum: 'a step of a drum', synth: 'a step of a synth', settings: 'the settings', set: 'change of settings' };
const describe = (b) => { const m = D.parse(b); return !m ? null : `Blast Beats: ${m.kind === 'ask' ? `request for the ${m.what}` : m.kind === 'pattern' ? `${D.PATTERN_NAMES[m.n]}` : TEXT[m.kind]}`; };
const DATA = new Set(['pattern', 'settings', 'set', 'drum', 'synth']);
const libraryItems = (msgs) => { const out = []; msgs.forEach((raw, i) => { const m = D.parse(raw); if (m?.kind === 'pattern') out.push({ key: `pattern${i}`, label: D.PATTERN_NAMES[m.n], name: '', object: 'pattern', data: patternOf(m), msgs: [raw] }); }); const l = msgs.filter((b) => ['settings', 'set'].includes(D.parse(b)?.kind)); if (l.length) out.push({ key: 'setup', label: 'Settings', name: '', object: 'setup', data: setup.fromSyx(l), msgs: l }); return out; };
/** Mute and solo: the unit switches a track with a note, and does not say what is on. */
function tracksPage(root, g) {
  const send = (b) => g.transport?.output && g.client.send(u8(b)), row = (label, n, base, help) => h('div.card.col', h('h2', label), h('p.muted', help), h('div.row.wrap', upTo(10).map((t) => h('button.btn', { title: `${label} ${D.TRACKS[t]}, on or off`, onclick: () => press(null, { send }, channel(g.ctx, n), base + t) }, D.TRACKS[t]))));
  clear(root).append(h('div.row.obj-head', h('h1.grow', 'Mute and solo')), row('Mute', 0x46, 96, 'Each press switches the track on or off. The unit does not say which are off: see its lamps.'), row('Solo', 0x47, 84, 'Each press switches the solo of the track on or off.'));
}
export default {
  simulate, sysex: { manufacturer: [0x7d] }, deviceId: false, identity: false, deviceIds: [FAMILY], defaultChannel: 9, ports: { input: USB, output: USB }, gapAfter: (b) => (b[0] === 0xf0 ? 5 : 0),
  coverage: 'Edits the steps and notes of the pattern, the drums and synths of the kit playing, and the settings over MIDI. Songs, patterns with all their changes, and kits are edited as files of its card, in a card reader. Checked with its own firmware 7.1 (R2 boards) in an emulator, not yet on hardware.',
  unitSetup: [
    { name: 'Firmware', value: '7.1, R2 boards', where: "the maker's update", need: 'everything in this editor.', more: 'The steps and settings need 6.2 or later. Firmware 8.0 is not checked yet: its songs may hold more.' },
    { name: 'MIDI channels', value: 'Drums 10, synths 1 to 4, others 16', where: 'Route held at power-on, or the Settings page', need: 'the Drums and Synths pages, and program changes.' },
    { name: 'Card', value: 'In a card reader', where: 'the microSD slot', need: 'songs and kits. Switch the unit off before you take the card out.' },
  ],
  link: ({ output = '' } = {}) => (USB.test(output) ? { key: 'usb', label: 'USB', can: ['notes', 'cc', 'pc', 'sysex', 'reply'], note: 'Everything that MIDI carries. Songs and kits are on the card.' } : { key: 'din', label: 'MIDI', can: ['notes', 'cc', 'pc', 'sysex'], note: 'The unit takes everything here but answers over USB only: patterns and settings cannot be read.' }),
  linkNeeds: { reply: 'USB, where the unit answers' }, status: (g) => { follow(g); return []; }, describe,
  recognise: (b) => DATA.has(D.parse(b)?.kind), isOwn: D.isOwn, isRequest: (b) => D.parse(b)?.kind === 'ask', libraryItems,
  skipOnSend: (b) => ({ pattern: 'a pattern as the unit sends it: open it on the Pattern page and press Send', settings: 'settings as the unit sends them: open them on the Settings page and press Send' })[D.parse(b)?.kind] ?? null,
  sendQuestion: (msgs) => (msgs.some((b) => D.parse(b)?.kind === 'set') ? { title: 'Send to the Blast Beats', text: 'This replaces settings of the unit.', more: TOOL } : null),
  files: C.FILES, completeDump: C.completeDump, completeDumpTitle: 'The open song of the card with its kits, into the Branch Library', pages: [{ key: 'tracks', label: 'Mute and solo', icon: '◐', view: tracksPage }, { key: 'card', label: 'Card', icon: '⇪', view: C.cardPage }],
  requests: [{ label: 'The pattern that is selected', bytes: () => D.ASK_PATTERN, needs: 'reply' }], objects: [pattern, drums, synth, setup, cardPattern, cardSong],
  midiNotes: ['F0 7D 42 42 02 F7 asks for the pattern. The unit then sends it after every change, over USB only.', 'F0 7D 42 42 04 <track 0-5> <step> <on> F7 and 05 <synth 0-3> <step> <on> <note 0-63> F7 change a step. Note 0 is C2 (36).', 'F0 7D 42 42 10 F7 asks for the settings, 12 <count> <number, value> ... F7 changes them. After either, a note off (80 number value) changes a setting until the unit is switched off.'],
};
export const _test = { pattern, drums, synth, setup, cardPattern, cardSong, follow, stateOf, takePattern, sendPattern, samePattern, patternOf, setTool };
