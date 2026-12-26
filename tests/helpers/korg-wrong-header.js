// Korg emulator tests: a unit ignores messages with another maker, model or MIDI channel in the header.
// Whole messages, F0 to F7, go in at the unit's own MIDI input. A wrong ID in an editor is found only this way.
import assert from 'node:assert/strict';

const flat = (list) => (!list ? [] : typeof list[0] === 'number' ? [Uint8Array.from(list)] : Array.from(list, (m) => Uint8Array.from(m)));
const hex = (b) => Buffer.from(b).toString('hex');
/** The SysEx messages in what a unit sent: one stream or a list; clocks and Active Sensing taken out. */
const sysex = (out) => { const all = [], b = (!out ? [] : typeof out[0] === 'number' ? [...out] : Array.from(out).flatMap((m) => [...m])).filter((v) => v < 0xf8); let at = -1; b.forEach((v, i) => { if (v === 0xf0) at = i; else if (v === 0xf7 && at >= 0) { all.push(hex(b.slice(at, i + 1))); at = -1; } }); return all; };

/** The headers to try: [what, byte, value]. The model is byte 3, or bytes 3 to 5 after a zero. */
export function wrongHeaders(m, { channel = true } = {}) {
  const model = m[3] === 0 ? [3, 4, 5] : [3];
  return [['maker', 1, 0x41], ...(channel ? [['channel', 2, (m[2] & 0x70) | ((m[2] + 5) & 15)]] : []), ...model.map((i) => ['model', i, m[i] ^ 1]), ['model', model.at(-1), m[model.at(-1)] ^ 0x10]];
}

/**
 * Without a request (a unit that gives nothing), memory() is needed.
 * write: a message (or a list of them) that changes what the unit gives for `request`.
 * send(message): what the unit sent for it. memory(): what the unit holds; without it, the answer to the request says so.
 * only: the one part of the header that the unit looks at.
 * says: the answers a unit gives to a message that is not for it (a refusal), as a test of the hex text.
 */
export async function ignoresOthers({ write, request, send, memory = null, says = null, channel = true, only = null }) {
  const writes = flat(write), all = async (list) => { const out = []; for (const m of list) out.push(...sysex(await send(m))); return out; };
  const other = (list, [, at, v]) => list.map((m) => { if (m[0] !== 0xf0) return m; const x = Uint8Array.from(m); x[at] = v; return x; });
  const now = async () => { if (memory) return hex(await memory()); const a = await all([request]); assert.ok(a.length, 'the unit answers its own request'); return a.join(); };
  const before = await now();
  for (const h of wrongHeaders(request ?? writes[0], { channel })) {
    if (only && h[0] !== only) continue;
    const name = `${h[0]}: byte ${h[1]} = ${h[2].toString(16)}`;
    for (const [what, list] of [['a write', writes], ['a request', request ? [request] : []]]) { const got = (await all(other(list, h))).filter((a) => !says?.(a)); assert.deepEqual(got, [], `${what} with another ${name} is answered`); }
    assert.equal(await now(), before, `a write with another ${name} is taken`);
  }
  await all(writes); assert.notEqual(await now(), before, 'the right header is taken');
  if (request) assert.ok((await all([request])).length, 'and answered');
}
