// 1010music blackbox and nanobox Tangerine presets <-> the shared model (core/mainlib/common.js): a preset is a rhythm set of its pads by the
// notes that play them on the global channel. A drum of another unit is found by its name among the WAV files of the open card.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, hashBytes, nearestName, tidy } from './translate-helpers.js';

const UNITY = 0.8; // the shared level of 0 dB
const KINDS = [/open.*(hat|hh)|(hat|hh).*open|\bohh?\b|hh.*op/i, /ped.*(hat|hh)|foot/i, /hat|\bhh\b|\bchh?\b/i, /ride/i, /splash/i, /crash|china|cym/i, /rim|stick/i, /snare|snr|\bsd\b/i, /clap/i, /tom/i, /kick|kik|\bbd\b|bass ?dr/i, /conga|bongo/i, /timb/i, /clave|block/i, /marac|shak|cabasa/i, /tamb/i, /cowbell|bell/i];
export const waveName = (path) => path.replace(/^.*[\\/]/, '').replace(/\.wav$/i, '');

/** F: boxFormat, P: boxParams, FAMILY: the device's id. */
export function boxTranslate(F, P, FAMILY) {
  const OWN_NOTE = F.has('pad', 'padnote'), GROUP = F.has('pad', 'chokegrp') ? 'chokegrp' : 'okegrp'; // the unit's own spelling
  /** The note that plays a pad on the global channel: its own when the unit has such a setting, or 36 for pad 1 and up. */
  const padNote = (d, p) => { const own = OWN_NOTE ? F.get(d, 'pad', p, 'padnote') : 0; return own > 0 ? own : 36 + p; };

  function presetToCommon(d) {
    const notes = [];
    for (let p = 0; p < F.PADS; p++) {
      const file = F.fileOf(d, p); if (!file) continue;
      const g = (n) => F.get(d, 'pad', p, n), semi = g('pitch') / 1000, coarse = Math.trunc(semi);
      notes.push({ note: padNote(d, p), label: `Pad ${p + 1}`, name: waveName(file), sound: file, level: Math.min(1, UNITY * 10 ** (g('gaindb') / 20000)), pan: g('panpos') / 1000, coarse, fine: Math.round((semi - coarse) * 100), muteGroup: g(GROUP) });
    }
    const f = F.writePreset(d);
    return { model: COMMON_MODEL, kind: 'rhythm', name: F.presetName(d), notes, extra: { family: FAMILY, model: FAMILY, preset: toBase64(f), match: hashBytes(f) } };
  }

  /** The WAV file a name asks for: { path, exact }, or null. */
  function findWave(name) {
    const t = String(name).trim().toLowerCase(), list = P.waveList(); if (!t || !list.length) return null;
    const hit = list.find((w) => waveName(w).toLowerCase() === t); if (hit) return { path: hit, exact: true };
    const kind = KINDS.find((re) => re.test(name)); if (!kind) return null;
    const pool = list.filter((w) => KINDS.find((re) => re.test(waveName(w))) === kind); if (!pool.length) return null;
    const i = nearestName(name, pool.map(waveName)); return { path: pool[i >= 0 ? i : 0], exact: false };
  }

  function presetFromCommon(c, _base) {
    const r = emptyReport(), name = String(c?.name ?? 'New Preset');
    if (c?.extra?.family === FAMILY && c.extra.preset) { r.mapped.push('the whole preset (the WAV files stay on their card)'); return { data: F.readPreset(fromBase64(c.extra.preset), name), report: r }; }
    const d = F.newPreset(name), notes = (c?.notes ?? []).filter((x) => typeof x?.note === 'number'), places = new Map(), rest = [];
    let exact = 0, near = 0; const missing = [], groups = 5;
    for (const x of notes) { const p = x.note - 36; if (p >= 0 && p < F.PADS && !places.has(p)) places.set(p, x); else rest.push(x); }
    for (let p = 0; p < F.PADS && rest.length; p++) if (!places.has(p)) { const x = rest.shift(); places.set(p, x); if (OWN_NOTE && x.note > 0 && x.note < 128) F.put(d, 'pad', p, 'padnote', x.note); }
    for (const [p, x] of places) {
      const hit = findWave(x.name || x.sound || x.label || '');
      if (!hit) missing.push(x.name || x.label || `note ${x.note}`); else { P.choose(d, p, hit.path); if (hit.exact) exact++; else near++; }
      if (typeof x.level === 'number') F.put(d, 'pad', p, 'gaindb', clamp(20000 * Math.log10(Math.max(x.level, 1e-6) / UNITY), -96000, 12000));
      if (typeof x.pan === 'number') F.put(d, 'pad', p, 'panpos', clamp(x.pan * 1000, -1000, 1000));
      const semi = (x.coarse || 0) + (x.fine || 0) / 100; if (semi) F.put(d, 'pad', p, 'pitch', clamp(semi * 1000, -24000, 24000));
      const g = x.muteGroup || 0; if (g >= groups) r.dropped.push(`mute group ${g} (a preset has ${groups - 1})`); else F.put(d, 'pad', p, GROUP, g);
    }
    if (exact) r.mapped.push(`${exact} sound(s) by name`);
    if (near) r.approximated.push(`${near} sound(s) by the nearest name of the card's WAV files: listen and choose`);
    if (missing.length) r.dropped.push(`${missing.length} drum(s) with no WAV file like it${P.waveList().length ? '' : ': open the card first (Card page)'}`);
    if (places.size) r.mapped.push(`level, pan, pitch${OWN_NOTE ? ', note' : ''} and mute group of each pad`);
    if (rest.length) r.dropped.push(`note(s) ${rest.map((x) => x.note).join(', ')}: no pad left for them`);
    return { data: d, report: tidy(r) };
  }
  return { waveName, padNote, presetToCommon, findWave, presetFromCommon };
}
