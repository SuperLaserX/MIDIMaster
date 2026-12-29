// Casio WK-3300 / 3800 / 8000 and PX-410R / 575R: the mixer with its 16 parts, the tone of a part, the drawbar organ, the DSP, the
// settings, and a copy of the user memory. From the maker's MIDI Implementation alone (fromDocs): docs/devices/casio-wk-3800.md.
// Settings: casio-wk-params.js. Messages: casio-wk-codec.js.

import { CMD } from './casio-codec.js';
import { CTL, X } from './casio-wk-codec.js';
import * as P from './casio-wk-params.js';
import { simulate } from './casio-wk-sim.js';
import { mixerTranslator, organTranslator, toneTranslator } from './casio-ctk-translate.js';
import { sleep } from '../../core/bits.js';

const { CAT } = P, FAMILY = 'casio-wk';
const range = (n, f = (i) => i) => Array.from({ length: n }, (_, i) => f(i)), pad = (n, l = 3) => String(n).padStart(l, '0');
const TONES = { rom: 967, user: 967, wave: 1067 };
const partTitle = (i) => `Part ${i + 1}`;

/** unit: the name in texts; piano: the PX models (echo, half-damper, other numbers of voices and waves); version: the model's number. */
export function makeWk({ unit, piano = false, version }) {
  const MIX = P.mixer(), TONE = range(16, P.tone), ORGAN = P.organ(), DSP = P.dsp(), SETUP = P.setup({ piano }), IMAGES = { mixer: MIX, organ: ORGAN, dsp: DSP, setup: SETUP };
  const { readImage, busy } = P.reader({ unit, refusal }); let part = 0, unitType = null; // the DSP type the unit was last heard to have

  const page = (key, im, label, x) => ({
    key, page: label, label, size: im.size, init: () => im.init(), params: im.params, groupInfo: im.info, cols: 2, autoLoad: false, fetchOnOpen: false, name: () => '',
    fetch: (api) => readImage(api, im, label.toLowerCase()),
    receive: (raw, data) => { if (busy()) return null; const d = Uint8Array.from(data); return P.take(im, d, raw) ? d : null; },
    sendParam: (p, _v, d) => P.writeOne(p, d),
    sendAll: { label: 'Send to unit', memory: false, title: `Put this page on the ${unit} now. Nothing is stored`, build: (d) => P.writeRuns(im.runs, d) },
    toSyx: (d) => P.writeRuns(im.runs, d), fromSyx: (msgs) => soundsIn(msgs).find((s) => s.key === key)?.data ?? null, ...x,
  });
  const mixer = page('mixer', MIX, 'Mixer', {
    icon: '▥', note: 'The parts and the effects as they are now.',
    sections: [{ key: 'parts', label: 'Parts' }, { key: 'master', label: 'Master and effects' }, ...range(16, (i) => ({ key: `p${i}`, label: partTitle(i) }))],
    multi: { tab: 'parts', label: 'Parts', count: 16, section: (i) => `p${i}`, partLabel: partTitle, note: 'Each part receives on the MIDI channel of its own number.',
      columns: [{ label: 'On', params: ['On'], role: 'on' }, { label: 'Plays', params: ['Plays'] }, { label: 'Tone', params: ['Tone number'] }, { label: 'Volume', params: ['Volume'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Octave', params: ['Octave'] }] },
    // a new type gives the settings beside it values of the unit's own: ask for them
    sendParam: (p, _v, d) => (p.macro ? [P.writeOne(p, d), ...P.macroAsks(MIX, p.macro)] : P.writeOne(p, d)), ...mixerTranslator(MIX, partTitle, { family: FAMILY, count: 16, first: 0 }),
  });

  /** Names come only from the sound that plays: choose each in turn, read its name, and choose the first one again at the end. */
  async function scanNames(api, { param, block, bits, numbers, choose, name }, onName, shouldStop) {
    const { client } = api.g, read = async (p, b) => { const w = X.readParam((await client.request(X.askParam({ cat: CAT.patch, blocks: [block], param: p }), { match: (_m, raw) => { const m = X.readParam(raw); return !!m && m.cmd === CMD.set && m.cat === CAT.patch && m.param === p && m.blocks[0] === block; }, timeout: 1500 }).then((x) => x.raw ?? x))).values(b)[0]; return w; };
    const before = await read(param, bits), text = (v) => String.fromCharCode(...[24, 16, 8, 0].map((n) => Math.floor(v / 2 ** n) & 127));
    try { for (const [i, n] of numbers.entries()) { if (shouldStop?.()) break; api.send(choose(n)); await sleep(api.g.demo ? 0 : 150); onName(i, (text(await read(name, 32)) + text(await read(name + 1, 32))).replace(/[^ -~]/g, ' ').trim()); } } finally { api.send(choose(before)); }
  }
  const SCAN = 'Names can only be read from the sound that plays: the unit goes through all of them, then back to the one it had. Changes that are not stored are lost.';

  // ---------------------------------------------------------------- the tone of a part
  const toneRun = (p, i = part) => ({ ...p, run: TONE[i].runs[TONE[0].runs.indexOf(p.run)] }), chooseTone = (n) => X.setParam({ cat: CAT.patch, blocks: [part], param: P.TONE_NUMBER }, n, 14);
  const toneFirst = [0, TONES.user, TONES.wave], toneName = (d) => TONE[0].nameField.get(d).trim();
  const readTone = (api) => readImage(api, TONE[part], 'the tone');
  const tone = page('tone', TONE[0], 'Tone', {
    icon: '◆', note: 'A tone of the unit with changes. Its waves cannot be changed.', name: toneName, setName: (d, n) => TONE[0].nameField.set(d, n), nameField: { ...TONE[0].nameField, send: (d) => TONE[part].nameField.send(d) },
    target: { label: 'Part', options: () => range(16, (i) => [i, partTitle(i)]), value: () => part, set: (v) => { part = Number(v); } },
    fetch: readTone, receive: (raw, data) => { if (busy()) return null; const d = Uint8Array.from(data); return P.take(TONE[part], d, raw) ? d : null; }, sendParam: (p, _v, d) => P.writeOne(toneRun(p), d),
    sendAll: { label: 'Send to unit', memory: false, title: 'Put this tone on the part now. Nothing is stored', build: (d) => P.writeRuns(TONE[part].runs, d) },
    ...toneTranslator(TONE[0], { family: FAMILY, waves: ['triangle', 'saw', 'square', 'sine'] }),
    slots: {
      label: 'Tones', banks: [[0, 'Built in'], [1, 'User'], [2, 'User, with waves']], count: (b) => [TONES.rom, 100, 20][b], slotLabel: (b, i) => (b ? `${b === 1 ? 'User' : 'Wave'} ${pad(i + 1, b === 1 ? 3 : 2)}` : pad(i, 3)), name: toneName, writable: (b) => b === 1,
      recall: (b, i) => chooseTone(toneFirst[b] + i), fetch: async (api, b, i) => { api.send(chooseTone(toneFirst[b] + i)); await sleep(api.g.demo ? 0 : 400); return readTone(api); },
      scanNote: () => SCAN, scanBank: (api, b, onName, stop) => scanNames(api, { param: P.TONE_NUMBER, block: part, bits: 14, numbers: range([TONES.rom, 100, 20][b], (i) => toneFirst[b] + i), choose: chooseTone, name: 0x60 }, onName, stop),
      store: (_b, i, _ctx, d) => [...P.writeRuns(TONE[part].runs, d), P.storeMessage(CAT.tone, TONES.user + i, part)],
    },
  });
  const organ = page('organ', ORGAN, 'Drawbar organ', {
    icon: '▣', note: 'Works on parts that play "Drawbar organ" in the mixer.', ...organTranslator(ORGAN, 3, FAMILY),
    actions: [{ label: 'Store…', title: 'Store this drawbar tone in the unit', sends: true, run: async (api) => {
      const r = await api.form('Store the drawbar tone', [{ key: 'n', label: 'User place (1 to 100)', type: 'number', value: 1, min: 1, max: 100 }], 'Store', 'It replaces what is in that place.'); if (!r) return false;
      const n = Math.round(r.n); if (!(n >= 1 && n <= 100)) { api.toast('Choose a place from 1 to 100.', 'warn'); return false; }
      api.send([...P.writeRuns(ORGAN.runs, api.data), P.storeMessage(CAT.organ, 99 + n, part)]); return true;
    } }],
  });

  // ---------------------------------------------------------------- the DSP: its type follows the number chosen on the unit and is only read
  const dspRuns = DSP.runs.filter((r) => r !== DSP.type), dspName = (d) => DSP.nameField.get(d).trim(), chooseDsp = (n) => X.setParam({ cat: CAT.patch, blocks: [0], param: P.DSP_NUMBER }, n, 8), heard = (d) => { unitType = P.stored(d, DSP.type); return d; };
  const readDsp = async (api) => heard(await readImage(api, DSP, 'the DSP'));
  const dsp = page('dsp', DSP, 'DSP', {
    icon: '◎', mainlib: false, note: 'The type cannot be changed by MIDI: choose a DSP that has it, then change its values. Store it on the unit.', name: dspName, setName: (d, n) => DSP.nameField.set(d, n), nameField: DSP.nameField,
    fetch: readDsp, receive: (raw, data) => { if (busy()) return null; const d = Uint8Array.from(data); return P.take(DSP, d, raw) ? heard(d) : null; },
    sendAll: { label: 'Send to unit', memory: false, title: `Put these values on the DSP the ${unit} uses now. Nothing is stored`, build: (d) => P.writeRuns(dspRuns, d),
      question: (d) => (P.stored(d, DSP.type) === unitType ? null : `These values are for a DSP of the type ${P.dspType(DSP, d)?.name ?? '?'}. The unit ${unitType === null ? 'was not read yet, so its type is not known' : `uses ${P.dspType(DSP, (() => { const e = DSP.init(); P.put(e, DSP.type, 0, unitType); return e; })())?.name ?? 'another type'}`}. On another type they do other things.`) },
    slots: {
      label: 'DSPs', banks: [[0, 'Built in'], [1, 'User']], count: 100, slotLabel: (b, i) => pad(100 * b + i), name: dspName, writable: () => false,
      scanNote: () => SCAN, scanBank: (api, b, onName, stop) => scanNames(api, { param: P.DSP_NUMBER, block: 0, bits: 8, numbers: range(100, (i) => 100 * b + i), choose: chooseDsp, name: 0x30 }, onName, stop),
      recall: (b, i) => chooseDsp(100 * b + i), fetch: async (api, b, i) => { api.send(chooseDsp(100 * b + i)); await sleep(api.g.demo ? 0 : 300); return readDsp(api); },
    },
  });
  const setup = page('setup', SETUP, 'Settings', { icon: '⚙', mainlib: false, autoLoad: true, cols: 3, sendAll: { label: 'Send to unit', title: 'Send every setting on this page', build: (d) => P.writeRuns(SETUP.runs, d) } });
  const objects = [mixer, tone, organ, dsp, setup];

  // ---------------------------------------------------------------- files and the stored memory
  const placeKey = (m) => P.placeOf(m.cat, m.param, m.blocks[0]);
  /** The page a single setting belongs to: {key, im}. */
  function settingOf(raw) {
    const m = X.readParam(raw); if (!m || m.cmd !== CMD.set || m.number) return null;
    const key = Object.keys(IMAGES).find((k) => IMAGES[k].byPlace.has(placeKey(m))); if (key) return { ...m, key, im: IMAGES[key] };
    const im = m.cat === CAT.patch ? TONE[m.blocks[0]] : null; return im?.byPlace.has(placeKey(m)) ? { ...m, key: 'tone', im } : null;
  }
  /** The pages in a list of messages: [{key, data}]. A page needs half of its settings at least. */
  function soundsIn(msgs) {
    const groups = []; let cur = null;
    for (const raw of msgs) { const m = settingOf(raw); if (!m) continue; const at = placeKey(m); if (cur?.im !== m.im || cur.seen.has(at)) { cur = { key: m.key, im: m.im, seen: new Set(), raws: [] }; groups.push(cur); } cur.seen.add(at); cur.raws.push(raw); }
    return groups.filter((g) => 2 * g.seen.size >= g.im.runs.length).map((g) => { const d = g.im.init(); for (const raw of g.raws) P.take(g.im, d, raw); return { key: g.key, data: d }; });
  }
  /** The sets of the user memory, by the unit's own numbers (chapter 40). The numbers of the DSPs are not in that list: assumed as on the panel. */
  const many = 'Drum sounds, waves and files', STORED = [
    { cat: CAT.tone, first: TONES.user, count: 100, one: 'Tone', entry: 'Tones' }, { cat: CAT.tone, first: TONES.wave, count: 20, one: 'Wave tone', entry: 'Tones with waves' }, { cat: CAT.timbre, first: 590, count: 20, one: 'Timbre', entry: 'Timbres' }, { cat: CAT.voice, first: piano ? 1270 : 1070, count: 80, one: 'Voice', entry: 'Voices' },
    { cat: CAT.drum, first: 22, count: 4, one: 'Drum set', entry: 'Drum sets' }, { cat: CAT.organ, first: 100, count: 100, one: 'Drawbar tone', entry: 'Drawbar tones' }, { cat: CAT.dsp, first: 100, count: 100, one: 'DSP', entry: 'DSPs' }, { cat: CAT.rhythm, first: 166, count: 16, one: 'Rhythm', entry: 'Rhythms' },
    { cat: CAT.song, first: 0, count: 5, one: 'Song', entry: 'Songs' }, { cat: CAT.registration, first: 32, count: 32, one: 'Registration', entry: 'Registrations', label: (i) => `${1 + (i >> 2)}-${1 + (i & 3)}` },
    { cat: CAT.instrument, first: 330, count: 512, one: 'Drum sound', entry: 'Drum sounds', optional: many }, { cat: CAT.wave, first: piano ? 1180 : 1080, count: 1792, one: 'Wave settings', entry: 'Wave settings', optional: many }, { cat: CAT.waveData, first: piano ? 1180 : 1080, count: 1792, one: 'Wave', entry: 'Waves', optional: many }, { cat: CAT.smf, first: 0, count: 200, one: 'MIDI file', entry: 'MIDI files', optional: many },
  ];
  const title = (k, i) => `${k.one} ${k.label ? k.label(i) : pad(i + 1, String(k.count).length)}`, storedAs = (s) => { const k = STORED.find((x) => x.cat === s.cat && s.number >= x.first && s.number < x.first + x.count); return k ? title(k, s.number - k.first) : null; };
  const goodSets = (msgs) => X.sets(msgs.filter((m) => X.parse(m))).filter((s) => s.complete && s.good && storedAs(s));
  function libraryItems(msgs) {
    const out = [], add = (x) => out.push({ key: String(out.length), ...x });
    for (const s of soundsIn(msgs)) { const o = objects.find((x) => x.key === s.key); add({ label: o.label, name: o.name(s.data), object: s.key, data: s.data, msgs: P.writeRuns((s.key === 'tone' ? TONE[0] : IMAGES[s.key]).runs, s.data) }); }
    for (const s of goodSets(msgs)) add({ label: storedAs(s), name: '', msgs: s.raws });
    return out;
  }
  /** What a file leaves the app as: settings as they are, each stored set whole and in a session of its own. */
  function tidySend(msgs) {
    const out = []; let run = [];
    const flush = () => { for (const s of goodSets(run)) out.push(...X.writeSet(s.cat, s.number, s.data)); run = []; };
    for (const raw of msgs) { const m = X.parse(raw); if (!m || m.cmd === CMD.set) { flush(); out.push(raw); } else run.push(raw); }
    flush(); return out;
  }
  const isType = (raw) => { const m = X.readParam(raw); return m?.cat === CAT.patch && m.param === 0x32; };
  function skipOnSend(raw) {
    const m = X.parse(raw); if (!m) return 'message the editor does not know';
    if (m.cmd === CMD.set) return isType(raw) ? 'DSP type (the unit does not take it)' : settingOf(raw) ? null : 'command or setting the editor does not know'; // never a delete or initialize command
    return [CMD.bulk, CMD.setEnd, CMD.end].includes(m.cmd) ? null : 'answer or request';
  }
  /** Asked before stored sets go out: they replace what the unit's memory holds. */
  function sendQuestion(msgs) {
    const l = goodSets(msgs.filter((m) => m[0] === 0xf0)); if (!l.length) return null;
    return { text: `This writes ${l.length === 1 ? storedAs(l[0]) : `${l.length} places`} in the user memory of the ${unit}${l.length === 1 ? '' : `, ${storedAs(l[0])} to ${storedAs(l.at(-1))}`}. What is there now is replaced. Do not switch the unit off while it writes.`, dumpFirst: true };
  }
  const dumpSet = (k, i) => { const n = k.first + i, of = (raw) => { const m = X.parse(raw); return m && m.cat === k.cat && m.number === n ? m : null; }; return { entry: k.entry, group: k.optional ?? k.entry, ...(k.optional ? { optional: k.optional } : {}), label: title(k, i), bytes: () => [X.askBulk(k.cat, n)], timeout: 1500, quiet: 2500, seconds: 0.5, silentOk: true, end: (raw) => !!refusal(raw),
    accept: (raw) => [CMD.bulk, CMD.setEnd].includes(of(raw)?.cmd), expect: (l) => l.length > 0 && of(l.at(-1))?.cmd === CMD.setEnd }; };

  const COMMANDS = { 0x03: 'takes parts off the DSP', 0x20: 'prepares for transfers', 0x23: 'DELETES a song', 0x24: 'DELETES a rhythm', 0x25: 'DELETES a tone', 0x26: 'DELETES a drum set', 0x27: 'DELETES a MIDI file', 0x29: 'INITIALIZES the unit' };
  function describe(raw) {
    const m = X.parse(raw); if (!m) return null; const set = () => storedAs(m) ?? `category ${m.cat}, number ${m.number}`;
    if (m.cmd === CMD.set || m.cmd === CMD.ask) {
      const p = X.readParam(raw); if (!p) return `${unit} setting ${m.prm} of category ${m.cat}`; if (m.cmd === CMD.set && p.cat === CAT.system && p.param === 0x28) { const v = p.values(32)[0] ?? 0; return `${unit} stores ${storedAs({ cat: Math.floor(v / 65536) & 255, number: v & 65535 }) ?? 'a set'}`; }
      if (m.cmd === CMD.set && p.cat === CAT.system && COMMANDS[p.param]) return `${unit} command: ${COMMANDS[p.param]}`;
      const o = settingOf(X.setParam(p, 0, 7)); return `${unit} ${m.cmd === CMD.ask ? 'asks ' : ''}setting ${p.param} of ${o ? objects.find((x) => x.key === o.key).label.toLowerCase() : `category ${p.cat}`}${p.cat === CAT.patch && p.param >= 0x50 ? `, part ${p.blocks[0] + 1}` : ''}`;
    }
    return `${unit} ${{ [CMD.askBulk]: () => `request ${set()}`, [CMD.bulk]: () => `${set()}, packet ${m.packet + 1}, ${m.data.length} bytes${m.crc ? '' : ' (damaged)'}`, [CMD.setEnd]: () => `end of ${set()}`, [CMD.ack]: () => 'received', [CMD.reject]: () => 'refused', [CMD.error]: () => 'error: damaged packet', [CMD.wait]: () => 'busy', [CMD.end]: () => 'ends the session' }[m.cmd]?.() ?? 'message'}`;
  }
  return {
    fromDocs: true,
    coverage: 'Edits the mixer with its 16 parts, the tone of a part, the drawbar organ, the DSP and the settings as they are now, and stores tones and drawbar tones. Reads and writes the user memory as a copy: tones, drum sets, waves, DSPs, rhythms, songs, registrations and MIDI files. Tones go by number: we do not have Casio\'s tone list. Built from Casio\'s MIDI Implementation, not checked with a unit.',
    sysex: { manufacturer: [0x44] }, deviceId: false, identity: false, minGap: 2, gapAfter, answer: X.answer, awaitOnSend,
    simulate: () => simulate({ images: IMAGES, tones: TONE, stored: STORED, version }),
    describe, isOwn: (raw) => !!X.parse(raw), isRequest: (raw) => [CMD.ask, CMD.askBulk].includes(X.parse(raw)?.cmd),
    recognise: (raw) => { const m = X.parse(raw); return !!m && ([CMD.bulk, CMD.setEnd].includes(m.cmd) ? !!storedAs(m) : !!settingOf(raw)); },
    refusal, libraryItems, tidySend, skipOnSend, sendQuestion, objects, fullDump: STORED.flatMap((k) => range(k.count, (i) => dumpSet(k, i))),
  };
}
/** The unit's own no: a rejected transfer, or busy with its memory card. */
function refusal(raw) { return { [CMD.reject]: 'refused', [CMD.wait]: 'busy' }[X.parse(raw)?.cmd] ?? null; }
/** The unit answers each packet (it writes its flash memory first): the next one waits for that. */
function awaitOnSend(raw) {
  const m = X.parse(raw); if (m?.cmd !== CMD.bulk) return null;
  const code = (r) => { const a = X.parse(r); return a?.act === 7 ? a.code : null; };
  return { answer: (r) => [CTL.ack, CTL.reject, CTL.error, CTL.busy].includes(code(r)), ok: (r) => code(r) === CTL.ack, timeout: 5000 };
}
/** The pause after a message: estimates, the document gives none for single settings. */
function gapAfter(raw) {
  const m = X.parse(raw); if (!m) return 0; if (m.cmd === CMD.end) return 300; if (m.cmd !== CMD.set) return 0;
  if (m.cat === CAT.system) return m.prm === 0x28 ? 1500 : 3;
  return m.prm === P.TONE_NUMBER ? 300 : m.prm === P.DSP_NUMBER ? 200 : [0x10, 0x18, 0x20].includes(m.prm) ? 40 : 3;
}
