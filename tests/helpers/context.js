// A stand-in for the GenericContext `g` in a test of a definition: it may offer only functions that the real one has. A stand-in with more
// hides a call that fails in the app (2026-12-30: three pages called g.send, which was only in their tests).
import { GenericContext } from '../../js/devices/generic/module.js';

const NAMES = new Set(); for (let p = GenericContext.prototype; p && p !== Object.prototype; p = Object.getPrototypeOf(p)) for (const n of Object.getOwnPropertyNames(p)) NAMES.add(n);
export function asContext(g) {
  const extra = Object.keys(g).filter((k) => typeof g[k] === 'function' && !NAMES.has(k));
  if (extra.length) throw new Error(`GenericContext has no ${extra.join(', ')}`);
  return g;
}
