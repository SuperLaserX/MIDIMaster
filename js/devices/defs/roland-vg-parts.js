// Roland VG-99 / VB-99: the favorites, copy and exchange of parts of a patch, the initialised user patch, and the copies kept for
// "Put back". The manuals name none of these messages: they come from the units' own OS, run in an emulator (docs/devices/roland-vg99.md).
//
//   30 nn .. / 3C 00 ..   favorites: page 4 x number + 0 to 3 in the layout of a patch, and names of 16 characters (12 of them shown). The
//                         OS keeps one set of values for each place of a patch that has the type, always the same ones: a store writes all
//   75 00 00 00           nine bytes: source patch (two 7-bit bytes, 3FFF = the patch that plays), block, 0; the same for the destination,
//                         which the OS takes only as 3FFF; 0 copy, 1 exchange. Only the patch that plays (RAM) changes
//                         A write to 30 nn or to a user patch (40 nn) lets the unit load its current patch again about 2 seconds after
//                         the last such message: what was changed in the patch that plays and not stored is gone. The page puts it back
//   71 00 03 00           one byte: empties the user patch that is selected, in memory and in the patch that plays; no effect on a preset

import { dt1, parseDt1, addrToInt, intToAddr } from '../../core/midi/roland.js';
import { byteName, charRange } from '../generic/namefield.js';
import { startTransfer } from '../generic/dumpjob.js';
import { BLOCKS, FAVORITES as PLACES } from './roland-vg-blocks.js';

const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const span = (list) => list.flatMap(([a, b]) => range(b - a + 1, (i) => a + i));
const NOW = 0x3fff, SLOTS = 10, SHOWN = 12;
const RELOAD = 3500; // ms until the unit has loaded its patch again after a write to its memory (2 s in the emulator)
const wait = (api, ms) => (api.g?.wait ? api.g.wait(ms) : new Promise((r) => setTimeout(r, api.g?.demo ? 0 : ms)));
const COPY = 'The manual does not name this function.';

