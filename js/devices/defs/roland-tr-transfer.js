// What the Roland TR-707, TR-727 and TR-909 share: the whole memory over MIDI as blocks with a handshake, the editor's copy of
// it, and the one way anything is stored. From the units' own programs, run in an emulator (tools/roland/tr);
// docs/devices/roland-tr707.md, roland-tr909.md.
//   trBlocks({ format, blocks })     the messages
//   trCopy({ emptyOf, placeName })   the editor's copy, a state per open device
//   trStore({ NAME, ON_PAGE, M, S, time, ... })   read, change, send, read back; library and monitor
//
// Every message is F0 41 op F7 but the data: F0 41 52 format 4n [256 bytes, low half first] [checksum: all add up to 0] F7.
// RQF: send me the file; WSF: I want to send one (answered with RQF); PAS: taken; CNT: more follows; EOF: that was the last;
// RJC: refused; ERR: checksum wrong, the same block again.
export const OP = { wsf: 0x50, rqf: 0x51, dat: 0x52, pas: 0x53, cnt: 0x54, eof: 0x55, rjc: 0x70, err: 0x71 };
const BLOCK = 0x100;

export const u8 = (x) => Uint8Array.from(x);
export const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));
export const upTo = (n) => Array.from({ length: n }, (_, i) => i);
export const word = (op) => u8([0xf0, 0x41, op, 0xf7]);

// ------------------------------------------------------------------ messages
/** format: the byte behind 52 (2: TR-707, TR-727; 1: TR-909); blocks: how many a transfer has. */
export function trBlocks({ format, blocks }) {
  /** The kind of a message of the transfer (a key of OP), or null. */
  function kindOf(raw) {
    if (raw?.[0] !== 0xf0 || raw[1] !== 0x41 || raw.at(-1) !== 0xf7) return null;
    if (raw[2] === OP.rjc && raw[3] >= 0x80 && raw[3] < 0xf0) return 'rjc'; // (a running TR-909 puts the notes it plays inside its refusal)
    if (raw[2] === OP.dat) return raw[3] === format && (raw[4] & 0xf0) === 0x40 ? 'dat' : null;
    return raw.length === 4 ? Object.keys(OP).find((k) => OP[k] === raw[2]) ?? null : null;
  }
  function dataMessage(n, image) {
    const out = [0xf0, 0x41, OP.dat, format, 0x40 | n];
    let sum = 0;
    for (const v of image.subarray(n * BLOCK, (n + 1) * BLOCK)) { out.push(v & 15, v >> 4); sum += (v & 15) + (v >> 4); }
    return u8([...out, -sum & 127, 0xf7]);
  }
  /** -> { n, bytes }, or null for a damaged block. */
  function parseData(raw) {
    if (kindOf(raw) !== 'dat' || raw.length !== 519 || (raw[4] & 15) >= blocks) return null;
    const d = raw.subarray ? raw.subarray(5, 517) : raw.slice(5, 517);
    if (d.some((v) => v > 15) || (d.reduce((a, b) => a + b, 0) + raw[517]) & 127) return null;
    return { n: raw[4] & 15, bytes: u8(upTo(BLOCK).map((i) => d[2 * i] | d[2 * i + 1] << 4)) };
  }
  /** What the blocks of one transfer hold (the last good one of each), or null. */
  function imageOf(msgs) {
    const image = new Uint8Array(blocks * BLOCK), have = new Set();
    for (const raw of msgs) { const b = parseData(u8(raw)); if (b) { image.set(b.bytes, b.n * BLOCK); have.add(b.n); } }
    return have.size === blocks ? image : null;
  }
  const dataMessages = (image) => upTo(blocks).map((n) => dataMessage(n, image));
  /** A send as it goes over the cable: WSF, then each block with CNT or, after the last, EOF. */
  const sendMessages = (image) => [word(OP.wsf), ...dataMessages(image).flatMap((m, n) => [m, word(n < blocks - 1 ? OP.cnt : OP.eof)])];
  return { kindOf, dataMessage, parseData, imageOf, dataMessages, sendMessages };
}

