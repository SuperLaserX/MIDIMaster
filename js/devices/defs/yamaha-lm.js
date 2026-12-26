// Yamaha's drum units of 1984-1987 (PTX8, RX11, RX21, RX5): the bulk message their memory travels in, and an editor for a unit that gives
// and takes its memory only whole. No DOM. Each unit's definition says what its bytes mean.
//
// The message: F0 43 0n 7E { cH cL id hex cs } ... F7   id = ten letters ("LM  8517  "); cH cL = how many bytes id and hex have (7 bits each);
// hex = each byte as two ASCII digits; cs = 7-bit negative sum of id and hex. F0 43 2n 7E id F7 asks for it.
export const YAMAHA = 0x43;
const HEX = '0123456789ABCDEF', text = (s) => Array.from(s, (c) => c.charCodeAt(0));
const digit = (c) => (c >= 48 && c < 58 ? c - 48 : c >= 65 && c < 71 ? c - 55 : -1);
const devOf = (ctx) => (ctx?.deviceId ?? 0) & 15;
export const same = (a, b) => (a?.length ?? 0) === (b?.length ?? 0) && (!a || a.every((x, i) => x === b[i]));

/** One kind of bulk message. id: ten letters; size: the bytes it carries (null: any); block: the bytes of a full block;
 * plain: the request goes without the id (RX5, RX11, RX21); once: only the first block has the id, the others hold as many letters more (RX5). */
