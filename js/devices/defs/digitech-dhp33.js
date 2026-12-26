// DigiTech DHP-33 (OS 1.12), a harmony processor for guitar and other instruments: the editor from its own OS; see docs/devices/digitech-dhp33.md.
// Messages, memory and simulator: digitech-dhp33-common.js; the controls: digitech-dhp33-program.js.
import * as X from './digitech-dhp33-common.js';
import { onlyOwn } from './digitech-foreign.js';
import * as P from './digitech-dhp33-program.js';
import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { startTransfer } from '../generic/dumpjob.js';

const { UNIT, N, F, T, KIND, STORE, unit, chOf, parse, known } = X;
const range = (n) => Array.from({ length: n }, (_, i) => i), opts = (a) => a.map((t, i) => [i, t]), clampTo = (v, a, b) => Math.max(a, Math.min(b, Math.round(v))), signed = (v) => (v > 0 ? `+${v}` : String(v));
const nameIn = (ctx, n) => (unit.program ? X.nameOf(unit.program[n]) : ctx?.names?.program?.get?.(`0:${n}`)) || '', numbered = (ctx, n) => `${n + 1} ${nameIn(ctx, n)}`.trim();
const WORD = { program: ['Program', 'program', 'programs'], harmony: ['Custom harmony', 'custom harmony', 'custom harmonies'], pattern: ['Custom pattern', 'custom pattern', 'custom patterns'] }, place = (ctx, k, n) => { const t = k === 'program' ? nameIn(ctx, n) : ''; return `${WORD[k][1]} ${n + 1}${t ? ` "${t}"` : ''}`; };

// ------------------------------------------------------------------ translator
// The two voices become effects.harmonizer: the kind, for each voice the interval in semitones (chromatic programs), detune, delay, level
// and pan. The exact program goes into extra. Another harmonizer's intervals become a chromatic program.
const FAMILY = 'digitech-dhp33';
export function toCommon(d) {
  const t = X.typeOf(d);
  return { model: 1, kind: 'effect', name: X.nameOf(d), effects: { harmonizer: { type: P.typeName(t), level: d[F.level] / 100, mix: d[F.mix] / 100, voices: range(2).map((q) => ({ ...(t === 0 ? { semitones: d[F.interval + q] - 64 } : {}), detune: X.detuneOf(d, q), delay: X.get2(d, F.delay + 2 * q), level: Math.min(1, (q ? d[F.balance] : 100 - d[F.balance]) / 50), pan: q ? 1 : -1 })) } },
    extra: { family: FAMILY, model: FAMILY, data: Array.from(d), match: hashBytes(X.clean(d)) } };
}
export function fromCommon(c, base) {
  const r = emptyReport(), x = c?.extra; if (x?.family === FAMILY && Array.isArray(x.data) && X.wellFormed(x.data)) { r.mapped.push('Program (exact)'); return { data: X.clean(x.data), report: tidy(r) }; }
  const d = Uint8Array.from(base || P.initProgram()), h = c?.effects?.harmonizer, all = Array.isArray(h?.voices) ? h.voices.filter((q) => typeof q.semitones === 'number' && q.level !== 0) : [];
  if (all.length) {
    P.setType(d, 0); const two = [all[0], all[1] || all[0]]; two.forEach((q, i) => { d[F.interval + i] = 64 + clampTo(q.semitones, -24, 24); X.setDetune(d, i, clampTo(q.detune || 0, -100, 100)); X.set2(d, F.delay + 2 * i, clampTo(q.delay || 0, 0, X.MAX_DELAY)); });
    if (typeof h.level === 'number') d[F.level] = clampTo(100 * h.level, 0, 100); if (typeof h.mix === 'number') d[F.mix] = clampTo(100 * h.mix, 0, 100);
    if (all.length === 1) d[F.balance] = 50; else if (two.every((q) => typeof q.level === 'number')) d[F.balance] = clampTo((100 * two[1].level) / (two[0].level + two[1].level), 0, 100);
    r.mapped.push('Effect harmonizer, as a Chromatic program'); if (all.length > 2) r.dropped.push(`Harmony voices 3-${all.length}: the unit has two`); if (c.name) X.setName(d, c.name);
  } else r.dropped.push('No harmony voices in the source sound: the program keeps its own');
  for (const k of Object.keys(c?.effects || {})) if (k !== 'harmonizer') r.dropped.push(`Effect ${k}`);
  return { data: X.clean(d), report: tidy(r) };
}

