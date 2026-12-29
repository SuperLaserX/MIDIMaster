// Casio Privia PX-5S (2013): the stage setup, tone, Hex Layer tone and drum kit that sound now, the settings, and a copy of
// the whole user memory. From the maker's MIDI Implementation and tutorial alone (fromDocs): docs/devices/casio-px-5s.md.
// Settings and messages: casio-px-5s-params.js, casio-codec.js.

import { CMD, SESSION } from './casio-codec.js';
import * as D from './casio-px-5s-data.js';
import * as P from './casio-px-5s-params.js';
import { simulate } from './casio-px-5s-sim.js';
import { toneTranslator, stageTranslator } from './casio-px-5s-translate.js';
import { sleep } from '../../core/bits.js';

const { X, CAT, MEM } = P;
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const place = (v) => `${Math.floor(v / 10)}-${v % 10}`;
const list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o);

// ---------------------------------------------------------------- reading the sound that plays now
let reading = 0;
/** Reads every place of an image, one request at a time. A place the unit does not answer keeps its starting value. */
async function readImage(api, im, number, label) {
  const { client } = api.g, d = im.init(), asks = P.askAll(im, number), silent = new Set(); let got = 0, missed = 0, shown = -1;
  reading++;
  try {
    for (const [i, a] of asks.entries()) {
      const what = `${a.r.cat}:${a.r.param}`; if (silent.has(what)) { missed++; continue; }
      const pct = Math.floor((20 * i) / asks.length) * 5; if (pct !== shown) { shown = pct; api.g.setBusy?.(1, `Reading ${label}: ${pct}%`); }
      const mine = (raw) => { const m = X.readParam(raw); return !!m && m.cmd === CMD.set && m.cat === a.r.cat && m.param === a.r.param && m.number === number && m.index === a.index && m.blocks[0] === (a.r.blocks[0] ?? 0) && m.blocks[1] === (a.r.blocks[1] ?? 0); };
      let ok = false;
      for (let turn = 0; turn < 2 && !ok; turn++) {
        try {
          const r = await client.request(a.bytes, { match: (_m, raw) => mine(raw) || (X.parse(raw)?.cmd === CMD.error && X.parse(raw).code > 0) || X.parse(raw)?.cmd === CMD.reject, timeout: got ? 600 : 1500 });
          const raw = r.raw ?? r; if (!mine(raw)) break; // refused: no second try
          ok = P.take(im, d, raw, number);
        } catch (err) { if (err?.cancelled || (!got && turn)) throw err; }
      }
      if (ok) got++; else { missed++; silent.add(what); }
    }
  } finally { reading--; api.g.setBusy?.(0); }
  if (!got) throw new Error('The PX-5S refused every setting.');
  if (missed) api.toast?.(`The PX-5S did not send ${missed} of the ${asks.length} values. They show a starting value.`, 'warn', 8000);
  return d;
}
/** The name of a stored set: the unit is told which one, then asked. */
async function storedName(api, cat, number) {
  const { client } = api.g, sys = { cat: CAT.system, mem: MEM.now }; let t = '';
  for (const [param, v, bits] of [[0xa7, cat, 7], [0xa8, MEM.user, 7], [0xa9, number, 14]]) client.send(X.setParam({ ...sys, param }, v, bits));
  for (const index of [0, 8]) {
    const r = await client.request(X.askParam({ ...sys, param: 0xb1, index }, 8), { match: (_m, raw) => { const m = X.readParam(raw); return !!m && m.cmd === CMD.set && m.cat === CAT.system && m.param === 0xb1 && m.index === index; }, timeout: 1500 });
    t += String.fromCharCode(...X.readParam(r.raw ?? r).values(8));
  }
  return t.replace(/[^ -~]/g, ' ').trim();
}
const scan = (cat, first, count) => async (api, _b, onName) => { for (let i = 0; i < count; i++) onName(i, await storedName(api, cat, first + i)); };