// ------------------------------------------------------------------ the editor's copy, a state per open device
const WHAT = ['patterns', 'tracks'];
const states = new WeakMap();
export function trCopy({ emptyOf, placeName }) {
  function stateOf(x) {
    const key = x?.loadedKeys ?? x?.loaded ?? x;
    if (!states.has(key)) states.set(key, { copy: null, at: 0, before: null, patterns: new Map(), tracks: new Map(), tempo: null, rx: null, sending: false });
    return states.get(key);
  }
  const itemAt = (st, what, i) => (st[what].has(i) ? st[what].get(i) : st.copy ? st.copy[what][i] : emptyOf(what));
  /** Keep an edit; one that is as the copy holds it is no edit. */
  function keep(st, what, i, rec) { if (same(rec, st.copy ? st.copy[what][i] : emptyOf(what))) st[what].delete(i); else st[what].set(i, u8(rec)); }
  /** The memory `base` with every change on top. */
  function merged(st, base) {
    const m = { ...base, patterns: [...base.patterns], tracks: [...base.tracks] };
    for (const what of WHAT) for (const [i, rec] of st[what]) m[what][i] = rec;
    return m;
  }
  const clearEdits = (st) => WHAT.forEach((what) => st[what].clear());
  /** After a read: edits that say the same as the unit are done. */
  const settle = (st) => WHAT.forEach((what) => { for (const [i, rec] of st[what]) if (same(st.copy[what][i], rec)) st[what].delete(i); });
  const differences = (a, b) => WHAT.flatMap((what) => a[what].flatMap((rec, i) => (same(rec, b[what][i]) ? [] : [placeName(what, i)])));
  return { stateOf, itemAt, keep, merged, clearEdits, settle, differences };
}

// ------------------------------------------------------------------ read, change, send, read back
/**
 * M: the unit's memory module (trBlocks, trCopy, BLOCKS, parseMemory, buildMemory); S: { pendingItems };
 * ON_PAGE: what to do on the unit first; NO_ANSWER: what to look at when nothing comes; WHY: what a read does on the unit;
 * time: { rest(ms) } (the tests put the emulated unit's own time there);
 * lastWait: ms to rest behind the last "taken" of a read; unstick: RJC and a second request when nothing comes (the 707 waits
 * for ever after a transfer that broke off; it does nothing otherwise);
 * banks: a unit that sends and takes one memory bank at a time, or null: { count, size, name(k), select(k) -> the message that
 * selects bank k, wait: ms until it is selected }. The unit sends that message on to its MIDI OUT (heard: it arrived).
 */
