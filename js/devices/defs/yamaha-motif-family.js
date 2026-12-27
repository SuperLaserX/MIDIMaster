// The Motif ES line: which blocks make the objects of each unit, and a whole object of one unit as another one of the line takes it.
const elements = [4, ['410000', '410020', '420000', '430000', '440000', '440040', '440050']], drumKeys = [73, ['470000', '470020', '480000', '490000', '4a0000']];
const VOICE = ['407000', '400000', '400040', '400100', '400200', '400300', '400400', '400500', '400600', elements];
const DRUM = ['467000', '460000', '460040', '460100', '460200', '460300', '460400', '460500', drumKeys];
const own = (first, blocks, part, parts, more) => [`${first}0000`, ...blocks.map((b) => first + b), [parts, [`${first[0]}${part}`]], ...more];
const FULL = ['0100', '0200', '0300', '0400', '1000', '1100', '2000'], SHORT = ['0100', '0200', '1000', '1100'];
/** The blocks of each object, in the order the unit sends them: a block, or [how many, blocks, the number of the first]. */
export const OBJECTS = {
  voice: { header: [0x0f, 0], blocks: VOICE }, drum: { header: [0x2f, 0], blocks: DRUM },
  performance: { header: [0x4f, 0], blocks: own('30', FULL, '10000', 4, [[3, ['316000']], [5, ['344000']]]) },
  mixing: { header: [0x5f, 0], blocks: own('36', FULL, '70000', 16, [[3, ['376000']], [5, ['384000']]]) },
  master: { header: [0x7f, 0], blocks: ['330000', [4, ['320000']]] },
  system: { header: null, blocks: ['000000', '001000', '002000', '002100', '002200'] },
};
/** The older layout of the S90: plug-in parts without audio blocks, a variation in place of the audio input's insertions, no arpeggio buttons. */
const S90_ELEMENTS = [4, elements[1].slice(0, 6)], OLD = ['0100', '0200', '0300', '1000', '2000'];
export const S90_OBJECTS = {
  voice: { header: [0x0f, 0], blocks: [...VOICE.slice(0, -1), S90_ELEMENTS] }, drum: { header: [0x2f, 0], blocks: DRUM },
  performance: { header: [0x4f, 0], blocks: own('30', OLD, '10000', 4, [[3, ['316000']]]) }, mixing: { header: [0x5f, 0], blocks: own('36', OLD, '70000', 16, [[3, ['376000']]]) },
  master: OBJECTS.master, system: { header: null, blocks: ['000000', '002000'] },
};
const without = (kind, ...bases) => ({ ...OBJECTS[kind], blocks: OBJECTS[kind].blocks.filter((b) => !bases.includes(b)) });
export const MO_OBJECTS = { ...OBJECTS, performance: { header: [0x4f, 0], blocks: own('30', SHORT, '10000', 4, []) }, mixing: { header: [0x5f, 0], blocks: own('36', SHORT, '70000', 16, []) }, system: without('system', '001000') };
export const RACK_OBJECTS = {
  voice: { header: [0x0f, 0], blocks: ['407000', '400700', ...VOICE.slice(1)] }, drum: { header: [0x2f, 0], blocks: ['467000', '460600', ...DRUM.slice(1)] },
  performance: { header: [0x4f, 0], blocks: own('30', SHORT, '10000', 4, [[2, ['316000']]]) }, mixing: { header: [0x5f, 0], blocks: own('36', SHORT, '70000', 16, [[2, ['376000']]]) },
  system: without('system', '002200'),
};
/** The MOTIF-RACK: the S90's layout with the Rack's audition; no performances, no masters, two plug-in parts. */
export const OLD_RACK_OBJECTS = {
  voice: { header: [0x0f, 0], blocks: [...RACK_OBJECTS.voice.blocks.slice(0, -1), S90_ELEMENTS] }, drum: RACK_OBJECTS.drum,
  mixing: { header: [0x5f, 0], blocks: own('36', ['0100', '0200', '1000'], '70000', 16, [[2, ['376000']]]) }, system: { header: null, blocks: ['000000', '002000'] },
};
/** Units of the line: their objects, and the blocks that are longer than the Motif ES's. */
const UNITS = { 'yamaha-motif-es': { objects: OBJECTS }, 'yamaha-mo6': { objects: MO_OBJECTS }, 'yamaha-motif-es-rack': { objects: RACK_OBJECTS }, 'yamaha-s90es': { objects: OBJECTS, lengths: { 410000: 30, '410020': 31 } } };

