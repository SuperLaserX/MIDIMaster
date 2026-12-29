// Kawai XD-5 16-bit digital percussion synthesizer (1990), from its two manuals only (docs/devices/kawai-xd5.md). Singles, kits and output patches are read
// from the memory; a change goes out as one setting of the sound that plays; Store writes the whole sound.
import { toast } from '../../core/ui/dom.js';
import { charRange } from '../generic/namefield.js';
import * as X from './kawai-xd5-data.js';
import * as T from './kawai-xd5-translate.js';

const state = { kitCard: 0 }, wait = (ms) => new Promise((r) => { setTimeout(r, ms); }), upTo = (n) => Array.from({ length: n }, (_, i) => i), u8 = (d) => Uint8Array.from(d);
const P = { single: X.singleParams(), kit: X.kitParams(() => state.kitCard), output: X.outputParams() }, INIT = { single: X.initSingle, kit: X.initKit, output: X.initOutput }, NAMES = { single: 'Single', kit: 'Kit', output: 'Output patch' };
const REFUSED = { 0x41: 'refused the data', 0x42: 'did not store it: its memory is protected (WRITE, PROTECT)', 0x43: 'has no card in its slot' };
const read = (p, d) => (p.get ? p.get(d) : (d[p.offset] >> (p.shift ?? 0)) & (2 ** p.bits - 1));
const label = (object, card, i) => (object === 'single' ? X.slotText(card, i) : `${card ? 'E' : 'I'}${i + 1}`), textOf = (x) => `${NAMES[x.object]} ${label(x.object, x.card, x.slot)}`, nameOf = (x) => (x.object === 'output' ? '' : X.nameOf(x.data));

/** Every setting of a sound, one message each: it plays, and is not stored. The name goes with a single and a kit. */
const everySetting = (object, d, ctx) => [...(object === 'output' ? [] : upTo(10).map((i) => X.param({ num: (object === 'kit' ? 45 : 0) + i, sel: 0 }, d[i], ctx))), ...P[object].filter((p) => p.num !== undefined).map((p) => X.param(p, read(p, d), ctx))];
async function fetchOne(api, object, card, i) {
  try { return await api.request(X.request(object, card, i, api.ctx), (raw) => { const l = X.decode(raw); return l?.length === 1 && l[0].object === object && l[0].slot === i; }, (raw) => X.decode(raw)[0].data); } catch (e) {
    if (card && !e?.cancelled) throw new Error('No reply for the card: look at the display of the XD-5.'); throw e;
  }
}
const receive = (raw) => { const s = X.statusOf(raw); if (REFUSED[s]) toast(`The XD-5 ${REFUSED[s]}.`, 'warn', 7000); return null; };
const nameField = (object) => ({ length: 10, get: X.nameOf, set: X.putName, chars: charRange(32, 126), help: 'Ten characters: letters, digits, space and signs', send: (d, ctx, before) => upTo(10).filter((i) => !before || before[i] !== d[i]).map((i) => X.param({ num: (object === 'kit' ? 45 : 0) + i, sel: 0 }, d[i], ctx)) });
const kitByKey = new Map(P.kit.map((p) => [p.key, p]));

