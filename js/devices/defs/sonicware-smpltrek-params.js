// Sonicware SmplTrek: the values of a drum kit, as its KIT EDIT pages show them (its system 3.2, run in an emulator).
import * as F from './sonicware-smpltrek-files.js';
import { waveList } from './sonicware-smpltrek-card.js';

export const PAD_NAMES = Array.from({ length: F.PADS }, (_, p) => `Pad ${p + 1}`);
export const signed = (v) => (v > 0 ? `+${v}` : String(v)), panText = (v) => (v ? `${v < 0 ? 'L' : 'R'}${Math.abs(v)}` : 'C');
export const padOf = (d) => (d[F.SHOWN] < F.PADS ? d[F.SHOWN] : 0);
const CHOKE = Array.from({ length: 7 }, (_, i) => [i, i ? String(i) : 'OFF']);

// The sounds a pad can have: the numbers are places in this list of paths, which only grows.
const paths = [''];
export const placeOf = (path) => { const i = paths.indexOf(path); return i >= 0 ? i : paths.push(path) - 1; };
export const pathAt = (i) => paths[i] ?? '';
const short = (path) => path.replace(/^SmplTrek\/(Pool\/Audio\/)?/i, '').replace(/\.wav$/i, '');
export function soundOptions(d, p) {
  const now = F.pathOf(d, p), list = waveList(), all = now && !list.includes(now) ? [now, ...list] : list;
  return [[0, '(none)'], ...all.map((x) => [placeOf(x), `${short(x)}${x === now && !F.soundOf(d, p) && !list.includes(x) ? ' (not here)' : ''}`])];
}
/** Another sound for a pad: its path. The sound itself comes from the card when the kit is saved. */
export function choose(d, p, path) { if (path === F.pathOf(d, p)) return d; F.setPath(d, p, path); return F.setSound(d, p, null); }

export function padParams(prefix, group, section, pad) {
  const row = (key, more) => ({ key: prefix + key, group, section, offset: 0, get: (d) => F.value(d, pad(d), key), set: (d, v) => F.setValue(d, pad(d), key, v), ...more });
  return [
    { key: `${prefix}sound`, group, section, offset: 0, label: 'Sample', options: [[0, '(none)']], control: 'list', relayout: true, generator: false, help: 'A WAV file of the open card. Import WAV takes one from this computer', get: (d) => placeOf(F.pathOf(d, pad(d))), set: (d, v) => choose(d, pad(d), pathAt(v)), dynamic: (d) => ({ options: soundOptions(d, pad(d)) }) },
    row('level', { label: 'Level', min: 0, max: 127 }),
    row('pan', { label: 'Pan', min: -63, max: 63, center: 0, format: panText }),
    row('send', { label: 'FX send', min: 0, max: 127 }),
    row('pitch', { label: 'Pitch', min: -1200, max: 1200, center: 0, format: (v) => `${signed(v)} cents`, help: 'The SmplTrek itself moves it in steps of 100' }),
    row('slope', { label: 'Slope', min: -63, max: 63, center: 0, format: signed, help: 'The attack and release of the sound' }),
    row('reverse', { label: 'Reverse', options: [[0, 'OFF'], [1, 'ON']], control: 'switch' }),
    row('choke', { label: 'Choke', options: CHOKE, control: 'list', help: 'Pads with the same number stop each other' }),
    row('color', { label: 'Colour', options: Array.from({ length: 30 }, (_, i) => [i, String(i + 1)]), control: 'list', generator: false, help: 'One of 30 colours of the pad' }),
  ];
}
export function kitParams() {
  return [
    { key: 'level', label: 'Kit level', group: 'Kit', section: 'pads', offset: 0, min: 0, max: 127, get: F.kitLevel, set: F.setKitLevel }, { key: 'lofi', label: 'LoFi', group: 'Kit', section: 'pads', offset: 0, options: [[0, 'OFF'], [1, 'ON']], control: 'switch', get: F.lofi, set: F.setLofi },
    { key: 'pad', label: 'Pad', group: 'Pad', section: 'pad', offset: 0, options: PAD_NAMES.map((t, i) => [i, t]), control: 'list', relayout: true, generator: false, help: 'The pad that this tab shows', get: padOf, set: (d, v) => { d[F.SHOWN] = v; return d; } },
    ...padParams('pad.', 'Pad', 'pad', padOf), ...PAD_NAMES.flatMap((_, p) => padParams(`p${p}.`, 'Pads', `pad${p}`, () => p)),
  ];
}
