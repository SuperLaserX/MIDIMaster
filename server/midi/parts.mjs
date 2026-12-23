/**
 * A long message in parts of at most `size` bytes, in order. No part after the first starts with a real-time byte
 * (F8-FF, e.g. the pauses inside a Drawmer M500 dump): the library would send it as a message of its own, so the cut
 * moves back to a data byte.
 */
export function sysexParts(bytes, size) {
  const out = [];
  for (let from = 0; from < bytes.length;) {
    let to = Math.min(from + size, bytes.length);
    if (to < bytes.length) {
      let cut = to;
      while (cut > from + 1 && bytes[cut] >= 0xf8) cut--;
      if (cut > from + 1) to = cut;
    }
    out.push(bytes.subarray(from, to));
    from = to;
  }
  return out;
}
