// Casio MZ-2000: the mixer with its 32 parts, one part of the sound source, the drawbar organ tones, the 20 places of the effects, the
// effect macros, the drum sounds, and a copy of the whole setup. From the maker's MIDI Implementation alone (fromDocs):
// docs/devices/casio-mz-2000.md. Settings: casio-mz-params.js. Messages: casio-mz-codec.js.

import { CMD } from './casio-codec.js';
import { AREA, SYSTEM, lastPacket, system } from './casio-mz-codec.js';
import * as P from './casio-mz-params.js';
import { simulate } from './casio-mz-sim.js';
import { organTranslator } from './casio-ctk-translate.js';
import { mixerTranslator, partTranslator } from './casio-mz-translate.js';
import { sleep } from '../../core/bits.js';

const { X } = P, UNIT = 'MZ-2000';
const range = (n, f = (i) => i) => Array.from({ length: n }, (_, i) => f(i)), pad = (n, l = 2) => String(n).padStart(l, '0');
const now = { part: 16, organ: 0, fx: 0, macro: 0, drums: 4 }; // what each page shows

const MIX = P.mixer(), PARTS = range(32, P.part), LIVE = range(60, (n) => P.organ(128 + n)), STORED = range(40, P.organ), FX = P.effect(() => now.fx), MACROS = range(4, P.macro), DRUMS = P.DRUM_PLACES.map((x) => P.drums(x, () => P.DRUM_PLACES[now.drums]));
const runsOf = (im) => im.out ?? im.runs, reading = (im) => (im.out ? Object.assign(Object.create(im), { runs: im.out }) : im);
const { readImage: readAny, busy } = P.reader({ unit: UNIT, refusal }), readImage = (api, im, label) => readAny(api, reading(im), label);

/** list: the images a page can show, all with the same places; at(): the one it shows. */
function page(key, list, at, label, x) {
  const im = list[0], real = (p) => { const r = at().runs[im.runs.indexOf(p.run)]; return { ...p, run: r }; }, send = (d) => P.writeRuns(runsOf(at()), d);
  return {
    key, page: label, label, size: im.size, init: () => im.init(), params: im.params, groupInfo: im.info, cols: 2, autoLoad: false, fetchOnOpen: false, name: () => '',
    fetch: (api) => readImage(api, at(), label.toLowerCase()),
    receive: (raw, data) => { if (busy()) return null; const d = Uint8Array.from(data); return P.take(at(), d, raw) ? d : null; },
    sendParam: (p, _v, d) => (p.run ? P.writeOne(real(p), d) : []),
    sendAll: { label: 'Send to unit', memory: false, title: `Put this page on the ${UNIT} now. Nothing is stored`, build: send },
    toSyx: send, fromSyx: (msgs) => soundsIn(msgs).find((s) => s.key === key)?.data ?? null, ...x,
  };
}
const target = (label, key, titles) => ({ label, options: () => titles.map((t, i) => [i, t]), value: () => now[key], set: (v) => { now[key] = Number(v); } });

