// Behringer Ultracurve Pro DEQ2496: the manual gives the 31 bands of the graphic equalizer as controllers (1-31 left, 33-63 right) and
// the presets as program changes 0-64. The rest needs the maker's SysEx document, which is not here: fromDocs.
// See docs/devices/behringer-deq2496.md.

import { liveTable, chan } from './cc-live.js';

/** The third-octave bands from 20 Hz to 20 kHz. */
export const BANDS = [20, 25, 31.5, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300, 8000, 10000, 12500, 16000, 20000];
const FLAT = 30, hz = (f) => (f < 1000 ? `${f} Hz` : `${f / 1000} kHz`);
const db = { format: (v) => `${v > FLAT ? '+' : ''}${((v - FLAT) / 2).toFixed(1)} dB`, parse: (t) => { const m = /([+-]?\d+(?:[.,]\d+)?)/.exec(t); return m ? FLAT + Math.round(Number(m[1].replace(',', '.')) * 2) : null; } };
const side = (key, group, first) => BANDS.map((f, i) => ({ key: `${key}${i + 1}`, group, label: hz(f), cc: first + i, max: 60, def: FLAT, control: 'fader', ...db, help: `CC ${first + i}` }));
const T = liveTable([...side('l', 'Left', 1), ...side('r', 'Right', 33)]);
const copy = (from, to) => (d) => { const o = Uint8Array.from(d); BANDS.forEach((_f, i) => T.set(o, `${to}${i + 1}`, T.get(d, `${from}${i + 1}`))); return o; };
const put = (api, d) => { api.setData(d); if (!api.needsConnection({ what: 'Send the curve' })) return; for (const m of T.all(d, api.ctx)) api.send(m, `cc${m[1]}`); };
export const presetLabel = (n) => (n ? String(n) : '0 INITIAL DATA');

export default {
  coverage: 'The graphic equalizer (31 bands, left and right) and the choice of the preset. Built from the manual, not checked on hardware. The parametric and dynamic equalizers, dynamics, width, delay and the reading of presets need the maker\'s SysEx document, which is not public now.',
  fromDocs: true, deviceId: false, identity: false, keyboard: false,
  unitSetup: [
    { name: 'MIDI', value: 'ON', where: 'UTILITY, page 2 (MIDI SETUP)', need: 'everything this editor does.', required: true },
    { name: 'MIDI CHANNEL', value: 'the channel selected here', where: 'UTILITY, page 2 (MIDI SETUP)', need: 'everything this editor does.', required: true },
    { name: 'CONTROL CHANGE', value: 'receive and transmit ON', where: 'UTILITY, page 2 (MIDI SETUP)', need: 'the graphic equalizer.', required: true },
    { name: 'PROGRAM CHANGE', value: 'receive ON', where: 'UTILITY, page 2 (MIDI SETUP)', need: 'Recall a preset.' },
  ],
  minGap: 3, recognise: () => false, isOwn: () => false, requests: [], simulate: () => T.simulate(),
  objects: [T.object({
    key: 'geq', page: 'Graphic EQ', icon: '≋', label: 'Graphic EQ', mainlib: false, cols: 16, layout: [{ group: 'Left', wide: true }, { group: 'Right', wide: true }],
    note: 'The editor cannot read the bands, so the page starts flat: a change sends that band alone, and the page follows changes made on the unit. To keep a curve, store the preset on the unit (MEMORY).',
    sendAll: { label: 'Send the curve', title: 'Sends all 62 bands (heard at once, not stored on the unit)', memory: false, build: (d, ctx) => T.all(d, ctx) },
    actions: [
      { label: 'Flat', title: 'Sets all bands to 0 dB and sends them', run: (api) => put(api, T.init()) },
      { label: 'Left to right', title: 'Copies the left curve to the right side and sends both', run: (api) => put(api, copy('l', 'r')(api.data)) },
      { label: 'Right to left', title: 'Copies the right curve to the left side and sends both', run: (api) => put(api, copy('r', 'l')(api.data)) },
      { label: 'Recall a preset...', title: 'Recalls a preset on the unit. The page does not follow', run: async (api) => {
        const f = await api.form('Recall a preset', [{ key: 'n', label: 'Preset', type: 'select', value: '0', options: Array.from({ length: 65 }, (_, i) => ({ value: String(i), label: presetLabel(i) })) }], 'Recall', 'Settings that you did not store on the unit are lost.');
        if (f) api.send([0xc0 | chan(api.ctx), Math.max(0, Math.min(64, Number(f.n) || 0))]);
      } },
    ],
  })],
  midiNotes: ['In STEREO LINK mode the unit changes both sides together.', 'The unit can also send a SysEx dump of its memory (UTILITY, DUMP ALL). This editor does not read it.'],
  _test: { T, copy },
};