// ------------------------------------------------------------------ storing, the backup, Put back
function storeMessages(k, n, ctx, d) {
  X.same(ctx); if (!X.GOOD[k](d)) throw new Error(`This ${WORD[k][1]} has values the unit does not have.`);
  const one = X.oneMessage(chOf(ctx), k, n, d), load = k === 'program' ? X.loadMessages(chOf(ctx), n) : [];
  return [one, ...load];
}
const LAST = `The program change for this place is Bypass on a new unit, so choose program ${N} on the unit to hear it.`;
const storeText = (k, n, d, ctx) => { X.same(ctx); return `Store ${k === 'program' ? `"${X.nameOf(d)}"` : `this ${k}`} as ${place(ctx, k, n)}? It replaces that ${k}.${k === 'program' && n === N - 1 ? ` ${LAST}` : ''}`; };
/** The whole memory into the Branch Library: three messages. */
async function saveAll(g, name) {
  const msgs = X.memoryMessages(chOf(g.ctx), unit), bytes = Uint8Array.from(msgs.flatMap((m) => Array.from(m)));
  if (g.host?.library?.put) { await g.host.library.put({ device: g.entry.id, name, bytes, kind: 'sysex', notes: `${UNIT}, ${new Date().toLocaleString()}: all ${N} programs, 64 custom harmonies and 32 custom patterns. Send it to put everything back.` }); g.emit?.('library'); }
  unit.saved = true; return bytes.length;
}
/** Before a write: the whole memory once into the Branch Library, and what this write replaces for "Put back". */
async function beforeWrite(api, msgs) {
  X.same(api.ctx); if (!msgs.some((m) => ['one', 'all'].includes(parse(m)?.what))) return true;
  await X.needAll(api); if (!unit.saved) await saveAll(api.g, 'Backup of the memory before a store');
  const back = X.undoMessages(chOf(api.ctx), msgs); if (back.length) { unit.undo.push(back); if (unit.undo.length > 20) unit.undo.shift(); } return calmFirst(api, msgs);
}
/** The OS can hang when a program is stored while an arpeggio plays (X.quiet), so another program is loaded first. */
async function calmFirst(api, msgs) {
  if (!msgs.some((m) => { const q = parse(m); return q?.kind === 'program' && (q.data || q.list); }) || await X.settle(api, msgs)) return true;
  return api.confirm('Arpeggio plays', `The ${UNIT} has no other program to play while it stores. When it stores a program while an arpeggio plays, the intervals can be wrong, and in rare cases it stops until you switch it off and on. Store anyway?`, 'Store');
}
const afterSend = (api, msgs) => X.verify(api, msgs, (k, n) => `${WORD[k][1]} ${n + 1}`);
const putBack = {
  label: 'Put back', title: 'Undo the last store: write what it replaced', available: () => unit.undo.length > 0,
  run: async (api) => {
    const last = unit.undo.at(-1); if (!last || !(await api.confirm('Put back', 'Write what the last store replaced back into the unit?', 'Put back'))) return false;
    if (!(await calmFirst(api, last))) return false; for (const m of last) await api.g.client.send(m); unit.undo.splice(unit.undo.indexOf(last), 1); const back = await afterSend(api, last); if (back.lost.length || back.unread.length) { api.toast(`Not put back: ${[...back.lost, ...back.unread].join(', ')}.`, 'warn', 10000); return true; } api.toast('The last store is undone.', 'good'); api.g.emit?.('refresh'); return true;
  },
};
/** What programs, harmonies and patterns share: reading, storing, files. */
const stored = (k, size) => ({
  key: k, size, notLive: true, fetchOnOpen: false, autoLoad: false, generator: false, actions: [putBack],
  target: { label: WORD[k][0], title: `The ${WORD[k][1]} that Read reads and Send replaces`, options: (ctx) => range(STORE[k].n).map((i) => [i, k === 'program' ? numbered(ctx, i) : `${i + 1}`]), value: () => unit.target[k], set: (v) => { unit.target[k] = Number(v); } },
  fetch: (api) => { X.same(api.ctx); return X.read(api, k, unit.target[k]); }, receive: (raw) => { const m = parse(raw); return m?.what === 'one' && m.kind === k ? m.data : null; },
  toSyx: (d, ctx) => X.oneMessage(chOf(ctx), k, unit.target[k], d), fromSyx: (msgs) => { const m = msgs.map(parse).find((q) => q?.what === 'one' && q.kind === k && X.GOOD[k](q.data)); return m ? m.data : null; },
  sendAll: { label: 'Send', title: `Store this ${k} in the chosen place`, question: (d, ctx) => storeText(k, unit.target[k], d, ctx), build: (d, ctx) => storeMessages(k, unit.target[k], ctx, d) },
});
const store = (k) => ({ store: (_b, i, ctx, d) => { const out = storeMessages(k, i, ctx, d); unit.target[k] = i; return out; }, storeQuestion: (_b, i, ctx, d) => storeText(k, i, d, ctx), fetch: (api, _b, i) => X.read(api, k, i), stored: async (api, _b, i, d) => { const r = await X.verify(api, [X.oneMessage(chOf(api.ctx), k, i, d)], () => ''); if (r.unread.length) throw new Error('No answer.'); return !r.lost.length; }, slotLabel: (_b, i) => String(i + 1), count: () => STORE[k].n, namesOnOpen: false });

