// The maps of the units after the Motif ES (Motif ES Rack, S90 ES, MO): its map (yamaha-motif-es-map.js) with what each unit changes.

/** Two reverb types start with other settings on all of them: type: { setting: start value }. */
const REVERBS = { '1.2': { 2: 18, 10: 31, 12: 69 }, '1.8': { 7: 7 } };
/** change: { blocks: { base: [bytes, rows, how many when new] }, waves: [[category, names]] behind the others, phrases }. */
export function changedMap(es, { blocks, waves = [], ...more }) {
  const out = { ...es.BLOCKS };
  for (const [base, [len, rows, n]] of Object.entries(blocks)) {
    const by = new Map((es.BLOCKS[base]?.[2] ?? []).map((r) => [r[0], r]));
    for (const r of rows) { by.set(r[0], r); if (r[1] === 1) by.delete(r[0] + 1); }
    out[base] = [n ?? es.BLOCKS[base][0], len, [...by.values()].sort((a, b) => a[0] - b[0])];
  }
  const rev = Object.fromEntries(Object.entries(es.EFFECTS.rev).map(([type, [cls, name, rows]]) => [type, [cls, name, rows.map((r) => { const start = REVERBS[type]?.[r[0]]; return start === undefined ? r : [...r.slice(0, 4), start, ...r.slice(5)]; })]]));
  const LENGTHS = Object.fromEntries(Object.entries(es.BLOCKS).map(([base, [, len]]) => [base, len]));
  return { ...es, LENGTHS, blocks: out, WAVES: [...es.WAVES, ...waves], EFFECTS: { ...es.EFFECTS, rev }, ...more };
}
