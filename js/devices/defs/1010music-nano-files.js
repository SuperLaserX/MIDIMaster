// 1010music nanobox Lemondrop, Fireball and Razzmatazz: a preset (a single file in the card's top folder) and the settings file as the editor
// holds them, and back. One reader and writer for the three; each unit's model says which places (cells) its presets have. Traced and checked
// with the units' own loaders and writers: docs/devices/1010music-nanobox.md.
//
// The editor's image: a fixed part (the settings of every place as whole numbers, modulations, WAV paths, steps, the MIDI map), then a list
// with the notes of the patterns and everything of the file the editor does not show, which goes back into the file as it was. The preset's
// name is the name of its file: it is not in it.
import { child, childrenOf, node, parse, print } from './1010music-xml.js';

export const TICKS = 960, MODS = 12, STEPS = 32, BARS = 64, MAPS = 128, EVENTS = 511, NONE = -0x80000000;
export const SOURCES = ['env1', 'env2', 'env3', 'lfo1', 'lfo2', 'lfo3', 'lfo4', 'seq', 'seq1', 'seq2', 'seq3', 'seq4', 'velocity', 'aftertouch', 'key', 'mod1', 'mod2', 'mod3', 'mod4', 'pitchbend', 'modwheel', 'keytrig', 'midivol', 'midipan', 'macrox', 'macroy', 'midicc'];
const NAME_AT = 32, NAME_BYTES = 256, FILE_BYTES = 256, SYNTH_BYTES = 32, MOD = 12, MAP = 12, TAIL_LONG = 8;
const enc = new TextEncoder(), dec = new TextDecoder();
const view = (d) => new DataView(d.buffer, d.byteOffset, d.byteLength);
const r32 = (d, a) => view(d).getInt32(a, true), w32 = (d, a, v) => view(d).setInt32(a, v | 0, true);
const r16 = (d, a) => view(d).getUint16(a, true), w16 = (d, a, v) => view(d).setUint16(a, v, true);
const int = (v) => { const n = parseInt(v, 10); return Number.isFinite(n) ? n | 0 : null; };
const attr = (n, k) => int(n.attrs.get(k) ?? '') ?? 0;
const toRaw = (n) => [n.name, [...n.attrs], n.children.map(toRaw)], fromRaw = ([name, attrs, kids]) => node(name, Object.fromEntries(attrs), kids.map(fromRaw));
const textAt = (d, at, n) => dec.decode(d.subarray(at, at + n)).replace(/\0[\s\S]*$/, '');
function setTextAt(d, at, n, t) { const b = enc.encode(String(t)); if (b.length >= n) throw new Error(`This name is too long for the unit: ${t}`); d.fill(0, at, at + n); d.set(b, at); }

/**
 * M: { unit (its name), mark (a number of its own), cells (the unit's table), slots: [{ key, synth, row, types: [type], file, shared }],
 *      synths: [{ id, rows, named }] in the order of the file, blank(synth, row) -> type of a place without settings,
 *      names: [the names of new sounds], patterns: count, map: whether it reads a MIDI map, twins: { macro setting: [slot key, setting] } }
 */
