// Guitar amps that take controllers only (tables of cc-unknown.js) <-> the shared effect model (core/mainlib/common.js). A setting that is
// "?" is left out; the same amp takes its settings back exactly from `extra`.
//
// map: { drive, level, amp: { key }, tone: { bass, treble },
//        effects: { reverb | delay | modulation: { on, type: { key, words: [[id, regex], ...] }, rate, depth, feedback, decay, level } } }

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';

const num = (v) => typeof v === 'number' && Number.isFinite(v), part = (v) => Math.max(0, Math.min(1, v)), plain = (t) => String(t ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
const KNOBS = ['rate', 'depth', 'feedback', 'decay', 'level'], KIN = { chorus: 'modulation', flanger: 'modulation', phaser: 'modulation', tremolo: 'modulation' };

export function ampTranslator({ id, label, table, map }) {
  const rows = new Map(table.rows.map((r) => [r.key, r])), val = (d, k) => (k ? table.value(d, k) : null), unit = (d, k) => { const v = val(d, k); return v === null ? undefined : v / 127; };
  const text = (d, k) => { const v = val(d, k), o = rows.get(k)?.options; if (v === null || !o) return undefined; return o.reduce((b, x) => (x[0] <= v ? x : b), o[0])[1]; };
  const isOn = (d, k) => (val(d, k) ?? 0) >= 64, tidyUp = (o) => JSON.parse(JSON.stringify(o));
  function toCommon(d) {
    const e = {}, sign = (v) => (v === undefined ? undefined : 2 * v - 1);
    if (map.drive || map.amp) e.distortion = { type: (map.amp && text(d, map.amp.key)) || label, drive: unit(d, map.drive), level: unit(d, map.level) ?? 1 };
    for (const [k, m] of Object.entries(map.effects || {})) { if (!isOn(d, m.on)) continue; const x = { type: (m.type && text(d, m.type.key)) || k }; for (const n of KNOBS) if (m[n]) x[n] = unit(d, m[n]); x.level ??= 1; e[k] = x; }
    return tidyUp({ model: COMMON_MODEL, kind: 'effect', name: `${label} settings`, tone: { bass: sign(unit(d, map.tone?.bass)), treble: sign(unit(d, map.tone?.treble)) }, effects: e, extra: { family: id, model: id, program: toBase64(d), match: hashBytes(d) } });
  }
  function fromCommon(c, base) {
    const r = emptyReport(), x = c?.extra; if (x?.model === id && x.program) { const d = Uint8Array.from(base); d.set(fromBase64(x.program).subarray(0, d.length)); r.mapped.push('every setting (the same amp)'); return { data: d, report: r }; }
    const d = table.plain(), fx = { ...(c?.effects || {}) }, U = (k, v, what) => { if (!num(v)) return; if (!k) { r.dropped.push(what); return; } table.set(d, k, part(v) * 127); r.mapped.push(what); };
    if (c?.name) r.dropped.push('Name (the amp has no names)');
    const live = (e) => e && (e.level ?? 1) > 0, amp = fx.distortion; delete fx.distortion;
    if (live(amp)) { const o = map.amp && rows.get(map.amp.key).options, hit = o?.find(([, t]) => plain(t) === plain(amp.type)); if (hit) { table.set(d, map.amp.key, hit[0]); r.mapped.push('Amp'); } else r.approximated.push('Amp: choose it by ear'); U(map.drive, amp.drive, 'Drive'); U(map.level, amp.level, 'Level'); }
    if (num(c?.tone?.bass)) U(map.tone?.bass, (c.tone.bass + 1) / 2, 'Bass'); if (num(c?.tone?.treble)) U(map.tone?.treble, (c.tone.treble + 1) / 2, 'Treble');
    for (const m of Object.values(map.effects || {})) table.set(d, m.on, 0);
    for (const [k, e] of Object.entries(fx)) {
      if (!live(e)) continue; const to = map.effects?.[k] ? k : KIN[k], m = map.effects?.[to], name = String(e.type || k); if (!m || isOn(d, m.on)) { r.dropped.push(`Effect ${name}`); continue; }
      table.set(d, m.on, 127); if (m.type) { const o = rows.get(m.type.key).options, exact = o.find(([, t]) => plain(t) === plain(name)), near = m.type.words.find(([, w]) => w.test(`${name} ${k}`)); table.set(d, m.type.key, (exact ?? o.find(([v]) => v === near?.[0]) ?? o[0])[0]); (exact ? r.mapped : r.approximated).push(exact ? `Effect ${name}` : `Effect ${name} → ${text(d, m.type.key)}`); } else r.mapped.push(`Effect ${name}`);
      for (const n of KNOBS) if (num(e[n]) && m[n]) U(m[n], e[n], `${name} ${n}`);
      if (num(e.time)) r.dropped.push(`${name} time (set it here)`);
    }
    return { data: d, report: tidy(r) };
  }
  return { patchKinds: ['effect'], category: () => 'none', toCommon, fromCommon };
}
