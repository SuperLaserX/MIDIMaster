// Yamaha MOXF and the units after it: the box of their files (.X6A ...), from files its operating system 1.12 saved and loaded in the project's
// SH-2A emulator (docs/devices/yamaha-moxf6.md). It takes the place of the older box in yamaha-motif-files.js; what the records hold is the same.
//
// 40h bytes: "YAMAHA-YSFC", 10h the version, 20h the size of the catalogue. Catalogue: 4 letters and the place of each chunk, E... with the names and D...
// with the data. Chunk: 4 letters, length behind them, how many. E: "Entr", length, size of the data, its place in the D chunk, number, name of 20 letters
// and a zero. D: "Data", size, data.

const HEAD = 0x40, NAME = 20, CHUNK = 12, ENTRY = 8 + 33, entryOf = (r) => ENTRY + (r.more?.length ?? 0), TAG = 'YAMAHA-YSFC';
/** The chunks of the unit in the order of its files. VCE holds the voices, drum voices and mixing voices. */
const CHUNKS = ['MST', 'PFM', 'VCE', 'WFM', 'ARP', 'PMT', 'PCH', 'PTN', 'SMT', 'SNG', 'SCH', 'SYS', 'RMT', 'WIM'];
const DRUM_BANK = 0x28, BANKS = 63, TITLES = { ARP: 'User Arpeggio', SCH: 'Song Chain', SYS: 'System' };

const ascii = (b, o, n) => String.fromCharCode(...b.subarray(o, o + n));
const w32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const put32 = (b, o, v) => { b[o] = v >>> 24; b[o + 1] = v >>> 16; b[o + 2] = v >>> 8; b[o + 3] = v; };
const put = (b, o, s) => { for (let i = 0; i < s.length; i++) b[o + i] = s.charCodeAt(i); };
const damaged = () => new Error('The file is damaged or cut short.');

/** A number of the file (bank MSB 63, LSB, program) as the kind and number of the older box: LSB << 16 | program; a drum voice: the program. */
function fromId(chunk, id) {
  const own = id >>> 16 !== BANKS, lsb = (id >> 8) & 255, no = (lsb << 16) | (id & 255);
  if (chunk === 'PFM') return ['PFM', no];
  if (chunk !== 'VCE') return [chunk, id];
  return own ? ['MXV', id] : lsb === DRUM_BANK ? ['DVC', id & 255] : ['NVC', no];
}
const toId = (kind, no) => (kind === 'NVC' || kind === 'PFM' ? (BANKS << 16) | ((no >> 16) << 8) | (no & 255) : kind === 'DVC' ? (BANKS << 16) | (DRUM_BANK << 8) | no : no);
const chunkOf = (kind) => (['NVC', 'DVC', 'MXV'].includes(kind) ? 'VCE' : kind);
/** The song or pattern of a mixing voice: [chunk, number]. */
const ownerOf = (no) => [no >>> 24 ? 'PTN' : 'SNG', (no >> 8) & 255];

