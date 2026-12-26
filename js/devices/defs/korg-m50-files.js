// Korg M50 family .PCG files, read and written. From the unit's own program (loader 08340390, writers 08348068, 0834836C, 08348698): "KORG", at 4 the
// model (0x85 M50, 0x95 Krome, 0x75 M3), at 5 the kind (0 PCG); from 16 on chunks: name (4), size (4), a word, then `size` bytes.
// PCG1 { DIV1 INI2 INI1 PRG1 { PBK1 ... } CMB1 { CBK1 ... } DKT1 { DBK1 ... } ARP1 { ABK1 ... } GLB1 DPI1 { DPN1 DPD1 DPS1 { DPV1 ... } } }.
// A bank: how many, bytes of one, the bank's number, then the data as in the unit's memory. DPI1, the user drum patterns: their numbers,
// their records (korg-m50-drums.js), the events of each. The KROME puts the sum of the bytes in the last byte of a chunk's word.

import { ordered } from './korg-m50-words.js';

import { bankLabel } from './korg-m50-layout.js';

const RECORD = 32, USER = 0x20000;
const list = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const intern = (n) => String(n).padStart(3, '0');
/** The kinds a file can hold whole: its chunk `group`, `bank` the chunk of each bank (`other`: a second one, chosen by what the bank holds:
 *  `chunk(items)`), the banks in the order of the file as [number in the file, items, name, bank on the pages, first item]. `flat`: the
 *  items lie in the group's own chunk. The M50 and the KROME; the M3 gives its own (T.pcgKinds). */
const m50Kinds = (T) => ({
  program: { group: 'PRG1', bank: 'PBK1', flags: 0x400, title: 'Programs', banks: list(T.programBanks, (b) => [b, 128, `Bank ${'ABCDEFGH'[b]}`, b, 0]) },
  combi: { group: 'CMB1', bank: 'CBK1', title: 'Combinations', banks: list(T.combiBanks, (b) => [b, 128, `Bank ${'ABCDEFGH'[b]}`, b, 0]) },
  kit: { group: 'DKT1', bank: 'DBK1', title: 'Drum Kits', banks: [[0, 32, '000-031(INT)', 0, 0], [USER, T.kits - 32, `032-${intern(T.kits - 1)}(USER)`, 0, 32]] },
  pattern: { group: 'ARP1', bank: 'ABK1', title: 'Arpeggio Patterns', banks: [[0, 900, '0000-0899(INT)', 0, 0], [USER, T.patterns - 900, `0900-${T.patterns - 1}(USER)`, 0, 900]] },
  global: { group: 'GLB1', title: 'Global Setting', banks: [] },
  drum: { group: 'DPI1', title: 'Drum Patterns', banks: [] },
});
const layoutOfFile = (T) => (T.pcgLayout ??= T.pcgKinds?.() ?? m50Kinds(T));
export const pcgKinds = (T) => Object.keys(layoutOfFile(T));
/** The items of a kind in the order of the file: [bank on the pages, number]. */
export const pcgOrder = (T, kind) => (kind === 'global' ? [[0, 0]] : layoutOfFile(T)[kind].banks.flatMap(([, count, , bank, from]) => list(count, (i) => [bank, from + i])));
const w = (b, at) => ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0;
const be = (v) => [v >>> 24, (v >> 16) & 255, (v >> 8) & 255, v & 255];
const ascii = (b, at, n) => String.fromCharCode(...b.subarray(at, at + n));

