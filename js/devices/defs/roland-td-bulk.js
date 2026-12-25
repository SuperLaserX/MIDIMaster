// Bulk dumps of the Roland V-Drums modules with one program (TD-20, TD-12): messages, the editor's copy of the memory, and waiting for a dump.
//
// F0 41 <device> <model> 12 <address, 4 bytes> <data> <sum> F7. The unit knows no request: it sends when BULK DUMP is executed on its panel.
// It takes a dump on nearly every page. An object (a kit, the setup ...) goes as blocks of 112 bytes, packed 8 for 7: first the high bits, bit 0
// for the first of the seven. The address is the object's, with the block's number in its third byte. The unit wants the blocks in order; about a
// second after the last one it puts what came into its memory. An object that does not follow the one before in its list needs that silence first.

export const BLOCK = 112;
/** ms: from message to message as the unit itself sends (one in 100 ms), and until it has kept an object. */
export const GAP = 55, SETTLE = 2000;
const upTo = (n) => Array.from({ length: n }, (_, i) => i);

export function pack(d) {
  const out = [];
  for (let i = 0; i < d.length; i += 7) { const g = d.subarray(i, i + 7); let hi = 0; g.forEach((v, k) => { hi |= (v >> 7) << k; }); out.push(hi, ...[...g].map((v) => v & 127)); }
  return out;
}
export function unpack(b) {
  const out = [];
  for (let i = 0; i < b.length; i += 8) for (let k = 1; k < 8 && i + k < b.length; k++) out.push(b[i + k] | (((b[i] >> (k - 1)) & 1) << 7));
  return Uint8Array.from(out);
}
const packedLength = (n) => n + Math.ceil(n / 7);