const programObject = {
  ...stored('program', X.SIZE), page: 'Program', icon: '♫', label: 'Program', init: () => P.initProgram(), cols: 4, params: P.programParams, layout: P.programLayout, namesFrom: ['program'],
  sections: [{ key: 'harmony', label: 'Harmony' }, { key: 'mod', label: 'Modulation' }, { key: 'control', label: 'Controllers' }],
  groupInfo: { Voices: { wide: true }, Controllers: { note: 'Which controller moves each value while you play. The names say what each one listens to on a new unit.' }, 'Pitch bend': { wide: true, note: 'A controller can bend the two voices of the harmony.' } },
  name: X.nameOf, setName: X.setName, nameField: { length: X.NAME, chars: X.CHARS, get: X.nameOf, set: X.setName, help: 'Up to 16 letters, digits, spaces and hyphens' },
  note: `A change is heard after Store: the ${UNIT} takes only whole programs over MIDI, into its memory. The Live page moves values of the program that plays. Reading a program also loads it on the unit.`,
  category: () => 'none', patchKinds: ['effect'], toCommon, fromCommon,
  slots: {
    ...store('program'), label: 'Programs', banks: [[0, `Programs 1-${N}`]], name: X.nameOf,
    scanBank: async (api, _b, onName, stop) => { await X.needAll(api); if (!stop?.()) unit.program.forEach((d, i) => onName(i, X.nameOf(d))); }, scanNote: () => 'The unit sends its memory for this. It takes about 15 seconds.',
    recall: (_b, i, ctx) => X.loadMessages(chOf(ctx), i), play: async (api, _b, i) => { X.same(api.ctx); X.watch(api.g); const out = X.loadMessages(chOf(api.ctx), i); if (!out.length) throw new Error(LAST); api.send(out); unit.target.program = i; },
  },
};
const harmonyObject = {
  ...stored('harmony', 24), page: 'Harmonies', icon: '≡', label: 'Custom harmony', init: P.initHarmony, params: P.harmonyParams, layout: P.harmonyLayout, cols: 4, mainlib: false, name: () => '',
  groupInfo: { Notes: { wide: true, note: 'What the left and the right voice play for each played note, counted from the key. The interval is from the played note.' } },
  note: 'Programs of the type Custom use one of these 64 harmonies. A Custom voicing of a Chordal program uses four in a row: for major, minor, dominant 7 and minor 7(b5) chords. A change is heard after Store, in every program that uses the harmony.',
  slots: { ...store('harmony'), scannable: () => false, label: 'Harmonies', banks: [[0, 'Custom 1-64']], name: () => '' },
};
const patternObject = {
  ...stored('pattern', 17), page: 'Patterns', icon: '▦', label: 'Custom pattern', init: P.initPattern, params: P.patternParams, layout: [{ group: 'Pattern' }, { group: 'Notes', wide: true }], cols: 4, mainlib: false, name: () => '',
  groupInfo: { Notes: { wide: true, steps: { lanes: { Note: 'Note' } }, note: 'How far each note is from the played note: semitones when the scale of the arpeggio is Chromatic, else steps of the scale.' } },
  note: 'Programs of the type Arpeggiate use these 32 patterns, one for each side. A change is heard after Store, in every program that uses the pattern.',
  slots: { ...store('pattern'), scannable: () => false, label: 'Patterns', banks: [[0, 'CustomPattern 1-32']], name: () => '' },
};