/** The items of a PCG file [{ kind, bank, n, data }], or null when it is not one of this model. */
export function readPcg(b, T) {
  if (!b || b.length < 40 || ascii(b, 0, 4) !== 'KORG' || b[4] !== T.pcg || b[5] !== 0) return null;
  const items = [], drums = { numbers: [], records: [] }, KINDS = layoutOfFile(T), GROUPS = ['PCG1', 'DPS1'], BANK = {};
  for (const [kind, K] of Object.entries(KINDS)) { if (K.flat) BANK[K.group] = [kind, K]; else if (kind !== 'global') GROUPS.push(K.group); for (const id of [K.bank, K.other]) if (id) BANK[id] = [kind, K]; }
  const walk = (at, end) => {
    while (at + 12 <= end) {
      const id = ascii(b, at, 4), size = w(b, at + 4), body = at + 12, next = body + size;
      if (next > end) throw new Error('The file ends early.');
      if (GROUPS.includes(id)) walk(body, next);
      else if (BANK[id]) {
        const [kind, K] = BANK[id], count = w(b, body), one = w(b, body + 4), number = w(b, body + 8), bank = K.banks.find(([n]) => n === number);
        if (one === T.size[kind] && body + 12 + count * one <= next && bank) for (let i = 0; i < Math.min(count, bank[1]); i++) items.push({ kind, bank: bank[3], n: bank[4] + i, data: ordered(T, kind, b.slice(body + 12 + i * one, body + 12 + (i + 1) * one)) });
      } else if (id === 'DPN1') drums.numbers = Array.from({ length: w(b, body) }, (_, i) => w(b, body + 12 + 4 * i) >>> 16);
      else if (id === 'DPD1') drums.records = Array.from({ length: w(b, body) }, (_, i) => b.slice(body + 12 + RECORD * i, body + 12 + RECORD * (i + 1)));
      else if (id === 'DPV1') {
        const n = w(b, body + 8), rec = drums.records[drums.numbers.indexOf(n)], d = rec && new Uint8Array(RECORD + 8 * w(b, body));
        if (d && body + 12 + d.length - RECORD <= next) { d.set(rec); d.set(b.subarray(body + 12, body + 12 + d.length - RECORD), RECORD); const x = ordered(T, 'drums', d); x.set(be(d.length - RECORD), 28); items.push({ kind: 'drum', bank: 0, n, data: x }); }
      } else if (id === 'GLB1' && size >= T.size.global) items.push({ kind: 'global', bank: 0, n: 0, data: ordered(T, 'global', b.slice(body, body + T.size.global)) });
      at = next;
    }
  };
  try { walk(16, b.length); } catch { return null; }
  return items.length ? items : null;
}

/** A .PCG of whole kinds, as the unit's program writes it (0834A20C): { program: [640 items], ... } -> bytes. A global: [one item]; drum: any
 *  number of { n, data }, data a pattern's record and its events. */