export function trStore({ NAME, ON_PAGE, NO_ANSWER = ON_PAGE, M, S, time, lastWait = 0, unstick = false, banks = null, WHY = '' }) {
  const { stateOf, kindOf } = M;
  const rawOf = (m) => Uint8Array.from(m.raw ?? m);
  const fail = (text, mark) => Object.assign(new Error(text), { [mark]: true });
  const isSilent = (err) => /No reply/.test(err?.message ?? '');
  const redraw = (g) => g.emit?.('groove-batch', { reload: true });
  const silentError = () => fail(`The ${NAME} did not answer. ${NO_ANSWER}`, 'silent');
  const refusedError = () => fail(`The ${NAME} refused. ${ON_PAGE}`, 'refused');
  const unreadError = () => fail(`The ${NAME}'s memory did not read whole. Nothing was changed. Read it again.`, 'unreadable');
  const noBankError = () => fail(`The ${NAME} did not change its memory bank. Nothing was changed. Make sure that your MIDI interface passes Song Select messages.`, 'bank');

  /**
   * The unit sends a block, then CNT or EOF, and waits for our word: PAS, or ERR when the block came damaged (it sends the
   * same block again). After five damaged ones in a row: RJC, which ends the transfer.
   */
  function answer(raw, ctx) {
    const st = stateOf(ctx), k = kindOf(raw);
    if (st.sending) return null; // (our own blocks come back through a merge)
    if (k === 'dat' || (raw[1] === 0x41 && raw[2] === OP.dat)) { st.rx = { ok: !!M.parseData(raw), bad: st.rx?.bad ?? 0 }; return null; }
    if (k !== 'cnt' && k !== 'eof') return null;
    const ok = !!st.rx?.ok, bad = ok ? 0 : (st.rx?.bad ?? 0) + 1;
    st.rx = { ok: false, bad: bad < 5 ? bad : 0 }; // (a word with no block before it: the block was lost)
    return word(ok ? OP.pas : bad < 5 ? OP.err : OP.rjc);
  }
  /** One transfer from the unit -> its bytes. */
  async function receive(api) {
    const own = (_m, raw) => ['dat', 'cnt', 'eof', 'rjc'].includes(kindOf(raw));
    const ask = async () => (await api.g.client.request(word(OP.rqf), { collect: own, complete: (list) => { const k = kindOf(rawOf(list.at(-1))); return k === 'rjc' || (k === 'eof' && !!M.imageOf(list.map(rawOf))); }, timeout: 2000, quiet: 1500, resolveOnQuiet: true })).messages ?? [];
    let got;
    stateOf(api.g).rx = null;
    try { got = await ask(); } catch (err) {
      if (!isSilent(err)) throw err;
      if (unstick) await api.g.client.send(word(OP.rjc));
      try { got = await ask(); } catch (again) { throw isSilent(again) ? silentError() : again; }
    }
    if (lastWait) await time.rest(lastWait);
    const list = got.map(rawOf), image = M.imageOf(list);
    if (!image && list.length === 1 && kindOf(list[0]) === 'rjc') throw refusedError();
    if (!image) throw unreadError();
    return image;
  }
  /** Select a memory bank on the unit -> true when the unit was heard to take the message. */
  async function select(g, k) {
    const msg = banks.select(k);
    let heard = false;
    const off = g.transport?.on?.('midi', (raw) => { if (same(rawOf(raw), u8(msg))) heard = true; });
    try { await g.client.send(u8(msg)); await time.rest(banks.wait); } finally { off?.(); }
    return heard;
  }
  /** The whole memory. A unit with banks: the last one first, so that it stays on the first one. */
  async function request(api) {
    let image;
    if (!banks) image = await receive(api);
    else {
      const parts = [], heard = [];
      for (const k of upTo(banks.count).reverse()) { api.g.setBusy?.(1, `Reading the ${NAME}: ${banks.name(k)}`); heard.push(await select(api.g, k)); parts[k] = await receive(api); }
      // a bank message lost on the way gives one bank twice: then what we would write goes to the wrong one
      if (heard.includes(false) && parts.some((p, k) => k && same(p, parts[0]))) throw noBankError();
      image = u8(parts.flatMap((p) => [...p]));
    }
    try { return M.parseMemory(image); } catch { throw unreadError(); }
  }
  /** One word of ours that the unit answers -> the kind of its answer, or null when nothing comes. */
  async function tell(g, bytes, kinds, timeout = 2000) {
    let k = null;
    try { await g.client.request(bytes, { timeout, match: (_m, raw) => { const x = kindOf(raw); if (!kinds.includes(x)) return false; k = x; return true; } }); } catch (err) { if (!isSilent(err)) throw err; }
    return k;
  }
  /** One transfer to the unit; throws when it does not take it. */
  async function give(api, image, where = '') {
    const g = api.g, st = stateOf(g), blocks = M.dataMessages(image);
    st.sending = true;
    try {
      for (let round = 0; ; round++) {
        const said = await tell(g, word(OP.wsf), ['rqf', 'rjc']);
        if (said === 'rjc') throw refusedError();
        if (!said) throw silentError();
        let n = 0, bad = 0;
        while (n < M.BLOCKS && bad < 4) {
          g.setBusy?.(1, `Sending to the ${NAME}: ${where}part ${n + 1} of ${M.BLOCKS}`);
          await g.client.send(blocks[n]);
          const took = await tell(g, word(n < M.BLOCKS - 1 ? OP.cnt : OP.eof), ['pas', 'err', 'rjc']);
          if (took === 'pas') { n++; bad = 0; } else if (took === 'err') bad++; else break;
        }
        if (n === M.BLOCKS) return;
        if (round) throw fail(`The ${NAME} did not take the whole memory. Its memory is now part old, part new. Check the MIDI cables, then select Put back on the Memory page.`, 'broken');
        // it lost some bytes and still waits for them: the same block once more ends that wait. Then all of it from the start
        const m = Math.min(n, M.BLOCKS - 1);
        await g.client.send(blocks[m]); await g.client.send(word(m < M.BLOCKS - 1 ? OP.cnt : OP.eof));
        await time.rest(400);
      }
    } finally { st.sending = false; }
  }
  /** The memory `image` to the unit, which holds `now` (an image). A unit with banks gets the banks that change. */
  async function transfer(api, image, now = null) {
    if (!banks) return give(api, image);
    const part = (d, k) => d.subarray(k * banks.size, (k + 1) * banks.size);
    for (const k of upTo(banks.count).reverse()) {
      if (now && same(part(image, k), part(now, k))) continue;
      // not heard: a look at what is selected, before anything is written
      if (!(await select(api.g, k)) && now && M.bankDiffers(await receive(api), part(now, k))) throw noBankError();
      await give(api, part(image, k), `${banks.name(k)}, `);
    }
  }

  function listen(api) { const st = stateOf(api.g); return (st.waiting ??= request(api).finally(() => { st.waiting = null; })); }
  function take(g, m) {
    const st = stateOf(g);
    st.g = g; st.copy = m; st.at = Date.now();
    M.settle(st);
    g.setObjectData?.('memory', M.buildMemory(m));
    redraw(g);
    return st;
  }
  /** Read the memory; the changes not sent stay on top. */
  const readMemory = async (api) => take(api.g, await listen(api));
  /**
   * The one way anything is stored: read the memory, put in what changed, send it, read it again. change(memory read) ->
   * memory. -> { diff }, or null when it was cancelled. Nothing is sent when the first read fails.
   * merges: the changes waiting here are done when the memory reads back the same.
   * st.before: the memory before the last send, for Put back. After a send that did not end well (st.broken) it stays as it
   * is: what the unit holds meanwhile is not worth keeping.
   */
  async function rewrite(api, { title, text, button, change, merges = false }) {
    const g = api.g, st = stateOf(g);
    if (!(await api.confirm(title, `${text} ${ON_PAGE} Do not touch the unit until it is read back.`, button))) return null;
    try {
      g.setBusy?.(1, `Reading the ${NAME}`);
      const now = await listen(api), next = change(now), image = M.buildMemory(next); // (too many bars: refused here)
      if (!st.broken) st.before = now;
      st.broken = true;
      await transfer(api, image, banks ? M.buildMemory(now) : null);
      g.setBusy?.(1, `Reading the ${NAME} again`);
      let back;
      try { back = await listen(api); } catch (err) { throw new Error(`Sent, but the ${NAME} did not read back whole. ${ON_PAGE} Then select Get all to check it.`, { cause: err }); }
      const diff = M.differences(next, back);
      if (!diff.length) st.broken = false;
      if (!diff.length && merges) M.clearEdits(st);
      take(g, back);
      return { diff };
    } finally { g.setBusy?.(0); }
  }
  const outcome = (r) => (r.diff.length ? [`Read back different: ${r.diff.slice(0, 8).join(', ')}${r.diff.length > 8 ? ` and ${r.diff.length - 8} more` : ''}. Send again, or select Put back on the Memory page.`] : []);
  const pending = (api) => S.pendingItems(stateOf(api.g));
  async function sendChanges(api) {
    const list = pending(api), st = stateOf(api.g);
    if (!list.length) { api.toast('No changes to send.', 'info', 2500); return null; }
    const r = await rewrite(api, { title: `Send to the ${NAME}`, text: `${list.length} change${list.length === 1 ? '' : 's'}: ${list.slice(0, 6).map((x) => x.label).join(', ')}${list.length > 6 ? ` and ${list.length - 6} more` : ''}. Everything else on it stays.`, button: 'Send', merges: true, change: (now) => M.merged(st, now) });
    if (!r) return null;
    if (!r.diff.length) api.toast('Sent and read back: the same.', 'good', 3000);
    return outcome(r);
  }
  async function putBack(api) {
    const m = stateOf(api.g).before;
    if (!m) { api.toast(`Nothing was sent to the ${NAME} since it was connected.`, 'info', 4000); return; }
    const r = await rewrite(api, { title: 'Put back', text: `Replaces everything on the ${NAME} with the memory it had before the last send.`, button: 'Put back', change: () => m });
    if (r) api.toast(outcome(r)[0] ?? 'Put back.', r.diff.length ? 'warn' : 'good', 6000);
  }
  /** The bar on the groove pages (def.groove.batch). */
  const batch = {
    pending, send: sendChanges, refresh: readMemory,
    age: (api) => { const st = stateOf(api.g); return st.copy ? { text: `Read at ${new Date(st.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`, title: `The ${NAME} says nothing when its memory changes. Send reads it again first and keeps what changed there.` } : null; },
    empty: (api) => (stateOf(api.g).copy ? null : `Not read yet. ${ON_PAGE} Then select Get all${WHY}.`),
    note: `Reads the ${NAME}, puts your changes in, sends its whole memory back and reads it again.`,
  };

  // ------------------------------------------------------------------ monitor text, library
  const KIND = { wsf: 'wants to send its memory', rqf: 'memory request', pas: 'block taken', cnt: 'more blocks follow', eof: 'last block sent', rjc: 'transfer refused', err: 'checksum error' };
  const describe = (raw) => { const k = kindOf(raw); return k === 'dat' ? `${NAME} memory, part ${(raw[4] & 15) + 1} of ${M.BLOCKS}${M.parseData(raw) ? '' : ' (damaged)'}` : k ? `${NAME} ${KIND[k]}` : null; };
  const isBlock = (raw) => kindOf(raw) === 'dat';
  /** The transfers in a list of messages: a new one starts where the numbers start again. A block sent twice counts once. */
  function runs(msgs) {
    const out = [];
    for (const raw of msgs.filter(isBlock)) {
      const n = raw[4] & 15, l = out.at(-1), last = l && l.at(-1)[4] & 15;
      if (l && last === n) l[l.length - 1] = raw; else if (l && last < n) l.push(raw); else out.push([raw]);
    }
    return out;
  }
  /** What the Branch Library waits for after each message it sends. */
  function awaitOnSend(b, ctx) {
    const k = kindOf(b), st = stateOf(ctx);
    if (!['wsf', 'cnt', 'eof'].includes(k)) return null;
    st.sending = true;
    clearTimeout(st.sendTimer);
    st.sendTimer = setTimeout(() => { st.sending = false; }, k === 'eof' ? 500 : 5000); st.sendTimer.unref?.();
    const wants = k === 'wsf' ? ['rqf', 'rjc'] : ['pas', 'err', 'rjc'];
    return { answer: (raw) => wants.includes(kindOf(raw)), ok: (raw) => kindOf(raw) === wants[0], timeout: 2000 };
  }
  return { answer, transfer, readMemory, rewrite, outcome, pending, sendChanges, putBack, batch, redraw, describe, isBlock, runs, awaitOnSend };
}
