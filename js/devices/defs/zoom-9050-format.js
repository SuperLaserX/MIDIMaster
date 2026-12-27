// Zoom 9050 (NEC V25, 1993, software 026): its nine modules, the texts of its display, the patch and the messages.
// Everything is from the unit's own program, run in an emulator (docs/devices/zoom-9050.md).
const seq = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const signed = (v, unit = '') => `${v > 0 ? '+' : ''}${v}${unit}`;
const from = (lo, hi) => seq(hi - lo + 1, (i) => String(i + lo)), pm = (n, unit) => seq(2 * n + 1, (i) => signed(i - n, unit));
const hz = (s) => s.split(' ').map((v) => (v.includes('k') ? `${v.replace('k', '.')} kHz` : `${v} Hz`));
/** 1 to 20 ms in steps of 1, to 100 in steps of 5, then steps of 10. */
const times = (n) => seq(n, (i) => `${i < 20 ? i + 1 : i < 36 ? 20 + (i - 19) * 5 : 100 + (i - 35) * 10} ms`);
/** The texts of every kind of setting, by value; the unit's display shortens them ("1k6", "10."). */
export const TEXTS = {
  none: ['0'], n100: from(0, 100), n99: from(0, 99), n98: from(0, 98), n10: from(0, 10), n1_100: from(1, 100), n1_13: from(1, 13), n1_10: from(1, 10), n1_5: from(1, 5), n1_4: from(1, 4), n1_3: from(1, 3), n1_2: from(1, 2),
  pm10: pm(10), pm12: pm(12), pm18: pm(18, ' dB'), pm50: pm(50), pm98: seq(99, (i) => signed(2 * i - 98)), thr: ['Off', ...from(1, 100)], mix: [...from(0, 100), 'Wet'], level10: seq(10, (i) => String(10 * i + 10)),
  onoff: ['Off', 'On'], speed: ['slow (slw)', 'fast (fst)'], trig: ['pre', 'post (pos)'], dir: ['down (dwn)', 'up'], bomb: ['mute (mut)', 'in'], box: ['COM', 'CMB', 'STK'], wave: ['Tri', 'STd', 'STu'], pattern: ['L>R', 'L<R', 'L-R', 'P-P'], src: ['1', '1+2', '2'], q: ['0.40', '0.78', '2.1'],
  loop: ['Return off', ...from(1, 10).map((s) => `Send ${s}`)], key: ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'], interval: ['2nd', 'Ma3', 'Mi3', '4th', '5th', '6th', '7th'],
  midf: hz('100 125 160 200 250 315 400 500 630 800 1k0 1k3 1k6 2k0 2k5 3k2 4k0'), lof: hz('50 63 80 100 125 160 200 250 315 400 500 630 800 1k0 1k3 1k6 2k0 2k5 3k2 4k0'), hif: hz('250 315 400 500 630 800 1k0 1k3 1k6 2k0 2k5 3k2 4k0 5k0 6k3 8k0'),
  comb: hz('20 22 25 28 32 36 40 45 50 56 63 71 80 90 100 112 125 140 160 180 200 224 250 280 315 355 400 450 500 560 630 710 800 900 1k0 1k1 1k3 1k4 1k6 1k8 2k0'),
  lfo10: seq(100, (i) => ((i + 1) / 10).toFixed(1)), lfo20: seq(56, (i) => (i < 40 ? 1 + i / 10 : i - 35).toFixed(1)), step: seq(91, (i) => (1 + i / 10).toFixed(1)), rev: seq(96, (i) => `${((i + 5) / 10).toFixed(1)} s`),
  ms1000: seq(101, (i) => `${i * 10} ms`), ms900: seq(91, (i) => `${i * 10} ms`), ms1s: seq(101, (i) => `${i * 10} ms`), ms800: seq(81, (i) => `${i * 10} ms`), ms10_900: seq(90, (i) => `${i * 10 + 10} ms`), fine: seq(100, (i) => `+${(i / 10).toFixed(1)} ms`),
  man900: times(116), time1s: times(126),
};
const T = (name, params, dest, dest0) => ({ name, params, dest: dest ? dest.split(' ') : [], dest0 });
/** The nine modules: place in the patch, types: the display's name, settings [name, kind, value a new type starts with] in the
 *  order of their bytes, what a controller can move (DES), and the target a new type starts with. */