export function writePcg(T, sets) {
  const KINDS = layoutOfFile(T), V = T.version << 16, sums = !!T.WORDS || !!T.pcgKinds, drums = [...(sets.drum ?? [])].sort((a, b) => a.n - b.n);
  const kinds = pcgKinds(T).filter((k) => (k === 'drum' ? drums.length : sets[k])), rows = [];
  const DP = { DPN1: 12 + 4 * drums.length, DPD1: 12 + RECORD * drums.length, DPS1: drums.reduce((n, d) => n + 24 + d.data.length - RECORD, 0) };
  for (const k of kinds) {
    if (k === 'drum') { rows.push({ k, id: 'DPI1', n: 0, size: 36 + DP.DPN1 + DP.DPD1 + DP.DPS1, many: 0, one: 0, name: KINDS.drum.title, flags: 0x400 }); continue; }
    const K = KINDS[k], size = T.size[k], banks = K.banks, many = banks.reduce((n, b) => n + b[1], k === 'global' ? 1 : 0);
    if (sets[k].length !== many || sets[k].some((d) => d.length !== size)) throw new Error(`Not a whole set: ${K.title}`);
    if (K.flat) { rows.push({ k, id: K.group, n: 0, size: 12 + many * size, many, one: size, name: K.title, flags: 0x100, bare: true }); continue; }
    rows.push({ k, id: K.group, n: 0, size: k === 'global' ? size : banks.reduce((n, b) => n + 24 + b[1] * size, 0), many: 0, one: 0, name: K.title, flags: K.flags ?? (k === 'global' ? V : V | 0x400) });
    let first = 0;
    for (const [n, count, name] of banks) { const id = K.chunk?.(sets[k].slice(first, first + count)) ?? K.bank; first += count; rows.push({ k, id, n, size: 12 + count * size, many: count, one: size, name, flags: V }); }
  }
  const LISTS = 16 + 12 + 12 + (T.pcgKinds ? 44 : 52), INI2 = 12 + 4 + 64 * rows.length, INI1 = 12 + 4 + 52 * rows.length;
  let at = LISTS + INI2 + INI1;
  for (const r of rows) { r.at = at; at += 12 + (r.many ? r.size : r.id === 'GLB1' || r.id === 'DPI1' ? r.size : 0); }
  const out = new Uint8Array(at);
  const put32 = (o, v) => { out[o] = v >>> 24; out[o + 1] = (v >> 16) & 255; out[o + 2] = (v >> 8) & 255; out[o + 3] = v & 255; }, put16 = (o, v) => { out[o] = (v >> 8) & 255; out[o + 1] = v & 255; };
  const say = (o, s) => { for (let i = 0; i < s.length; i++) out[o + i] = s.charCodeAt(i); };
  const chunk = (o, id, size, word) => { say(o, id); put32(o + 4, size); put32(o + 8, word); return o + 12; };
  say(0, 'KORG'); out[4] = T.pcg; out[6] = 2; out[7] = T.pcgKinds ? 1 : 0; out[9] = sums ? 1 : 0;
  chunk(16, 'PCG1', out.length - 28, 0x400);
  // DIV1: which banks are in the file: a bit for each, and how many there can be
  let o = chunk(28, 'DIV1', T.pcgKinds ? 44 : 52, 0) + 4;
  const last = drums.length ? 0xffff : 1 + pcgKinds(T).indexOf(kinds.at(-1));
  if (T.pcgKinds) {
    // the M3: behind the banks the places a counter stopped at
    for (const k of ['program', 'combi', 'kit']) { const n = KINDS[k].banks.length; put16(o, sets[k] ? (1 << n) - 1 : 0); put16(o + 2, n + 1); put16(o + 4, sets[k] ? n : n + 1); o += 8; }
    put16(o, (sets.formant ? 0x100 : 0) | (drums.length ? 0x200 : 0)); put16(o + 2, 10); put32(o + 8, sets.global ? 1 : 0); put16(o + 12, last);
  } else {
    for (const [k, n] of [['program', T.programBanks], ['combi', T.combiBanks], ['kit', 2], ['pattern', 2]]) { put16(o, sets[k] ? (1 << n) - 1 : 0); put16(o + 2, n); put16(o + 4, n); o += 8; }
    put16(o, drums.length ? 0x200 : 0); put16(o + 2, 10); put32(o + 8, sets.global ? 1 : 0); put16(o + 12, last);
  }
  const summed = (at, size, word) => { if (sums) { let n = 0; for (let i = 0; i < size; i++) n += out[at + i]; put32(at - 4, (word = word | (n & 255))); } return word; };
  const next = Object.fromEntries(kinds.map((k) => [k, 0]));
  for (const r of rows) {
    let p = chunk(r.at, r.id, r.size, r.flags);
    if (r.k === 'drum') {
      const part = (id, size, count, one, n, ...datas) => { const at0 = chunk(p, id, size, 0x100); [count, one, n].forEach((v, i) => put32(at0 + 4 * i, v)); let x = at0 + 12; for (const d of datas) { out.set(d, x); x += d.length; } summed(at0, size, 0x100); p = x; };
      part('DPN1', DP.DPN1, drums.length, 4, 0, ...drums.map((d) => be(d.n << 16)));
      part('DPD1', DP.DPD1, drums.length, RECORD, 0, ...drums.map((d) => ordered(T, 'drum', d.data.slice(0, RECORD))));
      p = chunk(p, 'DPS1', DP.DPS1, 0x400);
      for (const d of drums) part('DPV1', 12 + d.data.length - RECORD, (d.data.length - RECORD) / 8, 8, d.n, ordered(T, 'events', d.data.slice(RECORD)));
      continue;
    }
    if (r.many) { put32(p, r.many); put32(p + 4, r.one); put32(p + 8, r.n); p += 12; }
    for (let i = 0; i < (r.many || (r.id === 'GLB1' ? 1 : 0)); i++, p += T.size[r.k]) out.set(ordered(T, r.k, sets[r.k][next[r.k]++]), p);
    if (r.many || r.id === 'GLB1') r.flags = summed(r.at + 12, r.size, r.flags);
  }
  // INI2 and INI1: where each part is, with its name
  for (const [id, base, word, step] of [['INI2', LISTS, 0x10000, 64], ['INI1', LISTS + INI2, 0x20000, 52]]) {
    let e = chunk(base, id, 4 + step * rows.length, word);
    put32(e, rows.length); e += 4;
    for (const r of rows) {
      say(e, r.id); [r.n, 0x14, r.size, r.at + (r.many ? 24 : 12), r.many, r.one, r.n].forEach((v, i) => put32(e + 4 + 4 * i, v)); say(e + 32, r.name);
      if (step === 64) put32(e + 52, (r.flags & 0xff0000) | (r.many && !r.bare ? (r.flags & 255) << 8 : 0));
      e += step;
    }
  }
  return out;
}

