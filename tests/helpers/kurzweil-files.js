// Kurzweil object files for the tests.

/** A .KRZ / .K25 / .K26 file of [{type, id (as in the file), name, data}]: blocks of objects, then the sample words. */
export function krzFile(objects, words = new Int16Array(0)) {
  const blocks = [];
  for (const o of objects) {
    const name = [...o.name].map((c) => c.charCodeAt(0)); name.push(0); if (name.length & 1) name.push(0);
    const at = name.length + 2, size = 4 + at + o.data.length, hash = o.type >= 128 ? 0x8000 | (o.type - 96 - 32) << 10 | o.id : o.type << 8 | o.id, pad = size & 1;
    const body = [hash >> 8 & 255, hash & 255, size >> 8, size & 255, at >> 8, at & 255, ...name, ...o.data, ...(pad ? [0] : [])], len = body.length + 4 + 4;
    blocks.push(...[-len >> 24 & 255, -len >> 16 & 255, -len >> 8 & 255, -len & 255], ...body, 0, 0, 0, 0);
  }
  const start = 32 + blocks.length + 4, out = new Uint8Array(start + words.length * 2);
  out.set([0x50, 0x52, 0x41, 0x4d, start >> 24, start >> 16, start >> 8, start]); out.set(blocks, 32);
  words.forEach((w, i) => { out[start + 2 * i] = w >> 8; out[start + 2 * i + 1] = w; });
  return out;
}
