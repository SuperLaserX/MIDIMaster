// The user's manual maps for Head Library translations, saved as the default of a device pair: where each
// setting of another model's sound goes on this one (devices/mapping.js applies them; the map dialog,
// devices/generic/views/mapping.js, makes them). They live in mappings.json at the library folder's root
// (store.js, as aliases.json) and apply to every translation from that model into that object.
//
// A map: [{path, to}] over the shared synth model's fields (core/mainlib/common.js): path "filter.cutoff",
// "osc.0.wave"; to: a parameter key of the target object, or null (not used). Fields without an entry go
// where the translator puts them.
//
//   mappingsDoc(pairs)                 the file: {format: 'midimaster-mappings', version: 1, pairs: {key: map}}
//   pairKey(from, to, objKey)          "roland-jp8080>roland-vsynthxt/patch"
//   setSavedMappings(pairs)            used by every lookup (store.js on load and on change)
//   savedMapping(from, to, objKey)     the saved map of a pair, or null

const clean = (map) => (Array.isArray(map) ? map : [])
  .filter((m) => m && typeof m.path === 'string' && m.path && (m.to === null || typeof m.to === 'string'))
  .map((m) => ({ path: m.path, to: m.to }));

/** The pairs without broken entries or empty maps. */
export function cleanPairs(pairs) {
  const out = {};
  for (const [k, map] of Object.entries(pairs || {})) {
    const m = clean(map);
    if (m.length && /^[^>]+>[^/]+\/.+$/.test(k)) out[k] = m;
  }
  return out;
}

export const pairKey = (from, to, objKey) => `${from}>${to}/${objKey}`;
export const mappingsDoc = (pairs) => ({ format: 'midimaster-mappings', version: 1, pairs: cleanPairs(pairs) });

let saved = {};
export function setSavedMappings(pairs) { saved = cleanPairs(pairs); }
export const savedMappings = () => structuredClone(saved);
export function savedMapping(from, to, objKey) {
  const m = from && to && objKey ? saved[pairKey(from, to, objKey)] : null;
  return m ? m.map((x) => ({ ...x })) : null;
}
