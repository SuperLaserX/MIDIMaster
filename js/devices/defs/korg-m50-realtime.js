// Korg M50 family: the panel's knobs, switches, joystick and pedals as the control changes they send, on the global channel.

const KNOBS_A = [['Cutoff', 74], ['Resonance', 71], ['Filter EG Intensity', 79], ['EG Release', 72]];
const KNOBS_B = [['Knob Mod. 1', 17], ['Knob Mod. 2', 19], ['Knob Mod. 3', 20], ['Knob Mod. 4', 21]];
const MORE = [['Filter / Amp Attack', 73], ['Filter / Amp Decay', 75], ['Filter / Amp Sustain', 70], ['Pitch LFO1 Speed', 76], ['Pitch LFO1 Depth', 77], ['Pitch LFO1 Delay', 78]];
const PLAY = [['Joystick +Y', 1, 0], ['Joystick -Y', 2, 0], ['Ribbon', 16, 64], ['Foot Pedal', 4, 0], ['Damper', 64, 0], ['Expression', 11, 127], ['Portamento Time', 5, 0]];
const MIX = [['Volume', 7, 127], ['Pan', 10, 64], ['MFX Send 1', 93, 0], ['MFX Send 2', 91, 0], ['FX Control 1', 12, 0], ['FX Control 2', 13, 0]];
/** Controls whose controllers are global settings: [card, name, usual controller, where the global data has it, a switch, the
 *  card of the global page it is on]. The M50's are its
 *  arpeggiator's; T.panel gives other ones, and the words for the knobs. */
const ARP_CC = { 0x2409: 14, 0x240a: 22, 0x240b: 23, 0x240c: 24, 0x240d: 25 };
const arpControls = (T) => T.GLOBAL.filter((r) => r[1] === 'Arpeggiator CC').map(([, , label, at], i) => ['Arpeggiator', label, ARP_CC[at], at, i === 0]);
const SWITCHES = [['SW1 Mod.', 80], ['SW2 Mod.', 81], ['Foot Switch', 82], ['Portamento', 65]];

export function realtime(T, name) {
  const ch = (ctx) => (ctx?.deviceId ?? 0) & 15;
  const params = [], start = [];
  const add = (group, label, cc, was, more = {}) => { const offset = params.length; start.push(was); params.push({ key: `rt${cc}`, label, group, offset, min: 0, max: 127, send: (v, ctx) => [[0xb0 | ch(ctx), cc, v & 127]], help: `Control change ${cc}`, ...more }); };
  const panel = T.panel ?? { knobs: 'Knobs', mod: 'Knob modulation', mods: KNOBS_B, given: arpControls(T) };
  KNOBS_A.forEach(([l, cc]) => add(panel.knobs, l, cc, 64));
  panel.mods.forEach(([l, cc]) => add(panel.mod, l, cc, 0));
  add(panel.knobs, 'Value Slider', 18, 0);
  /** The controller that the global settings give; the usual one while they were not read; null: Off. */
  const given = (ctx, cc, at) => { const g = ctx?.data?.global, v = g?.length === T.size.global ? g[at] : cc; return v > 127 ? null : v; };
  const arp = (cc, at, value, from = 'Arpeggiator CC') => ({ send: (v, ctx) => { const c = given(ctx, cc, at); return c === null ? [] : [[0xb0 | ch(ctx), c, value(v)]]; }, dynamic: (_d, ctx) => { const c = given(ctx, cc, at); return { help: c === null ? `Off in the global settings (${from}).` : `Control change ${c}: set on the Global page, ${from}.` }; } });
  const givenOnes = (sw) => panel.given.filter((x) => !!x[4] === sw);
  givenOnes(false).forEach(([card, l, cc, at, , from]) => add(card, l, cc, 64, arp(cc, at, (v) => v & 127, from)));
  MORE.forEach(([l, cc]) => add('Envelope and LFO', l, cc, 64));
  PLAY.forEach(([l, cc, was]) => add('Joystick and pedals', l, cc, was));
  MIX.forEach(([l, cc, was]) => add('Mix', l, cc, was));
  SWITCHES.forEach(([l, cc]) => add('Switches', l, cc, 0, { max: 1, options: [[0, 'Off'], [1, 'On']], send: (v, ctx) => [[0xb0 | ch(ctx), cc, v ? 127 : 0]] }));
  givenOnes(true).forEach(([card, l, cc, at, , from]) => add(card, l, cc, 0, { max: 1, options: [[0, 'Off'], [1, 'On']], ...arp(cc, at, (v) => (v ? 127 : 0), from) }));
  const every = (f) => Array.from({ length: 16 }, (_, c) => f(c)).flat();
  return {
    key: 'live', page: 'Realtime controls', icon: '◐', label: 'Realtime controls', size: params.length, cols: 4, needs: 'cc', mainlib: false, noName: true, generator: false, toSyx: null, name: () => '',
    init: () => Uint8Array.from(start), params, note: `The ${name}'s panel controls as the messages they send, on its MIDI channel. The unit does not say how they stand.`,
    actions: [
      { label: 'All notes off', title: 'All Sound Off and All Notes Off on every channel', run: (api) => api.send(every((c) => [[0xb0 | c, 120, 0], [0xb0 | c, 123, 0]])) },
      { label: 'Local Off', title: `The ${name}'s keyboard plays over MIDI only`, run: (api) => api.send([[0xb0 | ch(api.ctx), 122, 0]]) },
      { label: 'Local On', title: `The ${name}'s keyboard plays its sounds`, run: (api) => api.send([[0xb0 | ch(api.ctx), 122, 127]]) },
    ],
  };
}