const make = (object, o) => ({
  key: object, label: NAMES[object], size: X.SIZES[object], init: INIT[object], params: P[object], receive, cols: 3,
  sendParam: (p, v, _d, ctx) => (p.num === undefined ? [] : X.param(p, v, ctx)),
  sendAll: { label: 'Send to XD-5', memory: false, title: 'All settings, one by one, to the sound that plays. Nothing is stored', build: (d, ctx) => everySetting(object, d, ctx) },
  toSyx: (d, ctx) => X.buildOne(object, d, 0, 0, ctx), fromSyx: (msgs) => { for (const m of msgs) { const x = X.decode(m)?.find((y) => y.object === object); if (x) return x.data; } return null; },
  slots: {
    label: `${NAMES[object]}${object === 'output' ? 'es' : 's'}`, banks: [[0, 'Internal'], [1, 'Card']], count: X.COUNTS[object], slotLabel: (card, i) => label(object, card, i), ...(object === 'output' ? { name: () => '' } : { name: X.nameOf, autoNames: [0] }),
    ...(object === 'output' ? {} : { scanBank: async (api, card, onName) => { for (const x of await api.request(X.requestBank(object, card, api.ctx), (raw) => { const l = X.decode(raw); return l?.length === X.COUNTS[object] && l[0].object === object; }, X.decode)) onName(x.slot, X.nameOf(x.data)); }, recall: (card, i, ctx) => X.select(object, card, i, ctx) }),
    fetch: async (api, card, i) => { const d = await fetchOne(api, object, card, i); if (object === 'kit') state.kitCard = card; if (object !== 'output') { api.send(X.select(object, card, i, api.ctx)); await wait(api.g?.demo ? 10 : 350); } return d; },
    store: (card, i, ctx, d) => X.buildOne(object, d, card, i, ctx),
    note: object === 'output' ? 'Edit reads the patch. Your changes work on the output patch of the sound that plays.' : 'Edit reads the sound and selects it on the XD-5.',
  },
  ...o,
});
const objects = [
  make('kit', {
    page: 'Kit', icon: '▦', name: X.nameOf, nameField: nameField('kit'), patchKinds: ['rhythm'], namesFrom: ['single'], sections: [{ key: 'keys', label: 'Keys' }, { key: 'common', label: 'Common' }],
    kit: {
      label: 'Keys', section: 'keys', octave: -2, columns: [{ key: 'single', label: 'Single', help: 'A single of the same memory as the kit' }, { key: 'level', label: 'Level', help: '0-100' }, { key: 'pitch', label: 'Pitch', help: 'The key of the single that sounds, while its Key track is on' }, { key: 'tune', label: 'Tune', help: '-50 to +50' }, { key: 'submix', label: 'Submix', help: 'The channel of the output patch' }],
      maps: (d) => [{ key: 'kit', label: 'A-1 to C7', title: 'The 88 keys of the kit', kit: { label: X.nameOf(d), title: X.nameOf(d), notes: upTo(X.KEYS).map((k) => ({ note: X.FIRST_KEY + k, label: X.slotText(state.kitCard, d[X.keyAt(k)] & 63) })) } }],
      param: (_m, col, note) => kitByKey.get(`k${note - X.FIRST_KEY}.${col}`), channel: (_m, g) => X.channel(g?.ctx), playTitle: 'Play the key on the XD-5',
    },
    note: 'Select a kit in the list to edit it. Changes are heard at once; Store keeps them.', toCommon: T.kitToCommon, fromCommon: T.kitFromCommon,
  }),
  make('single', {
    page: 'Single', icon: '◆', name: X.nameOf, nameField: nameField('single'), namesFrom: ['output'], sections: [{ key: 'common', label: 'Common' }, ...[1, 2, 3, 4].map((s) => ({ key: `s${s}`, label: `Source ${s}` })), { key: 'f1', label: 'Filter 1' }, { key: 'f2', label: 'Filter 2' }],
    note: 'Select a single in the list to edit it. Changes are heard at once; Store keeps them. Sources on counts after Store.', toCommon: T.singleToCommon, fromCommon: T.singleFromCommon,
  }),
  make('output', { page: 'Outputs', icon: '≋', name: () => '', cols: 1, mainlib: false, generator: false, note: 'Where the eight submix channels go: a place between the stereo outputs, or an individual output.' }),
];

// ------------------------------------------------------------------ dumps
const step = (object, card, seconds, o) => ({ label: `${X.COUNTS[object]} ${object === 'output' ? 'output patches' : `${object}s`}${card ? ' of the card' : ''}`, bytes: (ctx) => X.requestBank(object, card, ctx), accept: (raw) => { const l = X.decode(raw); return l?.length === X.COUNTS[object] && l[0].object === object && l[0].card === card; }, expect: 1, gap: 100, timeout: 2000 + 2000 * seconds, seconds, ...o });
const steps = (card, o) => [step('single', card, 2.2, o), step('kit', card, 2.6, o), step('output', card, 0.3, o)];

function simulate() {
  const single = (i) => { const d = X.initSingle(), w = (42 + i) % 116; X.putName(d, X.WAVES[w].slice(0, 10)); d[26] = w & 127; return d; };
  const mem = { single: upTo(64).map(single), kit: upTo(16).map((i) => X.putName(X.initKit(), `KIT ${i + 1}`)), output: upTo(16).map((i) => { const d = X.initOutput(); for (let c = 0; c < 8; c++) d[c] = i ? 7 + ((c * i) % 15) - 7 : 7; return d; }) };
  const now = { single: u8(mem.single[0]), kit: u8(mem.kit[0]), output: u8(mem.output[0]) }, st = { mem, now, protect: false }, answer = (code) => [[0xf0, 0x40, 0, code, 0, 6, 0xf7]];
  st.handle = (raw) => {
    if ((raw[0] & 0xf0) === 0xc0) { if (raw[1] < 64) now.single = u8(mem.single[raw[1]]); else if (raw[1] < 80) now.kit = u8(mem.kit[raw[1] - 64]); return []; }
    if (raw[0] !== 0xf0) return []; if (!X.isOwn(raw)) return null; const [fn, s1, s2] = [raw[3], raw[6], raw[7]], object = s1 & 1 ? 'output' : s2 & 64 ? 'kit' : 'single';
    if (fn <= 2 && s1 & 2) return []; // no card in the demo unit
    if (fn === 0) return [X.buildOne(object, mem[object][s2 & 63], 0, s2 & 63)]; if (fn === 1) return [X.buildBank(object, mem[object], 0)]; if (fn === 2) return [X.buildAll(mem, 0)];
    if (fn === 0x10) {
      const [n, v] = [s1, raw[8]]; if (n < 10) now.single[n] = v; else if (n >= 45 && n < 55) now.kit[n - 45] = v;
      else { const o = n < 45 ? 'single' : n < 62 ? 'kit' : 'output', p = P[o].find((x) => x.num === n && (x.key88 === undefined ? x.sel === s2 >> 1 : x.key88 === s2)); if (p) { const w = p.key88 === undefined ? ((s2 & 1) << 7) | v : v; if (p.set) p.set(now[o], w); else { const m = (2 ** p.bits - 1) << (p.shift ?? 0); now[o][p.offset] = (now[o][p.offset] & ~m) | (w << (p.shift ?? 0)); } } }
      return [];
    }
    if (fn >= 0x20 && fn <= 0x22) { const l = X.decode(raw); if (s1 & 2) return answer(0x43); if (st.protect) return answer(0x42); if (!l) return answer(0x41); for (const x of l) mem[x.object][x.slot] = u8(x.data); return answer(0x40); }
    return [];
  };
  return st;
}

