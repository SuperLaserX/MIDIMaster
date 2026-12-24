// Roland sample banks (.svz with USPa / USDa sections), as the MV-1's card brings them: the list only. A bank is never changed.
// The sound in them is stored scrambled, not as plain samples, so it is neither played nor taken out here. Layout and
// checks: docs/devices/roland-mv1.md, "Sample banks".
//
//   readBankList(file)  (async; a File or Blob, read in small pieces) -> [{ name, rate, channels, frames }], or null: not a sample bank

const RECORD = 64; const HEAD = 156; // bytes of a list entry; bytes before the sound of a sample
const text = (v, o, n) => { let s = ''; for (let i = 0; i < n; i++) s += String.fromCharCode(v.getUint8(o + i)); return s; };
const damaged = () => new Error('The bank is damaged.');

export async function readBankList(file) {
  const get = async (at, n) => { if (at + n > file.size) throw damaged(); return new DataView(await file.slice(at, at + n).arrayBuffer()); };
  if (file.size < 48) return null;
  const top = await get(0, 28);
  if (text(top, 0, 4) !== 'SVZa') return null;
  const end = top.getUint32(24, true);
  if (end < 32 || end > 4096 || end % 16) throw damaged();
  const table = await get(0, end); const part = {};
  for (let o = 16; o < end; o += 16) part[text(table, o, 4)] = { at: table.getUint32(o + 8, true), size: table.getUint32(o + 12, true) };
  if (!part.USPa || !part.USDa) return null;
  const list = await get(part.USPa.at, part.USPa.size);
  const [count, size, first] = [0, 4, 8].map((o) => list.getUint32(o, true));
  if (size !== RECORD || count > 4096 || first + count * size > part.USPa.size) throw damaged();
  const index = await get(part.USDa.at, 16 + 16 * count);
  const out = [];
  for (let i = 0; i < count; i++) {
    const at = index.getUint32(16 + 16 * i + 4, true); const bytes = index.getUint32(16 + 16 * i + 8, true);
    if (at + bytes > part.USDa.size || bytes < HEAD) throw damaged();
    const head = await get(part.USDa.at + at, 16);
    if (text(head, 0, 4) !== 'SMPd') throw damaged();
    const channels = head.getUint8(8) - 0x30;
    if (channels !== 1 && channels !== 2) throw damaged();
    out.push({ name: text(list, first + i * size, 16).replace(/[^\x20-\x7e]/g, ' ').trimEnd(), rate: head.getUint32(12, true), channels, frames: Math.floor((bytes - HEAD) / 2 / channels) });
  }
  return out;
}
