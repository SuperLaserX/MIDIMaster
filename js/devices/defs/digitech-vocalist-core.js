// The program memory of the DigiTech Vocalists of the second generation (Studio Vocalist, Vocalist Workstation and Workstation EX): messages,
// records, songs, settings and a simulator. makeVocalist(C) builds them for one unit. The bytes come from the units' own OS, run in an
// emulator (tools/digitech/vocalist); see docs/devices/digitech-studiovocalist.md and digitech-vocalist-ws.md.
//
// A program is a record of numbers that point to styles and harmonies, and several programs can share these. "Dump all programs" on the
// unit's own menu brings every record, so the editor keeps them (unit.records) and can write into exact places without touching what
// another program uses.
//   C: { name, product, places (programs in each bank), types, settings (size), limits, steps?, firstSettings?, programsFrom?, plainReverb?,
//        oddDump?, simulateMore?, seenMore?, refuse?, pauses?, forget? }

const HEAD = [0xf0, 0x00, 0x00, 0x10];
export const chOf = (ctx) => (ctx?.channel ?? 0) & 15;
const range = (n) => Array.from({ length: n }, (_, i) => i);
const ascii = (b) => String.fromCharCode(...b.map((c) => (c & 127) >= 32 && (c & 127) < 127 ? c & 127 : 32)).trimEnd();
export const textBytes = (t, n) => range(n).map((i) => { const c = String(t ?? '').charCodeAt(i); return c >= 32 && c < 127 ? c : 32; });
export const textOf = (d, at, n) => ascii(Array.from(d.slice(at, at + n)));