const whole = (l) => (l.length === 1 ? `${textOf(l[0])}${nameOf(l[0]) ? `: ${nameOf(l[0])}` : ''}` : l.length > 64 ? 'Whole memory' : `${l.length} ${l[0].object === 'output' ? 'output patches' : `${l[0].object}s`}`);
export default {
  fromDocs: true,
  coverage: 'Edits the 64 singles, 16 kits and 16 output patches of the XD-5, live, and stores them, internal or on a card. Made from its manuals, not checked on a unit. The settings of the SYSTEM pages have no MIDI message.',
  sysex: { manufacturer: [0x40], deviceIdDefault: 0 }, identity: false, minGap: 5,
  // no times in the manual: those of the K4, its brother, whose program was run in an emulator
  gapAfter: (b) => ((b[0] & 0xf0) === 0xc0 ? 300 : !X.isOwn(b) ? 0 : b[3] === 0x10 ? 10 : b[3] === 0x22 ? 400 : b[3] === 0x21 ? 200 : b[3] === 0x20 ? 30 : 0),
  unitSetup: [
    { name: 'RCV EXCL', value: 'ON', where: 'SYSTEM, select RCV, then SYSTEM until RCV EXCL', need: 'everything this editor reads and sends.', required: true },
    { name: 'RCV CH', value: 'the device ID set here, plus 1', where: 'SYSTEM, select RCV, then SYSTEM until RCV CH', need: 'everything this editor reads and sends.', required: true, more: 'Device ID 0 is channel 1.' },
    { name: 'RCV PGM', value: 'ON', where: 'SYSTEM, select RCV, then SYSTEM until RCV PGM', need: 'the sound you select here to play there.', required: true },
    { name: 'INTERNAL PROTECT', value: 'OFF', where: 'WRITE until PROTECT, then -NO', need: 'Store, and sending banks to the memory.' },
  ],
  recognise: (raw) => X.decode(raw) !== null, isOwn: X.isOwn, isRequest: X.isRequest, simulate,
  describe: (raw) => { if (!X.isOwn(raw)) return null; const l = X.decode(raw); if (l) return whole(l); const s = X.statusOf(raw); return s ? { 0x40: 'Done', 0x41: 'Error', 0x42: 'Memory protected', 0x43: 'No card' }[s] : X.isRequest(raw) ? 'Dump request' : raw[3] === 0x10 ? `Setting ${raw[6]}` : raw[3] === 0x30 ? `${raw[6] ? 'Card' : 'Internal'} memory for program changes` : 'Not a whole dump'; },
  libraryItems: (msgs, ctx) => msgs.flatMap((m, i) => (X.decode(m) ?? []).map((x, k) => ({ key: `${i}:${k}`, label: textOf(x), name: nameOf(x), object: x.object, data: x.data, msgs: [X.buildOne(x.object, x.data, x.card, x.slot, ctx)] }))),
  sendQuestion: (msgs) => { const l = msgs.map(X.decode).filter(Boolean); return l.length ? { title: 'Replace in the memory of the XD-5', ok: 'Replace', text: `This replaces ${[...new Set(l.map(whole))].slice(0, 8).join(', ')}${l.length > 8 ? ' and more' : ''} on the XD-5.` } : null; },
  tidySend: (msgs, ctx) => msgs.map((m) => { if (!X.isOwn(m)) return m; const out = Array.from(m); out[2] = X.channel(ctx); return out; }),
  skipOnSend: (raw) => (!X.isOwn(raw) || (raw[3] >= 0x10 && (X.decode(raw) || raw[3] === 0x10 || raw[3] === 0x30)) ? null : 'a request, an answer or a damaged dump'),
  fullDump: [...steps(0), ...steps(1, { group: 'Card', optional: true, silentOk: true })],
  requests: [{ label: '64 singles', bytes: (ctx) => X.requestBank('single', 0, ctx) }, { label: '16 kits', bytes: (ctx) => X.requestBank('kit', 0, ctx) }, { label: '16 output patches', bytes: (ctx) => X.requestBank('output', 0, ctx) }],
  midiNotes: ['Program changes 0 to 63 choose a single, 64 to 79 a kit, 80 to 95 a kit of the card.', 'The kit plays the keys A-1 to C7, MIDI notes 21 to 108.'],
  objects, _test: { everySetting, state },
};
