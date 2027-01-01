// The arranger page of the Roland E-96 and E-86: styles by bank select and program change on the style channel, stored programs and the part
// switches on the basic channel. From their manuals (docs/devices/roland-e96.md). The unit cannot be asked for these.
import { SWITCHES, switchMessage } from './roland-arranger-remote.js';

/** Section of a style: its program number, counted from 0. */
export const SECTIONS = [['Original, basic', 0], ['Original, advanced', 1], ['Variation, basic', 8], ['Variation, advanced', 9], ['Intro, basic', 0x40], ['Intro, advanced', 0x41], ['Ending, basic', 0x48], ['Ending, advanced', 0x49],
  ['Fill to original, basic', 0x58], ['Fill to original, advanced', 0x59], ['Fill to variation, basic', 0x60], ['Fill to variation, advanced', 0x61], ['Break mute', 0x70]];
const EXTRA = [['Man. Bass', 'Keyboard parts', 0x12], ['Man. Drums', 'Keyboard parts', 0x14], ['Rx 1', 'Received parts', 0x15], ['Rx 2', 'Received parts', 0x16], ['Rx 3', 'Received parts', 0x17]];
const NAMES = { 0x10: 'Upper 1', 0x13: 'Upper 2', 0x11: 'Lower', 0x1a: 'Acc. Drums', 0x1b: 'Acc. Bass', 0x20: 'All accompaniment' };
/** The part switches of the E-96: [label, group, second number of NRPN 4Fh]; the numbers are those of the E-A7. */
export const PART_SWITCHES = [...SWITCHES.filter(([, , n]) => n <= 0x20).map(([l, g, n]) => [NAMES[n] ?? l.replace('Accomp', 'Acc.'), n === 0x20 ? 'Style parts' : g, n]), ...EXTRA].sort((a, b) => a[2] - b[2]).map(([l, g, n]) => [l, g, n]);

const STYLE_CH = 0, BASIC_CH = 1, STYLE = 2, SECTION = 3, PROGRAM = 4, SWITCH = 5, CHANNELS = Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]);
export function arrangerPage({ name, styles, switches = [], programs = null, basic = 13 }) {
  const section = (d) => [0xc0 | d[STYLE_CH], SECTIONS[d[SECTION]][1]], style = (d) => { const [, msb, lsb] = styles[d[STYLE]], ch = 0xb0 | d[STYLE_CH]; return [[ch, 0, msb], [ch, 0x20, lsb], section(d)]; };
  const program = (d) => { const v = d[PROGRAM], ch = 0xb0 | d[BASIC_CH]; return [[ch, 0, v ? 0x78 : 0x7f], [ch, 0x20, 0], [0xc0 | d[BASIC_CH], v ? v - 1 : 0]]; };
  const setOf = (d, i, on) => { const n = switchMessage(d[BASIC_CH], switches[i][2], on), st = n[0]; return Array.from({ length: (n.length - 1) / 2 }, (_, k) => [st, n[1 + 2 * k], n[2 + 2 * k]]); };
  const size = SWITCH + switches.length, last = {};
  const params = [
    { key: 'styleCh', label: 'Style channel', group: 'Channels', offset: STYLE_CH, options: CHANNELS, send: () => [], help: 'The number that the unit has. 10 from the factory' }, ...(switches.length || programs ? [{ key: 'basicCh', label: 'Basic channel', group: 'Channels', offset: BASIC_CH, options: CHANNELS, send: () => [], help: 'The number that the unit has' }] : []),
    { key: 'style', label: 'Style', group: 'Style', offset: STYLE, options: styles.map(([n], i) => [i, n]), send: (_v, _c, d) => style(d) }, { key: 'section', label: 'Section', group: 'Style', offset: SECTION, options: SECTIONS.map(([n], i) => [i, n]), send: (_v, _c, d) => [section(d)] },
    ...(programs ? [{ key: 'program', label: programs.label, group: programs.label, offset: PROGRAM, options: programs.options, send: (_v, _c, d) => program(d) }] : []),
    ...switches.map(([label, group, n], i) => ({ key: `sw${n.toString(16)}`, label, group, offset: SWITCH + i, options: [[0, 'Off'], [1, 'On']], control: 'switch', send: (v, _c, d) => setOf(d, i, v) })),
  ];
  function receive(raw, d) {
    const ch = raw[0] & 15, kind = raw[0] & 0xf0, now = (last[ch] ??= {}), n = Uint8Array.from(d);
    if (kind === 0xb0) {
      if (raw[1] === 0) now.msb = raw[2]; else if (raw[1] === 0x20) now.lsb = raw[2]; else if (raw[1] === 0x63) now.high = raw[2]; else if (raw[1] === 0x62) now.low = raw[2];
      const i = raw[1] === 6 && ch === d[BASIC_CH] && now.high === 0x4f ? switches.findIndex(([, , x]) => x === now.low) : -1; if (i < 0) return null; n[SWITCH + i] = raw[2] > 63 ? 1 : 0; return n;
    }
    if (kind !== 0xc0) return null;
    if (ch === d[STYLE_CH] && now.msb) { const i = styles.findIndex(([, m, l]) => m === now.msb && l === (now.lsb ?? 0)), k = SECTIONS.findIndex(([, p]) => p === raw[1]); if (i < 0 && k < 0) return null; if (i >= 0) n[STYLE] = i; if (k >= 0) n[SECTION] = k; return n; }
    if (programs && ch === d[BASIC_CH] && (now.msb === 0x78 || now.msb === 0x7f)) { n[PROGRAM] = now.msb === 0x7f ? 0 : raw[1] + 1; return n; }
    return null;
  }
  const button = (label, title, f) => ({ label, title, run: (api) => f(api.data).forEach((m) => api.send(m)) });
  return {
    key: 'arranger', page: 'Arranger', icon: '♫', label: 'Arranger', size, cols: 3, mainlib: false, generator: false, autoLoad: false, fetchOnOpen: false, name: () => '', params, receive,
    init: () => { const d = new Uint8Array(size).fill(1); d.set([9, basic, 0, 0, 0]); return d; },
    actions: [button('Send style', 'Sends the style and its section again', style), button('Start', 'Starts the style (Start message)', () => [[0xfa]]), button('Stop', 'Stops the style (Stop message)', () => [[0xfc]])],
    note: `The ${name} cannot be asked for these: the page shows what was set here or on the unit since.`,
    _style: style, _program: program,
  };
}
