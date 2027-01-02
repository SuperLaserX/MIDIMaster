// Casio MZ-X500 and MZ-X300 (one definition for both: Casio's MIDI Implementation covers them together; fromDocs, docs/devices/casio-mz-x500.md):
// the 16 parts as they sound now, and the tones, Hex Layers, drum kits, splits and waves of the user memory by number.
import { CMD } from './casio-codec.js';
import * as P from './casio-mz-x-params.js';
import * as MIX from './casio-mz-x-parts.js';
import { simulate } from './casio-mz-x-sim.js';
import { translator, partsTranslator } from './casio-mz-x-translate.js';

const { X, IMAGES, USER } = P, NAME = 'MZ-X', range = (n, f = (i) => i) => Array.from({ length: n }, (_, i) => f(i)), same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
/** The other Casio keyboards of this scheme say no with these two; the document has no list. */
const refusal = (raw) => { const m = X.parse(raw); return m?.cmd === CMD.reject ? 'refused' : m?.cmd === CMD.error && m.code ? `error ${m.code}` : null; };
const { readImage, busy } = P.reader({ unit: NAME, refusal, empty: `The ${NAME} has nothing at this number.` });

// ------------------------------------------------------------------ the user memory
/** A number has 14 bits; the document does not say how many of them the unit uses. */
const COUNT = 1000, PER_BANK = 100, numberOf = (b, i) => b * PER_BANK + i, pad = (n) => String(n).padStart(3, '0');
const WORD = { tone: 'Tone', hex: 'Hex Layer', drums: 'Drum kit', melody: 'Melody splits', split: 'Wave splits', wave: 'Wave' }, last = Object.fromEntries(Object.keys(WORD).map((k) => [k, 0]));
const labelOf = (kind, n) => `${WORD[kind]} ${pad(n)}`;
const NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const NUMBERS = 'The document does not say which number belongs to which entry on the display: read a number and compare.';
async function tellName(api, n) {
  const r = P.ask(IMAGES.tone, n)[0], raw = await api.g.client.request(r.bytes, { match: (_m, b) => { const m = X.readParam(b); return (!!m && m.cmd === CMD.set && m.cat === P.CAT.tone && m.number === n && m.param === 0) || !!refusal(b); }, timeout: 1500 });
  const b = raw.raw ?? raw; return refusal(b) ? null : String.fromCharCode(...X.readParam(b).values(7)).trim();
}
async function names(api, bank, onName) { // stops where the unit has no more tones
  for (let i = 0; i < PER_BANK; i++) { let t = null; try { t = await tellName(api, numberOf(bank, i)); } catch (err) { if (err?.cancelled || !i) throw err; } if (t === null) { if (!i) throw new Error(`The ${NAME} has no tones at these numbers.`); return; } onName(i, t); }
}
function memory(kind, icon, note, more = {}) {
  const im = IMAGES[kind], what = WORD[kind], nameOf = (d) => (im.nameField ? im.nameField.get(d).trim() : '');
  return {
    key: kind, page: what, icon, label: what, size: im.size, cols: 2, init: () => { const d = im.init(); im.nameField?.set(d, 'Init'); return d; }, params: im.params, groupInfo: im.info, name: nameOf, notLive: true, autoLoad: false, fetchOnOpen: false,
    ...(im.nameField ? { setName: (d, n) => im.nameField.set(d, n), nameField: { ...im.nameField, send: undefined }, namesFrom: [kind] } : {}),
    note: `${note} Changes stay here until you store them.`,
    fetch: (api) => readImage(api, im, labelOf(kind, last[kind]), { mem: USER, number: last[kind] }),
    toSyx: (d) => P.write(im, d, last[kind]), fromSyx: (msgs) => soundsIn(msgs).find((s) => s.key === kind)?.data ?? null,
    slots: {
      label: 'User memory', banks: range(COUNT / PER_BANK, (b) => [b, `${pad(b * PER_BANK)} to ${pad(b * PER_BANK + 99)}`]), count: PER_BANK, slotLabel: (b, i) => pad(numberOf(b, i)), name: nameOf, needs: 'reply', note: NUMBERS,
      fetch: async (api, b, i) => { const number = numberOf(b, i), d = await readImage(api, im, labelOf(kind, number), { mem: USER, number }); last[kind] = number; return d; },
      store: (b, i, _ctx, d) => { last[kind] = numberOf(b, i); return P.write(im, d, numberOf(b, i)); },
      storeQuestion: (b, i, ctx, d) => { const was = String(ctx?.names?.[kind]?.get?.(`${b}:${i}`) ?? '').trim(), name = nameOf(d); return `Store ${name ? `"${name}"` : `these ${what.toLowerCase()} settings`} as ${labelOf(kind, numberOf(b, i))} of the user memory? It replaces ${was ? `"${was}"` : 'what is there'}.`; },
      // the document does not say whether a changed place needs more than its settings: read back
      ...(kind === 'drums' ? {} : { stored: async (api, b, i, d) => { if (same(await readImage(api, im, labelOf(kind, numberOf(b, i)), { mem: USER, number: numberOf(b, i) }), d)) return true; api.toast?.(`The ${NAME} holds other values than those sent. Read the number again.`, 'warn', 8000); return false; } }),
      ...(kind === 'tone' ? { scanBank: names } : {}),
    },
    ...(['tone', 'hex', 'drums'].includes(kind) ? translator(kind) : { mainlib: false, generator: false }), ...more,
  };
}
const objects = [
  memory('tone', '◆', 'The settings every kind of tone has. Its waves have no message.', { sections: [{ key: 'tone', label: 'Tone' }, { key: 'sound', label: 'Filter and amp' }, { key: 'lfo', label: 'LFOs' }, { key: 'effect', label: 'Effect' }], groupInfo: { ...IMAGES.tone.info, Filter: { note: 'Cutoff and resonance move the tone\'s own values.' } } }),
  memory('hex', '⇶', 'The six layers of a Hex Layer tone. Their waves and LFOs have no message.', { sections: [{ key: 'all', label: 'All layers' }, ...range(P.LAYERS, (b) => ({ key: `l${b}`, label: `Layer ${b + 1}` }))] }),
  memory('drums', '◍', 'The 128 keys of a drum kit. Its instruments have no message. Reading takes minutes over the MIDI sockets.', { sections: [{ key: 'keys', label: 'Keys' }], groupInfo: { Keys: { note: 'Filter and envelope values are changes of the instrument\'s own.' } }, kit: { section: 'keys', label: 'Keys', channel: () => 0, playTitle: 'The kit has to be on part 1', places: 'Key', maps: () => [{ key: 'kit', label: 'Kit', kit: { label: 'Keys', notes: range(128, (n) => ({ note: n, label: `${n} ${NOTE[n % 12]}${Math.floor(n / 12) - 1}` })) } }], columns: P.DRUM_COLUMNS.map((c) => ({ key: c.key, label: c.label, ...(c.help ? { help: c.help } : {}) })), param: (_m, col, n) => IMAGES.drums.keys[n][col] } }),
  memory('melody', '▥', 'The key and velocity ranges of the eight splits of a melody tone.'),
  memory('split', '▤', 'The key ranges and levels of the sixteen splits of a split wave.'),
  memory('wave', '∿', 'The original key and the tuning of a wave.'),
];