export const MODULES = [
  { key: 'cmp', name: 'COMP', at: 16, types: [
    T('CMP', [['DPT', 'n1_13', 6], ['ATK', 'speed', 1], ['Bsw', 'onoff', 0], ['LVL', 'level10', 9]], 'DPT ATK Bsw LVL', 0),
    T('LIM', [['DPT', 'n1_13', 8], ['REL', 'speed', 0], ['', 'none', 0], ['LVL', 'level10', 9]], 'DPT REL LVL', 0)] },
  { key: 'dst', name: 'DIST', at: 21, types: [
    T('DST', [['DST', 'n1_13', 8], ['EQ', 'n1_100', 49], ['S/R', 'loop', 0], ['LVL', 'n100', 75]], 'DST EQ SND LVL', 0),
    T('OD', [['DRV', 'n1_13', 8], ['EQ', 'n1_100', 49], ['S/R', 'loop', 0], ['LVL', 'n100', 60]], 'DRV EQ SND LVL', 0),
    T('CRU', [['DRV', 'n1_13', 5], ['EQ', 'n1_100', 49], ['S/R', 'loop', 0], ['LVL', 'n100', 80]], 'DRV EQ SND LVL', 0),
    T('HD', [['DST', 'n1_13', 9], ['EQ', 'n1_100', 49], ['S/R', 'loop', 0], ['LVL', 'n100', 75]], 'DST EQ SND LVL', 0),
    T('EXT', [['SND', 'n1_10', 9], ['LoG', 'pm18', 18], ['HiG', 'pm18', 18], ['LVL', 'n100', 100]], 'SND LoG HiG LVL', 0)] },
  { key: 'znr', name: 'ZNR', at: 26, types: [
    T('ZNR', [['THR', 'thr', 0], ['FLT', 'pm10', 11]], '', 0)] },
  { key: 'eq', name: 'EQ', at: 29, types: [
    T('4Gt', [['Low', 'n100', 50], ['Mid', 'n100', 50], ['Hi', 'n100', 50], ['Prs', 'n100', 50], ['LVL', 'n100', 100]], 'Low Mid Hi Prs LVL', 4),
    T('3EQ', [['LoG', 'pm18', 18], ['HiG', 'pm18', 18], ['MdG', 'pm18', 18], ['MdF', 'midf', 7], ['LVL', 'n100', 100]], 'LoG HiG MdG MdF LVL', 4),
    T('ENH', [['DPT', 'n100', 70], ['FRQ', 'n1_10', 6], ['LVL', 'n100', 100]], 'DPT FRQ LVL', 2),
    T('PEQ', [['LoG', 'pm18', 18], ['HiG', 'pm18', 18], ['LoF', 'lof', 3], ['HiF', 'hif', 13], ['LoQ', 'q', 1], ['HiQ', 'q', 1], ['LVL', 'n100', 100]], 'LoG HiG LoF HiF LVL', 4)] },
  { key: 'amp', name: 'AMP SIM', at: 37, types: [
    T('GtA', [['COL', 'n1_4', 0], ['BOX', 'box', 1], ['DPT', 'n100', 62], ['STR', 'onoff', 0], ['LVL', 'n100', 100]], 'DPT LVL', 1),
    T('BsA', [['COL', 'n1_4', 0], ['BOX', 'box', 1], ['DPT', 'n100', 62], ['STR', 'onoff', 0], ['LVL', 'n100', 100]], 'DPT LVL', 1)] },
  { key: 'fx1', name: 'EFFECT 1', at: 43, types: [
    T('PIT', [['PIT', 'pm12', 7], ['FIN', 'pm50', 50], ['BAL', 'n100', 40], ['LVL', 'n100', 100]], 'PIT FIN BAL LVL', 0),
    T('PHA', [['DPT', 'n100', 60], ['SPD', 'lfo10', 3], ['PK', 'n100', 30], ['LVL', 'n100', 100]], 'DPT SPD D+S LVL', 1),
    T('FLG', [['DPT', 'n100', 50], ['SPD', 'lfo10', 3], ['MAN', 'n100', 12], ['F.B', 'pm98', 80], ['LVL', 'n100', 100]], 'DPT SPD F.B S+F LVL', 1),
    T('CHO', [['DPT', 'n100', 60], ['MIX', 'n100', 70], ['LVL', 'n100', 80]], 'DPT MIX LVL', 0),
    T('AWA', [['SNS', 'n1_100', 35], ['MAN', 'n1_100', 10], ['PK', 'n1_10', 4], ['TRG', 'trig', 0], ['LVL', 'n100', 100]], 'SNS LVL', 0),
    T('CRY', [['SNS', 'n1_100', 39], ['DIR', 'dir', 1], ['TRG', 'trig', 0], ['LVL', 'n100', 100]], 'SNS DIR LVL', 1),
    T('MET', [['FRQ', 'n1_100', 39], ['MOD', 'n100', 10], ['SPD', 'lfo10', 19], ['BAL', 'n100', 80], ['LVL', 'n100', 100]], 'FRQ MOD SPD BAL LVL M+S', 0),
    T('DBL', [['TT1', 'n1_100', 64], ['TL1', 'n100', 37], ['TT2', 'n1_100', 99], ['TL2', 'n100', 26], ['LVL', 'n100', 100]], 'TL1 TL2 L12 LVL', 2),
    T('COF', [['FRQ', 'comb', 22], ['F.B', 'pm98', 87], ['HiD', 'n99', 25], ['MIX', 'pm98', 91], ['LVL', 'n100', 100]], 'FRQ F.B HiD MIX LVL', 0),
    T('TRM', [['DPT', 'n100', 75], ['SPD', 'lfo20', 40], ['WF', 'wave', 0], ['EDG', 'n100', 0], ['LVL', 'n100', 100]], 'DPT SPD EDG LVL', 1),
    T('OCT', [['Low', 'n100', 50], ['DiL', 'n100', 50], ['LVL', 'n100', 100]], 'Low DiL LVL', 0),
    T('PWA', [['FRQ', 'n1_100', 19], ['LVL', 'n100', 100]], 'FRQ LVL', 0),
    T('SLO', [['ATK', 'n100', 50], ['SNS', 'n1_100', 79], ['LVL', 'n100', 100]], 'ATK LVL', 0)] },
  { key: 'fx2', name: 'EFFECT 2', at: 49, types: [
    T('PT2', [['PIT', 'pm12', 7], ['FIN', 'pm50', 50], ['PDl', 'ms800', 40], ['BAL', 'n100', 40], ['LVL', 'n100', 100]], 'PIT FIN BAL LVL', 0),
    T('PH2', [['DPT', 'n100', 60], ['SPD', 'lfo10', 3], ['PK', 'n100', 30], ['LVL', 'n100', 100]], 'DPT SPD D+S LVL', 1),
    T('PH3', [['DPT', 'n100', 74], ['SPD', 'lfo10', 4], ['LVL', 'n100', 100]], 'DPT SPD LVL', 1),
    T('CH2', [['DPT', 'n100', 80], ['SPD', 'lfo10', 6], ['MIX', 'n100', 75], ['LVL', 'n100', 100]], 'DPT SPD MIX LVL', 0),
    T('CH3', [['DPT', 'n100', 70], ['SPD', 'lfo10', 7], ['MIX', 'n100', 80], ['LVL', 'n100', 100]], 'DPT SPD MIX LVL', 0),
    T('FL2', [['DPT', 'n100', 100], ['SPD', 'lfo10', 10], ['MAN', 'man900', 115], ['F.B', 'pm98', 74], ['LVL', 'n100', 100]], 'DPT SPD F.B S+F LVL', 0),
    T('CR2', [['SNS', 'n1_100', 39], ['DIR', 'dir', 1], ['TRG', 'trig', 0], ['LVL', 'n100', 100]], 'SNS DIR LVL', 0),
    T('TR2', [['DPT', 'n100', 75], ['SPD', 'lfo20', 40], ['WF', 'wave', 0], ['EDG', 'n100', 0], ['LVL', 'n100', 100]], 'DPT SPD EDG LVL', 0),
    T('STP', [['DPT', 'n1_100', 20], ['FRQ', 'step', 50], ['SPD', 'speed', 0], ['LVL', 'n100', 100]], 'DPT FRQ SPD LVL', 0),
    T('PAN', [['DPT', 'n100', 80], ['SPD', 'lfo10', 5], ['LVL', 'n100', 100]], 'DPT SPD LVL', 1),
    T('DEL', [['TIM', 'ms1000', 99], ['Fine', 'fine', 0], ['F.B', 'n98', 0], ['HiD', 'n99', 0], ['BAL', 'n100', 50]], 'F.B BAL TIM', 0),
    T('ECH', [['LT', 'time1s', 80], ['FBT', 'time1s', 125], ['RT', 'time1s', 102], ['F.B', 'n98', 36], ['BAL', 'n100', 30]], 'F.B BAL', 0)] },
  { key: 'sfx', name: 'SPECIAL FX', at: 55, types: [
    T('HPS', [['KEY', 'key', 0], ['INT', 'interval', 1], ['PIT', 'dir', 1], ['BAL', 'n100', 40], ['TRK', 'n1_2', 0], ['LVL', 'n100', 100]], 'BAL LVL', 0),
    T('AFL', [['DPT', 'n100', 30], ['SPD', 'lfo10', 3], ['EGD', 'pm98', 79], ['EGS', 'pm98', 89], ['TDl', 'ms1s', 100], ['EGt', 'n1_100', 0], ['F.B', 'pm98', 89], ['LVL', 'n100', 100]], 'DPT SPD EGt F.B LVL', 0),
    T('BND', [['DPT', 'pm98', 98], ['BTm', 'n1_100', 19], ['BAL', 'n100', 50], ['LVL', 'n100', 100]], 'DPT BTm BAL LVL', 0),
    T('PIC', [['FRQ', 'n1_100', 53], ['DEC', 'n1_100', 49], ['2Dl', 'ms1s', 100], ['2Rt', 'n100', 10], ['LVL', 'n100', 100]], 'FRQ DEC 2Rt LVL', 0),
    T('SCR', [['PTN', 'n1_5', 0], ['LVL', 'n100', 100]], 'PTN LVL', 0),
    T('BOM', [['TRG', 'bomb', 1], ['PTN', 'n1_3', 0], ['DEC', 'n1_100', 49], ['BAL', 'n100', 50], ['LVL', 'n100', 100]], 'TRG PTN DEC BAL MAN', 0),
    T('ZIT', [['DPT', 'n10', 6], ['RES', 'n10', 9], ['LVL', 'n100', 100]], 'DPT RES LVL', 0),
    T('DpD', [['TIM', 'ms1000', 99], ['Fine', 'fine', 99], ['F.B', 'n98', 0], ['PAN', 'onoff', 0], ['PIT', 'pm12', 12], ['FIN', 'pm50', 50], ['DUK', 'n100', 80], ['BAL', 'n100', 50], ['LVL', 'n100', 100]], 'TIM DUK BAL LVL', 1),
    T('RvD', [['RvT', 'rev', 45], ['PDl', 'n100', 20], ['HiC', 'n100', 20], ['MIX', 'n100', 50], ['SNS', 'n1_100', 49], ['DUK', 'n100', 100], ['LVL', 'n100', 100]], 'RvT DUK MIX LVL', 0),
    T('ROT', [['Rot', 'lfo10', 3], ['Hrn', 'lfo10', 3], ['Rot', 'lfo10', 51], ['Hrn', 'lfo10', 65], ['WID', 'n1_10', 7], ['EQ', 'n1_10', 4], ['LVL', 'n100', 100], ['Swp', 'n1_10', 1]], 'off SPD', 1)] },
  { key: 'rev', name: 'REVERB', at: 65, types: [
    T('RV1', [['RvT', 'rev', 19], ['PDl', 'n100', 60], ['COL', 'n1_5', 0], ['MIX', 'mix', 32], ['SRC', 'src', 1]], 'RvT COL MIX INP', 2),
    T('RV2', [['RvT', 'rev', 35], ['PDl', 'n100', 60], ['SIZ', 'n1_5', 4], ['MIX', 'mix', 32], ['SRC', 'src', 1]], 'RvT MIX INP HLD', 0),
    T('ER1', [['RmS', 'n1_100', 59], ['PDl', 'n100', 25], ['HiC', 'n10', 4], ['MIX', 'mix', 40], ['SRC', 'src', 1]], 'RmS MIX INP', 1),
    T('ER2', [['RmS', 'n1_100', 59], ['PDl', 'n100', 50], ['ENV', 'pm10', 0], ['MIX', 'mix', 30], ['SRC', 'src', 1]], 'RmS ENV MIX INP', 2),
    T('MTD', [['TM', 'ms10_900', 89], ['INT', 'pm10', 16], ['PTN', 'pattern', 2], ['SLO', 'pm10', 10], ['HiC', 'n10', 2], ['MIX', 'mix', 100], ['SRC', 'src', 1]], 'INT PTN SLO MIX INP', 1),
    T('PPD', [['TIM', 'ms900', 90], ['Fine', 'fine', 0], ['F.B', 'n98', 20], ['HiD', 'n99', 40], ['MIX', 'mix', 40], ['SRC', 'src', 0]], 'F.B MIX INP TIM', 0)] },
];
/** CTL: what moves the target of a module. */
export const CONTROLLERS = [...[1, 2, 3, 4, 5, 8, 9], ...seq(22, (i) => i + 10)].map((n) => `CC ${n}`).concat('Note number (NT#)', 'Note velocity (NTv)', 'Aftertouch (Aft)', 'Pitch bend (Bnd)');