/** C: what roland-vg-common.js knows of the unit. */
export function vgParts(C) {
  const { id, N, L, MODEL, patch, typeText, cosm, tune, AREA, FAVORITES, FAVNAMES, PATCH, CURRENT, SELECT, COMMAND, USERS, userAt, isUser, WRITE, read, fetchParts, writeParts, initPatch, patchLabel, num3, ascii } = C;
  const vg = id === 'vg99', TYPES = vg ? 54 : 50, LINK = 1152; // the VG-99's switch that lets tuning B follow A
  const wire = (ctx, a, data) => dt1(MODEL, ctx.deviceId, intToAddr(a), data);

  // ---------------------------------------------------------------- copy and exchange
  const blocks = new Map(BLOCKS[id].map(([n, name, other, to, list]) => [n, { n, name, other, to, nos: span(list) }]));
  const blockName = (b) => { const m = /^\[([AB])\] (.*)$/.exec(b.name), t = (m ? m[2] : b.name).replace(/^FX (?!\()/, '').replace('FX (ALL)', 'All effects').replace(/^COSM (GUITAR|BASS|AMP)$/, (x) => `COSM ${x.slice(5).toLowerCase()}`).replace(/^(ALT TUNING|MIXER DELAY|MIXER REVERB|DYNAMIC|FOOT VOL|DELAY|CHORUS|REVERB|WAH|[DR][A-Z ]+ (PITCH|FILTER))$/, (x) => x[0] + x.slice(1).toLowerCase()).replace('Foot vol', 'Foot volume').replace('D beam', 'D Beam'); return m ? `${t} ${m[1]}` : t; };
  const pairs = [...blocks.values()].flatMap((b) => b.to.filter((d) => d !== b.n).map((d) => [b.n, d]));
  const COPIES = [...pairs, ...[...blocks.keys()].filter((n) => blocks.get(n).to.length).map((n) => [n, n])];
  const EXCHANGES = [...blocks.values()].filter((b) => b.other > b.n).map((b) => [b.n, b.other]);
  const command75 = (ctx, from, s, d, kind) => wire(ctx, COMMAND + 4 * AREA * 128, [from >> 7, from & 127, s, 0, NOW >> 7, NOW & 127, d, 0, kind]);
  /** The patch `now` after the OS's copy (exchange) of block s of `src` to block d. */
  function moved(now, src, s, d, exchange) {
    const real = (x, n) => (vg && n === 1 && patch.byNo.get(LINK).get(x) === 1 ? 39 : n), a = blocks.get(real(src, s)).nos, b = blocks.get(real(now, d)).nos, out = Uint8Array.from(now);
    a.forEach((n, i) => { const p = patch.byNo.get(n), q = patch.byNo.get(b[i]); if (!p || !q) return; q.set(out, p.get(src)); if (exchange) p.set(out, q.get(now)); });
    return out;
  }

  // ---------------------------------------------------------------- copies for "Put back"
  const held = new WeakMap(); // g -> [{what, put: messages, ram, keep: again}], newest last
  const heldOf = (g) => { if (!held.has(g)) held.set(g, []); return held.get(g); };
  const PUT = { label: 'Put back', title: 'Undoes the last store, copy, exchange or emptied patch of this page' };
  const patchName = (d) => ascii(d, 0, 16) || 'without a name';
  async function toLibrary(api, what, msgs) {
    try {
      await api.g.host.library.put({ device: api.g.entry.id, name: `Backup of ${what}`, bytes: Uint8Array.from(msgs.flatMap((m) => Array.from(m))), kind: 'sysex', notes: `${N}, ${new Date().toLocaleString()}: what the unit held before it was replaced. Send it to put it back.` });
      api.g.emit?.('library');
    } catch (err) { api.g.error?.(err, 'Copy for the Branch Library'); }
  }
  async function keep(api, what, put, { library = true, reload = false } = {}) {
    const l = heldOf(api.g); l.push({ what, put, reload }); if (l.length > 20) l.shift();
    if (library && put.length) await toLibrary(api, what, put);
  }
  // The unit writes the names of a favorite number (1-10) into its flash memory only when a setting of that number changes after them. So the names
  // go first, and a byte without a use (character 16 of the page's own name) changes twice after them.
  const markAt = (s) => FAVORITES + 4 * s * AREA + 15, isMark = (a, size) => size === 1 && a >= FAVORITES && a < FAVNAMES && (a - markAt(0)) % (4 * AREA) === 0;
  /** Messages that write favorites, so that their names outlast a power cycle. */
  function namesKept(msgs) {
    const names = [], rest = [], numbers = new Set(); let dev = 0;
    for (const m of msgs) {
      const p = m[0] === 0xf0 ? parseDt1(Uint8Array.from(m), MODEL) : null, a = p?.ok ? addrToInt(p.addr) : -1, n = p?.ok ? p.data.length : 0;
      if (isMark(a, n)) continue; if (a < FAVNAMES || a >= FAVNAMES + TYPES * SLOTS * 16) { rest.push(m); continue; }
      names.push(m); dev = m[2]; for (let i = Math.floor((a - FAVNAMES) / 16 / TYPES); i <= (a + n - 1 - FAVNAMES) / 16 / TYPES && i < SLOTS; i++) numbers.add(i);
    }
    return names.length ? [...names, ...rest, ...[...numbers].flatMap((s) => [33, 32].map((v) => dt1(MODEL, dev, intToAddr(markAt(s)), [v])))] : msgs;
  }
  /** What the messages of a store replace: each written range read back as the message that restores it. */
  function replaced(msgs) {
    const out = [], users = new Set(); let fav = false;
    for (const m of msgs) {
      const p = m[0] === 0xf0 ? parseDt1(Uint8Array.from(m), MODEL) : null; if (!p?.ok) continue;
      const a = addrToInt(p.addr);
      if (a === WRITE) users.add(p.data[0] * 128 + p.data[1]);
      else if (isUser(a)) users.add(Math.floor((a - userAt(0)) / AREA));
      else if (isMark(a, p.data.length)) continue;
      else if (a >= FAVORITES && a < FAVNAMES + TYPES * SLOTS * 16) { fav = true; out.push({ at: a, size: p.data.length }); }
    }
    return { users: [...users].filter((n) => n < USERS), ranges: out, fav };
  }
  const playing = new WeakMap(); // g -> the patch that played before the last write to the memory
  /** The unit loads its current patch again after a write to its memory: waits for that and puts the edited patch back. */
  async function backToPlaying(api) {
    const was = playing.get(api.g); if (!was) return;
    await wait(api, RELOAD); const is = await fetchParts(api, patch);
    if (!was.every((v, i) => v === is[i])) for (const m of writeParts(patch, was, api.ctx.deviceId)) await api.g.client.send(Uint8Array.from(m));
    playing.delete(api.g);
  }
  async function beforeWrite(api, msgs, { dumpAsked = false } = {}) {
    if (!msgs.length) { api.toast(REFUSE, 'warn', 8000); return false; } // a favorite of another type (store below)
    const { users, ranges } = replaced(msgs), all = users.length + ranges.length;
    if (!all || (dumpAsked && users.length > 20)) return true;
    const put = [], names = [];
    const r = await startTransfer(api.g, {
      title: 'Copying what this replaces', direction: 'read', exclusive: false, hold: false, done: () => null, stopped: `${N}: stopped. Nothing was written.`,
      run: async (io) => {
        let n = 0; if (ranges.length) playing.set(api.g, await fetchParts(api, patch));
        const step = (label) => { if (io.signal.aborted) throw new Error('Stopped.'); io.progress(n++, all, label); };
        for (const u of users) { step(`User patch ${num3(u + 1)}`); const d = await fetchParts(api, patch, userAt(u)); names.push(`user patch ${num3(u + 1)} "${patchName(d)}"`); put.push(...writeParts(patch, d, api.ctx.deviceId, userAt(u))); }
        for (const x of ranges) { step('Favorite'); put.push(wire(api.ctx, x.at, Array.from(await read(api, x.at, x.size)))); }
        return true;
      },
    });
    if (!r) return false;
    const what = [names.length > 1 ? `${names.length} user patches` : names[0], ranges.length ? 'favorites' : null].filter(Boolean).join(' and ');
    await keep(api, what, namesKept(put));
    return true;
  }
  async function putBack(api) {
    const l = heldOf(api.g), last = l.at(-1);
    if (!last) { api.toast('Nothing was replaced from here since you opened this page.', 'info'); return false; }
    if (!(await api.confirm('Put back', `Writes ${last.what} again, as before.`, 'Put back'))) return false;
    if (!last.reload) playing.set(api.g, await fetchParts(api, patch));
    for (const m of last.put) await api.g.client.send(Uint8Array.from(m));
    l.pop();
    if (!last.reload) await backToPlaying(api); else if (last.select !== undefined) await wait(api, RELOAD);
    if (last.select !== undefined) await C.select(api, last.select >= USERS ? 1 : 0, last.select % USERS).catch(() => {});
    if (last.reload) { await wait(api, 400); api.g.setObjectData('patch', await fetchParts(api, patch), { fromUnit: true }); }
    api.toast(`${last.what[0].toUpperCase()}${last.what.slice(1)}: back.`, 'good');
    return true;
  }
  const PUT_BACK = { ...PUT, available: (g) => heldOf(g).length > 0, sends: true, run: putBack };
  const offer = (api, text) => api.toast(text, 'good', 10000, { actions: [{ ...PUT, run: () => putBack(api) }] });

  // ---------------------------------------------------------------- the patch page's own buttons
  const fromUnit = (api, d) => api.g.setObjectData('patch', d, { fromUnit: true });
  /** Sends messages that change the patch that plays, reads it again and compares it with `want`. */
  async function change(api, what, before, msgs, want, nos, done) {
    await keep(api, 'the patch that plays', writeParts(patch, before, api.ctx.deviceId), { library: false, reload: true });
    for (const m of msgs) await api.g.client.send(Uint8Array.from(m));
    await wait(api, 500);
    const d = await fetchParts(api, patch); fromUnit(api, d);
    if (nos.every((n) => { const p = patch.byNo.get(n); return !p || p.get(want) === p.get(d); })) offer(api, done); else api.toast(`The ${N} took ${what} only in part. "Put back" restores the patch.`, 'warn', 10000);
    return true;
  }
  const pick = (list, f) => list.map((x, i) => ({ value: String(i), label: f(x) }));
  async function copyPart(api) {
    const names = api.ctx.names?.patch, r = await api.form('Copy a part', [
      { key: 'from', label: 'From', type: 'select', value: String(NOW), options: [{ value: String(NOW), label: 'The patch that plays' }, ...range(2 * USERS, (i) => ({ value: String(i), label: patchLabel(i, names) }))] },
      { key: 'part', label: 'Part', type: 'select', value: '0', options: pick(COPIES, ([s, d]) => `${blockName(blocks.get(s))} to ${blockName(blocks.get(d))}`) },
    ], 'Copy', `This replaces the part in the patch that plays. The stored patches stay as they are. ${COPY}`);
    if (!r) return false;
    const from = Number(r.from), [s, d] = COPIES[Number(r.part)];
    if (from === NOW && s === d) { api.toast('Select two different parts, or another patch to copy from.', 'warn'); return false; }
    const now = await fetchParts(api, patch), src = from === NOW ? now : await fetchParts(api, patch, C.slotAt(from));
    return change(api, 'the copy', now, [command75(api.ctx, from, s, d, 0)], moved(now, src, s, d, false), blocks.get(d).nos, `Copied to ${blockName(blocks.get(d))}.`);
  }
  async function exchangeParts(api) {
    const r = await api.form('Exchange parts', [{ key: 'part', label: 'Parts', type: 'select', value: '0', options: pick(EXCHANGES, ([s, d]) => `${blockName(blocks.get(s))} and ${blockName(blocks.get(d))}`) }], 'Exchange', `The two parts of the patch that plays change places. The stored patches stay as they are. ${COPY}`);
    if (!r) return false;
    const [s, d] = EXCHANGES[Number(r.part)], now = await fetchParts(api, patch);
    return change(api, 'the exchange', now, [command75(api.ctx, NOW, s, d, 1)], moved(now, now, s, d, true), [...blocks.get(s).nos, ...blocks.get(d).nos], `${blockName(blocks.get(s))} and ${blockName(blocks.get(d))} changed places.`);
  }
  async function emptyPatch(api) {
    const at = await read(api, CURRENT, 2), n = at[0] * 128 + at[1];
    if (n >= USERS) { api.toast(`The ${N} plays a preset. Select the user patch to initialize first.`, 'warn', 8000); return false; }
    const d = await fetchParts(api, patch, userAt(n)), what = `user patch ${num3(n + 1)} "${patchName(d)}"`;
    if (!(await api.confirm('Initialize patch', `This empties ${what} in the memory of the ${N}. The editor keeps a copy. ${COPY}`, 'Initialize', true))) return false;
    const again = await read(api, CURRENT, 2); // the command empties what is selected at that moment
    if (again[0] !== at[0] || again[1] !== at[1]) { api.toast('Another patch was selected on the unit. Nothing was sent.', 'warn', 8000); return false; }
    await keep(api, what, writeParts(patch, d, api.ctx.deviceId, userAt(n)), { reload: true }); heldOf(api.g).at(-1).select = n;
    await api.g.client.send(Uint8Array.from(wire(api.ctx, COMMAND + 3 * 128, [0])));
    await wait(api, 1500);
    fromUnit(api, await fetchParts(api, patch));
    offer(api, `User patch ${num3(n + 1)} is empty.`);
    return true;
  }
  const patchActions = [
    { label: 'Copy part', title: 'Copies a part of this patch or of another one into the patch that plays', sends: true, run: copyPart },
    { label: 'Exchange parts', title: 'Two parts of the patch that plays change places', sends: true, run: exchangeParts },
    { label: 'Initialize patch', title: 'Empties the selected user patch, after a question', danger: true, sends: true, run: emptyPatch },
    PUT_BACK,
  ];

  // ---------------------------------------------------------------- favorites: the data is a patch with two bytes more (type, number)
  const T = patch.size, S = patch.size + 1, params = patch.params.filter((p) => p.no !== undefined);
  const inNos = (nos) => { const s = new Set(nos); return params.filter((p) => s.has(p.no) && patch.byNo.get(p.no) === p); };
  const places = PLACES[id].map(([t, no, list, sw, sel]) => ({ t, no, sw, sel, nos: span(list), list }));
  const types = new Map();
  for (const x of places) { if (!types.has(x.t)) types.set(x.t, { t: x.t, places: [] }); types.get(x.t).places.push(x); }
  const HAND = { 47: 'D Beam: Pitch', 48: 'D Beam: Filter', 49: 'D Beam: Assign', 50: 'Ribbon: Pitch', 51: 'Ribbon: Filter', 52: 'Ribbon: Assign', 53: 'Controller: Assign' };
  const textOf = (p, v) => p.options?.find(([x]) => x === v)?.[1] ?? p.format?.(v);
  for (const [t, x] of types) {
    const first = x.places[0]; x.own = inNos(first.nos);
    const mod = x.own.find((p) => p.mod !== undefined)?.mod;
    const kind = vg ? (t >= 1 && t <= 4 ? t - 1 : t >= 5 && t <= 9 ? t - 5 : undefined) : t < 4 ? [2, 1, 3, 0][t] : t < 13 ? [0, 4, 1, 2, 3, 5, 6, 7, 8][t - 4] : undefined;
    x.value = mod ?? kind;
    if (vg && t >= 47) x.also = L.rows.filter((r) => r.when.length && x.own.some((p) => p.no >= r.from && p.no <= r.to)).flatMap((r) => r.when).filter(([no]) => !first.nos.includes(no)).map(([no, v]) => [patch.byNo.get(no), C.valueOf(no, [v].flat()[0])]); // the mode of the D Beam, the ribbon
    if (mod !== undefined) x.label = `MOD: ${typeText.get(mod)}`;
    else if (kind !== undefined) { const text = textOf(patch.byNo.get(first.sel), kind); if (!text) { types.delete(t); continue; } x.label = `${t < (vg ? 5 : 4) ? cosm : 'Poly FX'}: ${text.replace(/^POLY /, '')}`; }
    else x.label = (vg && HAND[t]) || (t === 0 ? tune : x.own.find((p) => p.group !== C.NOT_ON_DISPLAY).group);
    for (const q of x.places) { const p = inNos(q.nos)[0], s = /([ab])$/.exec(/^(tune|cos|fx|mod)[ab]$/.exec(p.section ?? '')?.[0] ?? '')?.[1]; q.label = mod !== undefined ? `${p.group} ${s.toUpperCase()}` : s ? `Side ${s.toUpperCase()}` : p.group; }
  }
  const pageOf = (t, s) => FAVORITES + (4 * s + (vg ? (t >= 1 && t <= 4 ? t - 1 : 0) : t < 4 ? t : 0)) * AREA, nameAt = (t, s) => FAVNAMES + 16 * (t + TYPES * s);
  const setType = (d, t) => { d[T] = t; const x = types.get(t), sel = patch.byNo.get(x.places[0].sel); if (sel && x.value !== undefined) sel.set(d, x.value); for (const [p, v] of x.also ?? []) p.set(d, v); return d; };
  const blank = (t = [...types.keys()][0]) => { const d = new Uint8Array(patch.size + 2); d.set(initPatch()); d.fill(32, 0, 16); d[S] = 127; return setType(d, t); };
  /** The values of one place in another place of the same type, in the same data. */
  const carry = (from, a, to, b) => { a.nos.forEach((n, i) => { const p = patch.byNo.get(n), q = patch.byNo.get(b.nos[i]); if (p && q) q.set(to, p.get(from)); }); return to; };
  /** The places' stretches of bytes: [offset in a patch page, bytes]. */
  function stretches(d, nos) {
    const out = [];
    for (const p of nos.map((n) => patch.byNo.get(n)).filter(Boolean).sort((a, b) => a.sx - b.sx)) { const l = out.at(-1), v = Array.from(d.slice(p.offset, p.offset + p.size)); if (l && l[0] + l[1].length === p.sx && l[1].length + v.length <= 200) l[1].push(...v); else out.push([p.sx, v]); }
    return out;
  }
  const REFUSE = 'This favorite has another type than the list shows. Select its type in the list, then store it.';
  function storeMsgs(d, t, s, ctx) {
    if (d[T] !== t) return []; // beforeWrite says why
    const x = types.get(t);
    return namesKept([wire(ctx, nameAt(t, s), Array.from(d.slice(0, SHOWN))), ...x.places.flatMap((q) => stretches(carry(d, x.places[0], Uint8Array.from(d), q), q.nos)).map(([o, v]) => wire(ctx, pageOf(t, s) + o, v))]);
  }
  async function fetchFavorite(api, t, s) {
    const d = blank(t); d[S] = s;
    for (const [o, v] of stretches(d, types.get(t).places[0].nos)) { const got = await read(api, pageOf(t, s) + o, v.length); got.forEach((b, i) => { const at = C.offsetOf(o + i); if (at !== undefined) d[at] = b; }); }
    d.set((await read(api, nameAt(t, s), SHOWN)), 0);
    return d;
  }
  const oneName = async (api, t, s) => ascii(await read(api, nameAt(t, s), SHOWN), 0, SHOWN);
  const shownFor = new Map(); // param -> its types
  for (const [t, x] of types) for (const p of x.own) { if (!shownFor.has(p)) shownFor.set(p, new Set()); shownFor.get(p).add(t); }
  const groupOf = (p) => (p.mod !== undefined ? 'MOD' : p.group === 'GK volume' || /^(D Beam [VH]|Ribbon (on\/off|position))$/.test(p.group) ? 'Assign' : p.group);
  const nameParams = range(SHOWN, (i) => { const { send, ...p } = patch.params.find((x) => x.offset === i); return p; });
  const typeParam = { key: 'type', label: 'Type', group: 'Favorite', offset: T, size: 1, min: 0, max: TYPES - 1, default: 0, control: 'list', relayout: true, options: [...types.values()].map((x) => [x.t, x.label]), help: 'A new type starts with first values.',
    get: (d) => d[T], read: (d) => d[T], set: (d, v) => { const name = d.slice(0, 16), s = d[S]; d.set(blank(v)); d.set(name, 0); d[S] = s; } };
  const favParams = [...nameParams, typeParam, ...[...shownFor].map(([p, set]) => {
    const { send, section, dynamic, ...q } = p;
    return { ...q, group: groupOf(p), dynamic: (d, ctx) => (set.has(d[T]) ? dynamic?.(d, ctx) ?? {} : { hidden: true }) };
  })];
  const allPlaces = [...types.values()].flatMap((x) => x.places.map((q) => ({ x, q })));
  async function useInPatch(api) {
    const d = Uint8Array.from(api.data), x = types.get(d[T]);
    const r = x.places.length === 1 ? ((await api.confirm('Use in the patch', `${x.label}: this replaces these settings in the patch that plays. The stored patches stay as they are.`, 'Use')) ? { at: '0' } : null) : await api.form('Use in the patch', [{ key: 'at', label: 'Place', type: 'select', value: '0', options: pick(x.places, (q) => q.label) }], 'Use', `${x.label}: this replaces the settings of that place in the patch that plays. The stored patches stay as they are.`);
    if (!r) return false;
    const q = x.places[Number(r.at)], now = await fetchParts(api, patch), want = carry(d, x.places[0], Uint8Array.from(now), q), sel = patch.byNo.get(q.sel), no = patch.byNo.get(q.no);
    if (sel && x.value !== undefined) sel.set(want, x.value);
    if (no && d[S] < SLOTS) no.set(want, d[S] + 1);
    const nos = [...(sel ? [q.sel] : []), ...q.nos, ...(no ? [q.no] : [])];
    return change(api, 'the favorite', now, stretches(want, nos).flatMap(([o, v]) => [...C.before(PATCH + o, v), [PATCH + o, v]]).map(([a, v]) => wire(api.ctx, a, v)), want, nos, `${x.label} is in the patch that plays.`);
  }
  async function takeFromPatch(api) {
    const now = await fetchParts(api, patch), list = allPlaces.filter(({ x, q }) => x.value === undefined || patch.byNo.get(q.sel)?.get(now) === x.value);
    const r = await api.form('Take from the patch', [{ key: 'at', label: 'Settings', type: 'select', value: '0', options: pick(list, ({ x, q }) => (x.places.length === 1 ? x.label : `${x.label}, ${q.label}`)) }], 'Take', 'The page shows these settings of the patch that plays. Store then puts them into a favorite.');
    if (!r) return false;
    const { x, q } = list[Number(r.at)], d = blank(x.t); carry(now, q, d, x.places[0]);
    d.set(Uint8Array.from('NEW'.padEnd(SHOWN), (c) => c.charCodeAt(0)), 0);
    api.setData(d);
    return true;
  }
  const favorite = {
    key: 'fav', page: 'Favorites', icon: '☆', label: 'Favorite', mainlib: false, notLive: true, size: patch.size + 2, init: () => blank(), params: favParams, cols: 3,
    receive: () => null, name: (d) => ascii(d, 0, SHOWN), nameField: { ...byteName({ at: 0, length: SHOWN }), chars: charRange(32, 125), group: 'Name', help: C.NAME_HELP },
    fetchOnOpen: false, namesFrom: ['patch'],
    layout: [...new Set(favParams.map((p) => p.group))].filter((g) => g !== 'Name').map((group) => ({ group })), groupInfo: { [C.NOT_ON_DISPLAY]: { note: `The ${N} stores these values and shows them on no page.` } },
    note: `Settings for one place of a patch, ten of each type. Edit one from the list, then store it. The ${N} keeps them for all patches. The manual does not name this function.`,
    fetch: (api) => { const d = api.data; return fetchFavorite(api, d[T], d[S] < SLOTS ? d[S] : 0); },
    actions: [
      { label: 'Use in patch', title: 'Puts these settings into the patch that plays', sends: true, run: useInPatch },
      { label: 'Take from patch', title: 'Shows settings of the patch that plays here, to store them as a favorite', run: takeFromPatch },
      PUT_BACK,
    ],
    slots: {
      label: 'Favorites', banks: () => [...types.values()].map((x) => [x.t, x.label]), count: () => SLOTS, slotLabel: (_t, i) => String(i + 1), name: (d) => ascii(d, 0, SHOWN),
      fetch: fetchFavorite, fetchName: oneName, scanBank: async (api, t, onName) => { for (let i = 0; i < SLOTS; i++) onName(i, await oneName(api, t, i)); }, writable: () => true,
      store: (t, i, ctx, d) => storeMsgs(d, t, i, ctx),
      stored: async (api, t, i, d) => { await backToPlaying(api); const x = await fetchFavorite(api, t, i), y = Uint8Array.from(d); return stretches(y, types.get(t).places[0].nos).every(([o, v]) => v.every((b, k) => x[C.offsetOf(o + k)] === b)) && y.slice(0, SHOWN).every((b, k) => b === x[k]); },
    },
  };
  return { favorite, patchActions, beforeWrite, namesKept, moved, blocks, types, places, storeMsgs, fetchFavorite, pageOf, nameAt, COPIES, EXCHANGES, blank, setType, carry, TYPES, SLOTS, NOW, T, S, heldOf, putBack };
}
