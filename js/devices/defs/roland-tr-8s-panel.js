// Roland TR-8S: the Panel state page's picture (row 69, the user: "can we make it more graphical"). The panel state
// (01 00 00 00, 66 bytes: roland-tr-8s-params.js stateParams) drawn as the unit's panel: the screen (kit, pattern,
// tempo), the knobs (VOLUME, EXT IN, ACCENT, SHUFFLE, NUDGE), the 11 instruments (CTRL knob, mute, solo), the buttons
// lit as read and the 16 step keys to the last step. Every part's tooltip gives the script's name and the stored value;
// the controls below the picture stay as they were. A click on a mute or a solo changes it as its control
// would (groupInfo.draw's set). Checked on the unit (row 69): while the sequencer runs only SEQ_START changes (no step
// position in this block). START / STOP call run(on): the definition starts the unit with MIDI Start and clock on its
// "TR-8S" port at the tempo it reads from the unit (writing SEQ_START only sets the panel state, checked with the
// unit's audio 2026-12-21).

import { svg } from '../../core/ui/dom.js';
import { readParam, formatParam } from '../../core/model/memmap.js';
import { TR8S } from './roland-tr-models.js';
import { kitNumber, patternLabel } from './roland-tr-8s-params.js';

const W = 960;
const H = 350;
const ORANGE = '#ff6a13';
const STEP_COLOURS = ['#e8402a', '#f08a1c', '#f2c94c', '#f4f1e8']; // the unit's four colour groups of step keys
const GREY = '#8d8d92';

