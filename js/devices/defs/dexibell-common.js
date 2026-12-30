// Dexibell stage pianos and organs, from the MIDI documents and manuals that their maker publishes (fromDocs): docs/devices/dexibell.md.
// The units take controllers and program changes, and send the same for what is moved on the panel. They have no System Exclusive, so a
// setting cannot be asked for: live-rows.js keeps what the page knows.
import { ON, UNKNOWN, list, liveObject } from './live-rows.js';
import { FEET } from './hammond-live.js';

const ORGAN = 13, MEMORY = 14; // channels 14 and 15, as the units are delivered
const PAN = { min: 0, max: 127, def: 64, format: (v) => (v === 64 ? 'C' : v < 64 ? `L${64 - v}` : `R${v - 64}`), parse: (t) => { const m = /^\s*([clr])\s*(\d*)/i.exec(t); return m ? 64 + (m[1].toLowerCase() === 'l' ? -Number(m[2]) : m[1].toLowerCase() === 'r' ? Number(m[2]) : 0) : null; } };
export const tones = (text) => text.split('|').map((x) => { const [name, program, bank] = x.split(';'); return [name, Number(program) - 1, Number(bank)]; });

/** parts: [[key, name, channel (0-15)]]; memories: how many banks, and how many in each; bars: name of the first row of drawbars, or null. */
export function dexibell({ name, parts, sounds, memories, bars = null, vibratoParts = false, setup = [] }) {
  const n = memories, rows = [
    { key: 'memory', section: 'parts', group: 'Memory', label: 'Memory', ch: MEMORY, options: Array.from({ length: n * n }, (_, i) => [i, `${Math.floor(i / n) + 1}.${(i % n) + 1}`]), resets: () => true, choose: (v) => [Math.floor(v / n), v % n], find: (bank, p) => (bank < n && p < n ? bank * n + p : null), help: `Bank and number. The other values are not known after this.` },
    ...parts.flatMap(([key, group, ch]) => [
      { key: `${key}.tone`, section: 'parts', group, label: 'Sound', ch, options: sounds.map(([t], i) => [i, t]), choose: (v) => [sounds[v][2], sounds[v][1]], find: (bank, p) => { const i = sounds.findIndex(([, a, b]) => a === p && b === bank); return i < 0 ? UNKNOWN : i; } },
      { key: `${key}.volume`, section: 'parts', group, label: 'Volume', ch, cc: 7, def: 100 }, { key: `${key}.expression`, section: 'parts', group, label: 'Expression', ch, cc: 11, def: 127 },
      { key: `${key}.pan`, section: 'parts', group, label: 'Pan', ch, cc: 10, ...PAN }, { key: `${key}.reverb`, section: 'parts', group, label: 'Reverb send', ch, cc: 91 },
    ]),
  ];
  if (bars) {
    const sw = (key, group, label, cc, o = ON) => rows.push({ key, section: 'organ', group, label, ch: ORGAN, cc, on: 1, out: (v) => (v ? 127 : 0), in: (b) => (b > 63 ? 1 : 0), ...o });
    const drive = (key, label, cc) => rows.push({ key, section: 'organ', group: 'Overdrive', label, ch: ORGAN, cc, min: 1, max: 100, def: 50 });
    for (const [key, group, ccs] of [['u', bars, [16, 17, 18, 19, 20, 21, 22, 23, 24]], ['l', 'Lower drawbars', [70, 71, 72, 73, 74, 75, 76, 77, 78]], ['p', 'Pedal drawbars', [14, 15, 25, 26, 27, 28, 29, 30, 31]]]) {
      ccs.forEach((cc, i) => rows.push({ key: `${key}${i}`, section: 'organ', group, label: FEET[i], control: 'drawbar', ch: ORGAN, cc, step: i, min: 0, max: 8, out: (v) => Math.min(127, 16 * v), in: (b) => (b === 127 ? 8 : b >> 4) }));
    }
    sw('perc', 'Percussion', 'Percussion', 87); sw('percSoft', 'Percussion', 'Volume', 88, list('Normal', 'Soft')); sw('percFast', 'Percussion', 'Decay', 89, list('Slow', 'Fast')); sw('percThird', 'Percussion', 'Harmonic', 95, list('2nd', '3rd'));
    sw('vibrato', 'Vibrato', 'Vibrato', 69); if (vibratoParts) { sw('vibUpper', 'Vibrato', 'Upper', 85); sw('vibLower', 'Vibrato', 'Lower and pedal', 86); }
    rows.push({ key: 'vibMode', section: 'organ', group: 'Vibrato', label: 'Mode', ch: ORGAN, cc: 84, options: ['V1', 'C1', 'V2', 'C2', 'V3', 'C3'].map((t, i) => [i + 1, t]) });
    sw('rotary', 'Rotary speaker', 'Rotary speaker', 80); sw('rotaryFast', 'Rotary speaker', 'Speed', 82, list('Slow', 'Fast')); sw('rotaryBrake', 'Rotary speaker', 'Brake', 81);
    sw('drive', 'Overdrive', 'Overdrive', 83); drive('driveAmount', 'Drive', 92); drive('driveTone', 'Tone', 94); drive('driveLevel', 'Level', 90);
  }
  const bank = {}; // the bank that came last on a channel
  const messages = (r, v) => { if (r.choose) { const [b, p] = r.choose(v); return [[0xb0 | r.ch, 0, b], [0xc0 | r.ch, p]]; } return [[0xb0 | r.ch, r.cc, r.out ? r.out(v) : v]]; };
  const read = (raw) => {
    const ch = raw[0] & 15, kind = raw[0] & 0xf0;
    if (kind === 0xc0) { const r = rows.find((x) => x.choose && x.ch === ch); if (!r) return null; const v = r.find(bank[ch] ?? 0, raw[1]); return v === null ? null : [r, v]; }
    if (kind !== 0xb0) return null; if (raw[1] === 0) { bank[ch] = raw[2]; return null; }
    const r = rows.find((x) => x.cc === raw[1] && x.ch === ch); return r ? [r, r.in ? r.in(raw[2]) : raw[2]] : null;
  };
  const object = liveObject({
    key: 'panel', page: 'Panel', icon: '♪', label: 'Panel', unit: name, rows, messages, read, note: 'Memories are stored on the unit only.',
    ...(bars ? { sections: [{ key: 'parts', label: 'Parts' }, { key: 'organ', label: 'Organ' }] } : {}),
  });
  // a sound that the lists do not hold (another tone wheel organ, a library sound): the page no longer knows the sound
  const receive = object.receive; object.receive = (raw, d, ctx) => { const e = (raw[0] & 0xf0) === 0xc0 ? read(raw) : null; if (e?.[1] !== UNKNOWN) return receive(raw, d, ctx); const p = object.params.find((x) => x.key === e[0].key), next = Uint8Array.from(d); p.set(next, UNKNOWN); return next; };
  const channels = parts.map(([, t, ch]) => `${t} ${ch + 1}`).join(', '), where = 'MENU, MIDI, RECEPTION and TRANSMISSION';
  return {
    fromDocs: true, sysex: null, noSysex: true, deviceId: false, identity: false, sds: false, minGap: 4, defaultChannel: parts[0][2], objects: [object], isOwn: () => false,
    coverage: `Sets the parts of the ${name}${bars ? ', the drawbars and the other organ controls' : ''}, and calls its ${n * n} memories. Follows the panel. The effects, the tuning and the content of the memories have no MIDI message. Made from the maker's documents, not checked on a unit.`,
    unitSetup: [
      { name: 'Channels', value: channels, where, need: 'the settings of the parts.', required: true, more: 'These are the channels of a new unit. The page uses only these.' },
      { name: 'Memory', value: 'On, channel 15', where: 'MENU, MIDI', need: 'calling memories.' }, ...(bars ? [{ name: 'Organ Control', value: 'On, channel 14', where, need: 'the drawbars and organ controls, both ways.' }] : []), ...setup,
    ],
    simulate: () => { const state = { panel: object.init() }; return { state, handle(raw) { state.panel = object.receive(raw, state.panel, {}) ?? state.panel; return []; } }; },
    midiNotes: [
      'Sounds go as controller 0 (bank) and a program change on the channel of the part. Memories go the same way on channel 15.',
      ...(bars ? ['The units take the drawbars in nine steps. The sounds of the tone wheel organ are chosen on the unit or with a memory.'] : []),
    ],
    _test: { rows, messages, read },
  };
}