/** objects: { key: { at: first address byte, count, size, word } } in the order of the unit's own list. */
export function bulk({ name, model, objects }) {
  const HEAD = 4 + model.length, keys = Object.keys(objects), blocks = (key) => Math.ceil(objects[key].size / BLOCK);
  const sizeOf = (key, b) => Math.min(BLOCK, objects[key].size - b * BLOCK);
  /** The messages of one object. */
  function messages(key, n, data, dev = 0x10) {
    const o = objects[key];
    if (!o || n < 0 || n >= o.count) throw new Error(`The ${name} has no such ${o?.word ?? 'object'}.`);
    if (data.length !== o.size) throw new Error(`A ${o.word} of the ${name} is ${o.size} bytes, not ${data.length}.`);
    return upTo(blocks(key)).map((b) => {
      const body = [o.at, n + (b >> 7), b & 127, 0, ...pack(data.subarray(b * BLOCK, (b + 1) * BLOCK))];
      return Uint8Array.from([0xf0, 0x41, dev & 127, ...model, 0x12, ...body, (128 - (body.reduce((a, v) => a + v, 0) & 127)) & 127, 0xf7]);
    });
  }
  const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && model.every((v, i) => raw[3 + i] === v) && raw[HEAD - 1] === 0x12;
  /** One block: { key, n, block, data, last } or null for a message that is not a sound one of this unit. */
  function parse(raw) {
    if (!isOwn(raw) || raw.length < HEAD + 7 || raw[raw.length - 1] !== 0xf7) return null;
    const body = raw.subarray(HEAD, raw.length - 2), key = keys.find((k) => objects[k].at === body[0]);
    if (!key || body[3] || ([...body].reduce((a, v) => a + v, 0) + raw[raw.length - 2]) & 127) return null;
    const one = objects[key].count === 1, n = one ? 0 : body[1], block = (one ? body[1] << 7 : 0) + body[2];
    if (n >= objects[key].count || block >= blocks(key) || body.length - 4 !== packedLength(sizeOf(key, block))) return null;
    return { key, n, block, data: unpack(body.subarray(4)), last: block === blocks(key) - 1 };
  }
  /** Puts blocks together: feed(raw) gives an object { key, n, data } with its last block, null before. bad(): objects that lost a block. */
  function collector() {
    let cur = null, bad = 0;
    return {
      bad: () => bad,
      feed(raw) {
        const p = parse(raw);
        if (!p) return null;
        if (p.block === 0) { if (cur) bad++; cur = { key: p.key, n: p.n, next: 0, data: new Uint8Array(objects[p.key].size) }; }
        if (!cur || cur.key !== p.key || cur.n !== p.n || cur.next !== p.block) { if (cur || p.block) bad += p.last || cur ? 1 : 0; cur = null; return null; }
        cur.data.set(p.data, p.block * BLOCK); cur.next++;
        if (!p.last) return null;
        const { key, n, data } = cur; cur = null;
        return { key, n, data };
      },
    };
  }
  const collect = (msgs) => { const c = collector(); return msgs.map((m) => c.feed(m)).filter(Boolean); };

  // ---------------------------------------------------------------- the editor's copy: what the unit sent, and what was stored since
  const states = new WeakMap();
  function stateOf(x) {
    const at = x?.loadedKeys ?? x?.loaded ?? x;
    if (!states.has(at)) states.set(at, { ...Object.fromEntries(keys.map((k) => [k, new Map()])), place: {}, last: {}, waiting: null });
    return states.get(at);
  }
  const keep = (x, key, n, data) => { stateOf(x)[key].set(n, Uint8Array.from(data)); };

  /** Listens while the unit sends. Resolves with the state once what is wanted is here: { key, n } one object, { key } all of a kind, { key, any: true } the first of a kind (state.last tells which). */
  function listen(g, want, how, tell = () => {}) {
    const st = stateOf(g), tr = g.transport, there = () => (want.any ? true : want.n === undefined ? st[want.key].size === objects[want.key].count : st[want.key].has(want.n));
    if (!tr?.on) return Promise.reject(new Error('No MIDI input is open to receive the dump.'));
    st.waiting?.stop();
    const got = new Map();
    return new Promise((resolve, reject) => {
      let off = null, timer = null, count = 0, done = false;
      const c = collector();
      const end = () => { clearTimeout(timer); off?.(); if (st.waiting === me) st.waiting = null; g.setBusy?.(0); };
      const me = st.waiting = { stop: () => { end(); if (!done) reject(Object.assign(new Error('Waiting for the dump was stopped.'), { cancelled: true })); } };
      const fail = (text) => { end(); if (!done) reject(new Error(text)); };
      const wait = (ms) => { clearTimeout(timer); timer = setTimeout(() => { if (done) { end(); return; } fail(!count ? `Nothing arrived. ${how}` : `${c.bad() ? 'A part of the dump was lost. Send it again.' : 'The dump did not hold it.'} ${how}`); }, ms); };
      off = tr.on('sysex', (raw) => {
        if (!isOwn(raw)) return;
        count++; wait(3000); // the end of a dump: the unit sends one message in 0.1 s
        const o = c.feed(raw);
        if (count % 10 === 0) g.setBusy?.(1, `The ${name} sends: ${count} messages`);
        if (!o) return;
        keep(g, o.key, o.n, o.data); st.last[o.key] = o.n; got.set(`${o.key}:${o.n}`, o); tell(o);
        if (!done && (want.any ? o.key === want.key : got.has(`${want.key}:${want.n ?? objects[want.key].count - 1}`)) && there()) { done = true; resolve(st); }
      });
      wait(120000);
      if (tr.sim?.panel && typeof tr._reply === 'function') tr.sim.panel(want.key, want.any ? st.place[want.key] ?? 0 : want.n).forEach((m, i) => tr._reply(m, 60 + i)); // demo mode: as if EXECUTE was pressed
    });
  }
  /** The pause after a message: the unit's own pace; after the last block until it has kept the object. */
  const gapAfter = (raw) => (isOwn(raw) ? (parse(raw)?.last ? SETTLE : GAP) : 0);
  const total = keys.reduce((a, k) => a + objects[k].count * blocks(k), 0);
  return { name, objects, keys, blocks, total, messages, parse, isOwn, collector, collect, stateOf, keep, listen, gapAfter };
}
