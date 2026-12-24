// 1010music blackbox and nanobox Tangerine: a preset (preset.xml in its own folder on the card) as the editor holds it, and back. The two
// units write the same kind of file; what differs is in the model (boxFormat). Traced and checked with each unit's own loader and writer:
// docs/devices/1010music-blackbox.md, 1010music-nanobox.md.
//
// The editor's image: a fixed part (every setting as a whole number, modulations, slices, the zones of multisamples), then the texts
// (file names, names of sections), then a list with the events of the sequences and everything of the file the editor does not show, which
// goes back into the file as it was. The preset's name is the name of its folder: it is not in the file.
import { child, childrenOf, node, parse, print } from './1010music-xml.js';

/** M: { unit, CELLS, SOURCES, PADS, SEQS, LAYERS, SECTIONS, placeOf(cell, attr) -> [kind, index] or null (kept as it is), check(cell, attr)
 *  throws for a file the unit cannot take, write({ pad, seq, section, effect, unshown }) the cells in the unit's order }, and how its loader
 *  reads: anyVersion, modes (pad modes above are 0), sampleNeedsFile, sortSlices, seqsJoin, padNotes (every note belongs to a pad; a start in
 *  ticks counts only beside a length in ticks). */
export function boxFormat(M) {
  const ZONES = 576, MODS = 12, SLICES = 128, EVENTS = 511, ALL_EVENTS = 16384;
  const TICKS = 960; // of a step number, and of strtks and lentks
  const NAME_AT = 32, NAME_BYTES = 256;
  const { CELLS, SOURCES, PADS, SEQS, LAYERS, SECTIONS } = M;
  const rows = (type) => (CELLS[type] ?? []).map(([name, , , start]) => ({ name, start }));
  /** The settings of each kind of place, in the unit's order. An empty pad has one more (deftemplate). */
  const ROWS = {
    pad: [...rows('sample'), ...rows('samtempl').filter((r) => !CELLS.sample.some(([n]) => n === r.name))],
    seq: rows('noteseq'), section: rows('section'), song: rows('song'), zone: rows('asset'), delay: rows('delay'), reverb: rows('reverb'), eq: rows('eq'),
  };
  const MOD = 12, MODS_LONG = MODS * MOD;
  const SHAPE = { pad: [PADS, 8 + 4 * ROWS.pad.length + MODS_LONG + 4 * SLICES], seq: [SEQS * LAYERS, 4 * ROWS.seq.length], section: [SECTIONS, 40 + 4], song: [1, 4 * ROWS.song.length], delay: [1, 4 * ROWS.delay.length + MODS_LONG], reverb: [1, 4 * ROWS.reverb.length + MODS_LONG], eq: [1, 4 * ROWS.eq.length], zone: [ZONES, 8 + 4 * ROWS.zone.length] };
  const START = {}; let end = NAME_AT + NAME_BYTES;
  for (const [k, [n, size]] of Object.entries(SHAPE)) { START[k] = end; end += n * size; }
  const FIXED = end;
  const HEAD = { pad: 8, section: 40, zone: 8 }; // bytes in front of a place's settings
  const INDEX = Object.fromEntries(Object.entries(ROWS).map(([k, l]) => [k, new Map(l.map((r, i) => [r.name, i]))]));
  const has = (kind, name) => INDEX[kind].has(name);

  const view = (d) => new DataView(d.buffer, d.byteOffset, d.byteLength);
  const r32 = (d, a) => view(d).getInt32(a, true), w32 = (d, a, v) => view(d).setInt32(a, v | 0, true);
  const r16 = (d, a) => view(d).getUint16(a, true), w16 = (d, a, v) => view(d).setUint16(a, v, true);
  const place = (kind, i = 0) => START[kind] + i * SHAPE[kind][1];
  const offsetOf = (kind, i, name) => place(kind, i) + (HEAD[kind] ?? 0) + 4 * INDEX[kind].get(name);
  const get = (d, kind, i, name) => r32(d, offsetOf(kind, i, name));
  const put = (d, kind, i, name, v) => w32(d, offsetOf(kind, i, name), v);

  // ---------------------------------------------------------------- texts: a file name or section name, anywhere in the text part
  const enc = new TextEncoder(), dec = new TextDecoder(), SLACK = 8192;
  const POOL = 8, POOL_LONG = 12, TAIL_LONG = 16, USED = 20;
  const refs = () => [...Array.from({ length: PADS }, (_, i) => place('pad', i) + 4), ...Array.from({ length: SECTIONS }, (_, i) => place('section', i)), ...Array.from({ length: ZONES }, (_, i) => place('zone', i) + 4)];
  const textAt = (d, ref) => { const at = r32(d, ref); if (!at) return ''; const from = r32(d, POOL) + at, n = r16(d, from); return dec.decode(d.subarray(from + 2, from + 2 + n)); };
  function setText(d, ref, text) {
    const b = enc.encode(text), need = b.length + 2, room = r32(d, POOL_LONG);
    w32(d, ref, 0);
    if (!b.length) return;
    if (r32(d, USED) + need > room) { // close the gaps that changed names left
      const live = refs().map((x) => [x, textAt(d, x)]).filter(([, t]) => t); w32(d, USED, 1);
      for (const [x, t] of live) { w32(d, x, 0); setText(d, x, t); }
      if (r32(d, USED) + need > room) throw new Error('No room for more names. Save the preset and open it again.');
    }
    const at = r32(d, USED), to = r32(d, POOL) + at;
    w16(d, to, b.length); d.set(b, to + 2); w32(d, ref, at); w32(d, USED, at + need);
  }
  const fileOf = (d, p) => textAt(d, place('pad', p) + 4);
  const zoneFile = (d, i) => textAt(d, place('zone', i) + 4);
  const setZoneFile = (d, i, t) => setText(d, place('zone', i) + 4, t);
  const sectionName = (d, i) => textAt(d, place('section', i));
  const setSectionName = (d, i, t) => setText(d, place('section', i), t);
  const zoneOn = (d, i) => d[place('zone', i)] === 1;
  const setZoneOn = (d, i, on) => { d[place('zone', i)] = on ? 1 : 0; };
  const isSample = (d, p) => d[place('pad', p)] === 1;
  /** The WAV file of a pad; '' empties the pad. */
  function setFile(d, p, t) { setText(d, place('pad', p) + 4, t); d[place('pad', p)] = t ? 1 : 0; }

  // ---------------------------------------------------------------- the preset's name
  const presetName = (d) => dec.decode(d.subarray(NAME_AT, NAME_AT + NAME_BYTES)).replace(/\0[\s\S]*$/, '');
  function setPresetName(d, name) { d.fill(0, NAME_AT, NAME_AT + NAME_BYTES); d.set(enc.encode(String(name)).subarray(0, NAME_BYTES - 1), NAME_AT); }

  // ---------------------------------------------------------------- modulations: { dest, src, slot, chan, cc, amount }
  const DESTINATIONS = [...new Set([...ROWS.pad, ...ROWS.delay, ...ROWS.reverb].map((r) => r.name))];
  const modsAt = (kind, i) => place(kind, i) + (HEAD[kind] ?? 0) + 4 * ROWS[kind].length;
  function readMod(d, kind, i, m) {
    const at = modsAt(kind, i) + m * MOD; if (!d[at]) return null;
    return { src: SOURCES[d[at] - 1], dest: DESTINATIONS[r16(d, at + 2)], slot: d[at + 1], chan: d[at + 4], cc: d[at + 5], amount: r32(d, at + 8) };
  }
  function writeMod(d, kind, i, m, x) {
    const at = modsAt(kind, i) + m * MOD; d.fill(0, at, at + MOD); if (!x) return;
    d[at] = SOURCES.indexOf(x.src) + 1; d[at + 1] = x.slot; w16(d, at + 2, DESTINATIONS.indexOf(x.dest)); d[at + 4] = x.chan & 15; d[at + 5] = x.cc & 127; w32(d, at + 8, x.amount);
  }
  const mods = (d, kind, i) => Array.from({ length: MODS }, (_, m) => readMod(d, kind, i, m)).filter(Boolean);
  /** The place of the modulation dest / slot, or -1. */
  const findMod = (d, kind, i, dest, slot) => Array.from({ length: MODS }, (_, m) => readMod(d, kind, i, m)).findIndex((x) => x && x.dest === dest && x.slot === slot);

  // ---------------------------------------------------------------- slices of a pad: positions in sample frames
  const slicesAt = (p) => modsAt('pad', p) + MODS_LONG;
  const slices = (d, p) => Array.from({ length: d[place('pad', p) + 1] }, (_, i) => r32(d, slicesAt(p) + 4 * i));
  /** Slices as the unit takes them from a file: some units sort them and leave doubles out. */
  const sliced = (l) => (M.sortSlices ? [...new Set(l)].sort((a, b) => a - b).slice(0, SLICES) : l);
  function setSlices(d, p, list) { const l = list.slice(0, SLICES); d[place('pad', p) + 1] = l.length; for (let i = 0; i < SLICES; i++) w32(d, slicesAt(p) + 4 * i, l[i] ?? 0); }

  // ---------------------------------------------------------------- what a section does: 16 sequences, then 16 pads
  /** 0: not named in the section. 1: off. 2: the pad plays. 2 to 5: the sequence plays, with its layer A to D. 6: left as it is. */
  const item = (d, s, n) => d[place('section', s) + 4 + n];
  const setItem = (d, s, n, v) => { d[place('section', s) + 4 + n] = v; };

  // ---------------------------------------------------------------- the list at the end
  function tail(d) { const at = r32(d, POOL) + r32(d, POOL_LONG); return JSON.parse(dec.decode(d.subarray(at, at + r32(d, TAIL_LONG)))); }
  const emptyTail = () => ({ events: {}, more: {}, cells: [] });
  function assemble(fixed, texts, list) {
    const t = enc.encode(JSON.stringify(list)), room = 1 + texts.reduce((n, [, x]) => n + 2 + enc.encode(x).length, 0) + SLACK, d = new Uint8Array(FIXED + room + t.length);
    d.set(fixed.subarray(0, FIXED)); w32(d, POOL, FIXED); w32(d, POOL_LONG, room); w32(d, TAIL_LONG, t.length); w32(d, USED, 1);
    for (const [ref] of texts) w32(d, ref, 0);
    for (const [ref, x] of texts) setText(d, ref, x);
    d.set(t, FIXED + room);
    return d;
  }
  const again = (d, list) => assemble(d, refs().map((r) => [r, textAt(d, r)]), list);
  /** Events of a sequence: { at, note, len, vel, chan, cond }, or { raw } for the other kinds (automation), kept as they are. */
  const events = (d, q) => tail(d).events[q] ?? [];
  /** The image with other events in one sequence. */
  function withEvents(d, q, list) { const t = tail(d); if (list.length) t.events[q] = list; else delete t.events[q]; return again(d, t); }
  const eventCount = (d) => Object.values(tail(d).events).reduce((n, l) => n + l.length, 0);

  // ---------------------------------------------------------------- a new preset: as the unit starts one
  function newPreset(name = 'New Preset') {
    const f = new Uint8Array(FIXED);
    f[0] = 0x42; f[1] = 0x42;
    for (const [k, l] of Object.entries(ROWS)) for (let i = 0; i < SHAPE[k][0]; i++) for (const r of l) put(f, k, i, r.name, r.start);
    setPresetName(f, name);
    return assemble(f, refs().map((r) => [r, '']), emptyTail());
  }
  const isImage = (d) => d instanceof Uint8Array && d.length > FIXED && d[0] === 0x42 && d[1] === 0x42;

  // ---------------------------------------------------------------- the file
  const int = (v) => { const n = parseInt(v, 10); return Number.isFinite(n) ? n | 0 : null; };
  const attr = (n, k) => int(n.attrs.get(k) ?? '') ?? 0;
  const toRaw = (n) => [n.name, [...n.attrs], n.children.map(toRaw)], fromRaw = ([name, attrs, kids]) => node(name, Object.fromEntries(attrs), kids.map(fromRaw));
  const KNOWN = { pad: ['row', 'column', 'layer', 'filename', 'type'], seq: ['row', 'column', 'layer', 'seqsublayer', 'type'], section: ['row', 'column', 'layer', 'seqsublayer', 'name', 'type'], zone: ['row', 'filename', 'type'], song: ['type'], delay: ['row', 'layer', 'type'], reverb: ['row', 'layer', 'type'], eq: ['row', 'layer', 'type'] };
  const placeOf = (c) => M.placeOf(c, attr), check = (c) => M.check(c, attr);
  function readEvents(c) {
    const list = [];
    for (const e of childrenOf(child(c, 'sequence'), 'seqevent')) {
      if (!e.attrs.has('step')) continue; // the unit skips these
      if (e.attrs.get('type') !== 'note') { list.push({ raw: toRaw(e) }); continue; }
      const long = e.attrs.has('lentks'), chan = attr(e, 'chan');
      const len = long ? attr(e, 'lentks') : (e.attrs.has('lencount') ? attr(e, 'lencount') : 1) * TICKS;
      list.push({ at: e.attrs.has('strtks') && (long || !M.padNotes) ? attr(e, 'strtks') : attr(e, 'step') * TICKS, note: attr(e, 'pitch'), len, vel: attr(e, 'velocity'), chan: M.padNotes ? 0x100 | (chan & 0xff) : chan, cond: attr(e, 'cond') });
    }
    return list;
  }
  const isPresetFile = (bytes) => { try { return child(parse(bytes), 'session') !== null && childrenOf(child(parse(bytes), 'session'), 'cell').some((c) => placeOf(c)?.[0] === 'pad' || c.attrs.get('type') === 'noteseq'); } catch { return false; } };
  function readPreset(bytes, name = 'New Preset') {
    const ses = child(parse(bytes), 'session');
    if (!M.anyVersion && int(ses.attrs.get('version') ?? '') !== 2) throw new Error(`This preset is from an older OS of the ${M.unit}. Load it on the ${M.unit} and save it there, then open it here.`);
    const d = newPreset(name), t = emptyTail(), texts = new Map(refs().map((r) => [r, '']));
    t.session = [...ses.attrs].filter(([k]) => k !== 'version'); t.rest = ses.children.filter((c) => c.name !== 'cell').map(toRaw);
    for (const c of childrenOf(ses, 'cell')) {
      check(c);
      const p = placeOf(c); if (!p) { t.cells.push(toRaw(c)); continue; }
      const [kind, i] = p, par = child(c, 'params'), more = {};
      const old = kind === 'pad' && has('pad', 'outputbus') ? { mono: int(par?.attrs.get('monomode') ?? ''), out: int(par?.attrs.get('outputbus') ?? '') } : {};
      for (const [k, v] of par?.attrs ?? []) { if (k === 'monomode' && old.mono !== undefined) continue; if (has(kind, k)) { const n = int(v); if (n != null) put(d, kind, i, k, n); } else (more.params ??= []).push([k, v]); }
      // older files: as the unit's loader turns them into today's settings
      if (old.mono != null) put(d, 'pad', i, 'polymode', old.mono === 1 ? 0 : 2);
      if (old.out === 10 || old.out === 11) { put(d, 'pad', i, 'outputbus', 0); put(d, 'pad', i, old.out === 10 ? 'fx1send' : 'fx2send', 1000); }
      const attrs = [...c.attrs].filter(([k]) => !KNOWN[kind].includes(k)); if (attrs.length) more.attrs = attrs;
      if (kind === 'pad' || kind === 'delay' || kind === 'reverb') {
        const l = [];
        for (const m of childrenOf(c, 'modsource')) {
          const x = { src: m.attrs.get('src'), dest: m.attrs.get('dest'), slot: attr(m, 'slot'), chan: attr(m, 'mchan') & 15, cc: attr(m, 'ccnum') & 127, amount: attr(m, 'amount') };
          if (!SOURCES.includes(x.src) || !DESTINATIONS.includes(x.dest)) continue;
          const was = l.findIndex((y) => y.dest === x.dest && y.slot === x.slot); if (was >= 0) l[was] = x; else if (l.length < MODS) l.push(x);
        }
        l.forEach((x, m) => writeMod(d, kind, i, m, x));
      }
      if (kind === 'pad') {
        const file = c.attrs.get('filename') ?? '', sample = c.attrs.get('type') === 'sample';
        if (M.sampleNeedsFile && sample && !file) { for (const r of ROWS.pad) put(d, 'pad', i, r.name, r.start); for (let m = 0; m < MODS; m++) writeMod(d, 'pad', i, m, null); } // the unit makes it a new, empty pad
        if (M.modes && get(d, 'pad', i, 'cellmode') >= M.modes) put(d, 'pad', i, 'cellmode', 0);
        d[place('pad', i)] = sample && (file || !M.sampleNeedsFile) ? 1 : 0; texts.set(place('pad', i) + 4, file); setSlices(d, i, sliced(childrenOf(child(c, 'slices'), 'slice').map((s) => attr(s, 'pos'))));
      }
      if (kind === 'zone') { setZoneOn(d, i, true); texts.set(place('zone', i) + 4, c.attrs.get('filename') ?? ''); }
      if (kind === 'seq') { const l = readEvents(c); if (l.length) t.events[i] = M.seqsJoin ? [...(t.events[i] ?? []), ...l] : l; }
      if (kind === 'section') {
        texts.set(place('section', i), c.attrs.get('name') ?? '');
        for (const e of childrenOf(child(c, 'sequence'), 'seqevent')) {
          const ch = attr(e, 'chan'), n = ch < 16 ? ch : (ch & 0x100) && (ch & 0xff) < 16 ? 16 + (ch & 0xff) : -1, cond = attr(e, 'cond');
          if (e.attrs.get('type') !== 'sceneitem' || n < 0 || attr(e, 'step')) { (more.events ??= []).push(toRaw(e)); continue; }
          setItem(d, i, n, cond === 2 ? 6 : cond ? 2 + (n < 16 ? Math.max(0, Math.min(3, attr(e, 'silayer'))) : 0) : 1);
        }
      }
      if (Object.keys(more).length) t.more[`${kind}${i}`] = more;
    }
    return assemble(d, [...texts], t);
  }
  /** The preset as the unit writes it: cells column by column, layer by layer. */
  function writePreset(d) {
    const t = tail(d), left = t.cells.map(fromRaw), cells = [];
    const params = (kind, i, more, type = null) => node('params', Object.fromEntries([...(type ? rows(type) : ROWS[kind]).map((r) => [r.name, get(d, kind, i, r.name)]), ...(more.params ?? [])]));
    const cell = (kind, i, attrs, rest = [], type = null) => { const more = t.more[`${kind}${i}`] ?? {}; return node('cell', { ...attrs, ...Object.fromEntries(more.attrs ?? []) }, [params(kind, i, more, type), ...rest]); };
    const modNodes = (kind, i) => mods(d, kind, i).map((m) => node('modsource', { dest: m.dest, src: m.src, ...(m.src === 'midicc' ? { mchan: m.chan, ccnum: m.cc } : {}), slot: m.slot, amount: m.amount }));
    const extra = (layer, col, row, sub = 0) => { const k = left.findIndex((c) => c.attrs.get('layer') === String(layer) && attr(c, 'column') === col && attr(c, 'row') === row && attr(c, 'seqsublayer') === sub); if (k >= 0) cells.push(...left.splice(k, 1)); return k >= 0; };
    const start = (type) => node('params', Object.fromEntries(rows(type).map((r) => [r.name, r.start])));
    const pad = (p, attrs) => { const on = isSample(d, p), type = on ? 'sample' : 'samtempl'; cells.push(cell('pad', p, { ...attrs, filename: fileOf(d, p), type }, [...modNodes('pad', p), node('slices', {}, sliced(slices(d, p)).map((pos) => node('slice', { pos })))], type)); };
    const seq = (q, attrs) => {
      const l = (t.events[q] ?? []).map((e, k) => [e.raw ? Number(e.raw[1].find(([a]) => a === 'step')?.[1] ?? 0) * TICKS : e.at, k, e]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      cells.push(cell('seq', q, { ...attrs, type: 'noteseq' }, [node('sequence', {}, l.map(([, , e]) => (e.raw ? fromRaw(e.raw) : node('seqevent', { step: Math.floor(e.at / TICKS), ...(e.chan ? { chan: e.chan } : {}), type: 'note', strtks: e.at, pitch: e.note, lencount: Math.floor(e.len / TICKS), lentks: e.len, ...(e.vel ? { velocity: e.vel } : {}), ...(e.cond ? { cond: e.cond } : {}) }))))]));
    };
    const section = (s) => {
      const l = Array.from({ length: 32 }, (_, n) => [n, item(d, s, n)]).filter(([, v]) => v).map(([n, v]) => node('seqevent', { step: 0, ...(n ? { chan: n < 16 ? n : 0x100 | (n - 16) } : {}), type: 'sceneitem', silayer: v >= 2 && v <= 5 ? v - 2 : 0, cond: v === 6 ? 2 : v > 1 ? 1 : 0 }));
      cells.push(cell('section', s, { row: s, column: 0, layer: 2, seqsublayer: 0, name: sectionName(d, s), type: 'section' }, [node('sequence', {}, [...l, ...(t.more[`section${s}`]?.events ?? []).map(fromRaw)])]));
    };
    const effect = (kind, row) => cells.push(cell(kind, 0, { row, layer: 3, type: kind }, kind === 'eq' ? [] : modNodes(kind, 0)));
    /** A place the unit keeps in every preset and shows on no page: as the file had it, or as a new one. */
    const unshown = (attrs, type, rest = []) => { if (!extra(attrs.layer, attrs.column ?? 0, attrs.row, attrs.seqsublayer ?? 0)) cells.push(node('cell', { ...attrs, type }, [type === 'null' ? node('params') : start(type), ...rest])); };
    M.write({ pad, seq, section, effect, unshown, node });
    for (let i = 0; i < ZONES; i++) if (zoneOn(d, i)) cells.push(cell('zone', i, { row: i, filename: zoneFile(d, i), type: 'asset' }));
    cells.push(...left, cell('song', 0, { type: 'song' }));
    return print(node('document', {}, [node('session', { version: 2, ...Object.fromEntries(t.session ?? []) }, [...cells, ...(t.rest ?? []).map(fromRaw)])]));
  }

  // ---------------------------------------------------------------- the unit's own settings: a file in the card's top folder
  const SET = CELLS.settings;
  const settingAt = (name) => 4 * SET.findIndex(([n]) => n === name);
  const newSettings = () => { const d = new Uint8Array(4 * SET.length); SET.forEach(([, , , v], i) => w32(d, 4 * i, v)); return d; };
  const getSetting = (d, name) => r32(d, settingAt(name)), putSetting = (d, name, v) => w32(d, settingAt(name), v);
  const isSettingsFile = (bytes) => { try { return !!child(parse(bytes, 'settings'), 'settings'); } catch { return false; } };
  function readSettings(bytes) { const d = newSettings(), par = child(child(parse(bytes, 'settings'), 'settings'), 'params'); for (const [k, v] of par?.attrs ?? []) { const n = int(v); if (n != null && settingAt(k) >= 0) putSetting(d, k, n); } return d; }
  /** The settings written into the file they came from: the preset it names and settings the editor does not know stay. */
  function writeSettings(d, from = null) {
    const doc = from ? parse(from, 'settings') : node('document', {}, [node('settings', {}, [node('params'), node('preset')])]), s = child(doc, 'settings');
    let p = child(s, 'params'); if (!p) s.children.unshift(p = node('params'));
    SET.forEach(([n], i) => p.attrs.set(n, r32(d, 4 * i)));
    return print(doc);
  }
  return {
    M,
    PADS, SEQS, LAYERS, SECTIONS, ZONES, MODS, SLICES, EVENTS, ALL_EVENTS, TICKS, SOURCES, ROWS, FIXED, has, place, offsetOf, get, put, fileOf,
    zoneFile, setZoneFile, sectionName, setSectionName, zoneOn, setZoneOn, isSample, setFile, presetName, setPresetName, readMod, writeMod, mods,
    findMod, slices, setSlices, item, setItem, tail, events, withEvents, eventCount, newPreset, isImage, isPresetFile, readPreset, writePreset,
    settingAt, newSettings, getSetting, isSettingsFile, readSettings, writeSettings, putSetting,
  };
}
