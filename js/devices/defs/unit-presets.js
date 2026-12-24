// Factory presets the unit itself sends: the editor holds their names only and reads a preset from the unit.
//
//   needsUnit(api, 'LXP-5', 'its presets')     // throws in plain words when no unit is connected
//   const kept = unitPresets({ id: 'alesis-midiverb3', unit: 'MIDIVerb III', what: 'factory programs', count: 100, size: 16,
//     read: async (api, n, state) => Uint8Array }); // one preset from the unit (state: an object all() hands to every read)
//   kept.fetch(api, n)      // the preset: the kept one, else read from the unit and kept
//   kept.all(api)           // every preset, those not kept yet read first (all(api, onProgress, state))
//   kept.get(n)             // the kept one, or null
//   withUnitPresets(def, kept)                 // the Branch Library entry, opened with the device
//
// Keeping is for units where a preset is slow to read, or needs the user at the panel: all read so far are one Branch Library
// entry of the device, which opens with it. Deleting the entry makes the editor read them again. Nothing of the demo unit is kept.
const MAGIC = 'MMUP';

export function needsUnit(api, unit, what = 'its factory presets') {
  if (api?.g && api.g.connected === false) throw new Error(`Connect the ${unit} first: the editor reads ${what} from the unit.`);
}

export function unitPresets(o) {
  const kind = `${o.id}-unit-presets`, label = `${o.unit} ${o.what}`, head = Uint8Array.from(`${MAGIC}${o.id}\0`, (c) => c.charCodeAt(0));
  const note = `The ${o.what} read from the ${o.unit} so far. Kept here so each is read only once. Delete this entry to read them again.`;
  let rows = new Map(), from = null;
  const good = (n, b) => n < o.count && b.length === o.size;
  /** number, bytes of each preset; or null: another file, or a damaged one. */
  function open(bytes) {
    const b = Uint8Array.from(bytes), each = 2 + o.size, out = new Map();
    if (b.length <= head.length || (b.length - head.length) % each || !head.every((v, i) => b[i] === v)) return null;
    for (let i = head.length; i < b.length; i += each) { const n = b[i] | (b[i + 1] << 8), d = b.slice(i + 2, i + each); if (!good(n, d)) return null; out.set(n, d); }
    return out;
  }
  function pack() {
    const list = [...rows].sort((a, b) => a[0] - b[0]), out = new Uint8Array(head.length + list.length * (2 + o.size));
    out.set(head);
    list.forEach(([n, d], i) => { const at = head.length + i * (2 + o.size); out[at] = n & 255; out[at + 1] = n >> 8; out.set(d, at + 2); });
    return out;
  }
  const entries = async (g) => (g?.host?.library && g.entry?.id ? (await g.host.library.list(g.entry.id)).filter((e) => e.kind === kind).sort((a, b) => (b.created ?? 0) - (a.created ?? 0)) : []);
  async function save(g) {
    if (!g?.host?.library || !g.entry?.id) return;
    const before = await entries(g);
    await g.host.library.put({ device: g.entry.id, name: `${label} (${rows.size} of ${o.count})`, bytes: pack(), kind, notes: note });
    for (const e of before) await g.host.library.remove?.(e.id);
    from = g.entry.id;
    g.emit?.('library');
  }
  async function readOne(api, n, state) {
    needsUnit(api, o.unit, `its ${o.what}`);
    const d = Uint8Array.from(await o.read(api, n, state));
    if (!good(n, d)) throw new Error(`The ${o.unit} sent something else than this preset.`);
    return d;
  }
  const get = (n) => (rows.has(n) ? rows.get(n).slice() : null);
  const demo = (api) => !!api.g?.demo;
  return {
    kind, label, get, pack, open,
    get size() { return rows.size; },
    get complete() { return rows.size === o.count; },
    async fetch(api, n) {
      if (demo(api)) return readOne(api, n);
      if (!rows.has(n)) { rows.set(n, await readOne(api, n)); await save(api.g); }
      return get(n);
    },
    /** Every preset, in order. What was read is kept, even when the unit stops answering on the way. */
    async all(api, onProgress, state = {}) {
      const out = [], before = rows.size;
      try {
        for (let n = 0; n < o.count; n++) {
          if (demo(api)) out.push(await readOne(api, n, state));
          else { if (!rows.has(n)) rows.set(n, await readOne(api, n, state)); out.push(get(n)); }
          onProgress?.(n + 1, o.count);
        }
      } finally { if (rows.size > before) await save(api.g); }
      return out;
    },
    clear() { rows = new Map(); from = null; },
    async restore(g) {
      for (const e of await entries(g)) { const r = open(e.bytes); if (r) { rows = r; from = g.entry.id; return; } }
      if (from && from === g.entry?.id) { rows = new Map(); from = null; } // the entry was deleted
    },
    file: { kind, label, accept: '.bin', ext: '.bin', identify: (bytes) => { const r = open(bytes); return r?.size ? { name: `${label} (${r.size} of ${o.count})`, notes: note } : null; } },
  };
}

/** Puts the Branch Library entry and its reopening on the definition. */
export function withUnitPresets(def, kept) {
  const before = def.restore;
  def.files = [...(def.files ?? []), kept.file];
  def.unitPresets = kept;
  def.restore = async (g) => { await before?.(g); await kept.restore(g); };
  return def;
}