// ---------------------------------------------------------------- tones
/** The app's own note in a file: the tone a sound starts from, which no message of the unit carries. It never leaves for a unit. */
const MARK = [0xf0, 0x7d, 0x50, 0x58, 0x35];
const markOf = (d) => { const b = P.baseOf(d); return b ? [Uint8Array.from([...MARK, P.GROUPS.indexOf(b.group), b.n >> 7, b.n & 127, 0xf7])] : []; };
const readMark = (raw) => (raw?.length === 9 && MARK.every((v, i) => raw[i] === v) && raw[5] < P.GROUPS.length ? { group: P.GROUPS[raw[5]], n: 128 * raw[6] + raw[7] } : null);
const zone = { melody: 0, hex: 0, drums: 0 };
const FIRST = { hex: P.GROUPS[7], drums: P.GROUPS[6] };
/** A whole tone to a zone: its starting tone (a Hex Layer or a drum kit needs one of its kind on), then every setting. */
function toneMessages(kind, d, z = zone[kind]) {
  const b = P.baseOf(d) ?? (FIRST[kind] ? { group: FIRST[kind], n: 0 } : null);
  return [...(b ? P.selectTone(b.group, b.n, z) : []), ...P.writeAll(P.TONES[kind], d, z)];
}
const KIND = {
  melody: { label: 'Tone', page: 'Tone', icon: '◆', zones: [0, 1, 2, 3], note: 'A tone as the unit has it, with changes. Its waves cannot be changed.', sections: [{ key: 'tone', label: 'Tone' }, { key: 'sound', label: 'Filter and envelopes' }, { key: 'lfo', label: 'LFOs' }, { key: 'effect', label: 'Effect' }] },
  hex: { label: 'Hex Layer tone', page: 'Hex Layer', icon: '⇶', zones: [0, 1], note: 'Six waves at once, on zones 1 and 2.', sections: [{ key: 'tone', label: 'Tone' }, ...range(P.LAYERS, (b) => ({ key: `l${b}`, label: `Layer ${b + 1}` })), { key: 'lfo', label: 'LFOs' }, { key: 'effect', label: 'Effect' }] },
  drums: { label: 'Drum kit', page: 'Drum kit', icon: '◍', zones: [0], note: 'On zone 1. The unit sends 4000 values, one at a time: about two minutes on the MIDI sockets.', sections: [{ key: 'keys', label: 'Keys' }, { key: 'tone', label: 'Tone' }, { key: 'effect', label: 'Effect' }] },
};
const demoTone = (kind) => { const im = P.TONES[kind], d = im.init(); im.nameField.set(d, 'Init'); return d; };
function toneObject(kind) {
  const k = KIND[kind], im = P.TONES[kind], tr = toneTranslator(kind), groups = P.GROUPS.filter((g) => g.kind === kind), of = (b) => P.GROUPS[b % 100], user = (b) => b >= 100, first = (b) => (user(b) ? of(b).user[0] : 0);
  im.number = () => zone[kind];
  const nameOf = (d) => im.nameField.get(d).trim();
  return {
    key: kind, page: k.page, icon: k.icon, label: k.label, size: im.size, init: () => demoTone(kind), params: im.params, sections: k.sections, groupInfo: { ...im.info, ...(kind === 'drums' ? { Keys: { note: 'Filter, amp and pitch values are changes of the instrument\'s own.' } } : {}) }, cols: 2, note: k.note,
    name: nameOf, setName: (d, n) => im.nameField.set(d, n), nameField: im.nameField, namesFrom: [kind],
    ...(k.zones.length > 1 ? { target: { label: 'Zone', options: () => k.zones.map((z) => [z, `Zone ${z + 1}`]), value: () => zone[kind], set: (v) => { zone[kind] = Number(v); } } } : {}),
    fetch: (api) => readImage(api, im, zone[kind], k.label.toLowerCase()), fetchOnOpen: false,
    receive: (raw, data) => { if (reading) return null; const d = Uint8Array.from(data); return P.take(im, d, raw, zone[kind]) ? d : null; },
    // a new starting tone, then the settings of the page; a new effect type, then a question for the values the unit gives it
    sendParam: (p, _v, d) => (p.isBase ? (P.baseOf(d) ? toneMessages(kind, d) : []) : p.isType ? [P.writeOne(p, d, zone[kind]), ...P.askAll({ runs: [im.dsp.values] }, zone[kind]).map((a) => a.bytes)] : P.writeOne(p, d, zone[kind])),
    sendAll: { label: 'Send to unit', memory: false, title: `Put this ${k.label.toLowerCase()} on the zone. Nothing is stored: press WRITE on the unit to keep it`, build: (d) => toneMessages(kind, d) },
    toSyx: (d) => [...markOf(d), ...P.writeAll(im, d, 0)], fromSyx: (msgs) => soundsIn(msgs).find((x) => x.key === kind)?.data ?? null,
    actions: [{ label: 'Init', title: 'A plain sound to start from', sends: true, run: (api) => { const d = demoTone(kind); api.setData(d); api.send(toneMessages(kind, d)); return true; } }],
    ...(kind === 'drums' ? { kit: {
      section: 'keys', label: 'Keys', channel: () => zone.drums, playTitle: 'The kit has to be on zone 1',
      maps: (d) => { const notes = range(128, (n) => ({ note: n, label: P.drumOf(d, n) })).filter((x) => x.label && x.label !== 'Blank Inst'); return [{ key: 'kit', label: nameOf(d), kit: notes.length ? { label: nameOf(d), notes } : null }]; },
      columns: P.DRUM_COLUMNS.map((c) => ({ key: c.key, label: c.label, ...(c.help ? { help: c.help } : {}) })), param: (_m, col, n) => im.keys[n][col],
    } } : {}),
    slots: {
      label: 'Tones', banks: [...groups.map((g) => [P.GROUPS.indexOf(g), `${g.label}, built in`]), ...groups.map((g) => [100 + P.GROUPS.indexOf(g), `${g.label}, user`])], count: (b) => (user(b) ? of(b).user[1] : D.TONES[of(b).msb].length),
      slotLabel: (b, i) => P.placeName(of(b), first(b) + i), name: nameOf, writable: () => false, names: (b) => (user(b) ? null : D.TONES[of(b).msb]),
      recall: (b, i) => P.selectTone(of(b), first(b) + i, zone[kind]),
      scanBank: (api, b, onName) => scan(CAT.tone, of(b).first, of(b).user[1])(api, b, onName),
      fetch: async (api, b, i) => { api.send(P.selectTone(of(b), first(b) + i, zone[kind])); await sleep(api.g.demo ? 0 : 400); return P.setBase(await readImage(api, im, zone[kind], k.label.toLowerCase()), of(b), first(b) + i); },
    },
    toCommon: tr.toCommon, fromCommon: tr.fromCommon, generator: { exclude: ['base', ...(kind === 'drums' ? ['Keys'] : [])] },
  };
}
const tones = ['melody', 'hex', 'drums'].map(toneObject);

