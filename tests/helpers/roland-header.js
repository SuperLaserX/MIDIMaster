// A right Roland message (F0 41 <device> <model> ... <sum> F7) made wrong in one place of its header or sum: its unit must ignore every one of them.
export function wrongHeaders(msg, model, otherDevice = 0x11) {
  const m = Array.from(msg), at = 3 + model.length, id = (x) => Uint8Array.from([...m.slice(0, 3), ...x, ...m.slice(at)]), put = (i, v) => { const b = Uint8Array.from(m); b[i] = v; return b; };
  return [['one more 0 in the model ID', id([0, ...model])], ['a model ID one byte short', id(model.slice(1))], ['another model ID', id([...model.slice(0, -1), model.at(-1) ^ 1])],
    ['another device ID', put(2, otherDevice)], ['another maker', put(1, 0x42)], ['a wrong checksum', put(m.length - 2, m.at(-2) ^ 1)]];
}