/** groupInfo.draw for 'Panel state': {data, params, set, unit, kitName(k), ptnName(n), model} -> an <svg>. */
export function panelDraw({ data, params, set, unit = {}, kitName = () => '', ptnName = () => '', run = null, model = TR8S }) {
  const INSTRUMENTS = model.instruments;
  const byKey = new Map(params.map((p) => [p.key, p]));
  const P = (name) => byKey.get(`stp.${name}`);
  const v = (name) => { const p = P(name); return p ? readParam(data, p) : 0; };
  const shown = (name) => { const p = P(name); return p ? formatParam(p, readParam(data, p)) : ''; };
  const tip = (name, what = '') => `${what ? `${what}\n` : ''}${name}: ${v(name)}${shown(name) !== String(v(name)) ? ` (${shown(name)})` : ''}`;
  const live = !!unit.live;

  const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, width: '100%', class: 'tr8s-panel', role: 'img', 'aria-label': `${model.name} panel state`, style: `max-width:${W}px;display:block;margin-bottom:8px;font-family:system-ui,sans-serif` });
  root.append(svg('rect', { x: 0, y: 0, width: W, height: H, rx: 14, fill: '#141416', stroke: '#2c2c30' }));
  const text = (x, y, s, o = {}) => svg('text', { x, y, fill: o.fill ?? '#e9e9ec', 'font-size': o.size ?? 11, 'text-anchor': o.anchor ?? 'middle', 'font-weight': o.weight ?? 400, 'font-family': o.mono ? 'ui-monospace,Consolas,monospace' : null, 'letter-spacing': o.spacing ?? null }, s);
  const titled = (el, t) => { el.append(svg('title', t)); return el; };
  const clickable = (el, fn) => { if (set && fn) { el.setAttribute('style', 'cursor:pointer'); el.addEventListener('click', fn); } return el; };

  /** A knob: an arc of 270° with the value's part lit. */
  function knob(x, y, r, name, label, max, colour = ORANGE) {
    const val = Math.max(0, Math.min(max, v(name)));
    const a0 = -225;
    const a = a0 + (270 * val) / (max || 1);
    const pt = (deg, rr) => [x + rr * Math.cos((deg * Math.PI) / 180), y + rr * Math.sin((deg * Math.PI) / 180)];
    const arc = (from, to, rr) => { const [x1, y1] = pt(from, rr); const [x2, y2] = pt(to, rr); return `M ${x1} ${y1} A ${rr} ${rr} 0 ${to - from > 180 ? 1 : 0} 1 ${x2} ${y2}`; };
    const [lx, ly] = pt(a, r * 0.72);
    const g = svg('g', {},
      svg('path', { d: arc(a0, a0 + 270, r + 4), stroke: '#3a3a40', 'stroke-width': 3, fill: 'none', 'stroke-linecap': 'round' }),
      val > 0 ? svg('path', { d: arc(a0, a, r + 4), stroke: colour, 'stroke-width': 3, fill: 'none', 'stroke-linecap': 'round' }) : null,
      svg('circle', { cx: x, cy: y, r, fill: '#2a2a2f', stroke: '#47474e' }),
      svg('line', { x1: x, y1: y, x2: lx, y2: ly, stroke: '#f4f4f6', 'stroke-width': 2.5, 'stroke-linecap': 'round' }),
      label ? text(x, y + r + 16, label, { size: 10, fill: GREY, weight: 600 }) : null,
      text(x, y + r + (label ? 29 : 16), shown(name), { size: 10, mono: true }));
    return titled(g, tip(name, label));
  }
  /** A lit button: a rounded key with its lamp. */
  function button(x, y, w, label, on, name, { colour = ORANGE, value = '', fn = null } = {}) {
    const g = svg('g', {},
      svg('rect', { x, y, width: w, height: 22, rx: 5, fill: on ? colour : '#2a2a2f', stroke: on ? colour : '#45454c', opacity: on ? 1 : 0.95 }),
      text(x + w / 2, y + 15, value ? `${label} ${value}` : label, { size: 10, weight: 700, fill: on ? '#141416' : '#c9c9ce' }));
    return clickable(titled(g, tip(name, label)), fn);
  }

  // ---- the screen: kit, pattern, tempo
  const kit = v('KIT_NUM');
  const ptn = v('PTN_NUM');
  const next = v('NEXT_PTN_NUM');
  const playing = v('SEQ_START') === 1;
  const lcd = svg('g', {},
    svg('rect', { x: 330, y: 18, width: 300, height: 108, rx: 6, fill: '#05070a', stroke: '#3b3f46' }),
    text(342, 40, 'KIT', { anchor: 'start', size: 10, fill: GREY, weight: 700 }),
    text(372, 40, `${kitNumber(kit)} ${kitName(kit)}`.trim(), { anchor: 'start', size: 13, mono: true }),
    text(342, 62, 'PTN', { anchor: 'start', size: 10, fill: GREY, weight: 700 }),
    text(372, 62, `${patternLabel(ptn)} ${ptnName(ptn)}`.trim(), { anchor: 'start', size: 13, mono: true }),
    next !== ptn ? text(618, 62, `next ${patternLabel(next)}`, { anchor: 'end', size: 10, fill: ORANGE }) : null,
    text(342, 108, (v('CUR TEMPO') / 10).toFixed(1), { anchor: 'start', size: 30, mono: true, weight: 700, fill: '#ffffff' }),
    text(452, 108, 'BPM', { anchor: 'start', size: 10, fill: GREY, weight: 700 }),
    text(618, 108, playing ? '▶ PLAY' : '■ STOP', { anchor: 'end', size: 12, weight: 700, fill: playing ? '#4cd964' : GREY }),
    live ? text(618, 40, '● LIVE', { anchor: 'end', size: 10, weight: 700, fill: '#4cd964' }) : null);
  root.append(titled(lcd, `${tip('KIT_NUM', 'Kit')}\n${tip('PTN_NUM', 'Pattern')}\n${tip('NEXT_PTN_NUM', 'Next pattern')}\n${tip('CUR TEMPO', 'Tempo')}\nCUR TEMPO SRC: ${v('CUR TEMPO SRC')}`));

  // ---- the knobs left of the screen
  root.append(text(24, 24, model.name, { anchor: 'start', size: 15, weight: 800, spacing: 1 }));
  const top = [['VOLUME', 'VOLUME', 255], ...(model.extIn ? [['EXT_IN', 'EXT IN', 255]] : []), ['ACCENT', 'ACCENT', 255], ['SHUFFLE', 'SHUFFLE', 255], ['NUDGE', 'NUDGE', 48, '#6fb7ff']];
  top.forEach(([key, label, max, colour], i) => root.append(knob(52 + (240 / (top.length - 1)) * i, 70, 18, key, label, max, colour)));

  // ---- the buttons right of the screen
  const random = v('RANDOM_PTN');
  root.append(
    // run(on): MIDI Start and clock on the "TR-8S" port (writing SEQ_START plays nothing, checked 2026-12-21)
    button(652, 20, 136, playing ? 'STOP' : 'START', playing, 'SEQ_START', { colour: '#e8402a', fn: run ? () => run(!playing) : null }),
    button(796, 20, 68, 'SCATTER', v('SCAT_SW') === 1, 'SCAT_SW'),
    button(872, 20, 68, 'MUTE', v('MUTE_BTN') === 1, 'MUTE_BTN'),
    button(652, 50, 68, 'SUB', v('SUB_BTN') > 0, 'SUB_BTN', { value: v('SUB_BTN') > 1 ? String(v('SUB_BTN')) : '' }),
    button(728, 50, 60, 'FILL IN', v('FILLIN_SEL_BTN') === 1, 'FILLIN_SEL_BTN'),
    button(796, 50, 68, 'M.TRIG', v('MANUAL_TRIG_BTN') === 1, 'MANUAL_TRIG_BTN'),
    button(872, 50, 68, 'MFX', v('CTRL MFX SW') === 1, 'CTRL MFX SW'),
    button(652, 80, 68, 'MOTION', v('MOTION_REC') === 1, 'MOTION_REC', { colour: '#e8402a' }),
    button(728, 80, 60, 'RANDOM', random > 0, 'RANDOM_PTN', { value: random > 1 ? String(random) : '' }),
    button(796, 80, 68, 'PAD', v('PAD PLAY MODE') === 1, 'PAD PLAY MODE'),
    ...(!model.checked ? [] : [button(872, 80, 68, 'AIRA', v('AIRALINK_CNCT') > 0, 'AIRALINK_CNCT', { colour: '#6fb7ff' }),
    button(652, 110, 136, 'SERATO', v('SERATO CONNECT') === 1, 'SERATO CONNECT', { colour: '#6fb7ff', value: v('SERATO GRADE') ? 'PRO' : '' })]));

  // ---- the instruments: CTRL knob, mute, solo
  const mute = v('MUTE');
  const solo = v('SOLO');
  const x0 = 34;
  const dx = 82 * ((11 - 1) / Math.max(1, INSTRUMENTS.length - 1));
  root.append(svg('line', { x1: 20, y1: 160, x2: W - 20, y2: 160, stroke: '#2c2c30' }));
  INSTRUMENTS.forEach((name, i) => {
    const x = x0 + dx * i + 20;
    const muted = !!(mute & (1 << i));
    const soloed = solo === i + 1;
    const dim = (solo && !soloed) || muted;
    root.append(text(x, 182, name, { size: 13, weight: 800, fill: dim ? '#6b6b70' : '#f4f4f6' }));
    root.append(knob(x, 214, 13, `CTRL_KNOB${i + 1}`, '', 255, '#f2c94c'));
    root.append(clickable(titled(svg('g', {},
      svg('rect', { x: x - 26, y: 252, width: 52, height: 18, rx: 4, fill: muted ? '#e8402a' : '#2a2a2f', stroke: muted ? '#e8402a' : '#45454c' }),
      text(x, 265, 'MUTE', { size: 9, weight: 700, fill: muted ? '#141416' : '#9a9aa0' })), `${name} mute: ${muted ? 'ON' : 'OFF'} (MUTE bit ${i}; click to change)`),
    () => { const m = muted ? mute & ~(1 << i) : mute | (1 << i); unit.mute = m; set('stp.MUTE', m); }));
    root.append(clickable(titled(svg('g', {},
      svg('rect', { x: x - 26, y: 274, width: 52, height: 18, rx: 4, fill: soloed ? '#f2c94c' : '#2a2a2f', stroke: soloed ? '#f2c94c' : '#45454c' }),
      text(x, 287, 'SOLO', { size: 9, weight: 700, fill: soloed ? '#141416' : '#9a9aa0' })), `${name} solo: ${soloed ? 'ON' : 'OFF'} (SOLO ${solo}; click to change)`),
    () => set('stp.SOLO', soloed ? 0 : i + 1)));
  });

  // ---- the 16 step keys, lit to the last step
  const last = v('LAST_STEP');
  const sx = 34;
  const sw = (W - 2 * sx - 15 * 6) / 16;
  const steps = svg('g', {});
  for (let s = 0; s < 16; s++) {
    const on = s <= last;
    const x = sx + s * (sw + 6);
    steps.append(svg('rect', { x, y: 308, width: sw, height: 22, rx: 4, fill: on ? STEP_COLOURS[Math.floor(s / 4)] : '#2a2a2f', stroke: '#45454c', opacity: on ? 0.95 : 1 }),
      text(x + sw / 2, 323, String(s + 1), { size: 10, weight: 700, fill: on ? '#141416' : '#6b6b70' }));
  }
  root.append(titled(steps, `${tip('LAST_STEP', 'Last step')} (steps 1-${last + 1} lit)\n${tip('SEQ_TRIG')}\n${tip('PTN_SEL')}\n${tip('SUB_STEP_MODE')}`));
  return root;
}