function catalogue(b) {
  const at = new Map();
  for (let p = HEAD, end = HEAD + w32(b, 0x20); p + 8 <= end && p + 8 <= b.length; p += 8) if (b[p] !== 255) at.set(ascii(b, p, 4), w32(b, p + 4));
  return at;
}
/** version: what stands in a file this module writes. */
export const ysfcBox = ({ version }) => {
  const isBox = (b) => b.length > HEAD && ascii(b, 0, TAG.length) === TAG;
  /** A file does not say its kind: the unit goes by the ending of its name. */
  function kindOf(b) {
    if (!isBox(b)) return null;
    const at = catalogue(b), has = (t) => at.has(`E${t}`) && w32(b, at.get(`E${t}`) + 8) > 0;
    return has('SYS') ? 'all' : has('SNG') ? 'songs' : has('PTN') ? 'patterns' : has('VCE') ? 'voices' : has('ARP') ? 'arpeggios' : has('WFM') ? 'waves' : 'voices';
  }
  /** Map(kind -> [record]) as readRecords of yamaha-motif-files.js. */
  function read(b) {
    const at = catalogue(b), out = new Map();
    for (const [tag, e] of at) {
      if (tag[0] !== 'E') continue;
      const chunk = tag.slice(1), d = at.get(`D${chunk}`);
      if (d === undefined || e + CHUNK > b.length || ascii(b, e, 4) !== tag) throw damaged();
      for (let i = 0, p = e + CHUNK; i < w32(b, e + 8); i++) {
        const size = w32(b, p + 8), from = d + w32(b, p + 12);
        if (ascii(b, p, 4) !== 'Entr' || ascii(b, from, 4) !== 'Data' || w32(b, from + 4) !== size || from + 8 + size > b.length) throw damaged();
        const [kind, no] = fromId(chunk, w32(b, p + 16)), label = b.slice(p + 20, p + 20 + NAME);
        if (!out.has(kind)) out.set(kind, []);
        out.get(kind).push({ kind, name: ascii(label, 0, NAME).replace(/\0.*/s, '').trimEnd(), label, no, links: [], data: b.slice(from + 8, from + 8 + size), ...(w32(b, p + 4) > ENTRY - 8 ? { more: b.slice(p + ENTRY, p + 8 + w32(b, p + 4)) } : {}) });
        p += 8 + w32(b, p + 4);
      }
    }
    for (const v of out.get('MXV') ?? []) { const [t, no] = ownerOf(v.no), x = out.get(t)?.find((r) => r.no === no); x?.links.push({ kind: 'MXV', no: v.no, label: v.label, to: v }); }
    return out;
  }
  /** What a name looks like in the lists: 20 letters; a template of the DAW remote has 13, a zero and spaces. */
  function nameBytes(kind, r) {
    const o = new Uint8Array(NAME + 1).fill(32), s = TITLES[kind] ?? (kind === 'RMT' ? r.name : ascii(r.label, 0, r.label.length).replace(/\0.*/s, ''));
    put(o, 0, s.slice(0, NAME)); o[NAME] = 0; if (kind === 'RMT') o[13] = 0;
    return o;
  }
  /** kinds: Map(kind -> [record]). */
  function write(kinds) {
    const byChunk = new Map(CHUNKS.map((c) => [c, []]));
    const named = { SMT: 'SNG', PMT: 'PTN' }, titled = (r, kind) => (named[kind] ? kinds.get(named[kind])?.find((x) => x.no === r.no) ?? r : r); // a mixing has the name of its song or pattern
    for (const kind of new Set(['NVC', 'DVC', 'MXV', ...kinds.keys()])) byChunk.get(chunkOf(kind))?.push(...(kinds.get(kind) ?? []).map((r) => [r, kind]));
    const used = [...byChunk].filter(([, list]) => list.length), es = [], ds = [];
    for (const [chunk, list] of used) {
      const e = new Uint8Array(CHUNK + list.reduce((n, [r]) => n + entryOf(r), 0)), d = new Uint8Array(CHUNK + list.reduce((n, [r]) => n + 8 + r.data.length, 0));
      for (const [b, t] of [[e, 'E'], [d, 'D']]) { put(b, 0, t + chunk); put32(b, 4, b.length - 8); put32(b, 8, list.length); }
      let at = CHUNK, p = CHUNK;
      for (const [r, kind] of list) {
        put(e, p, 'Entr'); put32(e, p + 4, entryOf(r) - 8); put32(e, p + 8, r.data.length); put32(e, p + 12, at); put32(e, p + 16, toId(kind, r.no)); e.set(nameBytes(kind, titled(r, kind)), p + 20); if (r.more) e.set(r.more, p + ENTRY); p += entryOf(r);
        put(d, at, 'Data'); put32(d, at + 4, r.data.length); d.set(r.data, at + 8); at += 8 + r.data.length;
      }
      es.push([`E${chunk}`, e]); ds.push([`D${chunk}`, d]);
    }
    const all = [...es, ...ds], out = new Uint8Array(HEAD + 8 * all.length + all.reduce((n, [, b]) => n + b.length, 0));
    out.fill(255, 0x24, HEAD); put(out, 0, TAG); put(out, 0x10, version); put32(out, 0x20, 8 * all.length);
    let at = HEAD + 8 * all.length;
    all.forEach(([tag, b], i) => { put(out, HEAD + 8 * i, tag); put32(out, HEAD + 8 * i + 4, at); out.set(b, at); at += b.length; });
    return out;
  }
  return { isBox, kindOf, read, write };
};
