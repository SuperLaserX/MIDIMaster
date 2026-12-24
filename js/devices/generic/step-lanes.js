// The numbered steps of a card ("Step 1" ... "Step 16") as lanes of the shared step grid (js/core/ui/stepgrid.js),
// so a sequencer reads as a row of bars and not as rows of knobs. Used by the editor page for every card that has no
// drawing of its own (groupInfo.pattern / table / draw, or a layout with rows).
//
//   groupInfo: { Sequencer: { note: 'What the steps do, in which unit', steps: { ... } } }
//     steps: false                 leave the controls as they are (steps that are not a sequence in time)
//     steps: { lanes: { '': 'Pitch', MIN: 'Lowest' }, hints: { MIN: '...' }, end: 'Last Step' }
//       lanes: names for the lanes by what is left of the label without its step number ('' for a plain "Step 1");
//       end: the key or label of the setting with the number of steps in use; without it a setting of the card
//       called Length, Loop length, Steps or Step Size gives it. Or (data) -> the number of steps in use;
//       short: { Step: ['norm', 'off', ...] }  texts for the cells, in the order of the values, where the full ones do
//       not fit; zero: { Accent: 4 } the value a lane's bars start from (else 0 or "off", else the lowest);
//       height: the bars' height in px, for a card with many lanes.
//     A card with rows of its own in the layout is drawn as steps only when it has a steps object, and with one a lane
//     may have any list of values in order (note lengths, semitones with "rest" and "end" below them).
//   A step whose setting is hidden now (dynamic: past the length, or a rest without a velocity) is an empty cell.
//   The note is required (tests/step-lanes.test.js): a bar alone does not say whether +7 is a note, a level or a time.

import { paramRange, formatParam, parseParam, controlKind, numericOptions } from '../../core/model/memmap.js';

const MIN_STEPS = 8, MAX_STEPS = 64;
const STEP_GROUP = /\bsteps?\b|user pattern|gator|arpeggio mask/i; // cards whose plain numbered settings are steps
const NOTE = /^[A-G][#b♯♭]? ?-?\d+$/;

/** { step, rest } of a label: "PITCH STEP3 MIN" -> 3, "PITCH MIN"; null when it names no step. */
export function stepOf(label, group = '') {
  const s = String(label);
  let m = /^(.*?)\bstep ?(\d+)\b(.*)$/i.exec(s);
  if (m) return { step: Number(m[2]), rest: `${m[1]} ${m[3]}`.replace(/\s+/g, ' ').trim() };
  if (!STEP_GROUP.test(group) || (s.match(/\d+/g) || []).length !== 1) return null;
  m = /^(.*?)(\d+)(?!\d*\s*-\s*\d)(.*)$/.exec(s);
  return m ? { step: Number(m[2]), rest: `${m[1]} ${m[3]}`.replace(/\s+/g, ' ').trim() } : null;
}

/** A value that can be drawn as a bar: an amount, a note, or one of a few choices in order (opted: of any number). */
function drawable(p, opted) {
  if (p.readOnly || p.hidden) return false;
  if (!p.options) return ['knob', 'fader', 'number', 'select', 'switch', 'list'].includes(controlKind(p));
  if (p.options.length < 2 || p.options.some(([v], i) => v !== p.options[0][0] + i)) return false;
  return opted || p.options.length <= 24 || numericOptions(p.options) || p.options.filter(([, l]) => NOTE.test(l)).length * 2 > p.options.length;
}

/**
 * The step lanes among a card's parameters: { lanes: [{ rest, params }], first, length, used: Set(param) } or null.
 * A lane is the same setting for 8 to 64 steps in a row, each once; all lanes of a card cover the same steps.
 * ps: the card's settings with those hidden for the data now (the grid leaves their cells empty).
 * opted: the card has a steps object (groupInfo): long lists of values are drawn too.
 */
export function findStepLanes(ps, group = '', opted = false) {
  if (/\bsong\b|\bchain\b/i.test(group)) return null; // a list of patterns to play, not steps of a sequence
  const by = new Map();
  for (const p of ps) {
    const s = stepOf(p.label, group);
    if (!s) continue;
    if (!by.has(s.rest)) by.set(s.rest, []);
    by.get(s.rest).push([s.step, p]);
  }
  let first = null, length = 0;
  const lanes = [];
  for (const [rest, list] of by) {
    if (list.length < MIN_STEPS || list.length > MAX_STEPS || !list.every(([, p]) => drawable(p, opted))) continue;
    list.sort((a, b) => a[0] - b[0]);
    if (list.some(([n], i) => n !== list[0][0] + i)) continue;
    if (first === null) { first = list[0][0]; length = list.length; }
    if (list[0][0] !== first || list.length !== length) continue;
    lanes.push({ rest, params: list.map(([, p]) => p) });
  }
  return lanes.length ? { lanes, first, length, used: new Set(lanes.flatMap((l) => l.params)) } : null;
}

/** The setting of the card that holds the number of steps in use, or null. */
export function lengthParam(ps, found) {
  return ps.find((p) => !found.used.has(p) && !p.options && /^((loop |seq(uence)? |pattern )?(length|steps)|step size)$/i.test(String(p.label).trim())
    && Number.parseInt(formatParam(p, paramRange(p).max), 10) === found.length) || null;
}

/**
 * The model of patternEditor (stepgrid.js) for the lanes found. opts: { steps (groupInfo.steps), value(p) -> value now,
 * view(p) -> the parameter as it is now, group, all: every parameter of the object, data() -> the object's bytes }. Its
 * step handles are the parameters.
 */
export function stepModel(ps, found, { steps = {}, value, view = (p) => p, group = '', all = ps, data }) {
  const len = typeof steps.end === 'function' ? null : steps.end ? all.find((p) => p.key === steps.end || p.label === steps.end) : lengthParam(ps, found);
  const name = (rest) => steps.lanes?.[rest] ?? (rest || group || 'Value');
  return {
    length: found.length,
    stepLabel: (i) => String(found.first + i),
    end: typeof steps.end === 'function' ? () => steps.end(data()) - found.first + 1 : (len ? () => Number.parseInt(formatParam(view(len), value(len)), 10) - found.first + 1 : undefined),
    lanes: found.lanes.map(({ rest, params }) => {
      const p = view(params[0]);
      const { min, max } = paramRange(p);
      const text = (v) => formatParam(p, v);
      const small = max - min <= 512;
      let zero = steps.zero?.[rest] ?? min;
      if (small && steps.zero?.[rest] === undefined) for (let v = min; v <= max; v++) if (/^([+-]?0+(\.0+)?(?![\d.])|off$)/i.test(text(v).trim())) { zero = v; break; }
      const toggle = max - min === 1;
      return {
        label: name(rest), hint: steps.hints?.[rest], kind: 'bar', steps: params, min, max, zero,
        height: toggle ? 26 : steps.height,
        blank: params.some((x) => x.dynamic) ? (i) => !!view(params[i]).hidden : undefined,
        // the value stands in the cell; more than 32 steps leave no room for it (the tooltip has it)
        shortNames: small && !toggle && found.length <= 32 ? Array.from({ length: max - min + 1 }, (_, i) => steps.short?.[rest]?.[i] ?? text(min + i)) : undefined,
        show: (v, i) => formatParam(view(params[i]), v),
        parse: (t, v, i) => parseParam(view(params[i]), t, v),
        width: 7,
      };
    }),
  };
}
