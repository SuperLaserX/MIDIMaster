// Boss RC-50 patches <-> the shared model (core/mainlib/common.js): a patch holds no sound and no effect, so only its name goes to other units. All its values travel
// in `extra` for another RC-50; the loops do not.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import * as F from './boss-rc50-files.js';

const FAMILY = 'boss-rc50';
/** The settings without the tempos of recorded loops. */
export function bare(d) { const x = Uint8Array.from(d); for (let t = 0; t < F.TRACKS; t++) F.withoutLoop(x, t); return x; }
export function toCommon(d) { const data = [...bare(d)]; return { model: COMMON_MODEL, kind: 'effect', name: F.nameOf(d), effects: {}, extra: { family: FAMILY, model: FAMILY, type: 'Loop settings', data, match: hashBytes(data) } }; }
export function fromCommon(c) {
  const r = emptyReport(), x = c?.extra;
  if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === F.SIZE) { r.mapped.push('Patch (exact, without its loops)'); const e = Uint8Array.from(x.data); if (c.name) F.setName(e, c.name); return { data: e, report: tidy(r) }; }
  const d = F.makeMemory(String(c?.name ?? 'Patch').slice(0, F.NAME)); if (c?.name) r.mapped.push('Name');
  for (const k of Object.keys(c?.effects ?? {})) r.dropped.push(`${k}: the RC-50 has no effects`);
  if (c?.kind !== 'effect') r.dropped.push('the sound itself: the RC-50 plays recorded loops');
  return { data: d, report: tidy(r) };
}