// ---------------------------------------------------------------- stage setups
const selectStage = (n) => X.setParam({ cat: CAT.setup, mem: MEM.now, param: 0 }, n, 8);
const initStage = () => P.STAGE.nameField.set(P.STAGE.init(), 'Init');
const stageName = (d) => P.STAGE.nameField.get(d).trim();
const stage = {
  key: 'stage', page: 'Stage setup', icon: '◫', label: 'Stage setup', size: P.STAGE.size, init: initStage, params: P.STAGE.params, cols: 2, groupInfo: { ...P.STAGE.info, 'Keyboard zone': { note: 'Where the keyboard plays this zone.' } },
  sections: [{ key: 'parts', label: 'Parts' }, ...P.PARTS.map((label, i) => ({ key: `p${i}`, label })), { key: 'ctl', label: 'Controllers' }, { key: 'fx', label: 'Effects' }, { key: 'common', label: 'Common' }],
  note: 'Changes are heard at once. Press WRITE on the unit to keep them.', name: stageName, setName: (d, n) => P.STAGE.nameField.set(d, n), nameField: P.STAGE.nameField,
  multi: {
    tab: 'parts', label: 'Parts', count: 16, section: (i) => `p${i}`, partLabel: (i) => P.PARTS[i], channels: range(16, (c) => [c, String(c + 1)]),
    columns: [{ label: 'On', params: ['Part on'], role: 'on' }, { label: 'Send channel', params: ['Send channel'], role: 'channel' }, { label: 'Volume', params: ['Volume'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Chorus', params: ['Chorus send'] }, { label: 'Delay', params: ['Delay send'] }, { label: 'Reverb', params: ['Reverb send'] }],
    note: 'The keyboard plays zones 1 to 4. Each part receives on the MIDI channel of its own number.',
  },
  fetch: (api) => readImage(api, P.STAGE, 0, 'stage setup'), autoLoad: false, fetchOnOpen: false,
  receive: (raw, data) => { if (reading) return null; const d = Uint8Array.from(data); return P.take(P.STAGE, d, raw) ? d : null; },
  sendParam: (p, _v, d) => P.writeOne(p, d),
  sendAll: { label: 'Send to unit', memory: false, title: 'Put this stage setup on the unit now. Nothing is stored: press WRITE on the unit to keep it', build: (d) => P.writeAll(P.STAGE, d) },
  toSyx: (d) => P.writeAll(P.STAGE, d), fromSyx: (msgs) => soundsIn(msgs).find((x) => x.key === 'stage')?.data ?? null,
  actions: [{ label: 'Init', title: 'A plain stage setup to start from', sends: true, run: (api) => { const d = initStage(); api.setData(d); api.send(P.writeAll(P.STAGE, d)); return true; } }],
  slots: {
    label: 'Stage setups', banks: [[0, 'Stage setups']], count: 100, slotLabel: (_b, i) => place(i), name: stageName, writable: () => false,
    recall: (_b, i) => selectStage(i), scanBank: scan(CAT.stage, 0, 100),
    fetch: async (api, _b, i) => { api.send(selectStage(i)); await sleep(api.g.demo ? 0 : 600); return readImage(api, P.STAGE, 0, 'stage setup'); },
  },
  toCommon: stageTranslator.toCommon, fromCommon: stageTranslator.fromCommon,
};

const setup = {
  key: 'setup', page: 'Settings', icon: '⚙', label: 'Settings', size: P.SETUP.size, init: () => P.SETUP.init(), params: P.SETUP.params, groupInfo: P.SETUP.info, mainlib: false, autoLoad: true, cols: 3,
  fetch: (api) => readImage(api, P.SETUP, 0, 'settings'), sendParam: (p, _v, d) => P.writeOne(p, d),
  receive: (raw, data) => { if (reading) return null; const d = Uint8Array.from(data); return P.take(P.SETUP, d, raw) ? d : null; },
  sendAll: { label: 'Send to unit', title: 'Send every setting on this page', build: (d) => P.writeAll(P.SETUP, d) },
  toSyx: (d) => P.writeAll(P.SETUP, d), fromSyx: (msgs) => soundsIn(msgs).find((x) => x.key === 'setup')?.data ?? null,
};

// ---------------------------------------------------------------- files and the stored memory
const IMAGES = { stage: P.STAGE, setup: P.SETUP, ...P.TONES };
const familyOf = (cat) => (cat === CAT.stage ? 'stage' : cat === CAT.setup ? 'setup' : [CAT.tone, CAT.hex, CAT.drums].includes(cat) ? 'tone' : null);
/** The sounds in a list of single settings: [{key, data, number, base, raws}]. A sound needs half of its settings at least. */
function soundsIn(msgs) {
  const groups = []; let cur = null;
  const open = (family, number) => { cur = { family, number, seen: new Set(), raws: [], cats: new Set(), base: null }; groups.push(cur); };
  for (const raw of msgs) {
    const b = readMark(raw); if (b) { open('tone', null); cur.base = b; continue; }
    const m = X.readParam(raw), family = m && m.cmd === CMD.set && m.mem === MEM.now ? familyOf(m.cat) : null; if (!family) continue;
    const at = `${m.cat}:${m.param}:${m.blocks}:${m.index}`;
    if (!cur || cur.family !== family || cur.seen.has(at) || (cur.number !== null && cur.number !== m.number)) open(family, m.number);
    cur.number = m.number; cur.seen.add(at); cur.cats.add(m.cat); cur.raws.push(raw);
  }
  return groups.flatMap((g) => {
    const key = g.family !== 'tone' ? g.family : g.cats.has(CAT.hex) ? 'hex' : g.cats.has(CAT.drums) ? 'drums' : 'melody', im = IMAGES[key], d = im.init();
    const n = g.raws.filter((raw) => P.take(im, d, raw)).length; if (2 * n < P.askAll(im).length) return [];
    if (g.base?.group.kind === key) P.setBase(d, g.base.group, g.base.n);
    return [{ key, data: d }];
  });
}
/** The sets of the user memory: category, how many, and what they are. */
const STORED = [
  { cat: CAT.stage, count: 100, one: 'Stage setup', entry: 'Stage setups', label: place },
  { cat: CAT.tone, count: 350, one: 'Tone', entry: 'Tones', label: (n) => { const t = P.toneAt(n); return P.placeName(t.group, t.n); } },
  { cat: CAT.hex, count: 150, one: 'Hex Layer', entry: 'Hex Layers', label: (n) => `U${String(n + 50).padStart(3, '0')}` },
  { cat: CAT.drums, count: 20, one: 'Drum kit', entry: 'Drum kits', label: (n) => `U${n + 20}` },
  { cat: CAT.arpeggio, count: 100, one: 'Arpeggio', entry: 'Arpeggios', label: (n) => `U${n + 100}` },
  { cat: CAT.phrase, count: 1000, one: 'Phrase', entry: 'Phrases', label: (n) => `U${String(n).padStart(3, '0')}` },
  { cat: CAT.song, count: 10, one: 'Song', entry: 'Songs', label: (n) => `U${n}` },
];
const storedAs = (s) => { const k = s.mem === MEM.user && STORED.find((x) => x.cat === s.cat && s.number < x.count); return k ? `${k.one} ${k.label(s.number)}` : null; };
const goodSets = (msgs) => X.sets(msgs.filter((m) => X.parse(m))).filter((s) => s.complete && s.good && s.data.length && storedAs(s));
function libraryItems(msgs) {
  const out = [], add = (x) => out.push({ key: String(out.length), ...x });
  for (const s of soundsIn(msgs)) { const o = def.objects.find((x) => x.key === s.key); add({ label: o.label, name: s.key === 'setup' ? 'Settings' : o.name(s.data), object: s.key, data: s.data, msgs: o.toSyx(s.data) }); }
  for (const s of goodSets(msgs)) add({ label: storedAs(s), name: '', msgs: s.raws });
  return out;
}
/** What a file leaves the app as: the starting tone as bank and program, stored sets one way in sessions of their own. */
function tidySend(msgs) {
  const out = []; let run = [];
  const flush = () => { for (const s of goodSets(run)) out.push(...X.writeSet(s.cat, s.mem, s.number, s.data)); run = []; };
  for (const [i, raw] of msgs.entries()) {
    const m = X.parse(raw), b = readMark(raw);
    if (b) { flush(); const next = X.readParam(msgs[i + 1] ?? []); out.push(...P.selectTone(b.group, b.n, next?.number ?? 0)); } else if (!m || m.cmd === CMD.set) { flush(); out.push(raw); } else run.push(raw);
  }
  flush();
  return out;
}
function skipOnSend(raw) {
  if (readMark(raw)) return null;
  const m = X.parse(raw); if (!m) return 'message the editor does not know';
  if (m.cmd === CMD.set) return m.mem === MEM.now && familyOf(m.cat) ? null : 'setting the editor does not know';
  return [CMD.data, CMD.bulk, CMD.setEnd, CMD.session, CMD.end].includes(m.cmd) ? null : 'answer or request';
}
/** Asked before stored sets go out: they replace what the unit's memory holds. */
function sendQuestion(msgs) {
  const l = goodSets(msgs.filter((m) => m[0] === 0xf0)); if (!l.length) return null;
  return { text: `This writes ${l.length === 1 ? storedAs(l[0]) : `${l.length} places`} in the user memory of the PX-5S${l.length === 1 ? '' : `, ${storedAs(l[0])} to ${storedAs(l.at(-1))}`}. What is there now is replaced. Do not switch the unit off while it writes.`, dumpFirst: true };
}
/** The unit's own no: an error message or a rejection. */
const refusal = (raw) => { const m = X.parse(raw); return m?.cmd === CMD.reject ? 'refused' : m?.cmd === CMD.error && m.code ? (['', 'wrong format', 'damaged data'][m.code] ?? `error ${m.code}`) : null; };
const dumpSet = (k, n) => ({ entry: k.entry, group: k.entry, label: `${k.one} ${k.label(n)}`, bytes: () => [X.endSession(), X.session(SESSION.sendHandshake), X.askBulk(k.cat, MEM.user, n)], timeout: 1500, quiet: 2500, seconds: 0.5, ...(k.cat === CAT.phrase ? { silentOk: true, end: (raw) => !!refusal(raw) } : {}),
  accept: (raw) => { const m = X.parse(raw); return !!m && (m.cmd === CMD.bulk || m.cmd === CMD.setEnd) && m.cat === k.cat && m.mem === MEM.user && m.number === n; }, expect: (l) => l.length > 0 && X.parse(l.at(-1)).cmd === CMD.setEnd });
const dumpImage = (label, im) => ({ entry: 'Settings', group: 'Settings', label, bytes: () => P.askAll(im).map((a) => a.bytes), timeout: 2000, quiet: 1500, seconds: 3,
  accept: (raw) => { const m = X.readParam(raw); return !!m && m.cmd === CMD.set && m.mem === MEM.now && m.cat === CAT.setup; }, expect: P.askAll(im).length });

const NAMES = { [CAT.system]: 'system information', [CAT.setup]: 'settings', ...Object.fromEntries(STORED.map((k) => [k.cat, k.one.toLowerCase()])) };
function describe(raw) {
  const b = readMark(raw); if (b) return `starts from ${P.placeName(b.group, b.n)} (a note of this app)`;
  const m = X.parse(raw); if (!m) return null;
  const what = () => (m.mem === MEM.now ? `${NAMES[m.cat] ?? `category ${m.cat}`}${m.cat === CAT.tone || m.cat === CAT.hex ? `, zone ${m.number + 1}` : ''}` : storedAs(m) ?? `category ${m.cat}, area ${m.mem}, number ${m.number}`);
  const t = { [CMD.ask]: () => `asks setting ${X.readParam(raw)?.param ?? ''} of ${what()}`, [CMD.set]: () => `setting ${X.readParam(raw)?.param ?? ''} of ${what()}`, [CMD.request]: () => `request ${what()}`, [CMD.askBulk]: () => `request ${what()}`, [CMD.data]: () => `${what()}, ${m.data?.length ?? 0} bytes${m.crc === false ? ' (damaged)' : ''}`,
    [CMD.session]: () => (m.code & 1 ? 'opens a session: data to the unit' : 'opens a session: data from the unit'), [CMD.ack]: () => 'received', [CMD.reject]: () => 'refused', [CMD.setEnd]: () => `end of ${what()}`, [CMD.end]: () => 'ends the session', [CMD.error]: () => `error: ${['no answer in time', 'wrong format', 'damaged data'][m.code] ?? m.code}`, [CMD.wait]: () => 'busy' };
  t[CMD.bulk] = t[CMD.data];
  return `PX-5S ${t[m.cmd]?.() ?? 'message'}`;
}
/** The pause after a message. 20 ms between packets is the document's; the others are estimates. */
function gapAfter(raw) {
  if ((raw[0] & 0xf0) === 0xc0) return 300; // a tone is loaded
  const m = X.parse(raw); if (!m) return 0;
  if (m.cmd === CMD.session || m.cmd === CMD.setEnd) return 40;
  if (m.cmd === CMD.data) return 25;
  if (m.cmd === CMD.end) return m.mem === MEM.user && m.cat ? 1500 : 30;
  if (m.cmd !== CMD.set) return 0;
  const p = X.readParam(raw); if (!p) return 3;
  return p.cat === CAT.setup && p.param === 0 ? 500 : p.cat === CAT.stage && p.param === 0xe1 ? 200 : p.cat === CAT.tone && p.param === 0x4e ? 80 : 3;
}
const own = (raw) => !!X.parse(raw) || !!readMark(raw);

const SYS = 'SYS SETTING, then MIDI';
const def = {
  fromDocs: true,
  coverage: 'Edits the stage setup with its 16 parts, and the tone, Hex Layer tone or drum kit of a zone, as they sound now; press WRITE on the unit to keep a change. Reads and writes the whole user memory as a copy. Built from Casio\'s MIDI Implementation, not checked with a unit.',
  sysex: { manufacturer: [0x44] }, deviceId: false, identity: false, minGap: 2,
  gapAfter, answer: X.answer, simulate,
  unitSetup: [
    { name: 'MIDI In Enable', value: 'On', when: 'on the MIDI sockets', where: SYS, need: 'everything this editor reads and sends.', required: true },
    { name: 'USB In Enable', value: 'On', when: 'over USB', where: SYS, need: 'everything this editor reads and sends.', required: true },
    { name: 'MIDI Out Select', value: 'KEY', when: 'on the MIDI sockets', where: SYS, need: 'everything this editor reads.', required: true, more: 'With another choice the MIDI Out socket passes on what comes in, and the answers of the unit are lost.' },
    { name: 'USB Out Select', value: 'KEY', when: 'over USB', where: SYS, need: 'everything this editor reads.', required: true },
  ],
  describe, isOwn: own, isRequest: (raw) => [CMD.ask, CMD.request, CMD.askBulk].includes(X.parse(raw)?.cmd),
  recognise: (raw) => { if (readMark(raw)) return true; const m = X.parse(raw); return !!m && ([CMD.data, CMD.bulk, CMD.setEnd].includes(m.cmd) ? !!storedAs(m) : m.cmd === CMD.set && m.mem === MEM.now && !!familyOf(m.cat)); },
  refusal, libraryItems, tidySend, skipOnSend, sendQuestion,
  objects: [stage, ...tones, setup],
  fullDump: [...STORED.flatMap((k) => range(k.count, (n) => dumpSet(k, n))), dumpImage('Settings', P.SETUP)],
};
export default def;
