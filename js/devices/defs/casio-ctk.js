// Casio CTK-6000 / 7000, CTK-6200 / 7200, their WK models and AT-3 / AT-5: the mixer with its 32 parts, the changes of a tone, the drawbar
// organ, the DSP, the scale, and a copy of the user memory. From the maker's MIDI Implementations and user's guides alone (fromDocs):
// docs/devices/casio-ctk-6000.md. Settings: casio-ctk-params.js. Messages: casio-codec.js.

import { CMD, SESSION } from './casio-codec.js';
import { PRESETS } from './casio-ctk-data.js';
import * as P from './casio-ctk-params.js';
import { simulate } from './casio-ctk-sim.js';
import { dspTranslator, mixerTranslator, organTranslator, toneTranslator } from './casio-ctk-translate.js';
import { sleep } from '../../core/bits.js';

const { X, CAT, MEM } = P;
const range = (n, f = (i) => i) => Array.from({ length: n }, (_, i) => f(i)), pad = (n, l = 3) => String(n).padStart(l, '0');

/** unit: the name in texts; model: what the demo answers; big: the models with an external input, a card player and a modulation button;
 *  organ: { bars, clicks } or none; buttons: the buttons that move a DSP setting; scale: the scale memory (AT); presets: music presets. */
export function makeCtk({ unit, model, big, organ = null, buttons = [], eq = false, reverb0 = false, scale = false, presets = big ? 100 : 50 }) {
  const MIX = P.mixer({ big, eq, reverb0 }), TONE = P.tone({ mod: big }), ORGAN = organ && P.organ(organ), DSP = P.dsp({ buttons }), SCALE = scale ? P.scaleMemory() : null;
  const IMAGES = { mixer: MIX, tone: TONE, ...(ORGAN ? { organ: ORGAN } : {}), dsp: DSP, ...(SCALE ? { scale: SCALE } : {}) }, userTones = big ? 100 : 10;
  const { readImage, busy } = P.reader({ unit, refusal, empty: 'The unit did not send this place. It can be empty.' });
  /** The name of a stored set: the unit is told which one, then asked. */
  async function storedName(api, cat, number) {
    const { client } = api.g, sys = { cat: CAT.system, mem: MEM.now }; let t = '';
    for (const [param, v, bits] of [[0x19, cat, 7], [0x1a, MEM.store, 7], [0x1b, number, 14]]) client.send(X.setParam({ ...sys, param }, v, bits));
    for (const index of [0, 8]) {
      const r = await client.request(X.askParam({ ...sys, param: 0x21, index }, 8), { match: (_m, raw) => { const m = X.readParam(raw); return !!m && m.cmd === CMD.set && m.cat === CAT.system && m.param === 0x21 && m.index === index; }, timeout: 1500 });
      t += String.fromCharCode(...X.readParam(r.raw ?? r).values(8));
    }
    return t.replace(/[^ -~]/g, ' ').trim();
  }
  const scan = (cat, first, count) => async (api, onName) => { for (let i = 0; i < count; i++) onName(i, await storedName(api, cat, first + i)); };

  // ---------------------------------------------------------------- pages
  const page = (key, im, label, x) => ({
    key, page: label, label, size: im.size, init: () => im.init(), params: im.params, groupInfo: im.info, cols: 2, autoLoad: false, fetchOnOpen: false, name: () => '',
    fetch: (api) => readImage(api, im, label.toLowerCase()),
    receive: (raw, data) => { if (busy()) return null; const d = Uint8Array.from(data); return P.take(im, d, raw) ? d : null; },
    sendParam: (p, _v, d) => P.writeOne(p, d),
    sendAll: { label: 'Send to unit', memory: false, title: `Put this page on the ${unit} now. Nothing is stored`, build: (d) => P.writeRuns(im.runs, d) },
    toSyx: (d) => P.writeRuns(im.runs, d), fromSyx: (msgs) => soundsIn(msgs).find((s) => s.key === key)?.data ?? null, ...x,
  });
  const mixer = page('mixer', MIX, 'Mixer', {
    icon: '▥', note: 'The parts, the inputs and the effects as they are now. Reading takes about ten seconds.',
    sections: [{ key: 'parts', label: 'Parts' }, { key: 'master', label: 'Master and effects' }, ...range(32, (i) => ({ key: `p${i}`, label: P.partTitle(i) }))],
    multi: {
      tab: 'parts', label: 'Parts', count: 32, section: (i) => `p${i}`, partLabel: (i) => P.partTitle(i),
      columns: [{ label: 'On', params: ['On'], role: 'on' }, { label: 'Tone', params: ['Tone number'] }, { label: 'Volume', params: ['Volume'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Chorus', params: ['Chorus send'] }, { label: 'Reverb', params: ['Reverb send'] }],
      note: 'A parts are the keyboard, the rhythm and the song recorder. B parts are MIDI channels 1 to 16.',
    },
    namesFrom: ['dsp'],
    fetch: async (api) => { const d = await readImage(api, MIX, 'the mixer'), was = api.data; if (was?.length === d.length) for (const p of MIX.system) d[p.offset] = was[p.offset]; return d; },
    receive: (raw, data) => { if (busy()) return null; const d = Uint8Array.from(data); return P.take(MIX, d, raw) || P.takeUniversal(MIX, d, raw) ? d : null; },
    sendParam: (p, _v, d) => (p.universal ? P.universal({ system: [p] }, d) : P.writeOne(p, d)),
    sendAll: { label: 'Send to unit', memory: false, title: `Put the whole mixer on the ${unit} now. Nothing is stored`, build: (d) => [...P.writeRuns(MIX.runs, d), ...P.universal(MIX, d)] },
    toSyx: (d) => [...P.writeRuns(MIX.runs, d), ...P.universal(MIX, d)], ...mixerTranslator(MIX, P.partTitle),
  });
  /** User tones of the unit's memory, read setting by setting; storing is done on the unit. */
  const toneSlots = (im, label, first, count, shown) => ({
    label, banks: [[0, label]], count, slotLabel: (_b, i) => shown(i), name: () => '', writable: () => false, note: 'To keep a tone, store it on the unit.',
    scanBank: (api, _b, onName) => scan(CAT.tone, first, count)(api, onName), fetch: (api, _b, i) => readImage(api, im, 'the tone', { mem: MEM.store, number: first + i }),
  });
  const tone = page('tone', TONE, 'Tone', {
    icon: '◆', note: 'The changes to the tone that plays now. Its waves cannot be changed. Store it on the unit to keep it.', ...toneTranslator(TONE),
    slots: toneSlots(TONE, 'User tones', 0, userTones, (i) => `User ${pad(i + 1, big ? 3 : 2)}`),
  });
  const drawbars = ORGAN && page('organ', ORGAN, 'Drawbar organ', {
    icon: '▣', note: 'Works while a drawbar organ tone is selected on the unit.', ...organTranslator(ORGAN, organ.bars),
    slots: toneSlots(ORGAN, 'User organ tones', 100, 50, (i) => `User ${pad(i + 1, 2)}`),
  });
  const chooseDsp = (n) => P.writeOne(MIX.params.find((p) => p.run?.param === 0x83), (() => { const d = MIX.init(); P.put(d, MIX.byPlace.get(`${CAT.patch}:131:0`), 0, n); return d; })());
  const dspName = (d) => DSP.nameField.get(d).trim();
  const dsp = page('dsp', DSP, 'DSP', {
    icon: '◎', note: 'The effect of the parts that go to "DSP". Store it on the unit to keep it.', name: dspName, setName: (d, n) => DSP.nameField.set(d, n), nameField: DSP.nameField, namesFrom: ['dsp'], ...dspTranslator(DSP),
    // a new type goes with its eight values: the ones of the old type mean something else
    sendParam: (p, _v, d) => (p.isType ? P.writeRuns([DSP.dsp.type, DSP.dsp.values], d) : P.writeOne(p, d)),
    actions: [{ label: 'Init', title: 'A chorus with middle values to start from', sends: true, run: (api) => { const d = DSP.init(); api.setData(d); api.send(P.writeRuns(DSP.runs, d)); return true; } }],
    slots: {
      label: 'DSPs', banks: [[0, 'Built in'], [1, 'User']], count: 100, slotLabel: (b, i) => pad(100 * b + i + 1), name: dspName, writable: () => false, names: (b) => (b ? null : PRESETS.map((x) => x.name)),
      recall: (b, i) => chooseDsp(100 * b + i + 1), scanBank: async (api, b, onName) => { if (b) await scan(CAT.dsp, 0, 100)(api, onName); },
      fetch: async (api, b, i) => { api.send(chooseDsp(100 * b + i + 1)); await sleep(api.g.demo ? 0 : 300); return readImage(api, DSP, 'the DSP'); },
    },
  });
  const plain = { icon: '♮', mainlib: false, note: 'How far each note is from equal tuning.' };
  const scalePage = SCALE ? page('scale', SCALE, 'Scale', plain) : {
    key: 'scale', page: 'Scale', label: 'Scale', size: P.SCALE.size, init: () => new Uint8Array(12).fill(100), params: P.SCALE.params, cols: 3, autoLoad: false, fetchOnOpen: false, name: () => '', ...plain, note: 'How far each note is from equal tuning. The unit does not send this on request.',
    receive: (raw) => P.readScale(raw), sendParam: (_p, _v, d) => P.scaleMessage(d), sendAll: { label: 'Send to unit', memory: false, title: 'Put this scale on every part now', build: (d) => [P.scaleMessage(d)] },
    toSyx: (d) => [P.scaleMessage(d)], fromSyx: (msgs) => msgs.map(P.readScale).find(Boolean) ?? null,
  };
  const objects = [mixer, tone, ...(drawbars ? [drawbars] : []), dsp, scalePage];

  // ---------------------------------------------------------------- files and the stored memory
  const keyOf = (m) => (m.cat === CAT.patch ? 'mixer' : m.cat === CAT.dsp ? 'dsp' : m.cat === CAT.scale ? 'scale' : m.cat === CAT.tone ? (m.param >= 0x1e ? 'organ' : 'tone') : null);
  const settingOf = (raw) => { const m = X.readParam(raw), key = m && m.cmd === CMD.set && m.mem === MEM.now && !m.number ? keyOf(m) : null; return key && IMAGES[key]?.byPlace.has(`${m.cat}:${m.param}:${m.blocks[0]}`) ? { ...m, key } : null; };
  const isEffect = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7f && P.takeUniversal(MIX, MIX.init(), raw), isScale = (raw) => !SCALE && !!P.readScale(raw ?? []);
  /** The pages in a list of messages: [{key, data}]. A page needs half of its settings at least. */
  function soundsIn(msgs) {
    const groups = []; let cur = null;
    for (const raw of msgs) {
      if (isScale(raw)) { groups.push({ key: 'scale', data: P.readScale(raw) }); cur = null; continue; }
      if (isEffect(raw)) { if (cur?.key === 'mixer') cur.raws.push(raw); continue; }
      const m = settingOf(raw); if (!m) continue;
      const at = `${m.param}:${m.blocks[0]}:${m.index}`; if (cur?.key !== m.key || cur.seen.has(at)) { cur = { key: m.key, seen: new Set(), raws: [] }; groups.push(cur); }
      cur.seen.add(at); cur.raws.push(raw);
    }
    return groups.flatMap((g) => {
      if (g.data) return [g];
      const im = IMAGES[g.key], d = im.init(); if (2 * g.seen.size < P.askAll(im).length) return [];
      for (const raw of g.raws) if (!P.take(im, d, raw)) P.takeUniversal(im, d, raw);
      return [{ key: g.key, data: d }];
    });
  }
  /** The sets of the user memory. */
  const STORED = [
    { cat: CAT.tone, count: userTones, one: 'Tone', entry: 'Tones', label: (n) => pad(n + 1) }, ...(ORGAN ? [{ cat: CAT.tone, first: 100, count: 50, one: 'Organ tone', entry: 'Organ tones', label: (n) => pad(n - 99, 2) }] : []),
    { cat: CAT.dsp, count: 100, one: 'DSP', entry: 'DSPs', label: (n) => String(n + 101) }, { cat: CAT.song, count: 5, one: 'Song', entry: 'Songs', label: (n) => String(n + 1) }, { cat: CAT.registration, count: 1, one: 'Registrations', entry: 'Registrations', label: () => '' },
    { cat: CAT.rhythm, count: userTones, one: 'Rhythm', entry: 'Rhythms', label: (n) => pad(n + 1) }, { cat: CAT.preset, count: presets, one: 'Music preset', entry: 'Music presets', label: (n) => pad(n + 1) }, ...(SCALE ? [{ cat: CAT.scale, count: 1, one: 'Scale', entry: 'Scale', label: () => '' }] : []),
  ].map((k) => ({ first: 0, ...k }));
  const title = (k, n) => `${k.one} ${k.label(n)}`.trim(), kindOf = (s) => (s.mem === MEM.store ? STORED.find((x) => x.cat === s.cat && s.number >= x.first && s.number < x.first + x.count) : null), storedAs = (s) => { const k = kindOf(s); return k ? title(k, s.number) : null; };
  const goodSets = (msgs) => X.sets(msgs.filter((m) => X.parse(m))).filter((s) => s.complete && s.good && s.data.length && storedAs(s));
  function libraryItems(msgs) {
    const out = [], add = (x) => out.push({ key: String(out.length), ...x });
    for (const s of soundsIn(msgs)) { const o = objects.find((x) => x.key === s.key); add({ label: o.label, name: o.name(s.data), object: s.key, data: s.data, msgs: o.toSyx(s.data) }); }
    for (const s of goodSets(msgs)) add({ label: storedAs(s), name: '', msgs: s.raws });
    return out;
  }
  /** What a file leaves the app as: settings as they are, stored sets one way in sessions of their own. */
  function tidySend(msgs) {
    const out = []; let run = [];
    const flush = () => { for (const s of goodSets(run)) out.push(...X.writeSet(s.cat, s.mem, s.number, s.data)); run = []; };
    for (const raw of msgs) { const m = X.parse(raw); if (!m || m.cmd === CMD.set) { flush(); out.push(raw); } else run.push(raw); }
    flush(); return out;
  }
  const skipOnSend = (raw) => {
    if (isEffect(raw) || isScale(raw)) return null; const m = X.parse(raw); if (!m) return 'message the editor does not know';
    if (m.cmd === CMD.set) return settingOf(raw) ? null : 'setting the editor does not know';
    return [CMD.data, CMD.bulk, CMD.setEnd, CMD.session, CMD.end].includes(m.cmd) ? null : 'answer or request';
  };
  /** Asked before stored sets go out: they replace what the unit's memory holds. */
  function sendQuestion(msgs) {
    const l = goodSets(msgs.filter((m) => m[0] === 0xf0)); if (!l.length) return null;
    return { text: `This writes ${l.length === 1 ? storedAs(l[0]) : `${l.length} places`} in the user memory of the ${unit}${l.length === 1 ? '' : `, ${storedAs(l[0])} to ${storedAs(l.at(-1))}`}. What is there now is replaced. Do not switch the unit off while it writes.`, dumpFirst: true };
  }
  const dumpSet = (k, n) => ({ entry: k.entry, group: k.entry, label: title(k, n), bytes: () => [X.endSession(), X.session(SESSION.sendHandshake), X.askBulk(k.cat, MEM.store, n)], timeout: 1500, quiet: 2500, seconds: 0.5, silentOk: true, end: (raw) => !!refusal(raw),
    accept: (raw) => { const m = X.parse(raw); return !!m && (m.cmd === CMD.bulk || m.cmd === CMD.setEnd) && m.cat === k.cat && m.mem === MEM.store && m.number === n; }, expect: (l) => l.length > 0 && X.parse(l.at(-1)).cmd === CMD.setEnd });

  const NAMES = { [CAT.system]: 'system information', [CAT.patch]: 'mixer', [CAT.tone]: 'tone', [CAT.dsp]: 'DSP', [CAT.scale]: 'scale' };
  function describe(raw) {
    if (isScale(raw)) return 'scale of the parts'; if (isEffect(raw)) return raw[4] === 5 ? `system effect: ${raw[9] === 1 ? 'reverb' : 'chorus'} ${raw[10] ? raw[9] === 1 ? 'time' : 'rate' : 'type'} ${raw[11]}` : `master ${raw[4] === 1 ? 'volume' : 'pan'} ${raw[6]}`;
    const m = X.parse(raw); if (!m) return null;
    const what = () => storedAs(m) ?? (m.mem === MEM.now ? NAMES[m.cat] ?? `category ${m.cat}` : `category ${m.cat}, area ${m.mem}, number ${m.number}`), setting = () => { const p = X.readParam(raw); return `setting ${p?.param ?? ''}${p?.blocks[0] ? ` (${p.cat === CAT.patch ? P.partName(p.blocks[0]) : p.blocks[0] + 1})` : ''}`; };
    const data = () => `${what()}, ${m.data?.length ?? 0} bytes${m.crc === false ? ' (damaged)' : ''}`;
    const t = { [CMD.ask]: () => `asks ${setting()} of ${what()}`, [CMD.set]: () => `${setting()} of ${what()}`, [CMD.request]: () => `request ${what()}`, [CMD.askBulk]: () => `request ${what()}`, [CMD.data]: data, [CMD.bulk]: data,
      [CMD.session]: () => (m.code & 1 ? 'opens a session: data to the unit' : 'opens a session: data from the unit'), [CMD.ack]: () => 'received', [CMD.reject]: () => 'refused', [CMD.setEnd]: () => `end of ${what()}`, [CMD.end]: () => 'ends the session', [CMD.error]: () => `error: ${['no answer in time', 'wrong format', 'damaged data'][m.code] ?? m.code}`, [CMD.wait]: () => 'busy' };
    return `${unit} ${t[m.cmd]?.() ?? 'message'}`;
  }
  return {
    fromDocs: true,
    coverage: `Edits the mixer with its 32 parts, the changes of the tone, ${ORGAN ? 'the drawbar organ, ' : ''}the DSP and the scale as they sound now; store them on the unit to keep them. Reads and writes the user memory as a copy: tones, DSPs, songs, registrations, rhythms and music presets. Tones go by number: we do not have Casio's tone list. Built from Casio's documents, not checked with a unit.`,
    sysex: { manufacturer: [0x44] }, deviceId: false, identity: false, minGap: 2, gapAfter, answer: X.answer,
    simulate: () => simulate({ name: model, images: IMAGES, stored: STORED.map((k) => ({ cat: k.cat, count: k.count, first: k.first })) }),
    describe, isOwn: (raw) => !!X.parse(raw) || isEffect(raw) || isScale(raw), isRequest: (raw) => [CMD.ask, CMD.request, CMD.askBulk].includes(X.parse(raw)?.cmd),
    recognise: (raw) => { const m = X.parse(raw); return !!m && ([CMD.data, CMD.bulk, CMD.setEnd].includes(m.cmd) ? !!storedAs(m) : !!settingOf(raw)); },
    refusal, libraryItems, tidySend, skipOnSend, sendQuestion, objects, fullDump: STORED.flatMap((k) => range(k.count, (n) => dumpSet(k, k.first + n))),
  };
}
/** The unit's own no: an error message or a rejection. */
function refusal(raw) { const m = X.parse(raw); return m?.cmd === CMD.reject ? 'refused' : m?.cmd === CMD.error && m.code ? (['', 'wrong format', 'damaged data'][m.code] ?? `error ${m.code}`) : null; }
/** The pause after a message. 20 ms between packets is the document's; the others are estimates. */
function gapAfter(raw) {
  const m = X.parse(raw); if (!m) return raw[0] === 0xf0 ? 10 : 0;
  if (m.cmd === CMD.session || m.cmd === CMD.setEnd) return 40;
  if (m.cmd === CMD.data) return 25;
  if (m.cmd === CMD.end) return m.mem === MEM.store && m.cat ? 1500 : 30;
  if (m.cmd !== CMD.set) return 0;
  const p = X.readParam(raw); return p?.cat === CAT.patch && p.param === 0x83 ? 200 : p?.cat === CAT.dsp && p.param === 2 ? 80 : 3;
}