// ---------------------------------------------------------------- the patch: 101 bytes
export const SIZE = 101, NAME = 15, LEVEL = 15, CTL = 73, SUM = 100, OFF = 0x80, BANK = 99, N_PATCHES = 198;
export const typeOf = (d, m) => Math.min(MODULES[m].types.length - 1, d[MODULES[m].at] & 0x7f);
export const isOff = (d, m) => (d[MODULES[m].at] & OFF) !== 0;
export const paramAt = (m, i) => MODULES[m].at + i; // i from 1
export const ctlAt = (m) => CTL + 3 * m; // target, controller, depth
const room = (m) => (MODULES[m + 1]?.at ?? CTL) - MODULES[m].at;
/** The delays with a coarse and a fine time: at the highest coarse time the unit keeps the fine one at 0. */
export const isLongest = (d, m) => { const p = MODULES[m].types[typeOf(d, m)].params; return p[1]?.[1] === 'fine' && d[paramAt(m, 1)] >= TEXTS[p[0][1]].length - 1; };
/** What the unit does when a module gets another type: its starting values, no modulation. */
export function setType(d, m, t) {
  const Y = MODULES[m].types[t], o = MODULES[m].at;
  d[o] = (d[o] & OFF) | t; d.fill(0, o + 1, o + room(m));
  Y.params.forEach(([, , v], i) => { d[o + 1 + i] = v; });
  d[ctlAt(m)] = Y.dest0; d[ctlAt(m) + 1] = 0; d[ctlAt(m) + 2] = Y.name === 'ROT' ? 51 : 50;
}
export const checksum = (d) => { let s = 0; for (let i = 0; i < SUM; i++) s += d[i]; return -s & 255; };
/** Brings every value into its range; returns how many were outside. */
export function fit(d) {
  let n = 0; const lim = (o, max) => { if (d[o] > max) { d[o] = max; n++; } };
  for (let i = 0; i < NAME; i++) if (d[i] < 32 || d[i] > 125) { d[i] = 32; n++; }
  lim(LEVEL, 100);
  MODULES.forEach((M, m) => {
    if ((d[M.at] & 0x7f) >= M.types.length) { setType(d, m, 0); n++; }
    const Y = M.types[typeOf(d, m)];
    Y.params.forEach(([, kind], i) => lim(M.at + 1 + i, TEXTS[kind].length - 1));
    if (isLongest(d, m) && d[paramAt(m, 2)]) { d[paramAt(m, 2)] = 0; n++; }
    if (Y.name === 'ROT') d[M.at + 9] = 0; // the speed of the moment: the unit starts at the normal one
    lim(ctlAt(m), Math.max(0, Y.dest.length - 1)); lim(ctlAt(m) + 1, CONTROLLERS.length - 1); lim(ctlAt(m) + 2, 100);
  });
  return n;
}
/** In range and with its checksum: what the unit takes and gives back. */
export function prepare(data) { const d = Uint8Array.from(data).slice(0, SIZE); fit(d); d[SUM] = checksum(d); return d; }
export function initPatch() { const d = new Uint8Array(SIZE).fill(32, 0, NAME); d[LEVEL] = 80; MODULES.forEach((M, m) => { setType(d, m, 0); d[M.at] |= OFF; }); return prepare(d); }
export const nameOf = (d) => Array.from(d.subarray(0, NAME), (c) => (c >= 32 && c < 126 ? String.fromCharCode(c) : ' ')).join('').trimEnd();
export function setName(d, s) { const t = String(s ?? ''); for (let i = 0; i < NAME; i++) { const c = t.charCodeAt(i); d[i] = c >= 32 && c < 126 ? c : 32; } return d; }

