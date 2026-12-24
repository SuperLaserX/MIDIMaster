// The note patterns of the SH-01A (100 steps, up to 4 notes), the VP-03 (16 steps, up to 6 notes, GATE) and the D-05 (64 steps, up to
// 8 notes, GATE, lines of its own before the steps): one memory as values,
// as the text of a backup file and as a step grid. docs/devices/roland-sh01a.md, roland-vp03.md, roland-d50.md.
import { table, linesOf, partsOf, line, put, get, limit, upTo, list, onOff, lane, switchLane, windowField, nowOf } from './roland-air-control.js';

const PLAY = 'Pattern', GRID = 'Steps';
/** part: the steps in one view of the grid; gate: the steps have a GATE. head: other lines before the steps, {fields, read(t, d, name, value), write(t, d)}. */
export function notePattern({ steps, voices, scales, scale, last, gate = false, part = steps, head = null }) {
  const windowed = part < steps, V = upTo(voices).map((v) => v + 1);
  const t = table([
    ...(windowed ? [windowField(PLAY, 'Step', steps, part)] : []),
    ['length', 'Last step', PLAY, steps, last, 'The step after which the pattern starts again.', { min: 1, control: 'number' }],
    ['scale', 'SCALE', PLAY, list(...scales), scale, 'The note value of one step.'],
    ...(head?.fields ?? []),
    ...upTo(steps).map((i) => i + 1).flatMap((n) => [
      [`on${n}`, `Step ${n} Play`, GRID, onOff, 0, 'ON: the step plays its notes. Off: a rest.'], [`tie${n}`, `Step ${n} TIE`, GRID, onOff, 0, 'ON: the notes of the step before sound on.'],
      ...(gate ? [[`gate${n}`, `Step ${n} GATE`, GRID, 100, 100, 'How much of the step sounds, in percent.']] : []),
      ...V.flatMap((v) => [
        [`note${v}_${n}`, `Step ${n} Note ${v}`, GRID, 127, 60, 'The note. 60 is C4.'],
        [`vel${v}_${n}`, `Step ${n} Velocity ${v}`, GRID, 127, 0, 'How hard the note plays. 0: there is no such note.', { format: (x) => (x ? String(x) : '-') }],
      ]),
    ]),
  ]);
  const read = (text) => {
    const d = t.init();
    for (const [name, value] of linesOf(text)) {
      if (name === 'END_STEP') put(t, d, 'length', value, 1); else if (name === 'SCALE') put(t, d, 'scale', value); else head?.read(t, d, name, value);
      const n = /^STEP (\d+)$/.exec(name)?.[1]; if (!n || !t.by.has(`on${n}`)) continue;
      const s = partsOf(value); put(t, d, `on${n}`, Number(s.REST?.[0] ?? 1) > 0 ? '0' : '1'); put(t, d, `tie${n}`, s.TIE?.[0]); if (gate) put(t, d, `gate${n}`, s.GATE?.[0]);
      (s.NOTE ?? []).slice(0, voices).forEach((x, i) => { const [a, b] = x.split(':'); put(t, d, `note${i + 1}_${n}`, a); put(t, d, `vel${i + 1}_${n}`, b); });
    }
    return d;
  };
  const write = (d) => {
    const g = (k) => get(t, d, k);
    return (head ? head.write(t, d) : line('END_STEP', g('length') - 1) + line('SCALE', g('scale'))) + upTo(steps).map((i) => i + 1).map((n) => line(`STEP ${n}`,
      [`REST=${1 - g(`on${n}`)}`, `TIE=${g(`tie${n}`)}`, ...(gate ? [`GATE=${g(`gate${n}`)}`] : []), ...V.filter((v) => g(`vel${v}_${n}`)).map((v) => `NOTE=${g(`note${v}_${n}`)}:${g(`vel${v}_${n}`)}`)].join(' '))).join('');
  };
  const grid = ({ data }) => {
    const now = nowOf(data), first = windowed ? part * get(t, now(), 'view') : 0, length = Math.min(part, steps - first);
    return {
      length, stepLabel: (i) => String(first + i + 1), end: () => limit(get(t, now(), 'length') - first, 0, length),
      groups: [{ key: 'step', label: 'Step' }, ...V.map((v) => ({ key: `v${v}`, label: `Note ${v}`, folded: v > 2 }))],
      lanes: [
        lane(t, 'on', 'Play', first, length, { ...switchLane, group: 'step' }), lane(t, 'tie', 'TIE', first, length, { ...switchLane, group: 'step' }), ...(gate ? [lane(t, 'gate', 'GATE', first, length, { height: 40, group: 'step' })] : []),
        ...V.flatMap((v) => [
          lane(t, `note${v}_`, 'Pitch', first, length, { input: 'note', group: `v${v}`, blank: (i) => !get(t, now(), `vel${v}_${first + i + 1}`) }),
          lane(t, `vel${v}_`, 'Velocity', first, length, { height: 40, group: `v${v}` }),
        ]),
      ],
    };
  };
  const note = `A step plays up to ${voices} notes. Set the velocity first: 0 is no note. Then set the pitch.`;
  return { t, read, write, page: { size: t.size, params: t.params, init: () => t.init(), layout: [{ group: PLAY }, { group: GRID, wide: true }], groupInfo: { [GRID]: { pattern: grid, note } } } };
}