export function makeVocalist(C) {
  const UNIT = C.name, PRODUCT = C.product, N = C.places, SONGS = 50, SECTION_RECORDS = 250;
  // ------------------------------------------------------------------ the frame
  /** Seven bytes travel as eight: the first holds their high bits, lowest bit for the first byte. */
  function pack(d) { const out = []; for (let i = 0; i < d.length; i += 7) { const g = Array.from(d.slice(i, i + 7)); out.push(g.reduce((h, v, k) => h | ((v >> 7) << k), 0), ...g.map((v) => v & 127)); } return out; }
  function unpack(b) { const out = []; for (let i = 0; i < b.length; i += 8) for (let k = 1; k < 8 && i + k < b.length; k++) out.push(b[i + k] | (((b[i] >> (k - 1)) & 1) << 7)); return out; }
  const msg = (ch, op, data) => Uint8Array.from([...HEAD, ch & 15, PRODUCT, op, ...pack(data), 0xf7]);
  const ownFrom = (b, products) => b?.length > 8 && HEAD.every((v, i) => b[i] === v) && products.includes(b[5]) && b[b.length - 1] === 0xf7 && Array.prototype.every.call(b.slice(4, -1), (v) => v < 128);
  const isOurs = (b) => ownFrom(b, [PRODUCT]);
  const OP = { memory: 0x41, program: 0x42, record: 0x43, song: 0x44, songs: 0x45, tables: 0x46 };

  // ------------------------------------------------------------------ records of the memory
  // id: the type's number in messages; size; factory / user: how many there are. User records follow the factory ones in the numbering.
  const TYPES = C.types;
  const SONG_TYPE = { id: 0xf1, size: 50, factory: 0, user: SONGS }, SECTION_TYPE = { id: 0xf2, size: 33, factory: 0, user: SECTION_RECORDS }, SETTINGS_ID = 0xf0;
  const BY_ID = new Map(Object.entries(TYPES).map(([k, t]) => [t.id, k]));
  const STYLES = ['detune', 'vibrato', 'timing', 'scoop', 'gender'];
  /** Where a program record keeps the number of each style, and of its mix (17 mixes are the factory's; a stored program has its own). */
  const STYLE_AT = { detune: 0, vibrato: 1, timing: 2, scoop: 3, gender: 5 };
  const MIX_AT = 4;
  const NONE = 255, HARMONIES = 8, VOICES = 4;

  // A program with everything it uses, as message 42 carries it: a count, then for each part a type, a 0, the size and the bytes.
  const HAS_REVERB = !!TYPES.reverb; // the Workstation: a record 1E for each program names its reverb style and its reverb balance
  const PARTS = ['name', 'program', 'detune', 'vibrato', 'timing', 'scoop', 'mix', 'gender', ...range(HARMONIES).flatMap(() => ['harmony', 'custom']), ...(HAS_REVERB ? ['verb', 'reverb', 'balance'] : [])];
  const AT = { harmony: [], custom: [] };
  let end = 1; const HEADS = [[0, PARTS.length]];
  for (const k of PARTS) { HEADS.push([end, TYPES[k].id], [end + 1, 0], [end + 2, TYPES[k].size]); if (Array.isArray(AT[k])) AT[k].push(end + 3); else AT[k] = end + 3; end += 3 + TYPES[k].size; }
  const SIZE = end;
  const wellFormed = (d) => d?.length === SIZE && HEADS.every(([i, v]) => d[i] === v);
  /** An empty program: the parts' heads and zeros. */
  const RELATIVES = C.programsFrom || [];
  /** A program message of a related unit: the parts both have, the rest from a new program. Null when it is none. */
  function relative(raw) {
    if (!RELATIVES.length || !ownFrom(raw, RELATIVES) || raw[6] !== OP.program) return null; const data = unpack(raw.slice(7, -1));
    return wellFormed(data) ? { ch: raw[4], kind: 'program', data: Uint8Array.from(data), other: true } : data.length > 700 && shared(data) ? { ch: raw[4], kind: 'program', data: shared(data), other: true } : null;
  }
  const COMMON = AT.custom[HARMONIES - 1] + TYPES.custom.size;
  /** The parts that every unit of this family has, in a program of this one. */
  function shared(data) { if (!data || data.length < COMMON || !HEADS.every(([i, v]) => !i || i >= COMMON || data[i] === v)) return null; const d = HAS_REVERB ? C.plainReverb(blank(), AT) : blank(); d.set(data.slice(1, COMMON), 1); return d; }
  const blank = () => { const d = new Uint8Array(SIZE); for (const [i, v] of HEADS) d[i] = v; return d; };
  const partOf = (d, k, i = 0) => { const at = Array.isArray(AT[k]) ? AT[k][i] : AT[k]; return Array.from(d.slice(at, at + TYPES[k].size)); };
  const putPart = (d, k, rec, i = 0) => d.set(rec, Array.isArray(AT[k]) ? AT[k][i] : AT[k]);
  const NAME = 16;
  const nameOf = (d) => textOf(d, AT.name + 2, NAME);
  const setName = (d, t) => { d[AT.name + 1] = 0x10; d.set(textBytes(t, NAME), AT.name + 2); return d; };
  const harmonyName = (d, i) => textOf(d, AT.harmony[i] + 1, 16);
  const customNumber = (rec) => rec[18];

  // ------------------------------------------------------------------ messages
  /** One record written into its place: the places before it are named with one byte each, which the unit skips. */
  const place = (t, n, rec) => [1, t.id, 0, n >> 8, n & 255, 0, 1, ...range(n).flatMap(() => [1, 0]), t.size, ...rec];
  const recordMessage = (ch, key, n, rec) => msg(ch, OP.memory, place(TYPES[key], n, rec));
  const programMessage = (ch, d) => { const e = Uint8Array.from(d); if (HAS_REVERB) e[AT.name] = 1; return msg(ch, OP.program, e); }; // 1: with a reverb

  /** The blocks of a memory message: {id, start, count, items: the records from place 0 on}, or null when it is damaged. */
  function blocksOf(d) {
    const out = []; let at = 1;
    for (let b = 0; b < d[0]; b++) {
      const id = d[at], start = d[at + 2] << 8 | d[at + 3], count = d[at + 4] << 8 | d[at + 5], items = []; at += 6;
      if (id === C.oddDump && d[at] === 2 && d[at + 1] === 2 && d.length > at + 1 + 3 * (start + count)) at++; // the EX puts one byte too many before this table, and rubbish after it
      for (let i = 0; i < start + count; i++) { const n = d[at++]; if (n === undefined || at + n > d.length) return null; items.push(d.slice(at, at + n)); at += n; }
      out.push({ id, start, count, items });
    }
    return out.length ? out : null;
  }
  function parse(raw) {
    if (!isOurs(raw)) return relative(raw); const ch = raw[4], op = raw[6], data = unpack(raw.slice(7, -1));
    if (op === OP.memory) { const blocks = blocksOf(data); return blocks && { ch, kind: 'memory', blocks }; }
    if (op === OP.program) return wellFormed(data) ? { ch, kind: 'program', data: Uint8Array.from(data) } : null;
    if (op === OP.record) return data[1] === SETTINGS_ID && data.length >= 8 + SETTINGS ? { ch, kind: 'settings', data: data.slice(8, 8 + SETTINGS) } : { ch, kind: 'record', type: data[1] };
    if (op === OP.song || op === OP.songs) return data.length >= 50 ? { ch, kind: 'song', data } : null;
    if (op === OP.tables) { const t = tablesOf(data); return t && { ch, kind: 'tables', ...t }; }
    return { ch, kind: 'other', op };
  }
  /** What only adds to the memory: the unit looks for a free place itself. */
  const PAUSE = { memory: 40, program: 800, song: 400, tables: 200, settings: 4000, change: 700 };
  function gapAfter(b) { if ((b[0] & 0xf0) === 0xc0) return PAUSE.change; if (!isOurs(b)) return 0; return { ...C.pauses, [OP.memory]: PAUSE.memory, [OP.program]: PAUSE.program, [OP.record]: PAUSE.settings, [OP.song]: PAUSE.song, [OP.songs]: PAUSE.song, [OP.tables]: PAUSE.tables }[b[6]] || 0; }

  // ------------------------------------------------------------------ settings and MIDI tables
  const SETTINGS = C.settings, CONTROLLERS = 5, MAP = 128;
  /** The settings object: the unit's 74 bytes, then the controllers, the program map and the song map. */
  const SET = { cc: SETTINGS, programs: SETTINGS + CONTROLLERS, songs: SETTINGS + CONTROLLERS + MAP, size: SETTINGS + CONTROLLERS + 2 * MAP };
  const LISTS = [['cc', CONTROLLERS], ['programs', MAP], ['songs', MAP]];
  function tablesOf(d) { const out = {}; for (let at = 0; at < d.length;) { const [l, n] = [d[at], d[at + 1]], q = LISTS[l]; if (!q || q[1] !== n || at + 2 + n > d.length) return Object.keys(out).length ? out : null; out[q[0]] = d.slice(at + 2, at + 2 + n); at += 2 + n; } return out; }
  const tablesMessage = (ch, d, only = ['cc', 'programs', 'songs']) => msg(ch, OP.tables, LISTS.flatMap(([k, n], l) => (only.includes(k) ? [l, n, ...d.slice(SET[k], SET[k] + n)] : [])));
  const settingsMessage = (ch, d) => msg(ch, OP.record, [1, SETTINGS_ID, 0, 0, 0, 0, 1, SETTINGS, ...d.slice(0, SETTINGS)]);
  /** Values the OS has no text for would run it off its lists. Such settings are not sent. */
  const LIMITS = C.limits;
  const badSettings = (d) => Object.entries(LIMITS).filter(([i, max]) => d[i] > max).map(([i]) => Number(i));

  // ------------------------------------------------------------------ songs
  // The page's song: name 16, key, 16 entries of the arrangement (0-15: section A-P, 16: end), then 16 sections of a name and 32 steps of
  // three bytes: the program (255: the one before), the key above the song's, the harmony (255: the section ends here).
  const STEPS = 32, SECTIONS = 16, END = 16, SONG = { key: 16, order: 17, sections: 33, size: 33 + SECTIONS * (1 + 3 * STEPS) };
  const sectionAt = (s) => SONG.sections + s * (1 + 3 * STEPS), stepAt = (s, i) => sectionAt(s) + 1 + 3 * i;
  const songName = (d) => textOf(d, 0, NAME);
  function initSong() { const d = new Uint8Array(SONG.size).fill(255); d.set(textBytes('New song', NAME)); d[SONG.key] = 0; d.fill(END, SONG.order, SONG.sections); for (let s = 0; s < SECTIONS; s++) d[sectionAt(s)] = 0; return d; }
  const sectionUsed = (d, s) => d[stepAt(s, 0) + 2] !== 255 || d[sectionAt(s)] > 0;
  /** The bytes of a section's steps: a step takes one, and one more when it names a program. */
  function sectionBytes(d, s) {
    const out = [];
    for (let i = 0; i < STEPS; i++) { const [p, k, h] = d.slice(stepAt(s, i), stepAt(s, i) + 3); if (h === 255) break; out.push((p < 128 ? 128 : 0) | (h & 7) << 4 | k % 12, ...(p < 128 ? [p] : [])); }
    return out;
  }
  const fullSections = (d) => range(SECTIONS).filter((s) => sectionBytes(d, s).length > STEPS);
  /** {song: the unit's 50 bytes with section numbers 0..n in place of its records, sections: [33 bytes], used: which section each is}. */
  function encodeSong(d) {
    const used = range(SECTIONS).filter((s) => sectionUsed(d, s)), sections = used.map((s) => { const b = sectionBytes(d, s); if (b.length > STEPS) throw new Error(`Section ${String.fromCharCode(65 + s)} is too long: a section holds ${STEPS} bytes, a step takes one, or two with a program.`); return [d[sectionAt(s)], ...b, ...new Array(STEPS - b.length).fill(0x7f)]; });
    let over = false; const order = Array.from(d.slice(SONG.order, SONG.sections), (v) => { if (over) return 255; if (v >= END) { over = true; return END; } return v; });
    return { head: [0x10, ...textBytes(songName(d), NAME), d[SONG.key] % 12, ...order], used, sections };
  }
  function decodeSong(head, sectionOf) {
    const d = initSong(); d.set(textBytes(ascii(head.slice(1, 17)), NAME)); d[SONG.key] = head[17] % 12;
    let over = false; for (let i = 0; i < SECTIONS; i++) { const v = head[18 + i]; if (v >= END) over = true; d[SONG.order + i] = over ? END : v; }
    for (let s = 0; s < SECTIONS; s++) {
      const rec = head[34 + s] === 255 ? null : sectionOf(s); if (!rec || rec[0] === 255) continue; d[sectionAt(s)] = Math.min(30, rec[0]);
      for (let i = 0, at = 1; i < STEPS && at <= STEPS; i++) { const b = rec[at++]; if (b === 0x7f || b === undefined) break; const named = b & 128 && at <= STEPS; d.set([named ? rec[at++] & 127 : 255, (b & 15) % 12, (b >> 4) & 7], stepAt(s, i)); }
    }
    return d;
  }
  /** A dumped song: its 50 bytes, then the records of its sections in the order of the letters. */
  function songOf(data) { const refs = data.slice(34, 50), at = []; let n = 0; for (const r of refs) at.push(r === 255 ? -1 : n++); return { d: decodeSong(data, (s) => (at[s] < 0 ? null : data.slice(50 + 33 * at[s], 83 + 33 * at[s]))), refs: refs.filter((r) => r !== 255), raw: Array.from(data) }; }
  /** A song as the unit dumps it. It goes into the unit's first free place. */
  function songMessage(ch, d) { const { head, used, sections } = encodeSong(d), refs = new Array(SECTIONS).fill(255); used.forEach((s, i) => { refs[s] = i; }); return msg(ch, OP.song, [...head, ...refs, ...sections.flat(), ...(sections.length < SECTIONS ? [255, ...new Array(14).fill(255)] : [])]); }

  // ------------------------------------------------------------------ what the editor knows of the unit, for one connection
  const unit = { target: 0, songTarget: 0, records: null, got: new Set(), songs: null, map: null, settings: null, saved: false, held: new Map(), heldAt: 0, undo: [], songMap: null, sections: new Map(), before: null };
  let session; const watched = new WeakSet();
  const forget = () => { C.forget?.(unit); unit.records = unit.songs = unit.map = unit.settings = null; unit.got.clear(); unit.saved = false; unit.held.clear(); unit.undo = []; unit.songMap = unit.before = null; unit.sections.clear(); };
  const same = (ctx) => { if (ctx && ctx.loaded !== session) { session = ctx.loaded; forget(); } return unit; };
  const NEEDED = Object.keys(TYPES);
  const known = () => !!unit.records && NEEDED.every((k) => unit.got.has(k));
  /** Take in what the unit sends, or what went out to it. Gives the parsed message. */
  function seen(dir, raw) {
    C.seenMore?.(dir, raw, unit); const m = parse(raw); if (!m) return null;
    if (m.kind === 'memory') {
      for (const b of m.blocks) {
        const k = BY_ID.get(b.id);
        if (!k) { // songs: a section, then the song that uses it
          if (dir === 'out' && unit.songs) for (let i = b.start; i < b.start + b.count; i++) { if (b.id === SECTION_TYPE.id) unit.sections.set(i, b.items[i]); if (b.id === SONG_TYPE.id && i < SONGS) { const head = b.items[i], refs = head.slice(34, 50).filter((q) => q !== 255); while (unit.songs.length < i) unit.songs.push(null); unit.songs[i] = head[0] & 128 ? null : songOf([...head, ...refs.flatMap((q) => unit.sections.get(q) || new Array(33).fill(255))]); } }
          continue;
        }
        const t = TYPES[k];
        if (dir === 'in' && b.start === t.factory && b.count === t.user) { if (k === 'name') { unit.got.clear(); unit.records = {}; unit.saved = false; unit.held.clear(); } if (unit.records && b.items.every((r) => r.length === t.size)) { unit.records[k] = b.items; unit.got.add(k); } }
        if (dir === 'out' && unit.records?.[k]) for (let i = b.start; i < b.start + b.count; i++) if (b.items[i].length === t.size && i < t.factory + t.user) { unit.records[k][i] = b.items[i]; const h = unit.held.get(`${k}:${i}`); if (h && h.join() === b.items[i].join()) unit.held.delete(`${k}:${i}`); }
      }
    }
    if (dir === 'out' && m.kind === 'program') { unit.records = null; unit.got.clear(); } // the unit chose the places itself
    if (m.kind === 'tables') { if (m.programs) unit.map = m.programs; if (m.songs) unit.songMap = m.songs; }
    if (dir === 'out' && m.kind === 'song') unit.songs = null;
    if (unit.held.size) unit.heldAt = Date.now();
    return m;
  }
  function watch(g) {
    if (!g?.transport?.on || watched.has(g)) return;
    watched.add(g);
    const off = g.transport.on('connection', () => { const was = known(); forget(); if (was) g.emit?.('refresh'); });
    const lost = g.transport.on('traffic', (e) => { if (e?.data?.[0] === 0xf0) seen(e.dir, e.data); });
    g.on?.('destroyed', () => { forget(); off?.(); lost?.(); });
  }

  /** A record as it is now, or as a store that still waits in the queue will leave it. */
  const recordAt = (k, i) => { if (unit.held.size && Date.now() - unit.heldAt > 30000) unit.held.clear(); return unit.held.get(`${k}:${i}`) || unit.records[k][i]; };
  const all = (k) => range(TYPES[k].factory + TYPES[k].user).map((i) => recordAt(k, i));
  const harmonyNumber = (rec, i) => rec[6 + 2 * i] << 8 | rec[7 + 2 * i];
  /** Program n (0-98 factory, 99-197 user) with everything it uses. */
  function compose(n) {
    const d = blank(), name = recordAt('name', n), pick = (k, i) => recordAt(k, i) || recordAt(k, 0), rec = pick('program', name[18]);
    putPart(d, 'name', name); putPart(d, 'program', rec); putPart(d, 'mix', pick('mix', rec[MIX_AT]));
    if (HAS_REVERB) { const v = pick('verb', name[19]); putPart(d, 'reverb', pick('reverb', v[0])); putPart(d, 'balance', pick('balance', v[1])); }
    for (const k of STYLES) putPart(d, k, pick(k, rec[STYLE_AT[k]]));
    for (let i = 0; i < HARMONIES; i++) { const h = pick('harmony', harmonyNumber(rec, i)); putPart(d, 'harmony', h, i); if (customNumber(h) !== NONE) putPart(d, 'custom', pick('custom', customNumber(h)), i); }
    return clean(d);
  }
  /** Numbers that only mean something in one unit's memory are left out, so that the same sound has the same bytes. */
  function clean(d) {
    d[AT.name] = d[AT.name + 18] = d[AT.name + 19] = 0; d[AT.name + 1] &= 0x7f; for (const at of Object.values(STYLE_AT)) d[AT.program + at] = 0; d[AT.program + MIX_AT] = 0; d.fill(0, AT.program + 6, AT.program + 22);
    if (HAS_REVERB) { d.fill(0, AT.verb, AT.verb + 2); d[AT.reverb] &= 0x7f; }
    for (const k of STYLES) d[AT[k]] &= 0x7f;
    for (let i = 0; i < HARMONIES; i++) { d[AT.harmony[i]] &= 0x7f; if (d[AT.harmony[i] + 18] !== NONE) d[AT.harmony[i] + 18] = CUSTOM; else d.fill(0, AT.custom[i], AT.custom[i] + TYPES.custom.size); }
    return d;
  }
  /** On the page a harmony is Custom or not; which record holds the notes is decided when it is stored. */
  const CUSTOM = 5;
  const programName = (n) => ascii(recordAt('name', n).slice(2, 18));
  const isBlankProgram = (n) => (recordAt('name', n)[1] & 128) !== 0;

  const equal = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
  /**
   * The messages that store d as user program i (0-98), in its exact place. A style or harmony that exists already is shared; a new one goes into a
   * record that only this program used until now, else into a free one. Throws when a kind has no free place.
   */
  // the head of a name: which records are the program's. A Workstation name that starts with 0 has no reverb: the unit then keeps the last one.
  const tie = (name, n) => { name[0] = HAS_REVERB ? 1 : 0; name[18] = n; name[19] = HAS_REVERB ? n : 0; };
  function storeMessages(ch, i, d0) {
    const d = Uint8Array.from(d0), n = N + i, out = [], was = compose_refs(n), others = usedBy(n), planned = new Map();
    const at = (k, q) => planned.get(`${k}:${q}`) || recordAt(k, q);
    const put = (k, q, rec) => { if (equal(at(k, q), rec)) return; planned.set(`${k}:${q}`, rec); out.push(recordMessage(ch, k, q, rec)); };
    const mine = new Set(), slotFor = (k, rec) => {
      const t = TYPES[k], total = t.factory + t.user, same_ = range(total).find((q) => equal(at(k, q), rec)); if (same_ !== undefined) { mine.add(`${k}:${same_}`); return same_; }
      const free = (q) => q >= t.factory && !others.has(`${k}:${q}`) && !mine.has(`${k}:${q}`), unused = (q) => (k === 'custom' ? at(k, q).every((v) => !v) : at(k, q)[0] & 128);
      const q = [...was].filter((x) => x.startsWith(`${k}:`)).map((x) => Number(x.split(':')[1])).find(free) ?? range(total).find((x) => free(x) && unused(x));
      if (q === undefined) throw new Error(`The ${UNIT} has no free place for ${t.label}: all ${t.user} are in use. Give this program one that another program uses, or change one of its own.`);
      mine.add(`${k}:${q}`); put(k, q, rec); return q;
    };
    const rec = partOf(d, 'program'); for (const k of STYLES) { const r = partOf(d, k); r[0] &= 0x7f; rec[STYLE_AT[k]] = slotFor(k, r); }
    for (let h = 0; h < HARMONIES; h++) { const r = partOf(d, 'harmony', h); r[0] &= 0x7f; if (r[18] !== NONE) r[18] = slotFor('custom', partOf(d, 'custom', h)); const q = slotFor('harmony', r); rec[6 + 2 * h] = q >> 8; rec[7 + 2 * h] = q & 255; }
    if (HAS_REVERB) { const r = partOf(d, 'reverb'); r[0] &= 0x7f; put('verb', n, [slotFor('reverb', r), n]); put('balance', n, partOf(d, 'balance')); }
    rec[MIX_AT] = n; put('program', n, rec); put('mix', n, partOf(d, 'mix')); const name = partOf(d, 'name'); name[1] = 0x10; tie(name, n); put('name', n, name);
    for (const [k, v] of planned) unit.held.set(k, v); unit.heldAt = Date.now();
    return out;
  }
  /** The records program n uses, as "kind:number". */
  function compose_refs(n) {
    const out = new Set(), rec = recordAt('program', recordAt('name', n)[18]) || recordAt('program', n); for (const k of STYLES) out.add(`${k}:${rec[STYLE_AT[k]]}`); if (HAS_REVERB) out.add(`reverb:${(recordAt('verb', recordAt('name', n)[19]) || recordAt('verb', n))[0]}`);
    for (let i = 0; i < HARMONIES; i++) { const q = harmonyNumber(rec, i); out.add(`harmony:${q}`); const h = recordAt('harmony', q); if (h && customNumber(h) !== NONE) out.add(`custom:${customNumber(h)}`); }
    return out;
  }
  /** What the other programs use, and the custom notes of every harmony that is kept. */
  function usedBy(n) {
    const out = new Set(); for (let q = 0; q < 2 * N; q++) if (q !== n && !(q >= N && isBlankProgram(q))) for (const x of compose_refs(q)) out.add(x);
    const own = compose_refs(n); all('harmony').forEach((h, q) => { if (!(h[0] & 128) && customNumber(h) !== NONE && !(own.has(`harmony:${q}`) && !out.has(`harmony:${q}`))) out.add(`custom:${customNumber(h)}`); });
    // a user style or harmony with a name that no program uses may have been made on the unit: it is kept while it has its own name
    return out;
  }
  /** What these memory messages replace, as messages that put it back. Records the editor does not know are left out. */
  function undoMessages(ch, msgs) {
    const out = [];
    for (const raw of msgs) for (const b of parse(raw)?.blocks || []) for (let i = b.start; i < b.start + b.count; i++) {
      const k = BY_ID.get(b.id); if (k && unit.records?.[k]?.[i]) out.push(recordMessage(ch, k, i, unit.records[k][i]));
      if (b.id === SONG_TYPE.id && unit.songs) out.push(...rawSong(ch, i, unit.songs[i]));
    }
    return out;
  }
  function rawSong(ch, i, song) { const raw = song?.raw; let q = 0; return raw ? [...song.refs.map((r) => msg(ch, OP.memory, place(SECTION_TYPE, r, raw.slice(50 + 33 * q, 83 + 33 * q++)))), msg(ch, OP.memory, place(SONG_TYPE, i, raw.slice(0, 50)))] : []; }
  /** Why a message must not go out, or null. A place past the end of a table, or a size that is not the table's, would write over other memory. */
  function refused(raw) {
    if (!isOurs(raw)) return null; const more = C.refuse?.(raw); if (more !== undefined) return more; const m = parse(raw); if (!m) return 'damaged';
    if (m.kind === 'memory') for (const b of m.blocks) {
      const t = TYPES[BY_ID.get(b.id)] || { 0xf1: SONG_TYPE, 0xf2: SECTION_TYPE }[b.id]; if (!t) return 'a kind of data the editor does not know';
      if (b.start + b.count > t.factory + t.user || b.items.slice(b.start).some((r) => r.length !== t.size)) return 'it would write past the end of a table';
      if (b.id >= SONG_TYPE.id && !range(b.count).every((q) => (b.id === SONG_TYPE.id ? !!unit.songs?.[b.start + q] : unit.songs?.some((x) => x?.refs.includes(b.start + q))))) return 'it writes over the chain of free song sections';
      if (b.start < t.factory && b.count) return 'it writes into factory places';
    }
    if (m.kind === 'settings' && badSettings(m.data).length) return 'settings with values the unit does not have';
    if (m.kind === 'record' && !BY_ID.has(m.type)) return 'a kind of data the editor does not know';
    return m.kind === 'other' ? 'a message the editor does not know' : null;
  }
  /** The first free user program, or -1. */
  const freeProgram = () => range(N).findIndex((i) => isBlankProgram(N + i));
  /** The song select that plays song i. */
  const songSelectFor = (i) => (unit.songMap ? unit.songMap.indexOf(i) : i);
  /** Program change numbers that load program n (0-197): the unit's map, or the way it is when new. */
  const changeFor = (n) => { const p = unit.map ? unit.map.indexOf(n) : n < 128 ? n : -1; return p < 0 ? null : p; };
  /** Everything the unit sent, with what was stored since, as the unit's own dump: it goes back into the same places. */
  const backupMessages = (ch) => NEEDED.map((k) => { const t = TYPES[k]; return msg(ch, OP.memory, [1, t.id, 0, t.factory >> 8, t.factory & 255, t.user >> 8, t.user & 255, ...unit.records[k].flatMap((r) => [t.size, ...r])]); });

  /**
   * Messages that put a song into the place of song i, or null when that cannot be done. The unit keeps its free section records in a chain
   * (each holds the number of the next), and no message moves the start of it. So only the records that song i has already are written, never a
   * free one, and records the new song does not need stay with it as empty sections.
   */
  function songStoreMessages(ch, i, d) {
    const { head, used, sections } = encodeSong(d), own = unit.songs?.[i]?.refs || []; if (!own.length || used.length > own.length) return null;
    const refs = new Array(SECTIONS).fill(255), out = [], spare = range(SECTIONS).filter((s) => !used.includes(s)), section = (r, rec) => out.push(msg(ch, OP.memory, place(SECTION_TYPE, r, rec)));
    used.forEach((s, q) => { refs[s] = own[q]; section(own[q], sections[q]); }); own.slice(used.length).forEach((r, q) => { refs[spare[q]] = r; section(r, [0, ...new Array(STEPS).fill(0x7f)]); });
    out.push(msg(ch, OP.memory, place(SONG_TYPE, i, [...head, ...refs]))); return out;
  }
  const canReplaceSong = (i, d) => { const n = unit.songs?.[i]?.refs.length || 0; return n > 0 && range(SECTIONS).filter((s) => sectionUsed(d, s)).length <= n; };

  // ------------------------------------------------------------------ reads: the user presses Store on the unit
  const WHERE = 'Utilities, MIDI, Dump';
  const STEPS_FOR = C.steps || {
    programs: `On the unit press Utilities, MIDI and Dump. Press the page key until "dump all programs" shows, then press Store.`,
    program: `On the unit press Utilities, MIDI and Dump, choose the program with the wheel, then press Store.`,
    songs: `On the unit press Utilities, MIDI and Dump. Press the page key until "dump all songs" shows, then press Store.`,
    song: `On the unit press Utilities, MIDI and Dump. Press the page key until "dump song" shows, choose the song, then press Store.`,
    settings: `On the unit press Utilities, MIDI and Dump. Press the page key until "dump utility settings" shows, then press Store.`,
  };
  /** Wait for a dump. take(m, raw): a value ends the wait. over(): asked four times a second, a value ends it too (a dump without an end mark). */
  function waitFor(api, what, take, { stop, over } = {}) {
    const tr = api.g?.transport; if (!tr?.on) return Promise.reject(new Error('No MIDI input is open.'));
    same(api.ctx); watch(api.g); api.toast?.(`${STEPS_FOR[what]} The editor waits for it.`, 'info', 20000);
    return new Promise((resolve, reject) => {
      let off = null, tick = null, until = Date.now() + 90000;
      const finish = (f, v) => { clearInterval(tick); off?.(); f(v); };
      tick = setInterval(() => { const v = over?.(); if (v !== undefined) finish(resolve, v); else if (stop?.()) finish(resolve, null); else if (Date.now() > until) finish(reject, new Error(`Nothing arrived. ${STEPS_FOR[what]}`)); }, 250);
      off = tr.on('sysex', (raw) => { const m = seen('in', raw); if (!m) return; until = Date.now() + 20000; const v = take(m, raw); if (v !== undefined) finish(resolve, v); });
      if (tr.sim?.panel && typeof tr._reply === 'function') tr.sim.panel(what).forEach((m) => tr._reply(m, 200)); // the demo's panel
    });
  }
  let reading = null;
  /** The unit's whole program memory, once for each connection. Two readers share one wait. */
  async function needPrograms(api, stop) {
    same(api.ctx); if (known()) return true;
    reading ||= waitFor(api, 'programs', () => (known() ? true : undefined), { stop }).finally(() => { reading = null; });
    return !!(await reading);
  }
  async function readSongs(api, stop) {
    const got = []; let last = 0;
    const done = await waitFor(api, 'songs', (m) => { if (m.kind === 'song') { got.push(songOf(m.data)); last = Date.now(); } return got.length === SONGS ? true : undefined; }, { stop, over: () => (last && Date.now() - last > 1500 ? true : undefined) });
    if (done) { unit.songs = got; unit.sections.clear(); for (const s of got) s.refs.forEach((r, q) => unit.sections.set(r, s.raw.slice(50 + 33 * q, 83 + 33 * q))); } return done ? got : [];
  }
  async function readSettings(api) {
    const d = new Uint8Array(SET.size); let have = 0;
    await waitFor(api, 'settings', (m) => { if (m.kind === 'settings') { d.set(m.data, 0); have |= 1; } if (m.kind === 'tables' && m.cc && m.programs && m.songs) { for (const [k] of LISTS) d.set(m[k], SET[k]); have |= 2; } return have === 3 ? true : undefined; });
    unit.settings = Uint8Array.from(d); return d;
  }

  // ------------------------------------------------------------------ a unit for demo mode and the tests, by the rules the OS follows
  function simulate(make) {
    const rec = Object.fromEntries(Object.entries(TYPES).map(([k, t]) => [k, range(t.factory + t.user).map((i) => { const r = new Array(t.size).fill(0); if (['name', 'program', 'mix', 'verb', 'balance'].includes(k)) { if (k === 'name') { r[1] = 0x90; r.splice(2, 16, ...textBytes(`Blank Program ${i % N + 1}`, 16)); tie(r, i); } if (k === 'verb') r[1] = i; if (k === 'balance') r.splice(0, 4, 20, 80, 20, 80); } else if (k !== 'custom') { r[0] = (k === 'harmony' ? 0x10 : 0x0a) | 128; if (k === 'harmony') r[18] = NONE; } return r; })]));
    const songs = range(SONGS).map(() => null), sections = range(SECTION_RECORDS).map(() => new Array(33).fill(255)), st = { rec, songs, sections, settings: initSettings(), now: 0, bank: [] }; st.compose = (n) => composeFrom(rec, n);
    const store = (k, r) => { const t = TYPES[k], q = rec[k].findIndex((x) => equal(x, r)); if (q >= 0) return q; const f = rec[k].findIndex((x, i) => i >= t.factory && (k === 'custom' ? x.every((v) => !v) : x[0] & 128)); if (f >= 0) rec[k][f] = r; return f; };
    const putProgram = (n, d) => {
      const p = partOf(d, 'program'); for (const k of STYLES) { const q = store(k, partOf(d, k)); if (q < 0) return false; p[STYLE_AT[k]] = q; }
      for (let i = 0; i < HARMONIES; i++) { const r = partOf(d, 'harmony', i); if (r[18] !== NONE) r[18] = store('custom', partOf(d, 'custom', i)); const q = store('harmony', r); if (q < 0) return false; p[6 + 2 * i] = q >> 8; p[7 + 2 * i] = q & 255; }
      if (HAS_REVERB) { const q = store('reverb', partOf(d, 'reverb')); if (q < 0) return false; rec.verb[n] = [q, n]; rec.balance[n] = partOf(d, 'balance'); }
      const name = partOf(d, 'name'); name[1] = 0x10; p[4] = n; tie(name, n); rec.name[n] = name; rec.program[n] = p; rec.mix[n] = partOf(d, 'mix'); return true;
    };
    // factory records of our own, spread over the factory places
    if (make) { const free = {}; const own = (k, r) => { const q = rec[k].findIndex((x) => equal(x, r)); if (q >= 0) return q; const f = free[k] || 0; if (f < TYPES[k].factory) { free[k] = f + 1; rec[k][f] = r; return f; } return 0; };
      for (let n = 0; n < N; n++) { const d = make(n), p = partOf(d, 'program'); for (const k of STYLES) p[STYLE_AT[k]] = own(k, partOf(d, k)); for (let i = 0; i < HARMONIES; i++) { const r = partOf(d, 'harmony', i); if (r[18] !== NONE) r[18] = own('custom', partOf(d, 'custom', i)); const q = own('harmony', r); p[6 + 2 * i] = q >> 8; p[7 + 2 * i] = q & 255; } if (HAS_REVERB) { rec.verb[n] = [own('reverb', partOf(d, 'reverb')), n]; rec.balance[n] = partOf(d, 'balance'); } const name = partOf(d, 'name'); name[1] = 0x10; p[4] = n; tie(name, n); rec.name[n] = name; rec.program[n] = p; rec.mix[n] = partOf(d, 'mix'); } }
    const heard = (b) => st.settings[20] === 16 || st.settings[20] === b, ch = () => Math.min(15, st.settings[20]);
    const dump = (k) => { const t = TYPES[k]; return msg(ch(), OP.memory, [1, t.id, 0, t.factory >> 8, t.factory & 255, t.user >> 8, t.user & 255, ...rec[k].flatMap((r) => [t.size, ...r])]); };
    const songRecord = (s) => msg(ch(), OP.songs, [...s, ...s.slice(34, 50).filter((r) => r !== 255).flatMap((r) => sections[r]), ...(s.slice(34, 50).includes(255) ? new Array(15).fill(255) : [])]);
    return {
      state: st,
      panel(what) {
        if (what === 'programs') return ['name', 'program', 'detune', 'harmony', 'custom', 'vibrato', 'timing', 'gender', 'scoop', 'mix', ...(HAS_REVERB ? ['verb', 'reverb', 'balance'] : [])].map(dump);
        if (what === 'program') return [programMessage(ch(), composeFrom(rec, st.now))];
        if (what === 'songs' || what === 'song') return songs.filter(Boolean).slice(0, what === 'song' ? 1 : SONGS).map(songRecord);
        return [tablesMessage(ch(), st.settings), settingsMessage(ch(), st.settings)];
      },
      handle(b) {
        if ((b[0] & 0xf0) === 0xc0) { if (heard(b[0] & 15)) { const n = st.settings[SET.programs + b[1]]; if (n < 2 * N) { st.now = n; st.loaded?.(n); } } return []; }
        if (b[0] !== 0xf0) return null; const more = C.simulateMore?.(b, st, ch()); if (more) return more; if (!isOurs(b) || !heard(b[4])) return []; const m = parse(b); if (!m) return [];
        if (m.kind === 'memory') for (const q of m.blocks) { const k = BY_ID.get(q.id), t = k && TYPES[k]; for (let i = q.start; i < q.start + q.count; i++) { if (k && i >= t.factory && i < t.factory + t.user) rec[k][i] = q.items[i]; if (q.id === 0xf1 && i < SONGS) songs[i] = q.items[i]; if (q.id === 0xf2 && i < SECTION_RECORDS) sections[i] = q.items[i]; } }
        if (m.kind === 'program') { const f = rec.name.findIndex((r, i) => i >= N && r[1] & 128); if (f >= 0) putProgram(f, m.data); }
        if (m.kind === 'song') { const f = songs.indexOf(null), s = m.data.slice(0, 50), taken = new Set(songs.flatMap((x) => (x ? x.slice(34, 50) : []))); let q = 0; if (f >= 0) { for (let i = 34; i < 50; i++) if (s[i] !== 255) { const r = sections.findIndex((_x, y) => !taken.has(y)); taken.add(r); sections[r] = m.data.slice(50 + 33 * q, 83 + 33 * q); q++; s[i] = r; } songs[f] = s; } }
        if (m.kind === 'settings') st.settings.set(m.data, 0); if (m.kind === 'tables') for (const [k] of LISTS) if (m[k]) st.settings.set(m[k], SET[k]);
        return [];
      },
    };
  }
  function composeFrom(rec, n) { const keep = [unit.records, unit.held]; unit.records = rec; unit.held = new Map(); try { return compose(n); } finally { [unit.records, unit.held] = keep; } }
  /** Settings of our own to start with: the unit's channel 1, everything received, the maps one to one. */
  function initSettings() {
    const d = new Uint8Array(SET.size); d[16] = 1; d[21] = 1; d[22] = 2; d[23] = 3; d[25] = 7; d[26] = 1; d[27] = 2; d[28] = 1; d[29] = 1; d[30] = 127; d[34] = 1; d[38] = 1; d[39] = d[40] = 255; d[41] = 1; d[42] = 1; d[43] = 127; d[44] = 196; d[45] = 2; d[46] = 5; d[47] = 5; d[50] = 244; d[52] = 1; d[53] = 1; d[54] = 2;
    for (const [i, v] of C.firstSettings || []) d[i] = v;
    d.set([7, 11, 1, 12, 13].map((c) => c | 128), SET.cc); for (let i = 0; i < MAP; i++) { d[SET.programs + i] = i < 2 * N ? i : 255; d[SET.songs + i] = i < SONGS ? i : 255; } return d;
  }

  return { UNIT, PRODUCT, N, SONGS, SECTION_RECORDS, chOf, textBytes, textOf, pack, unpack, msg, isOurs, OP, TYPES, STYLES, STYLE_AT, NONE,
    AT, SIZE, wellFormed, shared, blank, NAME, nameOf, setName, harmonyName, programMessage, parse, PAUSE, gapAfter, SETTINGS, SET,
    tablesMessage, settingsMessage, LIMITS, badSettings, STEPS, sectionAt, songName, initSong, sectionBytes, fullSections, songOf,
    songMessage, unit, same, NEEDED, known, seen, watch, compose, clean, CUSTOM, programName, isBlankProgram, storeMessages, undoMessages,
    refused, freeProgram, songSelectFor, changeFor, backupMessages, songStoreMessages, canReplaceSong, WHERE, STEPS_FOR, waitFor,
    needPrograms, readSongs, readSettings, simulate, composeFrom, initSettings, HARMONIES, VOICES, CONTROLLERS, MAP, SECTIONS, END, SONG,
    stepAt };
}
