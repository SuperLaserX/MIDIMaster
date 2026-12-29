// The parts of a saved complete dump: which request each piece of an entry came from, and what is missing. A Branch Library
// entry that a complete dump saved carries
//   entry.dump = { run, entry, all, parts: [{key, bytes}], gaps: [{key, label, why}] }
// run: the same for all entries of one dump; entry: the bank it holds (step.entry or the step's label), null for the entry
// with everything else; all: the only entry of its dump; parts: the pieces of entry.bytes in order (bytes: a length; key:
// the request, null when the definition made it); gaps: requests without a (whole) answer, why: the unit's own reason, or UNSURE.
// "Read the missing parts" (dumpjob.js startMissingParts) asks for the gaps again and puts them where they belong.

const total = (msgs) => msgs.reduce((n, m) => n + m.length, 0);
const join = (list) => { const out = new Uint8Array(total(list)); let o = 0; for (const x of list) { out.set(x, o); o += x.length; } return out; };
const bankOf = (step) => step.entry || step.label;

/** `why` of a step with `twice` that never gave the same answer two times. */
export const UNSURE = 'its readings were not the same';

/** Map step -> key: its label, numbered when a label comes more than once. */
export function stepKeys(steps) {
  const seen = new Map();
  return new Map(steps.map((s) => { const n = (seen.get(s.label) || 0) + 1; seen.set(s.label, n); return [s, n > 1 ? `${s.label} #${n}` : s.label]; }));
}

/** What `steps` did not bring: [{key, label, bank, why}]. A step that never ran counts; one that may stay silent does not. */
export function gapsOf(steps, results, keys = stepKeys(steps)) {
  const by = new Map(results.map((r) => [r.step, r]));
  return steps.flatMap((s) => {
    const r = by.get(s);
    const whole = r?.count && !(typeof s.expect === 'number' && r.count < s.expect);
    if (whole || (r && s.silentOk)) return [];
    return [{ key: keys.get(s), label: s.label, bank: bankOf(s), why: r?.refused || (r?.unsure ? UNSURE : '') }];
  });
}

/** entry.dump of each entry (dumpEntries' with their results). */
export function dumpMeta(entries, gaps, keys, run) {
  const metas = entries.map((e) => ({
    run, entry: e.bank ?? null, all: entries.length === 1,
    parts: e.results.filter((r) => r.messages.length).map((r) => ({ key: keys.get(r.step) ?? null, bytes: total(r.messages) })), gaps: [],
  }));
  for (const { bank, ...gap } of gaps) (metas.find((m) => m.entry !== null && m.entry === bank) || metas[0])?.gaps.push(gap);
  return metas;
}

/** The entries of the dump that `entry` is from. */
export const dumpFamily = (items, entry) => (entry?.dump?.run ? items.filter((e) => e.dump?.run === entry.dump.run) : []);
export const missingOf = (entries) => entries.flatMap((e) => e.dump?.gaps || []);

/**
 * The requests that read the missing parts, in the order of `steps`. hook: the definition works on the results together
 * (def.afterFullDump: names, the unit's state); then the settings and the banks concerned are read along, but not saved.
 */
export function missingSteps(steps, entries, hook = false) {
  const keys = stepKeys(steps);
  const want = new Set(missingOf(entries).map((x) => x.key));
  const had = new Set(entries.flatMap((e) => (e.dump?.parts || []).map((p) => p.key)));
  const banks = new Set(steps.filter((s) => s.entry && want.has(keys.get(s))).map((s) => s.entry));
  return steps.filter((s) => want.has(keys.get(s)) || (hook && !s.optional && (s.entry ? banks.has(s.entry) && had.has(keys.get(s)) : true)));
}

function withPart(entry, key, bytes, order) {
  let parts = (entry.dump.parts || []).map((p) => ({ ...p }));
  if (parts.reduce((n, p) => n + p.bytes, 0) !== entry.bytes.length) parts = entry.bytes.length ? [{ key: null, bytes: entry.bytes.length }] : [];
  let at = 0;
  const pieces = parts.map((p) => { const b = entry.bytes.slice(at, at + p.bytes); at += p.bytes; return b; });
  const now = { key, bytes: bytes.length };
  const i = parts.findIndex((p) => p.key === key);
  if (i >= 0) { if (bytes.length >= parts[i].bytes) { parts[i] = now; pieces[i] = bytes; } } else {
    const next = parts.findIndex((p) => p.key !== null && (order.get(p.key) ?? -1) > (order.get(key) ?? Infinity));
    const to = next < 0 ? parts.length : next;
    parts.splice(to, 0, now);
    pieces.splice(to, 0, bytes);
  }
  return { ...entry, bytes: join(pieces), dump: { ...entry.dump, parts } };
}

/**
 * The entries of a dump with what `results` brought. steps: all of the definition's; gaps: what is still missing after the
 * read (gapsOf). Returns { entries: the changed ones (one without id is new: a bank that had nothing), added: [labels] }.
 */
export function addMissing(entries, steps, results, gaps, isSound) {
  const keys = stepKeys(steps);
  const order = new Map([...keys.values()].map((k, i) => [k, i]));
  const still = new Map(gaps.map((x) => [x.key, x]));
  const want = new Set(missingOf(entries).map((x) => x.key));
  const list = entries.map((e) => ({ ...e }));
  const added = [];
  for (const r of results) {
    const key = keys.get(r.step);
    if (!want.has(key) || !r.messages.length) continue;
    const bank = (r.step.separate ?? isSound(r.messages)) ? bankOf(r.step) : null;
    let i = list.findIndex((e) => e.dump.all);
    if (i < 0) i = list.findIndex((e) => e.dump.entry === bank);
    if (i < 0) i = list.push({ device: entries[0].device, created: entries[0].created, kind: r.step.kind ?? 'sysex', name: null, bytes: new Uint8Array(0), notes: '', dump: { run: entries[0].dump.run, entry: bank, all: false, parts: [], gaps: [] } }) - 1;
    list[i] = withPart(list[i], key, join(r.messages), order);
    added.push(r.label);
  }
  for (const [i, e] of list.entries()) {
    const left = (e.dump.gaps || []).flatMap((x) => { const s = still.get(x.key); return s ? [{ ...x, why: s.why || '' }] : results.some((r) => keys.get(r.step) === x.key) ? [] : [x]; });
    list[i] = { ...e, dump: { ...e.dump, gaps: left } };
  }
  return { entries: list, added };
}
