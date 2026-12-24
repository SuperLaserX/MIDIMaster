// The controls the Nord Drum 2 and 3P build for their six channels, and the texts they share.
import { range, CHANNELS } from './clavia-norddrum-common.js';

export const named = (list) => list.map((l, i) => [i, l]);
export const lamp = { options: named(['Off', 'On']), control: 'switch' };
export const signed = (v) => (v > 0 ? `+${v}` : String(v));
/** A value shown as a number around its middle. */
export const around = (mid, unit = '') => ({ format: (v) => `${signed(v - mid)}${unit}` });
export const PITCH = { format: (v) => (v / 2).toFixed(1), help: 'The Tone\'s pitch as a MIDI note number, in half steps: 69.0 is A at 440 Hz' };
const numbers = (k, n) => range(n).map((i) => `${k}${i + 1}`);
export const kinds = (...list) => list.flatMap(([k, n]) => numbers(k, n));

/**
 * The six channels' controls and one page each.
 * @param {object} D a drum() result
 * @param {(add: (id: string, label: string, group: string, more?: object) => void, c: number, get: (d, id) => number) => void} make
 */
export function channelParams(D, make) {
  const params = [];
  for (let c = 0; c < CHANNELS; c++) {
    const read = (d, id) => D.read(d, id + (c + 1));
    make((id, label, group, more = {}) => {
      const key = id + (c + 1), f = D.FIELDS[key];
      params.push({ key, id: key, label, group, section: `ch${c}`, part: c, offset: f.at >> 3, ...(more.options ? {} : { min: 0, max: f.max }), get: (d) => D.read(d, key), set: (d, v) => D.write(d, key, v), ...more });
    }, c, read);
  }
  return params;
}
export const SECTIONS = [{ key: 'mixer', label: 'Channels' }, ...range(CHANNELS).map((c) => ({ key: `ch${c}`, label: `CH ${c + 1}` }))];