export function nanoFormat(M) {
  const rows = (type) => M.cells[type].map(([name, , , start]) => ({ name, start }));
  let end = NAME_AT + NAME_BYTES;
  const slots = M.slots.map((s, i) => {
    const names = [...new Set(s.types.flatMap((t) => rows(t).map((r) => r.name)))], at = end, hasSteps = s.types.includes('seqmod');
    end += 4 + 4 * names.length + MOD * MODS + (s.file ? FILE_BYTES : 0) + (hasSteps ? 4 * STEPS : 0);
    return { ...s, i, at, names, index: new Map(names.map((n, k) => [n, k])), mods: at + 4 + 4 * names.length, text: at + 4 + 4 * names.length + MOD * MODS, steps: hasSteps ? end - 4 * STEPS : null };
  });
  const SYNTHS = (M.names ?? []).length, SYNTH_AT = end; end += SYNTHS * SYNTH_BYTES;
  const PATTERNS = M.patterns ?? 0, SEQ = PATTERNS ? rows('noteseq') : [], SEQ_LONG = 4 * SEQ.length + 4 * BARS, SEQ_AT = end; end += PATTERNS * SEQ_LONG;
  const MAP_AT = end; if (M.map) end += MAPS * MAP;
  const FIXED = end;
  /** The place of a sound's part: slot('osc1', 3) for the fourth pad, slot('delay') for one of the whole preset. */
  const slot = (key, synth = 0) => slots.find((s) => s.key === key && (s.synth === synth || s.shared || s.one));
  for (const s of slots) if (slots.filter((x) => x.key === s.key).length === 1) s.one = true;
  const typeOf = (d, s) => s.types[d[s.at]] ?? s.types[0];
  const has = (s, name) => s.index.has(name), hasNow = (d, s, name) => M.cells[typeOf(d, s)].some(([n]) => n === name);
  const get = (d, s, name) => r32(d, s.at + 4 + 4 * s.index.get(name));
  const raw = (d, s, name, v) => w32(d, s.at + 4 + 4 * s.index.get(name), v);

  // some settings are kept twice: the two rates of an LFO, and what a drum model's page and the page of the part itself both turn
  const twins = Object.entries(M.twins ?? {}).map(([macro, [key, name]]) => ({ macro, key, name }));
  function put(d, s, name, v) {
    raw(d, s, name, v);
    if (has(s, 'lfobeatsync')) {
      if (name === 'lforatebeatsync') raw(d, s, 'lforate', v);
      if (name === 'lfobeatsync' && v && get(d, s, 'lforate') > 14) raw(d, s, 'lforate', 6);
      if (name === 'lforate' || name === 'lfobeatsync') raw(d, s, 'lforatebeatsync', get(d, s, 'lforate'));
    }
    for (const t of twins) {
      if (s.key === 'model' && t.macro === name && hasNow(d, s, name)) raw(d, slot(t.key, s.synth), t.name, v);
      if (s.key === t.key && t.name === name) { const m = slot('model', s.synth); if (hasNow(d, m, t.macro)) raw(d, m, t.macro, v); }
    }
  }
  /** What the unit's loader sets right: an LFO's second rate, the drum model's settings, two values it does not know. */
  const settle = (d) => {
    // the Model setting decides: a cell of another model in the file is not read
    for (const s of slots) if (s.key === 'model') { const m = s.types[get(d, slot('pad', s.synth), 'drummodeltype')]; if (!m) raw(d, slot('pad', s.synth), 'drummodeltype', d[s.at]); else if (typeOf(d, s) !== m) setType(d, s, m); }
    for (const s of slots) { if (has(s, 'transtype') && get(d, s, 'transtype') === 0) { raw(d, s, 'transtype', 5); raw(d, s, 'translevel', 0); } if (has(s, 'actslice') && hasNow(d, s, 'actslice') && get(d, s, 'actslice') === 0) raw(d, s, 'actslice', 1); }
    for (const s of slots) { if (has(s, 'lfobeatsync')) raw(d, s, 'lforatebeatsync', get(d, s, 'lforate')); if (s.key === 'model') for (const t of twins) if (hasNow(d, s, t.macro)) raw(d, s, t.macro, get(d, slot(t.key, s.synth), t.name)); }
  };
  /** Another type in a place (the kind of effect): its settings start as in a new preset. */
  function setType(d, s, type) { d[s.at] = Math.max(0, s.types.indexOf(type)); for (const r of rows(typeOf(d, s))) raw(d, s, r.name, r.start); for (let m = 0; m < MODS; m++) writeMod(d, s, m, null); }

  // ---- texts
  const presetName = (d) => textAt(d, NAME_AT, NAME_BYTES), setPresetName = (d, t) => { const b = enc.encode(String(t)).subarray(0, NAME_BYTES - 1); d.fill(0, NAME_AT, NAME_AT + NAME_BYTES); d.set(b, NAME_AT); };
  const fileOf = (d, s) => (s.file ? textAt(d, s.text, FILE_BYTES) : ''), setFile = (d, s, t) => setTextAt(d, s.text, FILE_BYTES, t);
  const synthName = (d, i) => textAt(d, SYNTH_AT + i * SYNTH_BYTES, SYNTH_BYTES), setSynthName = (d, i, t) => setTextAt(d, SYNTH_AT + i * SYNTH_BYTES, SYNTH_BYTES, t);

  // ---- modulations: { src, dest, slot, chan, cc, amount }; the unit keeps one for the rate of an LFO under both names, the editor under 'lforate'
  const ALL = [...new Set(slots.flatMap((s) => s.names))];
  function readMod(d, s, m) { const at = s.mods + m * MOD; if (!d[at]) return null; return { src: SOURCES[d[at] - 1], dest: ALL[r16(d, at + 2)], slot: d[at + 1], chan: d[at + 4], cc: d[at + 5], amount: r32(d, at + 8) }; }
  function writeMod(d, s, m, x) { const at = s.mods + m * MOD; d.fill(0, at, at + MOD); if (!x) return; d[at] = SOURCES.indexOf(x.src) + 1; d[at + 1] = x.slot; w16(d, at + 2, ALL.indexOf(x.dest)); d[at + 4] = (x.chan ?? 0) & 15; d[at + 5] = (x.cc ?? 0) & 127; w32(d, at + 8, x.amount); }
  const mods = (d, s) => Array.from({ length: MODS }, (_, m) => readMod(d, s, m)).filter(Boolean);
  const findMod = (d, s, dest, k) => Array.from({ length: MODS }, (_, m) => readMod(d, s, m)).findIndex((x) => x && x.dest === dest && x.slot === k);

  // ---- steps: NONE where the file has no event
  const stepAt = (s, i) => s.steps + 4 * i, getStep = (d, s, i) => r32(d, stepAt(s, i)), setStep = (d, s, i, v) => w32(d, stepAt(s, i), v);
  const seqIndex = new Map(SEQ.map((r, i) => [r.name, i])), seqAt = (q) => SEQ_AT + q * SEQ_LONG;
  const getSeq = (d, q, name) => r32(d, seqAt(q) + 4 * seqIndex.get(name)), putSeq = (d, q, name, v) => w32(d, seqAt(q) + 4 * seqIndex.get(name), v);
  const barAt = (q, i) => seqAt(q) + 4 * SEQ.length + 4 * i, getBar = (d, q, i) => r32(d, barAt(q, i)), setBar = (d, q, i, v) => w32(d, barAt(q, i), v);

  // ---- the MIDI map: { msg: 'cc' | 'note', chan, ctrl, slot (index), name }
  function readMap(d, i) { const at = MAP_AT + i * MAP; if (!d[at]) return null; return { msg: d[at] === 2 ? 'note' : 'cc', chan: d[at + 1], ctrl: d[at + 2], slot: r16(d, at + 4), name: ALL[r16(d, at + 6)] }; }
  function writeMap(d, i, x) { const at = MAP_AT + i * MAP; d.fill(0, at, at + MAP); if (!x) return; d[at] = x.msg === 'note' ? 2 : 1; d[at + 1] = x.chan & 15; d[at + 2] = x.ctrl & 127; w16(d, at + 4, x.slot); w16(d, at + 6, ALL.indexOf(x.name)); }
  const maps = (d) => (M.map ? Array.from({ length: MAPS }, (_, i) => readMap(d, i)).filter(Boolean) : []);

  // ---- the list at the end
  const tail = (d) => JSON.parse(dec.decode(d.subarray(FIXED, FIXED + r32(d, TAIL_LONG))));
  function withTail(d, t) { const b = enc.encode(JSON.stringify(t)), n = new Uint8Array(FIXED + b.length); n.set(d.subarray(0, FIXED)); w32(n, TAIL_LONG, b.length); n.set(b, FIXED); return n; }
  /** Notes of a pattern: { at (step), pad, note, len (steps), vel }, or { raw }: other events, kept as they are. */
  const events = (d, q) => tail(d).events[`q${q}`] ?? [];
  function withEvents(d, q, list) { const t = tail(d); if (list.length) t.events[`q${q}`] = list; else delete t.events[`q${q}`]; return withTail(d, t); }

  function newPreset(name = 'New Preset') {
    const f = new Uint8Array(FIXED); f[0] = 0x4e; f[1] = M.mark; setPresetName(f, name);
    for (const s of slots) { setType(f, s, s.types[0]); if (s.steps) for (let i = 0; i < STEPS; i++) setStep(f, s, i, NONE); if (s.fileNew) setFile(f, s, s.fileNew); }
    (M.names ?? []).forEach((n, i) => setSynthName(f, i, n));
    for (let q = 0; q < PATTERNS; q++) { for (const r of SEQ) putSeq(f, q, r.name, r.start); for (let i = 0; i < BARS; i++) setBar(f, q, i, NONE); }
    settle(f); return withTail(f, { events: {}, more: {}, cells: [] });
  }
  const isImage = (d) => d instanceof Uint8Array && d.length > FIXED && d[0] === 0x4e && d[1] === M.mark;

  // ---- the file
  const KNOWN = ['row', 'column', 'synth', 'filename', 'type', 'seqnum'];
  const session = (bytes) => child(parse(bytes), 'session');
  /** Lemondrop, Fireball and Razzmatazz files look alike: what a unit's files have that the others' do not is M.own (a cell type). */
  const isPresetFile = (bytes) => { try { return childrenOf(session(bytes), 'cell').some((c) => c.attrs.has('synth') && c.attrs.get('type') === M.own); } catch { return false; } };
  const bar = (e) => e.attrs.get('type') === 'auto' && attr(e, 'value') === 3 && !attr(e, 'chan') && !e.attrs.has('lencount') && e.attrs.has('value2');
  function readPreset(bytes, name = 'New Preset') {
    const ses = session(bytes), version = attr(ses, 'version');
    if (!isPresetFile(bytes)) throw new Error(`This is not a preset of the ${M.unit}.`);
    if (version < 3) throw new Error(`This preset is from an older OS of the ${M.unit}. Load it on the ${M.unit} and save it there, then open it here.`);
    const d = newPreset(name), t = { events: {}, more: {}, cells: [] }, used = new Set();
    t.session = [...ses.attrs].filter(([k]) => k !== 'version');
    for (const s of slots) if (s.file) setFile(d, s, '');
    const eventsInto = (c, key, count, set) => {
      const l = [], seen = new Set();
      // steps as older files name them
      for (const e of childrenOf(child(c, 'sequence'), 'event')) { const at = attr(e, 'step'); if (e.attrs.has('step') && at >= 0 && at < count && !seen.has(at)) { seen.add(at); set(at, attr(e, 'val')); } }
      for (const e of childrenOf(child(c, 'sequence'), 'seqevent')) {
        if (!e.attrs.has('step')) continue; // the unit skips these
        const at = attr(e, 'step');
        if (bar(e) && at >= 0 && at < count && !seen.has(at)) { seen.add(at); set(at, attr(e, 'value2')); continue; }
        if (e.attrs.get('type') === 'note' && key[0] === 'q' && attr(e, 'chan') >= 0 && attr(e, 'chan') < SYNTHS) l.push({ at, pad: attr(e, 'chan'), note: attr(e, 'pitch'), len: e.attrs.has('lencount') ? attr(e, 'lencount') || 1 : Math.max(1, Math.round(attr(e, 'length') / TICKS)), vel: attr(e, 'velocity') || 100 });
        else l.push({ raw: toRaw(e) });
      }
      if (l.length) t.events[key] = l;
    };
    for (const c of childrenOf(ses, 'cell')) {
      const type = c.attrs.get('type'), synth = attr(c, 'synth'), par = child(c, 'params'), more = {};
      const params = (known, set) => { for (const [k, v] of par?.attrs ?? []) { const n = int(v), to = k === 'fxtrigmode' && known('filtenable') ? 'filtenable' : k; if (known(to) && n != null) set(to, n); else (more.params ??= []).push([k, v]); } };
      const attrs = [...c.attrs].filter(([k]) => !KNOWN.includes(k)); if (attrs.length) more.attrs = attrs;
      if (type === 'noteseq' && PATTERNS && c.attrs.has('seqnum')) {
        const q = attr(c, 'seqnum'); if (q < 0 || q >= PATTERNS) throw new Error(`This preset file is damaged: it has patterns the ${M.unit} does not have.`);
        params((k) => seqIndex.has(k), (k, n) => putSeq(d, q, k, n)); eventsInto(c, `q${q}`, BARS, (i, v) => setBar(d, q, i, v)); if (Object.keys(more).length) t.more[`q${q}`] = more; continue;
      }
      if (type === 'samtempl' || type === 'null') { if (synth >= 0 && synth <= M.synths.at(-1).id) continue; }
      // as the unit's loader does: the first free place of the sound that takes this type
      const s = slots.find((x) => (x.shared ? synth < SYNTHS && x.types.includes(type) : x.synth === synth && x.types.includes(type) && !used.has(x.i)));
      if (!s) { t.cells.push(toRaw(c)); continue; }
      used.add(s.i); d[s.at] = s.types.indexOf(type); for (const r of rows(type)) raw(d, s, r.name, r.start);
      params((k) => M.cells[type].some(([n]) => n === k), (k, n) => raw(d, s, k, n));
      if (s.file) setFile(d, s, c.attrs.get('filename') ?? '');
      const l = [];
      for (const m of childrenOf(c, 'modsource')) {
        const x = { src: m.attrs.get('src'), dest: m.attrs.get('dest'), slot: attr(m, 'slot'), chan: attr(m, 'mchan'), cc: attr(m, 'ccnum'), amount: attr(m, 'amount') };
        if (has(s, 'lfobeatsync') && x.dest === 'lforatebeatsync') x.dest = 'lforate';
        if (!SOURCES.includes(x.src) || !ALL.includes(x.dest)) continue;
        const was = l.findIndex((y) => y.dest === x.dest && y.slot === x.slot); if (was >= 0) l[was] = x; else if (l.length < MODS) l.push(x);
      }
      for (let m = 0; m < MODS; m++) writeMod(d, s, m, l[m] ?? null);
      if (s.steps) { for (let i = 0; i < STEPS; i++) setStep(d, s, i, NONE); delete t.events[`s${s.i}`]; eventsInto(c, `s${s.i}`, STEPS, (i, v) => setStep(d, s, i, v)); }
      if (Object.keys(more).length) t.more[`s${s.i}`] = more;
    }
    for (const c of childrenOf(ses, 'synth')) { const i = attr(c, 'id'); if (i >= 0 && i < SYNTHS && c.attrs.has('name')) setSynthName(d, i, [...c.attrs.get('name')].slice(0, SYNTH_BYTES - 1).join('')); }
    const other = [];
    childrenOf(child(ses, 'midimap'), 'mapitem').forEach((x) => {
      const msg = attr(x, 'mmmsg'), cell = attr(x, 'mmcell'), s = slots.find((y) => (y.synth === cell >> 8 || (y.shared && cell >> 8 === 0)) && y.row === (cell & 255)), n = x.attrs.get('mmparam');
      if (M.map && s && (msg === 176 || msg === 144) && ALL.includes(n) && maps(d).length < MAPS) writeMap(d, maps(d).length, { msg: msg === 144 ? 'note' : 'cc', chan: attr(x, 'mmchan'), ctrl: attr(x, 'mmctrl'), slot: s.i, name: n }); else other.push(toRaw(x));
    });
    if (other.length) t.map = other;
    t.rest = ses.children.filter((c) => !['cell', 'synth', 'midimap'].includes(c.name)).map(toRaw);
    settle(d); return withTail(d, t);
  }
  /** The preset as the unit writes it. */
  function writePreset(d) {
    const t = tail(d), kids = [];
    const eventNodes = (key, count, read) => {
      const l = (t.events[key] ?? []).map((e) => (e.raw ? [int(e.raw[1].find(([a]) => a === 'step')?.[1]) ?? 0, fromRaw(e.raw)] : [e.at, node('seqevent', { step: e.at, ...(e.pad ? { chan: e.pad } : {}), type: 'note', pitch: e.note, lencount: e.len, ...(e.vel ? { velocity: e.vel } : {}) })]));
      for (let i = 0; i < count; i++) { const v = read(i); if (v !== NONE) l.push([i, node('seqevent', { step: i, type: 'auto', value: 3, value2: v })]); }
      return node('sequence', {}, l.map((x, k) => [...x, k]).sort((a, b) => a[0] - b[0] || a[2] - b[2]).map(([, n]) => n));
    };
    const cell = (s, synth, row) => {
      const type = typeOf(d, s), more = t.more[`s${s.i}`] ?? {};
      const list = mods(d, s).flatMap((m) => (has(s, 'lfobeatsync') && m.dest === 'lforate' ? [m, { ...m, dest: 'lforatebeatsync' }] : [m])).slice(0, MODS);
      return node('cell', { row, column: 0, synth, filename: fileOf(d, s), type, ...Object.fromEntries(more.attrs ?? []) }, [
        node('params', Object.fromEntries([...rows(type).map((r) => [r.name, get(d, s, r.name)]), ...(more.params ?? [])])),
        ...list.map((m) => node('modsource', { dest: m.dest, src: m.src, ...(m.src === 'midicc' ? { mchan: m.chan, ccnum: m.cc } : {}), slot: m.slot, amount: m.amount })),
        ...(s.steps ? [eventNodes(`s${s.i}`, STEPS, (i) => getStep(d, s, i))] : [])]);
    };
    for (const y of M.synths) {
      if (SYNTHS) kids.push(node('synth', { id: y.id, name: y.id < SYNTHS ? synthName(d, y.id) : '' }));
      for (let row = 0; row < y.rows; row++) { const s = slots.find((x) => x.row === row && (x.shared ? y.id < SYNTHS : x.synth === y.id)); kids.push(s ? cell(s, y.id, row) : node('cell', { row, column: 0, synth: y.id, filename: '', type: M.blank(y.id, row) }, [node('params')])); }
    }
    for (let q = 0; q < PATTERNS; q++) { const more = t.more[`q${q}`] ?? {}; kids.push(node('cell', { seqnum: q, type: 'noteseq', ...Object.fromEntries(more.attrs ?? []) }, [node('params', Object.fromEntries([...SEQ.map((r) => [r.name, getSeq(d, q, r.name)]), ...(more.params ?? [])])), eventNodes(`q${q}`, BARS, (i) => getBar(d, q, i))])); }
    kids.push(...t.cells.map(fromRaw), node('midimap', {}, [...maps(d).map((x) => node('mapitem', { mmchan: x.chan, mmmsg: x.msg === 'note' ? 144 : 176, mmctrl: x.ctrl, mmcell: (slots[x.slot].shared ? 0 : slots[x.slot].synth) * 256 + slots[x.slot].row, mmparam: x.name })), ...(t.map ?? []).map(fromRaw)]), ...(t.rest ?? []).map(fromRaw));
    return print(node('document', {}, [node('session', { version: 4, ...Object.fromEntries(t.session ?? []) }, kids)]));
  }

  // ---- the settings file, in the card's top folder
  const SET = M.cells.settings, settingAt = (n) => 4 * SET.findIndex(([x]) => x === n);
  const newSettings = () => { const d = new Uint8Array(4 * SET.length); SET.forEach(([, , , v], i) => w32(d, 4 * i, v)); return d; };
  const getSetting = (d, n) => r32(d, settingAt(n)), putSetting = (d, n, v) => w32(d, settingAt(n), v);
  function readSettings(bytes) { const d = newSettings(), par = child(child(parse(bytes, 'settings'), 'settings'), 'params'); for (const [k, v] of par?.attrs ?? []) { const n = int(v); if (n != null && settingAt(k) >= 0) putSetting(d, k, n); } return d; }
  /** Written into the file they came from: the preset it names and settings the editor does not know stay. */
  function writeSettings(d, from = null) {
    const doc = from ? parse(from, 'settings') : node('document', {}, [node('settings', {}, [node('params'), node('preset')])]), s = child(doc, 'settings');
    let p = child(s, 'params'); if (!p) s.children.unshift(p = node('params'));
    SET.forEach(([n], i) => p.attrs.set(n, r32(d, 4 * i))); return print(doc);
  }

  return { M, FIXED, SYNTHS, PATTERNS, ALL, slots, slot, rows, typeOf, setType, settle, has, hasNow, get, put, raw, presetName, setPresetName, fileOf, setFile, synthName, setSynthName, readMod, writeMod, mods, findMod, getStep, setStep, getSeq, putSeq, getBar, setBar, seqIndex, readMap, writeMap, maps, tail, events, withEvents, newPreset, isImage, isPresetFile, readPreset, writePreset, newSettings, getSetting, putSetting, readSettings, writeSettings };
}
