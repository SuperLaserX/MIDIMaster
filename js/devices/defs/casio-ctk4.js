// Casio CTK-4000 / 5000 and CTK-4200 / 5300 with their LK, WK and CDP models: the mixer with its 32 parts, the four user scales, and a copy
// of the user memory. From the maker's MIDI Implementations alone (fromDocs): docs/devices/casio-ctk-4000.md.
// Settings: casio-ctk4-params.js. Messages: casio-ctk4-codec.js.

import { CMD } from './casio-codec.js';
import * as P from './casio-ctk4-params.js';
import { simulate } from './casio-ctk4-sim.js';
import { mixerTranslator } from './casio-ctk-translate.js';

const { X, CAT, SCALES } = P;
const range = (n, f = (i) => i) => Array.from({ length: n }, (_, i) => f(i)), pad = (n, l) => String(n).padStart(l, '0');

/** unit: the name in texts; fineBits: the bits of the master tuning; family: units whose mixer holds the same bytes. */
export function makeCtk4({ unit, fineBits, family }) {
  const MIX = P.mixer({ fineBits }), SCALE = P.scale(), { readImage, busy } = P.reader({ unit, refusal, empty: 'The unit did not send this scale.' });
  const mixMessages = (d) => [...P.writeRuns(MIX.runs, d), ...P.universal(MIX, d)];
  const mixer = {
    key: 'mixer', page: 'Mixer', label: 'Mixer', icon: '▥', size: MIX.size, init: () => MIX.init(), params: MIX.params, groupInfo: MIX.info, cols: 2, autoLoad: false, fetchOnOpen: false, name: () => '',
    note: 'The parts and the effects as they are now. Reading takes about ten seconds.',
    sections: [{ key: 'parts', label: 'Parts' }, { key: 'master', label: 'Master and effects' }, ...range(32, (i) => ({ key: `p${i}`, label: P.partTitle(i) }))],
    multi: {
      tab: 'parts', label: 'Parts', count: 32, section: (i) => `p${i}`, partLabel: P.partTitle, note: 'A parts are the keyboard and the rhythm. B parts are MIDI channels 1 to 16.',
      columns: [{ label: 'On', params: ['On'], role: 'on' }, { label: 'Tone', params: ['Tone number'] }, { label: 'Volume', params: ['Volume'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Chorus', params: ['Chorus send'] }, { label: 'Reverb', params: ['Reverb send'] }],
    },
    // the effects cannot be asked for: they stay as the page has them
    fetch: async (api) => { const d = await readImage(api, MIX, 'the mixer'), was = api.data; if (was?.length === d.length) for (const p of MIX.system) d[p.offset] = was[p.offset]; return d; },
    receive: (raw, data) => { if (busy()) return null; const d = Uint8Array.from(data); return P.take(MIX, d, raw) || P.takeUniversal(MIX, d, raw) ? d : null; },
    sendParam: (p, _v, d) => (p.universal ? P.universal({ system: [p] }, d) : P.writeOne(p, d)),
    sendAll: { label: 'Send to unit', memory: false, title: `Put the whole mixer on the ${unit} now. Nothing is stored`, build: mixMessages },
    toSyx: mixMessages, fromSyx: (msgs) => soundsIn(msgs).find((s) => s.key === 'mixer')?.data ?? null, ...mixerTranslator(MIX, P.partTitle, { family, fine: 64 }),
  };
  const scale = {
    key: 'scale', page: 'User scales', label: 'User scale', icon: '♮', size: SCALE.size, init: () => SCALE.init(), params: SCALE.params, groupInfo: SCALE.info, cols: 3, autoLoad: false, fetchOnOpen: false, notLive: true, mainlib: false, name: () => '',
    note: 'The unit keeps four scales. Store puts this one in its memory.',
    slots: { label: 'User scales', banks: [[0, 'User']], count: SCALES.count, slotLabel: (_b, i) => `User ${i + 1}`, name: () => '', scannable: () => false,
      fetch: (api, _b, i) => readImage(api, SCALE, 'the scale', { number: SCALES.first + i }), store: (_b, i, _ctx, d) => P.writeScale(SCALE, i, d) },
    toSyx: (d) => P.writeScale(SCALE, 0, d), fromSyx: (msgs) => soundsIn(msgs).find((s) => s.key === 'scale')?.data ?? null,
  };
  const objects = [mixer, scale];

  // ---------------------------------------------------------------- files and the stored memory
  const isEffect = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7f && P.takeUniversal(MIX, MIX.init(), raw), scaleNumber = (m) => (m.cat === CAT.scale && m.number >= SCALES.first && m.number < SCALES.first + SCALES.count ? m.number - SCALES.first : null);
  /** The page a single setting belongs to: {key, im}. */
  function settingOf(raw) {
    const m = X.readParam(raw); if (!m || m.cmd !== CMD.set || m.mem) return null;
    const key = m.cat === CAT.patch && !m.number ? 'mixer' : scaleNumber(m) !== null ? 'scale' : null, im = key === 'mixer' ? MIX : SCALE;
    return key && im.byPlace.has(P.placeOf(m.cat, m.param, m.blocks[0])) ? { ...m, key, im } : null;
  }
  /** The pages in a list of messages: [{key, number, data}]. A page needs half of its settings at least. */
  function soundsIn(msgs) {
    const groups = []; let cur = null;
    for (const raw of msgs) {
      if (isEffect(raw)) { if (cur?.key === 'mixer') cur.raws.push(raw); continue; }
      const m = settingOf(raw); if (!m) continue;
      const at = `${m.param}:${m.blocks[0]}:${m.index}`; if (cur?.key !== m.key || cur.number !== m.number || cur.seen.has(at)) { cur = { key: m.key, im: m.im, number: m.number, seen: new Set(), raws: [] }; groups.push(cur); }
      cur.seen.add(at); cur.raws.push(raw);
    }
    return groups.filter((g) => 2 * g.seen.size >= P.askAll(g.im).length).map((g) => { const d = g.im.init(); for (const raw of g.raws) if (!P.take(g.im, d, raw, 0, g.number)) P.takeUniversal(g.im, d, raw); return { key: g.key, number: g.number, data: d }; });
  }
  /** The sets of the user memory (chapter 32). "All" (1FH) has the same data once more. */
  const many = 'Sampled sounds', drums = (i) => `${1 + Math.floor(i / 8)}, wave ${1 + (i % 8)}`;
  const STORED = [
    { cat: CAT.registration, count: 8, one: 'Registration bank', entry: 'Registrations' }, { cat: CAT.scale, first: SCALES.first, count: SCALES.count, one: 'User scale', entry: 'User scales' }, { cat: CAT.sequence, count: 5, one: 'Recorded song', entry: 'Recorded songs' }, { cat: CAT.lesson, count: 1, one: 'Recorded lesson', entry: 'Recorded songs', label: () => '' },
    { cat: CAT.song, count: 10, one: 'Song', entry: 'Songs' }, { cat: CAT.rhythm, count: 10, one: 'Rhythm', entry: 'Rhythms' },
    { cat: CAT.tone, count: 5, one: 'Sampled tone', entry: 'Sampled tones', optional: many }, { cat: CAT.tone, first: 5, count: 3, one: 'Sampled drum set', entry: 'Sampled drum sets', optional: many }, { cat: CAT.drum, count: 3, one: 'Drum keys', entry: 'Sampled drum sets', optional: many },
    { cat: CAT.instrument, count: 384, one: 'Drum sound', entry: 'Drum sounds', optional: many, label: (i) => `${1 + (i >> 7)}, key ${i & 127}` },
    { cat: CAT.wave, count: 5, one: 'Wave settings of tone', entry: 'Wave settings', optional: many }, { cat: CAT.wave, first: 5, count: 24, one: 'Wave settings of drum set', entry: 'Wave settings', optional: many, label: drums },
    { cat: CAT.waveData, count: 5, one: 'Wave of tone', entry: 'Waves', optional: many }, { cat: CAT.waveData, first: 5, count: 24, one: 'Wave of drum set', entry: 'Waves', optional: many, label: drums },
  ].map((k) => ({ first: 0, ...k }));
  const title = (k, i) => `${k.one} ${k.label ? k.label(i) : pad(i + 1, String(k.count).length)}`.trim(), storedAs = (s) => { const k = s.mem ? null : STORED.find((x) => x.cat === s.cat && s.number >= x.first && s.number < x.first + x.count); return k ? title(k, s.number - k.first) : null; };
  const goodSets = (msgs) => X.sets(msgs.filter((m) => X.parse(m))).filter((s) => s.complete && s.good && storedAs(s));
  function libraryItems(msgs) {
    const out = [], add = (x) => out.push({ key: String(out.length), ...x });
    for (const s of soundsIn(msgs)) add(s.key === 'mixer' ? { label: 'Mixer', name: '', object: 'mixer', data: s.data, msgs: mixMessages(s.data) } : { label: `User scale ${s.number - SCALES.first + 1}`, name: '', object: 'scale', data: s.data, msgs: P.writeScale(SCALE, s.number - SCALES.first, s.data) });
    for (const s of goodSets(msgs)) add({ label: storedAs(s), name: '', msgs: s.raws });
    return out;
  }
  /** What a file leaves the app as: settings as they are, each stored set whole and in a session of its own. */
  function tidySend(msgs) {
    const out = []; let run = [];
    const flush = () => { for (const s of goodSets(run)) out.push(...X.writeSet(s.cat, s.mem, s.number, s.data)); run = []; };
    for (const raw of msgs) { const m = X.parse(raw); if (!m || m.cmd === CMD.set) { flush(); out.push(raw); } else run.push(raw); }
    flush(); return out;
  }
  function skipOnSend(raw) {
    if (isEffect(raw)) return null; const m = X.parse(raw); if (!m) return 'message the editor does not know';
    if (m.cmd === CMD.set) return settingOf(raw) ? null : 'command or setting the editor does not know'; // never the delete command
    return [CMD.bulk, CMD.setEnd, CMD.end].includes(m.cmd) ? null : 'answer or request';
  }
  /** Asked before anything goes to the unit's memory: it replaces what is there. A user scale is memory too. */
  function sendQuestion(msgs) {
    const own = msgs.filter((m) => m[0] === 0xf0), l = [...soundsIn(own).filter((s) => s.key === 'scale').map((s) => `User scale ${s.number - SCALES.first + 1}`), ...goodSets(own).map(storedAs)]; if (!l.length) return null;
    return { text: `This writes ${l.length === 1 ? l[0] : `${l.length} places`} in the user memory of the ${unit}${l.length === 1 ? '' : `, ${l[0]} to ${l.at(-1)}`}. What is there now is replaced. Do not switch the unit off while it writes.`, dumpFirst: true };
  }
  const dumpSet = (k, i) => { const n = k.first + i, of = (raw) => { const m = X.parse(raw); return m && m.cat === k.cat && !m.mem && m.number === n ? m : null; }; return { entry: k.entry, group: k.optional ?? k.entry, ...(k.optional ? { optional: k.optional } : {}), label: title(k, i), bytes: () => [X.askBulk(k.cat, 0, n)], timeout: 1500, quiet: 2500, seconds: 0.5, silentOk: true, end: (raw) => !!refusal(raw),
    accept: (raw) => [CMD.bulk, CMD.setEnd].includes(of(raw)?.cmd), expect: (l) => l.length > 0 && of(l.at(-1))?.cmd === CMD.setEnd }; };

  function describe(raw) {
    if (isEffect(raw)) { const what = { 1: 'master volume', 3: 'master tuning', 4: 'transpose' }[raw[4]]; return what ? `${unit} ${what}` : `${unit} system effect: ${raw[9] === 1 ? 'reverb time' : raw[10] ? 'chorus rate' : 'chorus type'} ${raw[11]}`; }
    const m = X.parse(raw); if (!m) return null; const set = () => storedAs(m) ?? `category ${m.cat}, number ${m.number}`;
    if (m.cmd === CMD.set || m.cmd === CMD.ask) {
      const p = X.readParam(raw), ask = m.cmd === CMD.ask ? 'asks ' : '';
      if (p.cat === CAT.system) return `${unit} ${ask}${p.param === 0x12 && !ask ? 'command: DELETES a stored set' : `system information ${p.param}`}`;
      return `${unit} ${ask}setting ${p.param} of ${p.cat === CAT.patch ? `the mixer${p.param >= 0x68 ? `, part ${P.partName(p.blocks[0] & 31)}` : ''}` : set()}`;
    }
    return `${unit} ${{ [CMD.askBulk]: () => `request ${set()}`, [CMD.bulk]: () => `${set()}, packet ${m.packet + 1}, ${m.data.length} bytes${m.crc ? '' : ' (damaged)'}`, [CMD.setEnd]: () => `end of ${set()}`, [CMD.ack]: () => 'received', [CMD.reject]: () => 'refused', [CMD.error]: () => 'error: damaged packet', [CMD.wait]: () => 'busy', [CMD.end]: () => 'ends the session' }[m.cmd]?.() ?? 'message'}`;
  }
  return {
    fromDocs: true,
    coverage: 'Edits the mixer with its 32 parts, the system effects and the four user scales. Reads and writes the user memory as a copy: registrations, recorded songs, songs, rhythms and sampled sounds. Tones go by number: we do not have Casio\'s tone list. Built from Casio\'s MIDI Implementation, not checked with a unit.',
    sysex: { manufacturer: [0x44] }, deviceId: false, identity: false, minGap: 2, gapAfter, answer: X.answer, awaitOnSend,
    simulate: () => simulate({ name: unit, mixer: MIX, scale: SCALE, stored: STORED }),
    describe, isOwn: (raw) => !!X.parse(raw) || isEffect(raw), isRequest: (raw) => [CMD.ask, CMD.askBulk].includes(X.parse(raw)?.cmd),
    recognise: (raw) => { const m = X.parse(raw); return !!m && ([CMD.bulk, CMD.setEnd].includes(m.cmd) ? !!storedAs(m) : !!settingOf(raw)); },
    refusal, libraryItems, tidySend, skipOnSend, sendQuestion, objects, fullDump: STORED.flatMap((k) => range(k.count, (i) => dumpSet(k, i))),
  };
}
/** The unit's own no: a rejected transfer, or busy (its card, the recorder or the sampler works). */
function refusal(raw) { return { [CMD.reject]: 'refused', [CMD.wait]: 'busy' }[X.parse(raw)?.cmd] ?? null; }
/** The unit answers each packet of a handshake: the next one waits for that (21.3). */
function awaitOnSend(raw) {
  const m = X.parse(raw); if (m?.cmd !== CMD.bulk || !m.hand) return null;
  return { answer: (r) => [CMD.ack, CMD.reject, CMD.error, CMD.wait].includes(X.parse(r)?.cmd), ok: (r) => X.parse(r)?.cmd === CMD.ack, timeout: 5000 };
}
/** The pause after a message: estimates, the documents give none for single settings. */
function gapAfter(raw) {
  const m = X.parse(raw); if (!m) return raw[0] === 0xf0 ? 10 : 0;
  return m.cmd === CMD.end ? 300 : m.cmd === CMD.set ? (m.cat === CAT.scale ? 100 : 3) : 0;
}
