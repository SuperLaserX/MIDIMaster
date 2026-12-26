// What a Korg unit says when it does not do as asked: function 22 write error, 24 data load error, 26 data format error
// (each unit's MIDI implementation). For def.refusal (generic/fulldump.js).

const TEXTS = { 0x22: 'write error', 0x24: 'data load error', 0x26: 'data format error' };

/**
 * A def.refusal. fnOf(raw) -> the function byte of a message of this unit, anything else for another message.
 * texts: {function: text, or (raw) -> text | null} in place of the common ones; null: that function is no refusal here.
 */
export const korgRefusal = (fnOf, texts = {}) => {
  const all = { ...TEXTS, ...texts };
  return (raw) => {
    const t = raw?.length <= 12 ? all[fnOf(raw)] : null;
    return (typeof t === 'function' ? t(raw) : t) || null;
  };
};