/** The bytes of an object of the unit `from`, block by block: Map('block.number' -> bytes); null when they are not one. F: a format of the line. */
function blocksOf(F, from, key, bytes) {
  const u = UNITS[from], out = new Map();
  let at = 0;
  if (!u?.objects[key]) return null;
  const add = (base, i) => { const len = u.lengths?.[base] ?? F.LENGTHS[base]; out.set(`${base}.${i}`, bytes.subarray(at, at + len)); at += len; };
  for (const b of u.objects[key].blocks) if (typeof b === 'string') add(b, 0); else for (let i = 0; i < b[0]; i++) for (const base of b[1]) add(base, i);
  return at === bytes.length ? out : null;
}
/** Where a sound names a wave: [block, offset of its bank, offset of its number, the value of the user bank]. */
const WAVES = { voice: ['410000', 1, 3, 1], drum: ['470000', 1, 6, 2] };
/**
 * An object of another unit of the line in this unit's form: what this unit does not have is left out, what it has more starts as usual.
 * waves: how many this unit has. -> { data, lost: waves changed to a piano wave } or null.
 */
export function fromSibling(F, from, key, bytes, waves) {
  const blocks = blocksOf(F, from, key, bytes);
  if (!blocks) return null;
  const d = F.init(key), W = WAVES[key];
  let lost = 0;
  for (const b of F.KIND[key].blocks) {
    const x = blocks.get(`${b.base}.${b.i}`);
    if (x) d.set(x.subarray(0, b.len), b.at);
    if (W?.[0] !== b.base) continue;
    const bank = b.at + W[1], no = b.at + W[2], user = d[bank] === W[3], users = b.rows.find((r) => r[0] === W[1])[3] >= W[3];
    if (user ? users : (key === 'drum' && d[bank]) || (d[no] << 7 | d[no + 1]) < waves) continue;
    d[bank] = 0; d[no] = 0; d[no + 1] = 1;
    if (d[b.at]) lost++;
  }
  return { data: F.inRange(key, d), lost };
}

/**
 * The records of card files keep the blocks of the unit with the most (layout); the live objects of a smaller one (live) leave some out.
 * toLive(kind, data) the record's bytes as the live object; toFile(kind, live, data) them put back into the record; at(kind, offset) the
 * place of a byte of the live object in the record.
 */
export function fileForm(layout, live) {
  if (layout === live) return { toLive: (kind, d) => d.slice(0, live.KIND[kind].size), toFile: (kind, x, d) => { const o = Uint8Array.from(d); o.set(x); return o; }, at: (_kind, o) => o };
  const pairs = (kind) => live.KIND[kind].blocks.map((b) => [b, layout.KIND[kind].blocks.find((x) => x.base === b.base && x.i === b.i)]);
  return {
    toLive(kind, d) { const o = new Uint8Array(live.KIND[kind].size); for (const [b, f] of pairs(kind)) o.set(d.subarray(f.at, f.at + b.len), b.at); return o; },
    toFile(kind, x, d) { const o = Uint8Array.from(d); for (const [b, f] of pairs(kind)) o.set(x.subarray(b.at, b.at + b.len), f.at); return o; },
    at(kind, o) { const [b, f] = pairs(kind).find(([q]) => o >= q.at && o < q.at + q.len); return f.at + o - b.at; },
  };
}
