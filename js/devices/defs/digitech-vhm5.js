// DigiTech VHM-5 Vocalist (OS 1.09, 1.02), a vocal harmony processor: the editor from its own OS; see docs/devices/digitech-vhm5.md.
// Messages, memory and simulator: digitech-vhm5-common.js; the controls of a program: digitech-vhm5-program.js.
import * as X from './digitech-vhm5-common.js';
import { onlyOwn } from './digitech-foreign.js';
import * as P from './digitech-vhm5-program.js';
import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { startTransfer } from '../generic/dumpjob.js';

const { UNIT, N, SET, V, TYPE, VARIATIONS, VOICES, unit, chOf, parse, known, partAt } = X;
const range = (n) => Array.from({ length: n }, (_, i) => i), opts = (a) => a.map((t, i) => [i, t]), ON = [[0, 'Off'], [1, 'On']], clampTo = (v, a, b) => Math.max(a, Math.min(b, Math.round(v)));
const nameIn = (ctx, n) => (known() && n < N ? X.programName(n) : ctx?.names?.program?.get?.(`0:${n}`)) || '', numbered = (ctx, n) => `${n + 1} ${nameIn(ctx, n)}`.trim();
const place = (ctx, n) => { const t = nameIn(ctx, n); return `program ${n + 1}${t ? ` "${t}"` : ''}`; };

