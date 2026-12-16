// opsix live editing (row 68e): a program's values as flat leaves, to tell what a page edit changed.
//
// leaves(perfBytes) -> Map(key -> value) over the whole Performance, with the bytes the opsix nests decoded:
//   v:<path>        the voice (Operator6Model, Program.patch[0].data)
//   x<k>:<Msg>.<path>  insert effect k's data (its message by class, korg-opsix-fx.js FX_MESSAGES)
//   ps:<path>       the panel state (Operator6.PerformancePanelState, panel_state.state_data)
//   f:<path>        everything else, from the Performance
// Paths are protobuf field names joined by '.', repeated fields with their index. A scalar at its default (0, false,
// '', empty bytes) is left out, as proto3 leaves it out of the bytes; a message that is present gives its path with
// the value '{}', so a wrapper that is there but empty differs from one that is missing. Bytes are hex, 64-bit
// integers decimal strings, unknown fields their raw bytes in hex.

import * as PB from './korg-opsix-pb.js';
import { FX_MESSAGES } from './korg-opsix-fx.js';

const PATCH = 'track.0.instrument_track.Program.patch.0.data';
const EFFECT = /^track\.0\.instrument_track\.Program\.effect_rack\.effect\.(\d+)\.data$/;
const PANEL = 'panel_state.state_data';

const hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
const isDefault = (v) => v === 0 || v === false || v === '' || v === 0n || (v instanceof Uint8Array && v.length === 0);

function walk(m, prefix, path, out, nested) {
  for (const [name, v] of Object.entries(m)) {
    if (name[0] === '$') continue;
    const p = path ? `${path}.${name}` : name;
    put(v, prefix, p, out, nested);
  }
  if (m.$u) for (const [no, list] of Object.entries(m.$u)) list.forEach((b, i) => out.set(`${prefix}${path ? path + '.' : ''}$u${no}.${i}`, hex(b)));
}

function put(v, prefix, p, out, nested) {
  if (v === undefined || v === null) return;
  if (Array.isArray(v)) { v.forEach((x, i) => put(x, prefix, `${p}.${i}`, out, nested)); return; }
  if (v instanceof Uint8Array) {
    const inner = nested?.(p, v);
    if (inner) { for (const [k, x] of inner) out.set(k, x); return; }
    if (v.length) out.set(prefix + p, hex(v));
    return;
  }
  if (typeof v === 'object') { out.set(prefix + p, '{}'); walk(v, prefix, p, out, nested); return; }
  if (isDefault(v)) return;
  out.set(prefix + p, typeof v === 'bigint' ? String(v) : v);
}

function sub(bytes, type, prefix) {
  const out = new Map();
  let m;
  try { m = PB.decode(bytes, type); } catch { return null; }
  walk(m, prefix, '', out, null);
  return out;
}

/** The leaves of a decoded Performance (a message from PB.decode). */
export function leavesOf(perf) {
  const out = new Map();
  const effectClass = new Map();
  (PB.getPath(perf, 'track.0.instrument_track.Program.effect_rack.effect') || []).forEach((e, k) => effectClass.set(String(k), e?.type_uuid?.[12]));
  walk(perf, 'f:', '', out, (p, b) => {
    if (p === PATCH) return sub(b, 'Operator6Model', 'v:');
    if (p === PANEL) return sub(b, 'Operator6.PerformancePanelState', 'ps:');
    const x = EFFECT.exec(p);
    if (x) { const msg = FX_MESSAGES[effectClass.get(x[1])]; return msg ? sub(b, msg, `x${x[1]}:${msg}.`) : null; }
    return null;
  });
  return out;
}

/** The leaves of Performance bytes. */
export const leaves = (perfBytes) => leavesOf(PB.decode(perfBytes, 'Performance'));

/** Keys whose values differ between two leaf maps: [{key, from, to}] (from / to undefined: missing). */
export function diffLeaves(a, b) {
  const out = [];
  for (const [k, x] of a) if (b.get(k) !== x) out.push({ key: k, from: x, to: b.get(k) });
  for (const [k, x] of b) if (!a.has(k)) out.push({ key: k, from: undefined, to: x });
  return out;
}