// ------------------------------------------------------------------ live
// The unit's controllers move 28 values of the program that plays, and nothing in its memory. The number of each one is set on the panel
// only and no message tells it, so this page has its own list. The expression controllers work on a new unit as they are.
const V = X.CC.length, LIVE = { values: 0, exp: 2 * V, root: 2 * V + 5, chord: 2 * V + 6, keyCh: 2 * V + 7, keyBy: 2 * V + 8, cc: 2 * V + 9, size: 3 * V + 9 }, NONE = 127, OFFSET = 512;
const getV = (d, i) => (d[2 * i] << 7 | d[2 * i + 1]) - OFFSET, setV = (d, i, v) => { d[2 * i] = (v + OFFSET) >> 7; d[2 * i + 1] = (v + OFFSET) & 127; }, ccOf = (d, i) => d[LIVE.cc + i];
const TYPE_LIST = { [KIND.scale]: range(X.SCALES).map((i) => i + 1), [KIND.arp]: range(X.SCALES + 1).map((i) => i + T.arp) }, typeList = (k) => TYPE_LIST[k].map((t) => [t, P.typeName(t)]), CHORD_LIST = P.CHORDS.flatMap((c, q) => P.KEYS.map((k, i) => [q << 4 | i, `${k} ${c}`]));
const SHOW = {
  type: ['Scale type', 'Harmony', { control: 'list', relayout: true, options: typeList(KIND.scale) }], key: ['Key', 'Harmony', { options: opts(P.KEYS) }], bend: ['Bend mode', 'Harmony', { options: P.BENDS }], interval: ['Interval', 'Voices', { min: -24, max: 24, format: signed }], detune: ['Detune', 'Voices', { min: -100, max: 100, step: 2, format: (v) => `${signed(v)} cents` }],
  level: ['Output level', 'Output', { min: 0, max: 100 }], mix: ['Mix', 'Output', { min: 0, max: 100, format: (v) => `${v} % wet` }], balance: ['L - R balance', 'Output', { min: 0, max: 100, format: (v) => `${100 - v}/${v}` }], delay: ['Delay time', 'Voices', { control: 'list', options: [...range(61).map((i) => 5 * i), ...range(50).map((i) => 320 + 20 * i)].map((v) => [v, `${v} ms`]) }], regen: ['Delay regeneration', 'Voices', { min: 0, max: 99, format: (v) => `${v} %` }],
  pmConfig: ['Configuration', 'Pitch modulation', { options: P.PM }], pmSpeed: ['Speed', 'Pitch modulation', { min: 1, max: 31, format: (v) => `${P.SPEEDS[v].toFixed(1)} Hz` }], pmDepth: ['Depth', 'Pitch modulation', { min: 0, max: 31, format: (v) => `${P.PM_DEPTH[v]} cents` }], pmShape: ['Shape', 'Pitch modulation', { options: P.SHAPES }],
  vmConfig: ['Configuration', 'Volume modulation', { options: P.VM }], vmSpeed: ['Speed', 'Volume modulation', { min: 1, max: 31, format: (v) => `${P.SPEEDS[v].toFixed(1)} Hz` }], vmDepth: ['Depth', 'Volume modulation', { min: 0, max: 31, format: (v) => String(P.VM_DEPTH[v]) }], amount: ['Amount', 'Pitch correction', { min: 0, max: 20, format: (v) => `${10 * v} %` }], attack: ['Attack', 'Pitch correction', { options: P.ATTACK }],
};
/** What a value offers for the harmony type t that plays: false when that type does not use it. */
const forType = {
  type: (t, k) => !!TYPE_LIST[k] && { options: typeList(k) }, bend: (t) => t !== 0 && t !== T.arp, regen: (t) => t === 0, vmConfig: (t, k) => k !== KIND.arp, vmSpeed: (t, k) => k !== KIND.arp, vmDepth: (t, k) => k !== KIND.arp,
  key: (t, k) => t !== 0 && t !== T.arp && (k === KIND.chord ? { label: 'Chord', control: 'list', options: CHORD_LIST } : { label: 'Key' }),
  interval: (t, k, q) => (k < KIND.chord ? { min: -X.reach(t), max: X.reach(t) } : k === KIND.chord && q === '0' && { label: 'Voicing', control: 'list', options: opts(P.VOICINGS) }),
};
const VALUES = X.CC.map(([name, way], i) => { const [, f, q] = /^(\D+)(\d?)$/.exec(name), [label, group, more] = SHOW[f]; return { name, f, q, way, i, label: q ? `${label} ${'LR'[q]}` : label, group, more }; });
const keyOut = (d, ch) => d[LIVE.keyCh] < 16 && (d[LIVE.keyBy] === 1 || d[LIVE.keyCh] !== ch), keyList = [...range(16).map((v) => [v, String(v + 1)]), [16, 'Not used']];
const EXPS = [['Pitch wheel (Exp3)', (v, ch) => [0xe0 | ch, v === 64 ? 0 : v, v]], ['Mod wheel (Exp4)', (v, ch) => [0xb0 | ch, 1, v]], ['Channel pressure (Exp5)', (v, ch) => [0xd0 | ch, v]], ['MIDI volume (Exp6)', (v, ch) => [0xb0 | ch, 7, v]], ['Data entry (Exp7)', (v, ch) => [0xb0 | ch, 6, v]]];
const liveParams = [
  ...VALUES.map((q) => ({ key: `v${q.i}`, label: q.label, group: q.group, section: 'live', offset: 2 * q.i, ...q.more, get: (d) => getV(d, q.i), set: (d, v) => setV(d, q.i, v), dynamic: (d) => { const t = getV(d, 0), on = ccOf(d, q.i) !== NONE && (forType[q.f]?.(t, X.kindOf(t), q.q) ?? true); return { hidden: !on, ...(on || {}) }; } })),
  { key: 'root', label: 'Key', section: 'live', group: 'Key over MIDI', offset: LIVE.root, options: opts(P.KEYS), dynamic: (d, ctx) => ({ hidden: !keyOut(d, chOf(ctx)) }) }, { key: 'chord', label: 'Chord type', section: 'live', group: 'Key over MIDI', offset: LIVE.chord, options: opts(P.CHORDS), dynamic: (d, ctx) => ({ hidden: !keyOut(d, chOf(ctx)) }), help: 'For Chordal programs' },
  ...EXPS.map(([label], i) => ({ key: `e${i}`, label, section: 'live', group: 'Expression', offset: LIVE.exp + i, min: 0, max: 127, ...(i ? {} : { format: (v) => signed(v - 64) }) })),
  { key: 'keyCh', label: 'Key channel', section: 'numbers', group: 'Key over MIDI', offset: LIVE.keyCh, options: keyList, relayout: true, help: 'As Key Change MIDI Channel on the unit. Program changes need another channel than the programs' },
  { key: 'keyBy', label: 'Key change from', section: 'numbers', group: 'Key over MIDI', offset: LIVE.keyBy, options: [[0, 'Program changes'], [1, 'Notes']], relayout: true, help: 'As Key change from on the unit' },
  ...VALUES.map((q) => ({ key: `cc${q.i}`, label: ['Speed', 'Depth', 'Shape', 'Configuration', 'Amount', 'Attack'].some((t) => q.label.startsWith(t)) ? `${q.group.replace('modulation', 'mod')} ${q.label.toLowerCase().replace(/ ([lr])$/, (t) => t.toUpperCase())}` : q.label, section: 'numbers', group: 'Controller numbers', offset: LIVE.cc + q.i, control: 'list', relayout: true, options: [[NONE, 'None'], ...range(121).map((v) => [v, `CC ${v}`])] })),
];
const initLive = () => { const d = new Uint8Array(LIVE.size); d.fill(NONE, LIVE.cc); d[LIVE.exp] = 64; d[LIVE.keyCh] = 16; return fillLive(d, P.initProgram()); };
function fillLive(d, prog) { VALUES.forEach((q) => setV(d, q.i, q.name.startsWith('detune') ? 2 * Math.trunc(X.valueOf(prog, q.name) / 2) : q.name.startsWith('delay') ? q.way.from(q.way.to(X.valueOf(prog, q.name))) : X.valueOf(prog, q.name))); d[LIVE.root] = prog[F.key] & 15; d[LIVE.chord] = (prog[F.key] >> 4) & 3; return d; }
/** Notes of C3 and up choose the key: the unit takes the lowest one as the root and the chord as the chord type. */
function keyMessages(d, ch) {
  if (!keyOut(d, ch)) return []; const to = d[LIVE.keyCh], root = d[LIVE.root], chord = d[LIVE.chord]; if (!d[LIVE.keyBy]) return [Uint8Array.from([0xc0 | to, 12 * chord + root])];
  const notes = X.CHORD_NOTES[chord].map((v) => 48 + root + v); return [...notes.map((v) => Uint8Array.from([0x90 | to, v, 100])), ...notes.map((v) => Uint8Array.from([0x80 | to, v, 0]))];
}
const liveObject = {
  key: 'live', page: 'Live', icon: '◉', label: 'Live values', size: LIVE.size, init: initLive, params: liveParams, mainlib: false, generator: false, fetchOnOpen: false, autoLoad: false, history: false,
  layout: [{ group: 'Harmony' }, { group: 'Voices', wide: true, rows: ['Left', 'Right'].map((label, q) => ({ label, keys: [3, 5, 10, 12].map((i) => `v${i + q}`) })) }, ...['Key over MIDI', 'Output', 'Pitch modulation', 'Volume modulation', 'Pitch correction', 'Expression'].map((group) => ({ group })), { group: 'Controller numbers', wide: true }],
  sections: [{ key: 'live', label: 'Controls' }, { key: 'numbers', label: 'Numbers on the unit' }], groupInfo: { 'Controller numbers': { wide: true, note: 'Give a value the same number here and on the unit: MIDI Parameters, the page "edited by CC". The unit cannot send or take these numbers over MIDI. A new unit has none.' } },
  warning: (ctx) => (range(V).every((i) => !ctx?.data?.live || ccOf(ctx.data.live, i) === NONE) ? 'More controls show here when their values have a controller number, on the unit and under "Numbers on the unit".' : null),
  note: 'These controls move the program that plays. Nothing is stored. Another program brings back the stored values. The unit ignores controllers when its MIDI channel is Omni.',
  fetch: async (api) => {
    X.same(api.ctx); X.watch(api.g); const n = unit.now ?? Math.min(unit.target.program, N - 2); 
    return fillLive(Uint8Array.from(api.g.objectData?.live?.length === LIVE.size ? api.g.objectData.live : initLive()), await X.read(api, 'program', n));
  },
  sendParam: (p, _v, d, ctx) => {
    const ch = chOf(ctx), i = p.offset; if (i >= LIVE.keyCh) return []; if (i === LIVE.root || i === LIVE.chord) return keyMessages(d, ch); if (i >= LIVE.exp) return [Uint8Array.from(EXPS[i - LIVE.exp][1](d[i], ch))];
    const q = VALUES[i >> 1], cc = ccOf(d, q.i); return cc === NONE ? [] : [Uint8Array.from([0xb0 | ch, cc, clampTo(q.way.to(getV(d, q.i)), 0, 127)])];
  },
  actions: [{ label: 'Suggest numbers', title: 'Give every value that has none a free controller number, to set on the unit', available: (g) => !g?.objectData?.live || range(V).some((i) => ccOf(g.objectData.live, i) === NONE),
    run: async (api) => { const d = Uint8Array.from(api.data), used = new Set(d.slice(LIVE.cc)), list = [...range(20).map((i) => i + 12), ...range(18).map((i) => i + 102), ...range(20).map((i) => i + 70)].filter((v) => !used.has(v)); range(V).forEach((i) => { if (ccOf(d, i) === NONE) d[LIVE.cc + i] = list.shift(); }); api.g.setObjectData('live', d, { edit: true, key: 'cc0', sent: false }); api.toast('The numbers are under "Numbers on the unit". Set the ones that you want to use on the unit too.', 'good', 8000); return true; } },
  { label: 'Copy into the program', title: 'Put the values shown here into the program on the Program page', available: (g) => !!g?.objectData?.program && !!g?.objectData?.live && range(V).some((i) => ccOf(g.objectData.live, i) !== NONE),
    run: async (api) => {
      const d = Uint8Array.from(api.g.objectData.program), on = VALUES.filter((q) => ccOf(api.data, q.i) !== NONE), t = on.find((q) => q.name === 'type'); if (t) P.setType(d, getV(api.data, t.i));
      for (const q of on) if (q !== t) { const was = Uint8Array.from(d); X.setValue(d, q.name, getV(api.data, q.i)); if (!X.wellFormed(X.clean(d))) d.set(was); }
      api.g.setObjectData('program', X.clean(d), { edit: true, key: 'live', sent: false }); api.toast(`"${X.nameOf(d)}" has these values now. Press Send on the Program page to keep them.`, 'good', 8000); return true;
    } }],
};