// ------------------------------------------------------------------ translator
// The voices of variation 1 become effects.harmonizer: the kind, per voice the interval in semitones (chromatic harmonies), level and pan
// (voices 1 and 2 are on the left, 3 and 4 on the right). The exact program goes into extra. Another harmonizer's intervals become a
// chromatic harmony in variation 1.
const FAMILY = 'digitech-vhm5';
export function toCommon(d) {
  const o = partAt(0), t = X.typeOf(d, 0), count = t < 8 || t > 12 ? VOICES : t === 9 ? 2 : t === 10 ? 4 : 1;
  return { model: 1, kind: 'effect', name: X.nameOf(d), effects: { harmonizer: { type: P.kindName(t), level: Math.max(d[o + V.volume], d[o + V.volume + 1]) / 20, voices: range(count).filter((q) => count < VOICES || d[o + V.voices] & (1 << q)).map((q) => ({ ...(t === 0 ? { semitones: d[o + q] - 64 } : {}), level: d[o + V.volume + (q >> 1)] / 20, pan: q < 2 ? -1 : 1 })) } },
    extra: { family: FAMILY, model: FAMILY, variations: range(VARIATIONS).map((v) => X.titleOf(d, v)), data: Array.from(d), match: hashBytes(X.clean(d)) } };
}
export function fromCommon(c, base) {
  const r = emptyReport(), x = c?.extra; if (x?.family === FAMILY && Array.isArray(x.data) && X.wellFormed(x.data)) { r.mapped.push('Program (exact)'); return { data: X.clean(x.data), report: tidy(r) }; }
  const d = Uint8Array.from(base || P.initProgram()), h = c?.effects?.harmonizer, voices = Array.isArray(h?.voices) ? h.voices.slice(0, VOICES) : [];
  if (voices.some((q) => typeof q.semitones === 'number')) {
    const o = partAt(0); P.setType(d, 0, 0); d[o + V.voices] = (d[o + V.voices] & 16) | voices.reduce((n, q, i) => n | (q.level === 0 ? 0 : 1 << i), 0);
    voices.forEach((q, i) => { d[o + i] = 64 + clampTo(q.semitones ?? 0, -24, 12); }); [0, 1].forEach((i) => { const l = voices.slice(2 * i, 2 * i + 2).map((q) => q.level).filter((q) => q > 0); if (l.length) d[o + V.volume + i] = clampTo(20 * Math.max(...l), 1, 20); });
    r.mapped.push('Effect harmonizer, as a chromatic harmony in variation 1'); if (c.name) X.setName(d, c.name);
  } else r.dropped.push('No harmony voices in the source sound: the program keeps its own');
  for (const k of Object.keys(c?.effects || {})) if (k !== 'harmonizer') r.dropped.push(`Effect ${k}`);
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ programs
const tooMany = (n, d) => known() && X.tablesUsed([...unit.programs.filter((_, i) => i !== n), d]) > X.ROOM, FULL = `The unit has room for ${X.ROOM} custom scales and chords, and with this program there would be more.`;
const storeMessages = (n, ctx, d) => { X.same(ctx); if (tooMany(n, d)) throw new Error(`${FULL} Nothing was sent. Use fewer custom ones.`); if (!X.wellFormed(d)) throw new Error('This program has values the unit does not have.'); return [X.programMessage(chOf(ctx), n, d), ...X.loadMessages(chOf(ctx), n)]; };
function storeText(n, d, ctx) {
  X.same(ctx); return tooMany(n, d) ? `${FULL} So nothing will be sent. Use fewer custom ones.` : `Store "${X.nameOf(d)}" as ${place(ctx, n)}? It replaces that program.`;
}
/** The whole memory into the Branch Library. */
async function saveAll(g, name) {
  const bytes = X.allMessage(chOf(g.ctx), unit); if (g.host?.library?.put) { await g.host.library.put({ device: g.entry.id, name, bytes, kind: 'sysex', notes: `${UNIT}, ${new Date().toLocaleString()}: all ${N} programs, the settings, the program map and the controllers. Send it to put everything back.` }); g.emit?.('library'); }
  unit.saved = true; return bytes.length;
}
/** Before a write: the whole memory once into the Branch Library, and what this write replaces for "Put back". */
async function beforeWrite(api, msgs) {
  X.same(api.ctx); if (!msgs.some((m) => ['program', 'settings', 'all'].includes(parse(m)?.kind))) return true;
  await X.needAll(api); if (!unit.saved) await saveAll(api.g, 'Backup of all programs before a store');
  const back = X.undoMessages(chOf(api.ctx), msgs); if (back.length) { unit.undo.push({ msgs: back, n: unit.now }); if (unit.undo.length > 20) unit.undo.shift(); } return true;
}
const putBack = {
  label: 'Put back', title: 'Undo the last store: write what it replaced', available: () => unit.undo.length > 0,
  run: async (api) => {
    const last = unit.undo.at(-1); if (!last || !(await api.confirm('Put back', 'Write what the last store replaced back into the unit?', 'Put back'))) return false;
    for (const m of last.msgs) await api.g.client.send(m); await X.takeSettings(api); unit.undo.splice(unit.undo.indexOf(last), 1);
    api.toast('The last store is undone.', 'good'); api.g.emit?.('refresh'); return true;
  },
};
const programObject = {
  key: 'program', page: 'Program', icon: '♫', label: 'Program', size: X.SIZE, init: () => P.initProgram(), notLive: true, fetchOnOpen: false, autoLoad: false, cols: 4, params: P.programParams, layout: P.programLayout,
  sections: [...range(VARIATIONS).map((v) => ({ key: `v${v}`, label: `Variation ${v + 1}` })), { key: 'song', label: 'Song' }],
  groupInfo: {
    ...Object.fromEntries(range(VARIATIONS).map((v) => [P.notesTitle(v), { wide: true, note: 'What each voice sings for each sung note, counted from the key. The interval is from the sung note.' }])), Harmony: { note: 'With OS 1.02, storing a program that uses a factory scale or chord can change the custom notes of another program. OS 1.09 does not do this.' }, Output: { note: 'Volume and vibrato are set for voices 1 and 2 (left output) and 3 and 4 (right output).' },
    Steps: { wide: true, steps: { lanes: { Key: 'Key', Variation: 'Variation' } }, note: 'Each step sets a key and one of the four variations. The footswitch moves to the next step. "End" closes the song: the steps after it do not play.' },
  },
  name: X.nameOf, setName: X.setName, note: `A change is heard after Store: the ${UNIT} takes only whole programs over MIDI, into its memory. The Live page moves values of the program that plays. Reading a program also loads it on the unit.`,
  nameField: [{ length: X.NAME, chars: X.CHARS, get: X.nameOf, set: X.setName, help: 'Up to 16 letters, digits, spaces and hyphens' },
    ...range(VARIATIONS).map((v) => ({ label: 'Name', section: `v${v}`, card: 'Variation name', length: X.TITLE, chars: X.CHARS, get: (d) => X.titleOf(d, v), set: (d, t) => { d.set(X.textBytes(t, X.TITLE), X.AT.titles + X.TITLE * v); return d; }, help: 'Up to 4 characters' }))],
  category: () => 'none', patchKinds: ['effect'], toCommon, fromCommon, generator: false,
  target: { label: 'Program', title: 'The program that Read reads and Send replaces', options: (ctx) => range(N).map((i) => [i, numbered(ctx, i)]), value: () => unit.target, set: (v) => { unit.target = Number(v); } }, namesFrom: ['program'],
  fetch: (api) => { X.same(api.ctx); return X.readProgram(api, unit.target); }, receive: (raw) => { const m = parse(raw); return m?.kind === 'program' ? m.data : null; },
  toSyx: (d, ctx) => X.programMessage(chOf(ctx), unit.target, d), fromSyx: (msgs) => { const m = msgs.map(parse).find((q) => q?.kind === 'program' && X.wellFormed(q.data)); return m ? m.data : null; },
  sendAll: { label: 'Send', title: 'Store this program in the chosen place and load it', question: (d, ctx) => storeText(unit.target, d, ctx), build: (d, ctx) => storeMessages(unit.target, ctx, d) }, actions: [putBack],
  slots: {
    label: 'Programs', banks: [[0, `Programs 1-${N}`]], count: () => N, slotLabel: (_b, i) => String(i + 1), name: X.nameOf,
    fetch: (api, _b, i) => X.readProgram(api, i),
    scanBank: async (api, _b, onName, stop) => { await X.needAll(api); if (!stop?.()) range(N).forEach((i) => onName(i, X.programName(i))); }, namesOnOpen: false, scanNote: () => 'The unit sends its whole memory for this. It takes about half a minute, and the unit does not play meanwhile.',
    recall: (_b, i, ctx) => { X.same(ctx); return X.loadMessages(chOf(ctx), i); },
    play: async (api, _b, i) => { X.same(api.ctx); X.watch(api.g); const out = X.loadMessages(chOf(api.ctx), i); if (!out.length) throw new Error(`No program change loads program ${i + 1}. Give it a place in the program map (Settings page).`); api.send(out); unit.target = i; },
    store: (_b, i, ctx, d) => { const out = storeMessages(i, ctx, d); unit.target = i; return out; }, storeQuestion: (_b, i, ctx, d) => storeText(i, d, ctx),
  },
};

// ------------------------------------------------------------------ live
// The unit's controllers move 16 values of the variation that plays, and nothing in its memory. The page shows those that have a number.
const LIVE = { variation: 16, key: 17, size: 18 }, LIVE_NAMES = [...range(4).map((i) => [`Detune ${i + 1}`, 'Detune']), ['Delay', 'Vibrato'], ['Speed, left', 'Vibrato'], ['Speed, right', 'Vibrato'], ['Depth, left', 'Vibrato'], ['Depth, right', 'Vibrato'], ['Volume 1 and 2 (left)', 'Output'], ['Volume 3 and 4 (right)', 'Output'], ['Pitch randomize', 'Output'], ...range(4).map((i) => [`Portamento ${i + 1}`, 'Portamento'])];
const assigned = (i) => (unit.settings && unit.settings[SET.cc + i] !== X.NO_CC ? unit.settings[SET.cc + i] : -1), VARIATION = opts(['1', '2', '3', '4']);
const liveRange = (i) => (i < 4 ? { min: 39, max: 89, format: (v) => `${v > 64 ? '+' : ''}${v - 64} cents` } : i === 4 || i === 7 || i === 8 ? { min: 0, max: 10, format: P.offOr } : i < 7 ? { min: 1, max: 10 } : i < 11 ? { min: 1, max: 20 } : { options: i === 11 ? P.RANDOM : P.GLIDE });
const liveParams = [
  { key: 'variation', label: 'Variation', group: 'Key and variation', offset: LIVE.variation, options: VARIATION, dynamic: (_d, ctx) => ({ hidden: !X.keyWay(chOf(ctx)) }), help: 'Loads this variation of the program that plays, with its stored values' }, { key: 'key', label: 'Key', group: 'Key and variation', offset: LIVE.key, options: opts(P.KEYS), dynamic: (_d, ctx) => ({ hidden: !X.keyWay(chOf(ctx)) }) },
  ...LIVE_NAMES.map(([label, group], i) => ({ key: `c${i}`, label, group, offset: i, ...liveRange(i), dynamic: () => ({ hidden: assigned(i) < 0 }) })),
];
const fillLive = (d, prog, v) => { const o = partAt(v); X.CC_VALUES.forEach((at, i) => { d[i] = prog[o + at]; }); d[LIVE.variation] = v; d[LIVE.key] = prog[o + V.key]; return d; };
const liveObject = {
  key: 'live', page: 'Live', icon: '◉', label: 'Live values', size: LIVE.size, init: () => fillLive(new Uint8Array(LIVE.size), P.initProgram(), 0), params: liveParams, mainlib: false, generator: false, fetchOnOpen: false, autoLoad: false, history: false,
  warning: (ctx) => { X.same(ctx); return !unit.settings ? 'This page shows the values that have a controller number. Press Get from device to find them.' : range(X.CONTROLLERS).every((i) => assigned(i) < 0) ? 'No value has a controller number. Press Assign controllers, or choose the numbers on the Settings page.' : null; },
  note: 'These controls move the variation that plays. Nothing is stored. Another program or variation brings back the stored values.',
  fetch: async (api) => {
    await X.needAll(api); const n = unit.now !== null && unit.now < N ? unit.now : unit.target; if (unit.now !== n || unit.variation === null) await X.readProgram(api, n);
    return fillLive(new Uint8Array(LIVE.size), unit.programs[n], unit.variation);
  },
  sendParam: (p, _v, d, ctx) => {
    X.same(ctx); const ch = chOf(ctx); if (p.offset >= LIVE.variation) { unit.variation = d[LIVE.variation]; return X.keyMessages(ch, d[LIVE.variation], d[LIVE.key]); } const cc = assigned(p.offset); return cc < 0 ? [] : [Uint8Array.from([0xb0 | ch, cc, X.ccValue(p.offset, d[p.offset])])];
  },
  actions: [{ label: 'Assign controllers', title: 'Give every value that has none a free controller number, and send the settings', available: () => !!unit.settings && range(X.CONTROLLERS).some((i) => assigned(i) < 0),
    run: async (api) => {
      X.same(api.ctx); const d = Uint8Array.from(unit.settings), used = new Set(d.slice(SET.cc)), free = [...range(12).map((i) => i + 20), ...range(18).map((i) => i + 102)].filter((v) => !used.has(v)); range(X.CONTROLLERS).forEach((i) => { if (assigned(i) < 0) d[SET.cc + i] = free.shift(); });
      return writeSettings(api, d, `Give controller numbers to the values that have none? This writes the settings of the ${UNIT}. The programs stay as they are.`);
    } }, { label: 'Copy into the program', title: 'Put these values into the program on the Program page, in the variation shown here', available: (g) => !!g?.objectData?.program && !!unit.settings,
    run: async (api) => {
      const d = Uint8Array.from(api.g.objectData.program), o = partAt(api.data[LIVE.variation]), list = P.programParams.find((p) => p.key === 'v0_detune1').options.map(([v]) => v);
      X.CC_VALUES.forEach((at, i) => { if (assigned(i) >= 0) d[o + at] = i < 4 ? list.reduce((a, b) => (Math.abs(b - api.data[i]) < Math.abs(a - api.data[i]) ? b : a)) : api.data[i]; });
      api.g.setObjectData('program', d, { edit: true, key: 'live', sent: false }); api.toast(`"${X.nameOf(d)}", variation ${api.data[LIVE.variation] + 1}, has these values now. Press Send on the Program page to keep them. A program keeps detune in steps of 2 to 5 cents.`, 'good', 8000); return true;
    } }],
};

// ------------------------------------------------------------------ settings
const CH = [...range(16).map((v) => [v, String(v + 1)]), [16, 'Omni'], [17, 'Off']], settingsParams = [], set = (section, group, key, label, offset, more) => settingsParams.push({ key, label, section, group, offset, ...more });
const flag = (key, label, bit, group, more) => set('unit', group, key, label, SET.flags, { shift: bit, bits: 1, options: ON, ...more });
set('unit', 'Harmony', 'gate', 'Harmony gate threshold', SET.gate, { min: 1, max: 10 }); set('unit', 'Harmony', 'ess', '"ess" sensitivity', SET.ess, { min: 1, max: 10, help: 'The unit says: read its manual before you change this. High values make "ess" sounds worse' });
flag('edit', 'Enable Voice Edit', 0, 'Harmony'); set('unit', 'Harmony', 'synth', 'Synth volume', SET.synth, { min: 1, max: 10 }); set('unit', 'Harmony', 'tuning', 'Tuning', SET.tuning, { min: 0, max: 40, format: (v) => `${420 + v} Hz` });
set('unit', 'Footswitches', 'foot', 'Switches 1, 2 and 3', SET.foot, { control: 'list', options: opts(['Program, program, bypass', 'Song, song, bypass', 'Program, song, bypass', 'Program, program, song']) }); set('unit', 'Footswitches', 'bypass', 'Bypass action', SET.bypass, { options: opts(['Latching', 'Momentary off', 'Momentary on']) });
flag('rxprog', 'Receive program changes', 4, 'MIDI programs', { help: 'Off: the editor cannot load a program' }); flag('txprog', 'Transmit program changes', 3, 'MIDI programs');
set('unit', 'MIDI key', 'keych', 'Key channel', SET.keych, { options: CH, relayout: true }); settingsParams.push({ key: 'keyby', label: 'Key change from', section: 'unit', group: 'MIDI key', options: [[0, 'Program changes'], [2, 'Notes'], [3, 'Chords']], get: (d) => { const v = (d[SET.flags] >> 1) & 3; return v < 2 ? 0 : v; }, set: (d, v) => { d[SET.flags] = (d[SET.flags] & ~6) | v << 1; }, help: 'Program changes 1-48 and notes from C3 choose key and variation: 12 keys for each variation. The Live page uses them. Program changes need another channel than the programs' });
flag('rxkey', 'Receive key changes', 6, 'MIDI key'); flag('txkey', 'Transmit key changes', 5, 'MIDI key'); set('unit', 'MIDI key', 'split', 'Ignore notes', SET.split, { options: [[0, 'Above'], [1, 'Below']] }); set('unit', 'MIDI key', 'splitnote', 'Split note', SET.split + 1, { options: P.NOTE_LIST });
LIVE_NAMES.forEach(([label, group], i) => set('cc', 'Controllers', `cc${i}`, group === 'Vibrato' ? `Vibrato ${label.toLowerCase()}` : label, SET.cc + i, { control: 'list', options: [[X.NO_CC, 'None'], ...range(121).map((v) => [v, `CC ${v}`])], ...(group === 'Output' && i < 11 ? { label: `Harmony ${label.toLowerCase()}` } : {}) }));
const mapOptions = (ctx) => [...range(N).map((n) => [n, numbered(ctx, n)]), ...range(X.BYPASS_PROGRAM - X.FACTORY).map((n) => [n + X.FACTORY, `Factory ${n + X.FACTORY + 1}`]), [X.BYPASS_PROGRAM, 'Bypass']], MAP0 = mapOptions(null);
range(128).forEach((i) => settingsParams.push({ key: `map${i}`, label: String(i + 1), section: 'map', group: 'Program change loads', control: 'list', options: MAP0, get: (d) => X.mapOf(d, i), set: (d, v) => { d[SET.map + 2 * i] = v >> 7; d[SET.map + 2 * i + 1] = v & 127; }, dynamic: (_d, ctx) => ({ options: known() || ctx?.names?.program?.size ? mapOptions(ctx) : MAP0 }) }));
const equal = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
async function sendSettings(api) {
  X.same(api.ctx); const d = Uint8Array.from(api.data); if (!unit.settings) { api.toast('Read the settings first (Get from device), so that you change only what you want.', 'warn', 8000); return false; }
  if (X.badSettings(d)) { api.toast('These settings hold values the unit does not have. Read them again.', 'warn', 8000); return false; } if (equal(d, unit.settings)) { api.toast('Nothing is different from the unit.', 'info'); return true; }
  return writeSettings(api, d, `Write the settings, the program map and the controllers into the ${UNIT}? The programs stay as they are.`);
}
async function writeSettings(api, d, question) {
  if (!(await api.confirm('Send the settings', question, 'Send'))) return false;
  const m = X.settingsMessage(chOf(api.ctx), d); if (!(await beforeWrite(api, [m]))) return false; await api.g.client.send(m); unit.settings = d; await X.takeSettings(api); api.toast('Settings sent.', 'good'); api.g.emit?.('refresh'); return true;
}
const settingsObject = {
  key: 'settings', page: 'Settings', icon: '⚙', label: 'Settings', size: SET.size, notLive: true, mainlib: false, generator: false, fetchOnOpen: false, autoLoad: false, namesFrom: ['program'], init: X.initSettings, params: settingsParams, cols: 4,
  sections: [{ key: 'unit', label: 'Unit and MIDI' }, { key: 'cc', label: 'Controllers' }, { key: 'map', label: 'Program map' }], groupInfo: { Controllers: { wide: true, note: 'Which MIDI controller moves which value of the variation that plays.' }, 'Program change loads': { wide: true, note: `Factory programs are the unit's own, out of its ROM. The unit plays them but cannot send them.` } },
  fetch: async (api) => { X.same(api.ctx); await X.readAll(api); return Uint8Array.from(unit.settings); }, note: 'The unit sends its settings only with its whole memory: reading takes about half a minute. Changes stay here until you send them.',
  toSyx: (d, ctx) => X.settingsMessage(chOf(ctx), d), fromSyx: (msgs) => { const m = msgs.map(parse).find((q) => q?.settings && !X.badSettings(q.settings)); return m ? Uint8Array.from(m.settings) : null; },
  actions: [{ label: `Send to the ${UNIT}`, sends: true, title: 'Write the settings, the program map and the controllers', run: sendSettings }, putBack],
};

// ------------------------------------------------------------------ files and the definition
function libraryItems(msgs) {
  const items = []; let extra = 0;
  msgs.forEach((raw, i) => {
    const m = parse(raw), bytes = [Uint8Array.from(raw)], add = (n, data, key) => items.push({ key, label: `Program ${n + 1}`, name: X.nameOf(data), object: 'program', data, msgs: [X.programMessage(m.ch, n, data)] });
    if (m?.kind === 'program') add(m.n, m.data, `p${m.n}-${i}`); else if (m?.kind === 'all') m.programs.forEach((d, n) => add(n, d, `a${n}-${i}`));
    if (m?.settings) items.push({ key: `s${i}`, label: 'Settings', name: '', object: 'settings', data: m.settings, msgs: [X.settingsMessage(m.ch, m.settings)] }); else if (m?.kind !== 'program') items.push({ key: `x${extra++}`, label: describe(raw) || 'Other message', name: '', object: null, msgs: bytes });
  });
  return items;
}
function describe(raw) {
  if (!X.isOurs(raw)) return null; const m = parse(raw);
  return { askAll: `${UNIT} request: the whole memory`, ask: `${UNIT} request: program ${m.n + 1}`, all: `${UNIT} memory: ${N} programs and the settings`, settings: `${UNIT} settings, program map and controllers`, program: m.kind === 'program' ? `${UNIT} program ${m.n + 1} "${X.nameOf(m.data)}"` : '', broken: `${UNIT}: incomplete message` }[m.kind] || `${UNIT} message ${m.op?.toString(16)}h`;
}
function sendQuestion(msgs) {
  const list = msgs.map(parse).filter(Boolean), all = list.some((m) => m.kind === 'all'), n = new Set(list.filter((m) => m.kind === 'program').map((m) => m.n)).size, settings = list.some((m) => m.settings), text = [];
  if (all) text.push(`This replaces all ${N} programs.`); else if (n) text.push(`This replaces ${n === 1 ? `program ${list.find((m) => m.kind === 'program').n + 1}` : `${n} programs`}.`); if (settings) text.push('This replaces the settings, the program map and the controllers.');
  return text.length ? { title: 'Store', ok: 'Send', text: text.join(' '), more: 'The unit has no message for its edit buffer: every program goes into its memory. The editor saves the whole memory first, once for each connection.' } : null;
}
const completeDump = (g) => startTransfer(g, {
  title: 'Complete dump', text: 'All programs, the settings, the program map and the controllers. It takes about half a minute.', direction: 'read', exclusive: false, hold: false,
  run: async (io) => { io.progress(0, 1, 'The unit sends its memory'); await X.readAll({ g, ctx: g.ctx }); if (io.signal.aborted) throw new Error('Stopped.'); const n = await saveAll(g, `All programs and settings ${new Date().toLocaleString()}`); io.tally(n); unit.programs.forEach((d, i) => g.setSlotName?.('program', 0, i, X.nameOf(d))); io.progress(1, 1, 'Saved'); return n; },
  done: (t) => `${UNIT} read (${t}): the programs and the settings are in the Branch Library.`,
});
/** A file from a unit on another channel gets this one's. After settings the unit is asked for a program: it takes their switches then. */
function rewriteOnSend(raw, ctx) {
  const k = parse(raw)?.kind, ch = chOf(ctx), set = k === 'settings' || k === 'all'; if (!k || (raw[4] === ch && !set)) return null;
  const m = Uint8Array.from(raw); m[4] = ch; return set ? [m, X.askProgram(ch, unit.target)] : [m];
}
export const def = {
  unitSetup: [
    { name: 'MIDI channel', value: 'The editor\'s MIDI channel, or omni', where: 'Utilities, MIDI Parameters, Basic MIDI', need: 'everything: SysEx, program changes and controllers use it.', required: true, more: 'It is 1 when the unit is new. With "off" the unit takes nothing.' },
    { name: 'Receive Program', value: 'on', where: 'Utilities, MIDI Parameters, Receive Program', need: 'Play, and hearing a program after Store.', more: 'It is on when the unit is new. The Settings page can switch it on too.' },
  ],
  coverage: `Edits programs with their four variations, custom scales and chords and the song, the settings, the program map and the controllers. Reads and stores the ${N} programs, and moves the values that have a controller live. OS 1.09 and 1.02. Checked with the unit's own OS in an emulator, not on hardware.`,
  sysex: { manufacturer: [0x00, 0x00, 0x10], model: X.PRODUCT }, deviceId: false, identity: false, minGap: 20, gapAfter: X.gapAfter, describe, recognise: X.isOurs, isOwn: X.isOurs, isRequest: (raw) => ['ask', 'askAll'].includes(parse(raw)?.kind),
  completeDump, completeDumpTitle: 'Read all programs and the settings and save them in the Branch Library',
  skipOnSend: (raw) => X.refused(raw), rewriteOnSend,
  simulate: () => X.simulate(demoProgram), libraryItems, sendQuestion, beforeWrite, objects: [programObject, liveObject, settingsObject],
  midiNotes: [
    'SysEx F0 00 00 10 <channel - 1> 20 <command> <number> <data> F7. The data are plain 7-bit values, without a checksum.',
    'Command 00 asks for the whole memory (50,467 bytes), 01 for one program. The unit answers with 40h and 41h, and takes the same two messages into its memory.',
    'A 40h message that ends after the settings, the program map and the controllers changes only these. The editor sends the settings that way.',
    'A program change loads a program through the program map. On the key channel, program changes, notes or chords choose the key and the variation.',
    'The 16 controllers move values of the variation that plays. The memory stays as it is.',
  ],
};
function demoProgram(n) { const d = P.initProgram(`Demo ${n + 1}`), o = partAt(n % 4); d[o + V.key] = n % 12; if (n % 5 === 2) P.setType(d, 1, TYPE.custom); if (n % 3 === 1) P.setType(d, 2, 0); if (n % 4 === 3) d.set([0, 0x15, X.BYPASS, 0x27, X.END], X.AT.song); return X.clean(d); }
Object.assign(def, onlyOwn(def, X.isOurs, X.UNIT));
export default def;
export const M = { def, X, P, toCommon, fromCommon, settingsParams, liveParams, libraryItems, describe, sendQuestion, beforeWrite, putBack, sendSettings };