// ---------------------------------------------------------------- the set-up (message 23): output, channel, omni, program changes, map
export const SYS = { out: 0, channel: 1, omni: 2, prog: 3, map: 4, size: 132 };
export const initSystem = () => Uint8Array.from([0, 0, 1, 0, ...seq(128, (i) => i + 1)]);
export function fitSystem(data) {
  const s = Uint8Array.from(data).slice(0, SYS.size);
  s[0] &= 3; s[1] &= 15; s[2] &= 1; if (s[3] > 2) s[3] = 0;
  for (let i = SYS.map; i < SYS.size; i++) s[i] = Math.max(1, Math.min(N_PATCHES, s[i]));
  return s;
}

// ---------------------------------------------------------------- messages: F0 52 <channel - 1> 06 <message> ... F7
/** Seven bytes as eight: first their top bits (bit k = byte k), then the bytes without them. */
export const to7 = (b) => { const out = []; for (let i = 0; i < b.length; i += 7) { const g = Array.from(b.slice(i, i + 7)); out.push(g.reduce((a, v, k) => a | ((v >> 7) << k), 0), ...g.map((v) => v & 0x7f)); } return out; };
export const from7 = (b) => { const out = []; for (let i = 0; i < b.length; i += 8) for (let k = 1; k < 8 && i + k < b.length; k++) out.push(b[i + k] | (((b[i] >> (k - 1)) & 1) << 7)); return Uint8Array.from(out); };
const send = (ctx, ...b) => [0xf0, 0x52, ctx?.channel ?? 0, 0x06, ...b, 0xf7];
export const msg = {
  open: (ctx) => send(ctx, 0x17), // opens the page U3-6 BULK LOAD: the unit takes the others only there
  getEdit: (ctx) => send(ctx, 0x11), getAll: (ctx) => send(ctx, 0x13), getSystem: (ctx) => send(ctx, 0x16),
  store: (n, ctx) => send(ctx, 0x12, Math.floor(n / BANK), (n % BANK) + 1), // the edit buffer as patch n, 0-197; the unit answers with 14
  edit: (d, ctx) => send(ctx, 0x21, ...to7(d)),
  all: (patches, ctx) => send(ctx, 0x22, ...to7(patches.flatMap((p) => Array.from(p)))), // 199: patch 0 is a place holder
  system: (s, ctx) => send(ctx, 0x23, s[0], ctx?.channel ?? s[1], s[2], s[3], ...to7(s.slice(SYS.map))),
};
export const isZoom = (r) => r?.[0] === 0xf0 && r[1] === 0x52 && r[3] === 0x06 && r.at(-1) === 0xf7;
export const idOf = (r) => r[4];
export const LEN = { 0x21: 122, 0x22: 22977, 0x23: 157 };
const whole = (id) => (r) => isZoom(r) && r[4] === id && r.length === LEN[id];
export const isEdit = whole(0x21), isAll = whole(0x22), isSystem = whole(0x23);
export const editFrom = (r) => from7(r.slice(5, -1)).slice(0, SIZE);
/** The 198 patches (A 1-99, B 1-99) of a message 22, without the place holder. */
export const patchesFrom = (r) => { const b = from7(r.slice(5, -1)); return seq(N_PATCHES, (n) => b.slice((n + 1) * SIZE, (n + 2) * SIZE)); };
export const systemFrom = (r) => Uint8Array.from([...r.slice(5, 9), ...from7(r.slice(9, -1)).slice(0, 128)]);
/** Why a message must not go out. */
export function harmful(r) {
  if (!isZoom(r)) return null;
  if (r[4] === 0x22) return 'All patches in one message (22): when it is cut off, half of a patch stays in the memory. The editor stores the patches one by one.';
  if ([0x21, 0x23].includes(r[4]) && r.length !== LEN[r[4]]) return 'This message does not have the length that the 9050 needs.';
  if (r[4] === 0x21 && fit(editFrom(r))) return 'This patch has values that the 9050 does not know.';
  return null;
}
