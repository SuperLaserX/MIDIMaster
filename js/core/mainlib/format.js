// Head Library file formats (version 1). See intdocs/HEAD_LIBRARY.md.
//
//   mainlibrary.json  {format: 'midimaster-library', version, sublibraries: [{id, name, path | external}]}
//   sublibrary.json   {format: 'midimaster-sublibrary', version, id, name, created, notes, patches: [index rows]}
//   patches/<id>.json a patch (below)        samples/<id>.wav + samples/<id>.json (sample info)
//
// Patch: {format: 'midimaster-patch', version, id, name, kind, device: {id, maker, model, types},
//         category: {id, label, source}, tags, source: {file, bank, slot, imported},
//         settings: {group: {label: shown value}}, params: {key: raw value},
//         native: {object, bytes (base64)}, common?, samples: [{id, file, name, root, loop}], notes,
//         unit? (kind 'logue-unit' only: what a user unit is, logue-units.js),
//         links?, choices?: {<device id>: [{what, wanted, kind?, id?, options, suggested, value}]}}
//         (choices: decisions taken when it was translated for that device; value null = still open)

export const PATCH_FORMAT = 'midimaster-patch';
export const SUB_FORMAT = 'midimaster-sublibrary';
export const MAIN_FORMAT = 'midimaster-library';
export const VERSION = 1;

export function newId() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

// base64 without Buffer (browser and Node alike)
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
export function toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]; const b = bytes[i + 1]; const c = bytes[i + 2];
    s += B64[a >> 2] + B64[((a & 3) << 4) | ((b ?? 0) >> 4)] + (b === undefined ? '=' : B64[((b & 15) << 2) | ((c ?? 0) >> 6)]) + (c === undefined ? '=' : B64[c & 63]);
  }
  return s;
}
export function fromBase64(s) {
  const clean = String(s).replace(/[^A-Za-z0-9+/]/g, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let o = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const n = [0, 1, 2, 3].map((k) => (i + k < clean.length ? B64.indexOf(clean[i + k]) : 0));
    const v = (n[0] << 18) | (n[1] << 12) | (n[2] << 6) | n[3];
    if (o < out.length) out[o++] = (v >> 16) & 255;
    if (o < out.length && i + 2 < clean.length) out[o++] = (v >> 8) & 255;
    if (o < out.length && i + 3 < clean.length) out[o++] = v & 255;
  }
  return out;
}

/** A patch file with defaults filled in. */
export function makePatch(p) {
  return {
    format: PATCH_FORMAT, version: VERSION, id: p.id || newId(), name: p.name || 'Untitled', kind: p.kind || 'patch',
    device: p.device, category: p.category || { id: 'none', label: 'No category', source: 'none' }, tags: p.tags || [],
    source: { imported: new Date().toISOString(), ...(p.source || {}) },
    settings: p.settings || {}, params: p.params || {}, native: p.native || null,
    ...(p.common ? { common: p.common } : {}), samples: p.samples || [], notes: p.notes || '',
    ...(p.unit ? { unit: p.unit } : {}),
    ...(p.links?.length ? { links: p.links } : {}),
    ...(p.choices && Object.keys(p.choices).length ? { choices: p.choices } : {}),
  };
}

export function isPatch(o) { return o && o.format === PATCH_FORMAT && o.id && o.device?.id; }

/** What a shared model (common.js) holds, whatever the editor calls its object: 'sound' (one synth sound), 'rhythm' (a drum kit)
 *  or null. Sounds load into sounds and kits into kits: a Moog "preset" or a Waldorf "sound" is a Roland "patch". */
export function sharedKind(c) {
  if (['patch', 'program'].includes(c?.kind) && (c.osc || c.filter || c.amp)) return 'sound';
  return ['rhythm', 'drumkit'].includes(c?.kind) && c.notes ? 'rhythm' : null;
}
/** The same for an index row; rows written before `as` existed are judged by their kind. */
export function rowKind(r) {
  if (!r.hasCommon || 'as' in r) return r.as ?? null;
  if (/^(ensoniq-|akai-mpc|sequential-prophet200|kurzweil-pc3)/.test(r.device || '')) return null; // there these words mean something else
  return { sound: 'sound', preset: 'sound', tone: 'sound', patch: 'sound', program: 'sound', voice: 'sound', single: 'sound', kit: 'rhythm', drumkit: 'rhythm', rhythm: 'rhythm' }[r.kind] ?? null;
}

// a user unit in its row: enough to list the ones that fit a slot, and to keep one copy of each
const unitRow = ({ kind, platforms, made, version, api, dev, id, size, params, key }) => ({ kind, platforms, ...(made ? { made } : {}), version, api, dev, id, size, params: (params || []).map((x) => x.name), key });

/** The row kept for a patch in sublibrary.json (enough to list and filter without opening it).
 *  open: {<device id>: n} open translation choices (patch.choices, devices/patches.js), only when there are some. */
export function indexRow(p) {
  const open = {};
  for (const [dev, list] of Object.entries(p.choices || {})) { const n = (list || []).filter((c) => c.value === null).length; if (n) open[dev] = n; }
  return { id: p.id, name: p.name, kind: p.kind, device: p.device.id, model: p.device.model, types: p.device.types, category: p.category.id, tags: p.tags, samples: p.samples.length, native: !!p.native?.bytes, hasCommon: !!p.common, ...(p.common ? { as: sharedKind(p.common) } : {}), links: p.links?.length || 0, ...(p.unit ? { unit: unitRow(p.unit) } : {}), ...(Object.keys(open).length ? { open } : {}) };
}

export function makeSub(name, extra = {}) {
  return { format: SUB_FORMAT, version: VERSION, id: newId(), name, created: new Date().toISOString(), notes: '', patches: [], ...extra };
}

/** A default name from a file, folder or dump name: underscores become spaces. */
export function niceName(s) { return String(s ?? '').replace(/_+/g, ' ').replace(/\s+/g, ' ').trim(); }

// names that say nothing of what is inside: a dump's or a recording's own name
const PLAIN = /^((complete|partial|full|all|new|my|sysex|midi|data) )*(dump|recording|recorded sysex|sysex|import|backup|bank|data|untitled|sub-library)s?( ?\(?\d+\)?)?$|^settings and other data$|^recorded\b/i;

/**
 * The name offered for a new sub-library: what the data is called, or the device's model where that says nothing
 * ("Complete dump" -> "TherapSID"); a bank of the unit goes after its model ("Virus TI2 ROM M"). A name one of `subs`
 * already has gets a number.
 */
export function newSubName(name, { model = '', bank = false, subs = [] } = {}) {
  const n = niceName(name);
  const plain = !n || PLAIN.test(n);
  const base = !model ? n || 'New sub-library' : plain ? model : bank && !n.toLowerCase().includes(model.toLowerCase()) ? `${model} ${n}` : n;
  const taken = new Set(subs.map((s) => s.name.toLowerCase()));
  let out = base;
  for (let i = 2; taken.has(out.toLowerCase()); i++) out = `${base} ${i}`;
  return out;
}

/** {id, maker, model} of a catalog entry, as kept on a sub-library. */
export const deviceRef = (e) => (e ? { id: e.id, maker: e.maker, model: e.model } : null);

/** A safe file or folder name. */
export function fileName(s) {
  return String(s).replace(/[<>:"/\\|?*\x00-\x1f]+/g, '_').replace(/\s+/g, ' ').trim().slice(0, 80) || 'untitled';
}