const sure = async (api, title, text, message) => { if (!(await api.confirm(title, text, 'Reset'))) return false; api.send(message); return true; };
const mixer = page('mixer', [MIX], () => MIX, 'Mixer', {
  icon: '▥', note: 'The parts and the effects as they are now. Reading takes about ten seconds.',
  sections: [{ key: 'parts', label: 'Parts' }, { key: 'master', label: 'Master and effects' }, { key: 'input', label: 'Audio input' }, ...range(32, (i) => ({ key: `p${i}`, label: P.partTitle(i) }))],
  multi: { tab: 'parts', label: 'Parts', count: 32, section: (i) => `p${i}`, partLabel: P.partTitle, note: 'Parts 17 to 32 play what comes over MIDI. Parts 1 to 16 are for the unit itself.',
    columns: [{ label: 'Channel', params: ['Channel'] }, { label: 'Plays', params: ['Plays'] }, { label: 'Bank', params: ['Bank'] }, { label: 'Tone', params: ['Tone'] }, { label: 'Line', params: ['Line'] }, { label: 'Level', params: ['Level'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Chorus', params: ['Chorus send'] }, { label: 'Reverb', params: ['Reverb send'] }] },
  // a new reverb or chorus type gives the settings beside it values of the unit's own: ask for them
  sendParam: (p, _v, d) => (p.macro ? [P.writeOne(p, d), ...P.macroAsks(MIX, p.macro)] : P.writeOne(p, d)), ...mixerTranslator(MIX, P.partTitle),
  actions: [
    { label: 'Clear the DSPs…', title: 'Take the effects out of the four DSPs', sends: true, run: (api) => sure(api, 'Clear the DSPs', 'It puts the effects and the DSP part of the mixer back to the start.', system(SYSTEM.clearDsp, 127)) },
    { label: 'Reset the sound…', title: 'Put the sound source, the mixer and the effects back to the start', sends: true, run: (api) => sure(api, 'Reset the sound', 'It puts the parts, the mixer and all effects back to the start.', system(SYSTEM.resetSound, 127)) },
  ],
});
const part = page('part', PARTS, () => PARTS[now.part], 'Part', { icon: '◆', note: 'How a part changes its tone and answers controllers. Choose its tone in the mixer.', target: target('Part', 'part', range(32, P.partTitle)), ...partTranslator(PARTS[0]) });

// ---------------------------------------------------------------- drawbar tones: 20 built in, 40 of the user
const TONES = [...range(20, (i) => `Built in ${pad(i)}`), ...range(40, (i) => `User ${pad(i)}`)];
/** Choose a drawbar tone with bank and program change: the unit copies it to where it sounds from. */
const choose = (b, i, ctx) => { const ch = ctx?.channel ?? 0; return [[0xb0 | ch, 0, b ? P.DRUM_BANKS.user : P.DRUM_BANKS.preset], [0xb0 | ch, 32, 0], [0xc0 | ch, i]]; };
const organ = page('organ', LIVE, () => LIVE[now.organ], 'Drawbar organ', {
  icon: '▣', note: 'Changes sound at once on a part that plays this tone. They are lost when a tone is chosen again: store them.', target: target('Tone', 'organ', TONES), ...organTranslator(LIVE[0], 8, 'casio-mz'),
  slots: {
    label: 'Drawbar tones', banks: [[0, 'Built in'], [1, 'User']], count: (b) => [20, 40][b], slotLabel: (_b, i) => pad(i), name: () => '', writable: (b) => b === 1, note: 'Drawbar tones have no names.', scannable: () => false,
    recall: (b, i, ctx) => { now.organ = 20 * b + i; return choose(b, i, ctx); },
    fetch: async (api, b, i) => { if (b) return readImage(api, STORED[i], 'the drawbar tone'); now.organ = i; api.send(choose(0, i, api.ctx ?? api.g.ctx)); await sleep(api.g.demo ? 0 : 200); return readImage(api, LIVE[i], 'the drawbar tone'); },
    store: (_b, i, _ctx, d) => P.writeRuns(STORED[i].runs, d),
  },
});

// ---------------------------------------------------------------- effects
const setFx = (d) => P.fxWrite(FX, d, now.fx);
const fx = page('fx', [FX], () => FX, 'Effects', {
  icon: '◎', mainlib: false, note: 'If a DSP has no room for an effect, the unit does not load it: set the other segments to None first.', target: target('Place', 'fx', P.FX_PLACES), name: (d) => FX.nameField.get(d).trim(), setName: (d, n) => FX.nameField.set(d, n), nameField: { ...FX.nameField, send: (d) => P.fxOne(FX, { run: FX.nameRun }, d, now.fx) },
  fetch: (api) => P.fxRead(readAny, api, FX, now.fx), receive: (raw, data) => { if (busy()) return null; const d = Uint8Array.from(data); return P.fxTake(FX, d, raw, now.fx) ? d : null; },
  sendParam: (p, _v, d) => {
    if (!p.select) return P.fxOne(FX, p, d, now.fx);
    if (p.run === FX.typeRun) P.put(d, FX.numRun, 0, 0);
    const type = P.fxType(FX, d); return [...P.fxSelect(type, P.stored(d, FX.numRun), now.fx), ...P.fxAsks(type, now.fx)]; // the preset's own values
  },
  sendAll: { label: 'Send to unit', memory: false, title: 'Load this effect into the place chosen above. Nothing is stored', build: setFx }, toSyx: setFx,
});
const macro = page('macro', MACROS, () => MACROS[now.macro], 'Effect macros', {
  icon: '⛓', mainlib: false, note: 'The effects of one DSP, and two controls that move their settings.', target: target('DSP', 'macro', range(4, P.dspTitle)), name: (d) => MACROS[0].nameField.get(d).trim(), setName: (d, n) => MACROS[0].nameField.set(d, n), nameField: { ...MACROS[0].nameField, send: (d) => MACROS[now.macro].nameField.send(d) },
  actions: [{ label: 'Load a preset…', title: 'Put one of the unit\'s own macros on this DSP', sends: true, run: async (api) => {
    const r = await api.form('Load a preset macro', [{ key: 'n', label: 'Number of the macro (0 to 127)', type: 'number', value: 0, min: 0, max: 127 }], 'Load', 'Casio\'s document does not list the presets. The page then shows the name.'); if (!r) return false;
    const n = Math.round(r.n); if (!(n >= 0 && n <= 127)) { api.toast('Type a number from 0 to 127.', 'warn'); return false; }
    api.send([P.macroSelect(now.macro, n), ...P.askAll(MACROS[now.macro]).map((a) => a.bytes)]); return true;
  } }],
});
const drums = page('drums', DRUMS, () => DRUMS[now.drums], 'Drum sounds', { icon: '◍', mainlib: false, note: 'Eight keys of a drum map. The mixer settings work when the part is set by "Each drum sound".', target: target('Keys', 'drums', P.DRUM_PLACES.map(P.drumTitle)) });
const objects = [mixer, part, organ, fx, macro, drums];

// ---------------------------------------------------------------- files and the whole setup
const IMAGES = [['mixer', [MIX]], ['part', PARTS], ['organ', [...LIVE, ...STORED]], ['macro', MACROS], ['drums', DRUMS]];
const PLACES = new Map(IMAGES.flatMap(([key, l]) => l.flatMap((im) => runsOf(im).map((r) => [`${r.cat}:${r.param}:${r.block}`, { key, im }]))));
const keyOf = (m) => `${m.cat}:${m.param}:${m.blocks[0]}`;
/** The page a single setting belongs to: {key, im} or {key: 'fx', place}. */
function settingOf(raw) {
  const m = X.readParam(raw); if (!m || m.cmd !== CMD.set) return null; const f = P.fxOf(raw); if (f) return f.place < P.FX_PLACES.length ? { ...f, key: 'fx', at: keyOf(m) } : null;
  const o = PLACES.get(keyOf(m)); return o ? { ...o, at: keyOf(m) } : null;
}
/** The pages in a list of messages: [{key, data, im, place}]. A page needs half of its settings at least, an effect its type. */
function soundsIn(msgs) {
  const groups = []; let cur = null;
  for (const raw of msgs) {
    const s = settingOf(raw); if (!s) continue;
    if (!cur || cur.key !== s.key || cur.im !== s.im || cur.place !== s.place || cur.seen.has(s.at)) { cur = { key: s.key, im: s.im, place: s.place, seen: new Set(), raws: [] }; groups.push(cur); }
    cur.seen.add(s.at); cur.raws.push(raw);
  }
  return groups.map((g) => {
    if (g.key === 'fx') { if (!g.raws.some((r) => P.fxOf(r).select === 0x99)) return null; const d = FX.init(); for (const r of g.raws) P.fxTake(FX, d, r, g.place); return { ...g, data: d }; }
    if (2 * g.seen.size < runsOf(g.im).length) return null; const d = g.im.init(); for (const r of g.raws) P.take(g.im, d, r); return { ...g, data: d };
  }).filter(Boolean);
}
const SETS = [{ cat: AREA.patch, block: 0, one: 'Whole setup', size: 700 }, ...range(4, (i) => ({ cat: AREA.macro, block: i << 7, one: `Effect macro of DSP ${i + 1}`, size: 90 }))];
const storedAs = (s) => SETS.find((k) => k.cat === s.cat && k.block === s.block)?.one ?? null, goodSets = (msgs) => X.sets(msgs.filter((m) => X.parse(m))).filter((s) => s.good && storedAs(s));
const isStoredTone = (raw) => { const m = X.readParam(raw); return m?.cmd === CMD.set && m.cat === AREA.organ && m.blocks[0] < 128; };
function libraryItems(msgs) {
  const out = [], add = (x) => out.push({ key: String(out.length), ...x });
  for (const s of soundsIn(msgs)) { const o = objects.find((x) => x.key === s.key), n = s.key === 'organ' ? s.im.block : 128; add({ label: n < 128 ? `User drawbar tone ${pad(n)}` : o.label, name: o.name(s.data), object: s.key, data: s.data, msgs: s.key === 'fx' ? P.fxWrite(FX, s.data, s.place) : P.writeRuns(runsOf(s.im), s.data) }); }
  for (const s of goodSets(msgs)) add({ label: storedAs(s), name: '', msgs: s.raws });
  return out;
}
/** What a file leaves the app as: settings as they are, each whole set as a handshake, so that the unit answers every packet. */
function tidySend(msgs) {
  const out = []; let run = []; const flush = () => { for (const s of goodSets(run)) out.push(...X.writeSet(s.cat, s.block, s.data)); run = []; };
  for (const raw of msgs) { if (X.parse(raw)?.cmd === CMD.bulk) run.push(raw); else { flush(); out.push(raw); } }
  flush(); return out;
}
function skipOnSend(raw) {
  const m = X.parse(raw); if (!m) return 'message the editor does not know';
  if (m.cmd === CMD.bulk) return storedAs(m) ? null : 'set the editor does not know';
  if (m.cmd !== CMD.set) return 'answer or request';
  if (m.system !== undefined) return Object.values(SYSTEM).includes(m.system) ? null : 'command the editor does not know';
  return settingOf(raw) || isMacroChoice(raw) ? null : 'setting the editor does not know';
}
const isMacroChoice = (raw) => { const m = X.readParam(raw); return m?.cat === AREA.patch && m.param === 0x9d; };
/** Asked before stored drawbar tones or a whole setup go out. */
function sendQuestion(msgs) {
  const l = msgs.filter((m) => m[0] === 0xf0), tones = new Set(l.filter(isStoredTone).map((m) => X.readParam(m).blocks[0])), sets = goodSets(l); if (!tones.size && !sets.length) return null;
  const what = [...(sets.length ? [`replaces ${sets.length === 1 ? `the ${storedAs(sets[0]).toLowerCase()}` : 'the setup'} the ${UNIT} uses now`] : []), ...(tones.size ? [`writes ${tones.size === 1 ? `user drawbar tone ${pad([...tones][0])}` : `${tones.size} user drawbar tones`}`] : [])];
  return { text: `This ${what.join(' and ')}. What is there now is lost.${sets.some((s) => s.open) ? ' The end of a set cannot be checked: its last packet is a full one.' : ''}`, dumpFirst: true };
}
const dumpSet = (k) => ({ entry: k.one, group: 'Setup', label: k.one, bytes: () => [X.askBulk(k.cat, k.block)], timeout: 3000, quiet: 1500, seconds: 3, accept: (raw) => { const m = X.parse(raw); return m?.cmd === CMD.bulk && m.cat === k.cat && m.block === k.block; }, expect: (l) => l.length > 0 && lastPacket(l.at(-1)) });
function dumpImage(im, label, entry, optional) {
  const asks = P.askAll(reading(im)).map((a) => a.bytes), mine = new Set(runsOf(im).map((r) => `${r.cat}:${r.param}:${r.block}`));
  return { entry, group: optional ?? entry, ...(optional ? { optional } : {}), label, bytes: () => asks, expect: asks.length, timeout: 2000, seconds: asks.length * 0.03, accept: (raw) => { const m = X.readParam(raw); return m?.cmd === CMD.set && mine.has(keyOf(m)); } };
}

function describe(raw) {
  const m = X.parse(raw); if (!m) return null;
  if (m.system !== undefined) return `${UNIT} command: ${{ [SYSTEM.midiSetup]: m.value ? 'takes back its MIDI settings' : 'keeps its MIDI settings aside', [SYSTEM.resetSound]: 'resets the sound source', [SYSTEM.clearDsp]: 'clears the DSPs' }[m.system] ?? `number ${m.system}`}`;
  if (m.cmd === CMD.set || m.cmd === CMD.ask) {
    const p = X.readParam(raw); if (!p) return `${UNIT} message`; const ask = m.cmd === CMD.ask ? 'asks ' : '', f = P.fxOf(raw);
    if (f) return `${UNIT} ${ask}effect of ${P.FX_PLACES[f.place] ?? `place ${f.place}`}, ${f.select ? 'type or preset' : `setting ${p.param}`}`; const o = PLACES.get(keyOf(p));
    return `${UNIT} ${ask}${isMacroChoice(raw) ? 'effect macro of a DSP' : `setting ${p.param} of ${o ? objects.find((x) => x.key === o.key).label.toLowerCase() : `category ${p.cat & 15}`}${o?.key === 'part' ? `, ${P.partTitle(p.blocks[0]).toLowerCase()}` : ''}`}`;
  }
  const set = () => (storedAs(m) ?? 'a set').toLowerCase();
  return `${UNIT} ${{ [CMD.askBulk]: () => `request: ${set()}`, [CMD.bulk]: () => `${set()}, from word ${m.offset}, ${m.words} words${m.crc ? '' : ' (damaged)'}`, [CMD.ack]: () => 'received', [CMD.reject]: () => 'refused', [CMD.error]: () => 'error: damaged packet' }[m.cmd]?.() ?? 'message'}`;
}
/** The unit's own no. The document has it for whole sets only. */
function refusal(raw) { return X.parse(raw)?.cmd === CMD.reject ? 'refused' : null; }
function awaitOnSend(raw) {
  const m = X.parse(raw); if (m?.cmd !== CMD.bulk || !m.hand) return null; const cmd = (r) => X.parse(r)?.cmd;
  return { answer: (r) => [CMD.ack, CMD.reject, CMD.error].includes(cmd(r)), ok: (r) => cmd(r) === CMD.ack, timeout: 2000 };
}
/** The pause after a message. The document: 20 ms between packets, 100 ms after an effect changes. The others are estimates. */
function gapAfter(raw) {
  const m = X.parse(raw); if (!m) return 0; if (m.cmd === CMD.bulk) return 20; if (m.system !== undefined) return 500; const p = m.cmd === CMD.set ? X.readParam(raw) : null; if (!p) return 0;
  if (p.cat === AREA.patch) return p.param === 0x9a || p.param === 0x9d ? 200 : p.param >= 0x98 ? 20 : [0, 7].includes(p.param) && !p.blocks[0] ? 40 : 3;
  return p.cat === AREA.macro && (p.param === 3 || p.param === 4) ? 120 : 3;
}

export default {
  fromDocs: true,
  coverage: 'Edits the mixer with its 32 parts, each part, the drawbar tones, the 20 places of the effects with all 33 types, the effect macros and the drum sounds as they are now, and stores drawbar tones. Reads and writes the whole setup and the user drawbar tones as a copy. Tones go by bank and number: their names are not in Casio\'s document. Built from Casio\'s MIDI Implementation, not checked with a unit.',
  sysex: { manufacturer: [0x44] }, deviceId: false, identity: false, minGap: 2, gapAfter, answer: X.answer, awaitOnSend,
  simulate: () => simulate({ images: [MIX, ...PARTS, ...LIVE, ...STORED, ...MACROS, ...DRUMS], sets: SETS }),
  describe, isOwn: (raw) => !!X.parse(raw), isRequest: (raw) => [CMD.ask, CMD.askBulk].includes(X.parse(raw)?.cmd),
  recognise: (raw) => { const m = X.parse(raw); return !!m && (m.cmd === CMD.bulk ? !!storedAs(m) : !!settingOf(raw)); },
  refusal, libraryItems, tidySend, skipOnSend, sendQuestion, objects,
  fullDump: [...SETS.map(dumpSet), ...STORED.map((im, i) => dumpImage(im, `User drawbar tone ${pad(i)}`, 'User drawbar tones')), ...DRUMS.flatMap((im) => range(P.DRUM_KEYS, (k) => dumpImage(P.oneKey(im, k), P.keyTitle(im.place, k), 'Drum sounds', 'Drum sounds')))],
};