const bytesOf = (b) => (b instanceof Uint8Array ? b : new Uint8Array(b));
/** M: the messages; items: the word of each kind; text: a name out of an item's bytes. */
export function m50Files(T, M, { items: WORD, text, drums = null }) {
  const label = (it) => `${WORD[it.kind]} ${M.slot(it.kind, it.bank, it.n)}`.trim(), nameOf = (it) => (it.kind === 'global' ? '' : text(it.data));
  const ORDER = pcgKinds(T), isSound = (it) => !['global', 'drum', 'formant'].includes(it.kind);
  const contents = (items) => ORDER.map((k) => [items.filter((i) => i.kind === k).length, k]).filter(([n]) => n).map(([n, k]) => (k === 'global' ? 'global settings' : `${n} ${M.word(k)}${n === 1 ? '' : 's'}`)).join(', ');
  const read = (api, e) => { const items = readPcg(bytesOf(e.bytes), T); if (!items) api.toast(`Not a ${T.name} PCG file.`, 'warn'); return items; };
  const form = (key, word, options, value) => ({ key, label: word, type: 'select', value, options });
  async function open(api, e) {
    const items = read(api, e);
    if (!items) return;
    const f = items.length === 1 ? { i: '0' } : await api.form(`Open from ${e.name}`, [form('i', 'Item', items.map((it, i) => ({ value: String(i), label: `${label(it)} ${nameOf(it)}`.trim() })), '0')], 'Open');
    if (!f) return;
    const it = items[Number(f.i)];
    if (it.kind === 'drum') { drums.show(api, it.n, it.data); api.toast(`${label(it)} ${nameOf(it)} is in the editor. Nothing was sent.`, 'info', 6000); return; }
    api.g.setObjectData(it.kind, Uint8Array.from(it.data));
    api.toast(`${label(it)} ${nameOf(it)} is in the editor. Nothing was sent.`, 'info', 6000);
    api.g.nav?.(it.kind);
  }
  async function send(api, e) {
    const items = read(api, e);
    if (!items) return;
    const parts = [];
    for (const k of ORDER) for (const b of new Set(items.filter((i) => i.kind === k).map((i) => i.bank))) parts.push(items.filter((i) => i.kind === k && i.bank === b));
    const word = (p) => (p[0].kind === 'program' || p[0].kind === 'combi' ? `${contents(p)}, bank ${bankLabel(T, p[0].kind, p[0].bank)}` : contents(p));
    const f = parts.length === 1 ? { what: '0' } : await api.form(`Send ${e.name}`, [form('what', 'What', parts.map((p, i) => ({ value: String(i), label: word(p) })), '0')], 'Send');
    if (!f) return;
    const some = parts[Number(f.what)];
    if (some[0].kind === 'drum') { if (!(await drums.askStore(api, some))) return; try { await drums.store(api, some); api.toast(`Stored ${word(some)}.`, 'good', 6000); } catch (err) { api.toast(err.message, 'warn', 9000); } return; }
    await storeSet(api, some, word(some));
  }
  /** A set of items of one kind and bank, into the unit and kept there. */
  async function storeSet(api, some, title) {
    if (!(await api.confirm(`Send ${title}`, `This replaces them in the ${T.name} and stores them. Memory Protect must be off. Save a Complete dump first to keep what is there.`, 'Store'))) return;
    const ask = async (bytes) => { const r = await api.g.client.request(Uint8Array.from(bytes), { match: (_m, raw) => M.parse(raw)?.fn === 0x24, timeout: 20000 + bytes.length }); return M.parse(Uint8Array.from(r.raw ?? r)).code; };
    let done = 0;
    try {
      for (const it of some) {
        api.g.setBusy?.(1, `Sending to the ${T.name}: ${done + 1} of ${some.length}`);
        const code = await ask(M.data(api.ctx, it.kind, it.bank, it.n, it.data));
        if (code) { api.toast(`Stopped at ${label(it)}: ${code === 2 ? 'Memory Protect is on' : `the ${T.name} refused it (${code})`}. ${done ? 'Those before it are in its memory until power off.' : 'Nothing was changed.'}`, 'warn', 9000); return; }
        done++;
      }
      const code = some[0].kind === 'global' ? 0 : await ask(M.keep(api.ctx, some[0].kind, some[0].bank, some[0].n));
      api.toast(code ? `The ${T.name} has them until power off: it did not store them (${code}).` : `Stored ${title}.`, code ? 'warn' : 'good', 6000);
    } finally { api.g.setBusy?.(0); }
  }
  const pcg = {
    kind: `${T.id}-pcg`, label: `${T.name} PCG`, accept: '.pcg,.PCG', ext: '.pcg',
    identify: (b, name) => { const items = readPcg(bytesOf(b), T); return items ? { name: String(name || '').replace(/\.[^.]*$/, '') || 'PCG', notes: `${T.name} PCG: ${contents(items)}` } : null; },
    actions: [
      { label: 'Open...', title: 'One of its sounds, kits or patterns into its page', run: open },
      { label: `Store in the ${T.name}...`, title: 'A bank of it, in place of the unit\'s', needs: 'reply', run: send },
    ],
    patches: (b) => (readPcg(bytesOf(b), T) || []).filter(isSound).map((it) => ({ object: it.kind, name: nameOf(it), data: it.data, tags: [] })),
  };
  const readFile = (_file, b) => { const items = (readPcg(bytesOf(b), T) || []).filter(isSound); return items.length ? items.map((it) => ({ object: it.kind, data: it.data, name: nameOf(it), label: label(it) })) : null; };
  return { files: [pcg], readFile, storeSet };
}