// ------------------------------------------------------------------ files and the definition
function libraryItems(msgs) {
  const items = [];
  msgs.forEach((raw, i) => {
    const m = parse(raw), add = (n, data, key) => items.push({ key, label: `${WORD[m.kind][0]} ${n + 1}`, name: m.kind === 'program' ? X.nameOf(data) : '', object: m.kind, data, msgs: [X.oneMessage(m.ch, m.kind, n, data)] });
    if (m?.what === 'one') add(m.n, m.data, `${m.kind}${m.n}-${i}`); else if (m?.what === 'all') m.list.forEach((d, n) => add(n, d, `${m.kind}${n}-${i}a`)); else items.push({ key: `x${i}`, label: describe(raw) || 'Other message', name: '', object: null, msgs: [Uint8Array.from(raw)] });
  });
  return items;
}
function describe(raw) {
  if (!X.isOurs(raw)) return null; const m = parse(raw), w = WORD[m.kind];
  return { askAll: `${UNIT} request: all ${w?.[2]}`, ask: `${UNIT} request: ${w?.[1]} ${m.n + 1}`, all: `${UNIT}: all ${STORE[m.kind]?.n} ${w?.[2]}`, one: `${UNIT} ${w?.[1]} ${m.n + 1}${m.kind === 'program' && m.data ? ` "${X.nameOf(m.data)}"` : ''}`, broken: `${UNIT}: incomplete message` }[m.what] || `${UNIT} message ${m.op?.toString(16)}h`;
}
function sendQuestion(msgs) {
  const list = msgs.map(parse).filter(Boolean), text = [];
  for (const k of X.KINDS) { const w = WORD[k], one = new Set(list.filter((m) => m.what === 'one' && m.kind === k).map((m) => m.n)); if (list.some((m) => m.what === 'all' && m.kind === k)) text.push(`all ${STORE[k].n} ${w[2]}`); else if (one.size) text.push(one.size === 1 ? `${w[1]} ${[...one][0] + 1}` : `${one.size} ${w[2]}`); }
  return text.length ? { title: 'Store', ok: 'Send', text: `This replaces ${text.join(', ')}.`, more: 'The unit has no message for its edit buffer: everything goes into its memory. The editor saves the whole memory first, once for each connection.' } : null;
}
const completeDump = (g) => startTransfer(g, {
  title: 'Complete dump', text: 'All programs, custom harmonies and custom patterns. It takes about 15 seconds.', direction: 'read', exclusive: false, hold: false,
  run: async (io) => { const api = { g, ctx: g.ctx }; X.same(g.ctx); await X.readAll(api, (i, t) => { if (io.signal.aborted) throw new Error('Stopped.'); io.progress(i, 3, t); }); const n = await saveAll(g, `Whole memory ${new Date().toLocaleString()}`); io.tally(n); unit.program.forEach((d, i) => g.setSlotName?.('program', 0, i, X.nameOf(d))); io.progress(3, 3, 'Saved'); return n; },
  done: (t) => `${UNIT} read (${t}): the whole memory is in the Branch Library.`,
});
/** A file from a unit on another channel gets this one's. */
const rewriteOnSend = (raw, ctx) => { if (!X.isOurs(raw) || raw[4] === chOf(ctx)) return null; const m = Uint8Array.from(raw); m[4] = chOf(ctx); return [m]; };
export const def = {
  unitSetup: [
    { name: 'MIDI channel', value: 'The editor\'s MIDI channel', where: 'MIDI Parameters, Basic MIDI Channel', need: 'everything: SysEx, program changes and controllers use it.', required: true, more: 'It is 1 when the unit is new. With Omni the unit takes programs but ignores controllers; with Off it takes nothing.' },
    { name: 'Receive Program', value: 'on', where: 'MIDI Parameters, Receive Program', need: 'Play, and hearing a program after Store.', more: 'It is on when the unit is new. The editor expects that each program change loads the program of the same number, as set under MIDI Program.' },
  ],
  coverage: `Edits programs of every harmony type, the 64 custom harmonies and the 32 custom patterns, and reads and stores all of them. Moves values of the program that plays with controllers. The unit's global settings are not in any of its messages. OS 1.12. Checked with the unit's own OS in an emulator, not on hardware.`,
  sysex: { manufacturer: [0x00, 0x00, 0x10], model: X.PRODUCT }, deviceId: false, identity: false, minGap: 20, gapAfter: X.gapAfter, describe, recognise: X.isOurs, isOwn: X.isOurs, isRequest: (raw) => ['ask', 'askAll'].includes(parse(raw)?.what),
  completeDump, completeDumpTitle: 'Read the whole memory and save it in the Branch Library',
  skipOnSend: (raw) => X.refused(raw), rewriteOnSend,
  simulate: () => X.simulate(DEMO), libraryItems, sendQuestion, beforeWrite, afterSend, objects: [programObject, harmonyObject, patternObject, liveObject],
  midiNotes: [
    'SysEx F0 00 00 10 <channel - 1> 0A <command> <number> <data> F7. The data are plain 7-bit values, without a checksum.',
    'Commands 00, 02 and 04 ask for all programs, all custom harmonies and all custom patterns; 01, 03 and 05 ask for one. The unit answers with 41h, 43h, 45h and 42h, 44h, 46h, and takes the same messages into its memory.',
    'A program change loads a program through the unit\'s program map. On the key channel, program changes 1-48 choose the key and the chord type, or notes and chords do.',
    'Up to 28 controllers move values of the program that plays. The memory stays as it is.',
  ],
};
const DEMO = {
  program: (n) => { const d = P.initProgram(`Demo ${n + 1}`); P.setType(d, [1, 0, T.chord, T.arp + 1, T.user, 7][n % 6]); if (X.typeOf(d) && X.typeOf(d) !== T.arp) d[F.key] = n % 12; return d; },
  harmony: (n) => { const d = P.initHarmony(); d.fill(64 + 3 + (n % 5), 0, 12); d.fill(64 + 7, 12, 24); return d; }, pattern: (n) => { const d = P.initPattern(); d[1] = 64 + 1 + (n % 6); return d; },
};
Object.assign(def, onlyOwn(def, X.isOurs, X.UNIT));
export default def;
export const M = { def, X, P, LIVE, VALUES, toCommon, fromCommon, liveParams, libraryItems, describe, sendQuestion, beforeWrite, putBack, keyMessages, getV, fillLive };