// ------------------------------------------------------------------ the parts as they sound now
const states = new WeakMap(), none = {}, stateOf = (ctx) => { const k = ctx?.data ?? none; if (!states.has(k)) states.set(k, MIX.newState()); return states.get(k); };
const follow = 'What you change on the unit shows here; what you change here plays at once. The unit has no request for these settings, so the page starts with common values.';
const parts = {
  key: 'parts', page: 'Parts', icon: '▥', label: 'Parts', size: MIX.SIZE, cols: 4, init: MIX.init, params: MIX.PARAMS, name: () => '', generator: false, note: follow,
  sections: [{ key: 'all', label: 'All parts' }, { key: 'main', label: 'Master and effects' }, ...range(MIX.PARTS, (i) => ({ key: `p${i}`, label: MIX.partName(i) }))], groupInfo: { Sound: { note: 'Moves the tone\'s own values. The middle leaves them.', envelope: false } },
  multi: { tab: 'all', label: 'Parts', count: MIX.PARTS, section: (i) => `p${i}`, partLabel: MIX.partName, columns: [{ label: 'On', params: ['Part on'], role: 'on' }, { label: 'Tone', params: ['Tone'] }, { label: 'Bank', params: ['Bank MSB'] }, { label: 'Program', params: ['Program'] }, { label: 'Volume', params: ['Volume'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Chorus', params: ['Chorus send'] }, { label: 'Delay', params: ['Delay send'] }, { label: 'Reverb', params: ['Reverb send'] }], note: 'Zones 1 to 4 are the keyboard. Each part receives on the MIDI channel of its own number.' },
  receive: (raw, d, ctx) => MIX.take(raw, d, null, stateOf(ctx))?.parts ?? null, sendParam: (p, _v, d) => MIX.paramMsgs(p, d),
  sendAll: { label: 'Send all', memory: false, title: 'Every setting of this page, tones only where you chose one. Nothing is stored', build: MIX.allMsgs },
  actions: [{ label: 'Select stage setup...', title: 'The unit loads one of its stage setups', sends: true, run: async (api) => { const r = await api.form('Select stage setup', [{ key: 'n', label: 'Program number', type: 'select', value: '0', options: range(128, (n) => [String(n), String(n)]) }], 'Select'); if (!r) return false; await api.send(MIX.stage(0, Number(r.n))); return true; } }],
  ...partsTranslator,
};
const liveTone = {
  key: 'live', page: 'Live tone', icon: '◇', label: 'Live tone', size: MIX.LIVE_SIZE, cols: 4, init: MIX.liveInit, params: MIX.LIVE_PARAMS, name: () => '', mainlib: false, generator: false,
  note: 'Changes the tone a part plays now. The values shown are not read from the unit: each one goes out when you move it.',
  sections: [{ key: 'dsp', label: 'DSP effect' }, { key: 'hex', label: 'Hex Layers' }], groupInfo: { 'DSP effect': { note: 'What a value does depends on the DSP type of the tone: the Tone page has the names, in the same order. 0 to 127 covers the whole range of each.' }, 'All layers': { note: 'Heard while the part plays a Hex Layer tone.' } },
  target: { label: 'Part', options: () => range(MIX.PARTS, (i) => [i, MIX.partName(i)]), value: () => MIX.live.part, set: (v) => { MIX.live.part = Number(v); } },
  receive: (raw, d, ctx) => MIX.take(raw, MIX.init(), d, stateOf(ctx))?.live ?? null, sendParam: (p, _v, d) => MIX.liveMsgs(p, d),
};

// ------------------------------------------------------------------ files
const settingOf = (raw) => { const m = X.readParam(raw), key = m && m.cmd === CMD.set && m.mem === USER ? P.keyOfCat(m.cat) : null; return key && P.take(IMAGES[key], new Uint8Array(IMAGES[key].size), raw, m.number) ? { ...m, key } : null; };
/** The sets in a list of messages: [{key, number, data, raws}]. A set needs half of its settings at least. */
function soundsIn(msgs) {
  const groups = new Map();
  for (const raw of msgs) { const m = settingOf(raw); if (!m) continue; const id = `${m.key}:${m.number}`; if (!groups.has(id)) groups.set(id, { key: m.key, number: m.number, raws: [], data: IMAGES[m.key].init() }); const g = groups.get(id); g.raws.push(raw); P.take(IMAGES[m.key], g.data, raw, m.number); }
  return [...groups.values()].filter((g) => 2 * g.raws.length >= P.ask(IMAGES[g.key], 0).length);
}
const places = (msgs) => [...new Map(msgs.map(settingOf).filter(Boolean).map((m) => [`${m.key}:${m.number}`, m])).values()];
/** What a store or a file replaces goes into the library first. */
const saved = new Set();
async function beforeWrite(api, msgs) {
  const todo = places(msgs).filter((m) => !saved.has(`${m.key}:${m.number}`)), out = []; if (!todo.length || !api.g?.host?.library?.put) return true;
  try { for (const m of todo) out.push(...P.write(IMAGES[m.key], await readImage(api, IMAGES[m.key], `${labelOf(m.key, m.number)} for a copy`, { mem: USER, number: m.number }), m.number)); } catch (err) {
    if (err?.cancelled) throw err; if (!(await api.confirm('Store without a copy?', `${err.message} What is in the memory will be lost.`, 'Store without a copy'))) return false;
  }
  if (!out.length) return true; const label = todo.length === 1 ? labelOf(todo[0].key, todo[0].number) : `${todo.length} places`;
  await api.g.host.library.put({ device: api.g.entry.id, name: `Backup of ${label} before a store`, kind: 'sysex', bytes: Uint8Array.from(out.flatMap((m) => [...m])), notes: `What the store replaced. Send it to put it back.` });
  todo.forEach((m) => saved.add(`${m.key}:${m.number}`)); api.g.emit?.('library'); return true;
}
const describe = (raw) => {
  if (raw[0] !== 0xf0) return null; if (MIX.isSystem(raw)) return raw[4] === 5 ? `${raw[9] === 1 ? 'Reverb' : 'Chorus'} setting` : 'Master setting';
  const m = X.parse(raw); if (!m) return null; const p = X.readParam(raw), k = P.keyOfCat(m.cat);
  return p && k ? `MZ-X ${p.cmd === CMD.ask ? 'asks ' : ''}${labelOf(k, p.number)}, setting ${p.param}` : refusal(raw) ? `MZ-X ${refusal(raw)}` : 'MZ-X message';
};

const def = {
  fromDocs: true, unitName: NAME, deviceIds: ['casio-mz-x500'],
  coverage: 'Edits the 16 parts, the system effects and the tone of a part live. Reads, edits and stores the tones, Hex Layers, drum kits, splits and waves of the user memory by number. Waves, drum instruments, songs, rhythms and stage setups have no message. Made from Casio\'s MIDI Implementation, not checked on a unit.',
  noDump: `The ${NAME} document has no whole dump and does not say how many places the memory has. Read the numbers you need on their pages.`,
  sysex: { manufacturer: [0x44] }, deviceId: false, identity: false, minGap: 2, gapAfter: (b) => ((b[0] & 0xf0) === 0xc0 ? 300 : b[0] === 0xf0 ? 5 : 0),
  midiNotes: ['The unit takes no MIDI while its display shows "Please Wait ...".', 'Every setting of the user memory is a message of its own: F0 44 17 02 7F 01 ... F7, the same model bytes as the PX-5S.'],
  describe, refusal, isOwn: (raw) => !!X.parse(raw) || MIX.isSystem(raw), isRequest: (raw) => X.parse(raw)?.cmd === CMD.ask, recognise: (raw) => !!settingOf(raw),
  libraryItems: (msgs) => soundsIn(msgs).map((s, i) => { const o = objects.find((x) => x.key === s.key); return { key: String(i), label: labelOf(s.key, s.number), name: o.name(s.data), object: s.key, data: s.data, msgs: s.raws }; }),
  skipOnSend: (raw) => (raw[0] !== 0xf0 || settingOf(raw) || MIX.isSystem(raw) ? null : X.parse(raw)?.cmd === CMD.ask ? 'request' : 'message the editor does not know'),
  sendQuestion: (msgs) => { const l = places(msgs); return l.length ? `This writes ${l.length === 1 ? labelOf(l[0].key, l[0].number) : `${l.length} places`} in the user memory of the ${NAME}${l.length === 1 ? '' : `, ${l.slice(0, 4).map((m) => labelOf(m.key, m.number)).join(', ')}${l.length > 4 ? ' and more' : ''}`}. What is there now is replaced.` : null; },
  beforeWrite, simulate, objects: [parts, liveTone, ...objects],
};
export default def;
export const _test = { P, MIX, soundsIn };
