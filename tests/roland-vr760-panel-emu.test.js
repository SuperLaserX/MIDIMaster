// The Roland VR-760 editor against the display of the unit: the whole OS runs in tools/roland/ckp (board.mjs), messages go in and out by MIDI,
// and its display and buttons work (panel.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeParam } from '../js/core/model/memmap.js';
import def from '../js/devices/defs/roland-vr760.js';

const tool = await import('../tools/roland/ckp/panel.mjs').catch(() => null), board = await import('../tools/roland/ckp/board.mjs').catch(() => null);
const opts = { skip: tool && board?.haveImage('VR-760') ? false : 'needs the OS image under re/roland/pianos/img' };
const T = def._test, ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} }, R = def.objects[0], S = def.objects.find((o) => o.key === 'system');
let unit = null;
const boot = () => (unit ??= tool.panel('VR-760'));

const PAGES = {
  7: ['s', 'Master tune|Key transpose|Key touch|Damper polarity|Damper for the organ|Damper for the synth|Expression for the piano|Control pedal polarity|Control pedal|Quick firing|V-LINK keyboard|Clock', 0],
  6: ['m', 'Keyboard sends|Send program changes|Receive program changes|Control|Organ|Piano|Synth|Rhythm|External|Rotary slow / fast|Rotary brake|Wheel brake|Pedal wah|Synth effect control|Drawbars by MIDI', 2],
  5: ['c', 'Plays on|Bender|Bend range|Aftertouch depth|Level|Volume|Reverb', 1],
  4: ['o', 'Volume|Octave|Fine tune|Leakage||||Recharge time|Drawbar level|Overdrive|||||||Mic distance|Reverb', 0],
  3: ['p', 'Volume|Octave|Fine tune|Stereo width|Stretch tune|Decay time|Release time|Simulates|Chorus return|Tremolo type|Wah type|Wah resonance|Phaser resonance|Reverb', 0],
  2: ['y', 'Volume|Octave|Fine tune|Voice|Portamento|Portamento time|Portamento mode|Portamento type|||Effect level|Chorus / delay|Reverb', 0],
};
/** What the display writes in another way. */
const SAME = { ROTARYSLWFST: 'ROTARYSLOWFAST', REGISTINC: 'NEXTREGISTRATION', REGISTDEC: 'PREVIOUSREGISTRATION', ORGANWHEELBRK: 'WHEELBRAKE', ORGANOVERDRIVE: 'ORGANOVERDRIVE', RHYSTARTSTOP: 'RHYTHMSTARTSTOP', SEQSTARTSTOP: 'SEQUENCERSTARTSTOP', INT: 'INTERNAL', MICSIM: 'MICROPHONE', AMPSIM: 'AMPLIFIER', MOD: 'MODULATION', RATETIME: 'RATE' };
const letters = (s) => { const t = String(s).toUpperCase().replace(/GENERAL PURPOSE /, '').replace(/[^A-Z0-9.+-]/g, '').replace(/^\+(?=\d)/, '').replace(/HZ$/, ''); const u = /^-?[\d.]+$/.test(t) ? t : t.replace(/[.+-]/g, ''); return SAME[u] ?? u; };
/** The next page: the unit misses a button now and then. */
const step = (p) => { const was = p.page()[0]; for (let i = 0; i < 4 && p.page()[0] === was; i++) p.press(4, 3, 1e6, 2.2e6); };

for (const groups of [[7, 6], [5, 4], [3, 2]]) {
  test(`the edit pages ${groups.join(' and ')} of the unit show the texts of the editor for the lowest, a middle and the highest value`, opts, () => {
    const p = boot(), { u } = p;
    p.b.run(3e7); u.set([0x10, 0, 4, 0], [1]); u.set([0x10, 0, 6, 0], [1]);
    let n = 0;
    for (const g of groups) {
      const [key, names, skip] = PAGES[g], start = p.save();
      p.both([6, 1], [5, g]); p.b.run(3e6); for (let i = 0; i < skip; i++) step(p);
      for (const label of names.split('|')) {
        step(p);
        if (!label) continue;
        const q = [...R.params, ...S.params].find((x) => x.key.startsWith(`${key}_`) && (x.label === label || x.name === label) && x.group !== 'Percussion'), min = q.options?.[0][0] ?? q.min;
        assert.ok(q, `${g} ${label}`);
        for (const v of new Set([min, (min + q.max) >> 1, q.max])) {
          const d = (key === 's' || key === 'm' ? S : R).init();
          writeParam(d, q, v); u.send(Array.from(q.send(v, ctx, d)), 1e6);
          const [title, text] = p.page(), own = q.options ? q.options.find(([x]) => x === v)[1] : q.format ? q.format(v) : v;
          assert.equal(letters(text), letters(own), `${title} (${label}) ${v}: ${text} ${own}`); n++;
        }
      }
      p.press(4, 1); start();
    }
    assert.ok(n > 40, n);
  });
}

test('tones carry the names of the display', opts, () => {
  const p = boot(), { u } = p, start = p.save(), at = [0x10, 0, 6, 1], plain = (s) => s.toUpperCase().replace(/[^A-Z0-9/]/g, '');
  p.b.run(3e7); u.set([0x10, 0, 4, 0], [1]); u.set([0x10, 0, 6, 0], [1]);
  const lines = () => plain(p.lines().join(' '));
  let n = 0;
  p.press(6, 5); // one touch: piano
  for (const [, tones] of T.GROUPS.p) for (const [v, name] of tones) { u.set([0x10, 0, 4, 1], [v >> 14, (v >> 7) & 127, v & 127], 2e6); assert.ok(lines().includes(plain(name)), `${name}: ${p.lines().join('/')}`); n++; }
  p.press(6, 4); // one touch: synth
  for (const [, tones] of T.GROUPS.y.slice(0, 7)) for (const [v, name] of tones) { u.set(at, [v >> 14, (v >> 7) & 127, v & 127], 2e6); assert.ok(lines().includes(plain(name)), `${name}: ${p.lines().join('/')}`); n++; }
  assert.equal(n, 31);
  start();
});