export function lmBulk({ id, size = null, block = 2043, kind = 0x7e, plain = false, once = false }) {
  const ID = text(id), at = (r, p) => ID.every((c, i) => r[p + i] === c);
  const isDump = (r) => r[0] === 0xf0 && r[1] === YAMAHA && r[2] >> 4 === 0 && r[3] === kind && at(r, 6);
  const isAsk = (r) => r[0] === 0xf0 && r[1] === YAMAHA && r[2] >> 4 === 2 && r[3] === kind && (plain ? r[4] === 0xf7 : at(r, 4));
  /** The bytes of a message, or null when it is not one, damaged or cut short. */
  function bytesOf(r) {
    if (!isDump(r)) return null;
    const out = [];
    let p = 4;
    while (r[p] !== 0xf7) {
      const n = (r[p] << 7) | r[p + 1], end = p + 2 + n, skip = once && p > 4 ? 0 : ID.length;
      if (!(end + 1 < r.length) || n < skip || n & 1 || (skip && !at(r, p + 2))) return null;
      let s = 0;
      for (let i = p + 2; i <= end; i++) s += r[i];
      if (s & 0x7f) return null;
      for (let q = p + 2 + skip; q < end; q += 2) { const a = digit(r[q]), b = digit(r[q + 1]); if (a < 0 || b < 0) return null; out.push((a << 4) | b); }
      p = end + 1;
    }
    return size === null || out.length === size ? Uint8Array.from(out) : null;
  }
  function message(ctx, bytes) {
    const out = [0xf0, YAMAHA, devOf(ctx), kind];
    for (let i = 0, n; i < bytes.length; i += n) {
      const bare = once && i > 0; n = block + (bare ? ID.length / 2 : 0);
      const body = [...(bare ? [] : ID), ...Array.from(bytes.subarray(i, i + n)).flatMap((b) => [HEX.charCodeAt(b >> 4), HEX.charCodeAt(b & 15)])];
      out.push(body.length >> 7, body.length & 0x7f, ...body, -body.reduce((a, x) => a + x, 0) & 0x7f);
    }
    return [...out, 0xf7];
  }
  return { size, isDump, isAsk, bytesOf, message, ask: (ctx) => [0xf0, YAMAHA, 0x20 | devOf(ctx), kind, ...(plain ? [] : ID), 0xf7] };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/**
 * The editor of a memory that travels whole. A page is a window on a part of it (one voice of 64, all chains): what is changed there waits,
 * with the changes of the other pages, until Send changes reads the unit, puts them in, sends all of it back and reads it again.
 *
 * o: name; bulk (lmBulk); empty() -> the bytes before anything is read; windows: { key: { at, size, count = 1, label(no), detail(bytes, no) } };
 *    timeout: ms for the unit's answer; settle: ms it needs after a dump; noAnswer, notTaken: what to check; after: said after a send;
 *    wake(ctx) -> messages sent before each request; busy(st) -> why it cannot go now, or null; sent(st): after a send that came back the same;
 *    merge(st, bytes, look) -> bytes with the changes put in (instead of byte by byte; look: only for the pages, nothing is sent);
 *    turn(api, 'read' | 'send' | 'check') -> Promise<boolean>: the user sets a page on the unit before each dump (RX5); false: stopped. The first read of a send is told by `before`. One read then fills every page
 *    file: { read(api) -> Promise<bytes>, save(api, bytes) -> Promise, made }: a unit without messages (RX15): its memory comes from a file and goes into one
 *    extra(st, copy) -> pending items beside the windows; tidy(bytes) -> bytes, made right before they are sent
 */
export function wholeMemory(o) {
  const states = new WeakMap(), { name, bulk, windows } = o, keys = Object.keys(windows);
  function stateOf(x) {
    const key = x?.loadedKeys ?? x?.loaded ?? x ?? states;
    if (!states.has(key)) states.set(key, { ...(o.file ? { copy: o.empty(), work: o.empty() } : { copy: null, work: null }), at: 0, before: null, clip: {}, places: Object.fromEntries(keys.map((k) => [k, { no: 0, held: false, next: null, jump: false }])) });
    const st = states.get(key);
    if (o.demo && x?.demo && !st.at) { st.copy = o.demo(); st.work = Uint8Array.from(st.copy); st.at = Date.now(); }
    return st;
  }
  const image = (st) => st.work ?? st.copy ?? (st.blank ??= o.empty());
  const part = (bytes, key, no = 0) => { const w = windows[key], a = w.at + w.size * no; return bytes.slice(a, a + w.size); };
  const put = (bytes, key, no, d) => bytes.set(d.subarray(0, windows[key].size), windows[key].at + windows[key].size * no);
  const dataOf = (x) => x?.objectData ?? x?.data ?? {}, has = (x, key) => (x?.loadedKeys ?? x?.loaded)?.has?.(key);
  /** What the pages show goes into the working copy. x: g or its ctx. A page counts once it holds what was handed to it. */
  function sync(x) {
    const st = stateOf(x);
    if (!st.copy) return st;
    // without messages the page of the whole memory is the memory: one from the library goes under the changes made here
    if (o.file && has(x, 'memory') && dataOf(x).memory.length === st.copy.length && !same(dataOf(x).memory, st.copy)) { const next = Uint8Array.from(dataOf(x).memory); st.work = merged(st, next, true); st.copy = next; st.at = Date.now(); }
    for (const key of keys) {
      const p = st.places[key], d = dataOf(x)[key];
      if (!has(x, key) || d?.length !== windows[key].size) continue;
      if (p.next) Object.assign(p, { no: p.next.no, held: true, next: null });
      if (p.held) put(st.work, key, p.no, d);
    }
    return st;
  }
  async function turned(api, what) { if (o.turn && what !== 'first' && !(await o.turn(api, what))) throw Object.assign(new Error('Stopped.'), { cancelled: true, quiet: true }); }
  async function request(api, what = 'read') {
    if (o.file) return o.file.read(api);
    await turned(api, what);
    try {
      for (const m of o.wake?.(api.ctx) ?? []) await api.g.client.send(Uint8Array.from(m));
      const r = await api.g.client.request(Uint8Array.from(bulk.ask(api.ctx)), { match: (_m, raw) => bulk.isDump(raw), timeout: o.timeout });
      const bytes = bulk.bytesOf(r.raw ?? r);
      if (!bytes) throw Object.assign(new Error(`The ${name}'s memory came damaged. Read it again.`), { told: true });
      return bytes;
    } catch (err) {
      if (err?.cancelled || err?.told) throw err;
      throw new Error(`The ${name} did not send its memory. ${o.noAnswer}`);
    }
  }
  /** The changes made here, on top of `bytes`. */
  const merged = (st, bytes, look = false) => (o.merge ? o.merge(st, bytes, look) : bytes.map((b, i) => (st.work[i] !== st.copy[i] ? st.work[i] : b)));
  function show(g, st) {
    for (const key of keys) { const p = st.places[key]; if (o.turn) p.held = true; if (p.held) { p.next = null; g.setObjectData?.(key, part(st.work, key, p.no)); } }
    g.setObjectData?.('memory', Uint8Array.from(st.copy));
    g.emit?.('groove-batch', { reload: true });
  }
  async function read(api, drop = null) {
    const g = api.g, st = sync(g), bytes = await request(api);
    if (drop && st.copy) put(st.work, drop, st.places[drop].no, part(st.copy, drop, st.places[drop].no));
    st.work = st.copy ? merged(st, bytes, true) : Uint8Array.from(bytes);
    st.copy = bytes; st.at = Date.now();
    show(g, st);
    return st;
  }
  async function rewrite(api, { title, text: words, button, change }) {
    if (o.file) {
      const st = sync(api.g), next = change(st.copy);
      await o.file.save(api, next); st.copy = next; st.work = Uint8Array.from(next); o.sent?.(st); show(api.g, st);
      return { good: true, kept: false };
    }
    const g = api.g, st = sync(g), busy = o.busy?.(st);
    if (busy) throw new Error(busy);
    if (!(await api.confirm(title, `${words} The ${name} is read first and takes its whole memory.${o.before ? ` ${o.before}` : ''}`, button))) return null;
    try {
      g.setBusy?.(1, `Reading the ${name}`);
      const now = await request(api, 'first'), next = o.tidy ? o.tidy(change(now)) : change(now);
      g.setBusy?.(1, `Sending to the ${name}`);
      const message = bulk.message(api.ctx, next);
      await turned(api, 'send');
      await g.client.send(Uint8Array.from(message));
      await sleep(message.length * 0.32 + (o.settle ?? 400)); // DIN MIDI: 320 us a byte
      g.setBusy?.(1, 'Reading back');
      const back = await request(api, 'check'), good = same(o.compare?.(next) ?? next, o.compare?.(back) ?? back);
      if (!same(now, back)) st.before = now;
      st.copy = back; st.at = Date.now();
      if (good) { st.work = Uint8Array.from(back); o.sent?.(st); show(g, st); }
      return { good, kept: same(now, back) };
    } finally { g.setBusy?.(0); }
  }
  const tell = (api, r) => {
    if (o.file) { api.toast(o.file.made, 'good', 9000); return []; }
    if (r.good) { api.toast(`Sent and read back: the same.${o.after ? ` ${o.after}` : ''}`, 'good', 7000); return []; }
    return [r.kept ? `The ${name} did not take it. ${o.notTaken}` : `The ${name} holds something else than was sent. The changes are kept here.`];
  };
  function pending(x) {
    const st = sync(x), items = [];
    if (!st.copy) return items;
    for (const key of keys) {
      const w = windows[key];
      for (let no = 0; no < (w.count ?? 1); no++) {
        const was = part(st.copy, key, no), now = part(st.work, key, no);
        if (!same(was, now)) items.push({ key: `${key}:${no}`, label: w.label(no), detail: w.detail?.(now, no) ?? '', undo: () => { put(st.work, key, no, was); if (st.places[key].held && st.places[key].no === no) (x.setObjectData ? x : x.g)?.setObjectData?.(key, was); } });
      }
    }
    return [...items, ...(o.extra?.(st, x) ?? [])];
  }
  async function sendChanges(api) {
    const list = pending(api.g), st = stateOf(api.g);
    if (!st.copy) { api.toast(`Read the ${name} first: Get from device.`, 'info', 4000); return null; }
    if (!list.length) { api.toast('No changes to send.', 'info', 2500); return null; }
    const r = await rewrite(api, { title: `Send to the ${name}`, button: 'Send', change: (now) => merged(st, now), text: `${list.length} change${list.length === 1 ? '' : 's'}: ${list.slice(0, 6).map((x) => x.label).join(', ')}${list.length > 6 ? '...' : ''}. Everything else on it stays.` });
    return r && tell(api, r);
  }
  async function replace(api, bytes, title, words) {
    const r = await rewrite(api, { title, button: title, text: words, change: () => Uint8Array.from(bytes) });
    if (!r) return false;
    const lines = tell(api, r);
    if (lines.length) api.toast(lines[0], 'warn', 9000);
    return r.good;
  }
  const sendAction = { label: 'Send changes', sends: true, title: `Read the ${name}, put in every change made here and on the other pages, send it back`, run: async (api) => { const lines = await sendChanges(api); if (lines?.length) api.toast(lines[0], 'warn', 9000); api.refresh(); return !!lines && !lines.length; } };
  const waits = `Changes wait here until Send changes: the ${name} takes its memory only whole.`;
  /** An object page on a window. more: params and the rest of the object. */
  function page(key, more) {
    const w = windows[key], many = (w.count ?? 1) > 1;
    let shown = null; // (target.value and target.set get no context of their own)
    const place = (x) => stateOf(x).places[key], open = (api) => { const g = api.g, st = sync(g), p = place(g); if (p.jump && st.copy) { p.jump = false; const d = part(st.work, key, p.no); p.next = { no: p.no }; return d; } return null; };
    return {
      key, size: w.size, notLive: true, init: () => part(o.empty(), key, 0), name: () => '', note: waits,
      fetch: async (api) => {
        const d = open(api); if (d) return Uint8Array.from(d);
        const g = api.g, p = place(g); p.jump = false;
        const st = await read(api, p.held ? key : null), x = part(st.work, key, p.no); p.next = { no: p.no }; return Uint8Array.from(x);
      },
      ...(many ? { target: {
        label: more.label, title: `The ${more.label.toLowerCase()} this page shows and changes`,
        options: (ctx) => { shown = ctx; sync(ctx); return Array.from({ length: w.count }, (_, n) => [n, w.label(n, ctx)]); }, value: () => (shown ? place(shown).no : 0),
        set: (v) => { if (!shown) return; sync(shown); Object.assign(place(shown), { no: Number(v), held: false, next: null, jump: true }); },
      } } : {}),
      warning: (ctx) => { const st = sync(ctx), p = st.places[key]; return p.held ? null : `Get from device first: changes made before that are not kept for the ${name}.`; },
      ...more,
      actions: [sendAction, ...(many ? [
        { label: 'Copy', sends: false, title: `Keep this ${more.label.toLowerCase()}, to paste it into another one`, run: async (api) => { stateOf(api.g).clip[key] = Uint8Array.from(api.data); api.toast(`Copied. Pick another ${more.label.toLowerCase()} and press Paste.`, 'info', 3500); } },
        { label: 'Paste', sends: false, title: 'Put the copied one in the place of the one shown', run: async (api) => { const c = stateOf(api.g).clip[key]; if (!c) { api.toast('Nothing copied yet.', 'info', 2500); return; } api.g.setObjectData(key, Uint8Array.from(c), { edit: true, key: 'paste' }); api.refresh(); } },
      ] : []), ...(more.actions ?? [])],
    };
  }
  /** The page of the whole memory. */
  const memoryPage = (more) => ({
    key: 'memory', page: 'Whole memory', icon: '▤', label: 'Whole memory', size: bulk?.size ?? undefined, init: () => o.empty(), cols: 3, notLive: true, name: () => '',
    fetch: async (api) => Uint8Array.from((await read(api)).copy),
    toSyx: (d, ctx) => bulk.message(ctx, d), fromSyx: (msgs) => { for (const m of msgs) { const b = bulk.bytesOf(m); if (b) return b; } return null; },
    ...more,
    params: [fact('waiting', o.file ? 'Changes not saved' : 'Changes not sent', (_d, ctx) => { const l = pending(ctx).map((x) => x.label); return l.length ? `${l.slice(0, 4).join(', ')}${l.length > 4 ? ` and ${l.length - 4} more` : ''}` : 'none'; }, o.file ? 'Made here on the other pages. A recording saved here has them all' : 'Made here on the other pages. Send changes sends them all'), ...(more?.params ?? [])],
    actions: [
      ...(o.file ? [] : [sendAction,
      { label: `Replace everything on the ${name}`, sends: true, title: 'Send this whole memory: it replaces all that is there', run: (api) => replace(api, api.data, 'Replace everything', `Replaces everything on the ${name} with this memory.`) },
      { label: 'Put back', sends: false, title: `Send the memory the ${name} had before the last send from here`, run: async (api) => { const b = stateOf(api.g).before; if (!b) { api.toast(`Nothing was sent to the ${name} since it was connected.`, 'info', 4000); return; } await replace(api, b, 'Put back', `Replaces everything on the ${name} with the memory it had before the last send.`); } }]),
      ...(more?.actions ?? []),
    ],
  });
  return { stateOf, image, merged, part, put, sync, read, rewrite, sendChanges, replace, pending, page, memoryPage, sendAction, waits };
}
/** Facts of a whole memory, as read-only parameters. */
export const fact = (key, label, get, help) => ({ key, label, help, group: 'Memory', readOnly: true, offset: 0, size: 1, get: () => 0, set: () => {}, options: [[0, '']], dynamic: (d, ctx) => { let t = '?'; try { t = String(get(d, ctx)); } catch { /* shown as ? */ } return { options: [[0, t]] }; } });
/** The parts of a library file with such memories: the memory itself and its sounds. sounds(bytes) -> [{ key, label, name, object, data }] */
export function lmItems(msgs, bulk, sounds, describe, title) {
  return msgs.flatMap((raw, i) => {
    const data = bulk.bytesOf(raw);
    if (!data) return [{ key: `x${i}`, label: describe(raw) ?? 'Other message', name: '', object: null, msgs: [raw] }];
    return [{ key: `m${i}`, label: 'Whole memory', name: title(data), object: 'memory', data, msgs: [raw] }, ...sounds(data).map((x) => ({ ...x, key: `m${i}${x.key}`, msgs: [raw] }))];
  });
}
/** Demo unit: answers a request, takes a dump unless it is protected. */
export function lmSimulator(bulk, bytes) {
  const st = { bytes: Uint8Array.from(bytes), device: 0, protect: false, damaged: 0 };
  return {
    state: st,
    handle(b) {
      if (b[0] !== 0xf0) return null;
      if (b[1] !== YAMAHA || (b[2] & 15) !== st.device) return [];
      if (bulk.isAsk(b)) return [bulk.message({ deviceId: st.device }, st.bytes)];
      if (bulk.isDump(b) && !st.protect) { const d = bulk.bytesOf(b); if (d) st.bytes = d; else st.damaged++; }
      return [];
    },
  };
}
