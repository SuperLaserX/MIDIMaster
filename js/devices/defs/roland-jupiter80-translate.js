// Jupiter-80 and JUPITER-50 sounds <-> the shared synth model (js/core/mainlib/common.js). Within a unit the whole object travels in extra.data and is
// exact. The two units have the same live sets and tones: those are exact from one to the other too, a registration with its tone buttons by name. The SuperNATURAL synth tone is the one of the INTEGRA-7 and the JD-XA and goes over their shared
// translator. A live set is a performance of four layers on one channel, a registration one of its four parts.

import { COMMON_MODEL, unit, fromUnit, bipolar, fromBipolar, emptyReport } from '../../core/mainlib/common.js';
import { tidy, nearestName } from './translate-helpers.js';
import { text, io, exact, extra as extraOf, snSynthTranslator } from './roland-sn-translate.js';

export function jupiterTranslator(BUILT, { U, layerTone, partSound, INST, setModify, LAYERS }) {
  const { id: DEV, N: MODEL_NAME, FW: { INSTRUMENTS, WAVES }, likes } = U, all = [DEV, ...likes];
  const extra = (kind, d) => extraOf(`${DEV}-${kind}`, MODEL_NAME, d);
  const same = (c, kind, base, what) => exact(c, all.map((x) => `${x}-${kind}`), base, what);
  const tone = snSynthTranslator(BUILT.tone, { dev: DEV, model: MODEL_NAME, families: all.map((x) => `${x}-tone`), what: 'SuperNATURAL synth tone', tag: DEV.replace('roland-', ''), waves: WAVES });
  const nameOf = (b) => INST.get(b.join())?.[3] ?? '';
  const LEFT = 'the sounds of the parts are left to choose (another instrument\'s program numbers do not apply)';
  const put = (g, d, p, key, l, f = (x) => x) => { if (typeof p[key] === 'number') g.set(d, l, f(p[key])); };
  const pan = (x) => fromBipolar(x, 64, 63);

  // ---------------------------------------------------------------- live set: four layers
  const LC = io(BUILT.liveset, 'common'), LL = [0, 1, 2, 3].map((n) => io(BUILT.liveset, `l${n}`));
  const liveset = {
    toCommon: (d) => ({
      model: COMMON_MODEL, kind: 'performance', name: text(d, 16), keyMode: 'layer', tempo: LC.get(d, 'Live Set Tempo'), extra: extra('liveset', d),
      parts: LL.map((g, n) => {
        const b = layerTone[n].bytes(d);
        return {
          on: !!g.get(d, 'Layer Switch') && !g.get(d, 'Mute Switch'), channel: 0, program: { bank: b[0] * 128 + b[1], number: b[2] }, ...(nameOf(b) ? { patchName: nameOf(b) } : {}), rhythm: b[0] === 86,
          level: unit(g.get(d, 'Layer Level')), pan: bipolar(g.get(d, 'Layer Pan'), 64, 63), transpose: g.get(d, 'Layer Coarse Tune') + 12 * g.get(d, 'Layer Octave Shift'), fine: g.get(d, 'Layer Fine Tune'),
          low: g.get(d, 'Keyboard Range Lower'), high: g.get(d, 'Keyboard Range Upper'), velLow: g.get(d, 'Velocity Range Lower'), velHigh: g.get(d, 'Velocity Range Upper'),
        };
      }),
    }),
    fromCommon: (c, base) => {
      const whole = same(c, 'liveset', base, 'live set');
      if (whole) return whole;
      const d = Uint8Array.from(base), r = emptyReport(), parts = (c.parts ?? []).filter(Boolean);
      if (c.tempo) LC.set(d, 'Live Set Tempo', Math.round(c.tempo));
      // one instrument (a patch): the first layer plays the acoustic tone with the nearest name
      if (!parts.length) {
        const wanted = /^rom:(.*)$/.exec(String(c.osc?.[0]?.wave ?? ''))?.[1] ?? c.name ?? '', i = wanted ? nearestName(wanted, INSTRUMENTS.map((x) => x[3])) : -1;
        if (i >= 0) { const b = INSTRUMENTS[i].slice(0, 3); d.set(b, layerTone[0].at); setModify(d, LAYERS[0].modify, b); r.approximated.push(`${wanted} → tone ${INSTRUMENTS[i][3]} on layer 1`); } else r.dropped.push('the sound (a live set plays tones: put it on an SN synth tone)');
        return { data: d, report: tidy(r) };
      }
      LL.forEach((g, n) => {
        const p = parts[n];
        if (!p) { g.set(d, 'Layer Switch', 0); return; }
        if (p.on !== undefined) g.set(d, 'Layer Switch', p.on ? 1 : 0);
        put(g, d, p, 'level', 'Layer Level', fromUnit); put(g, d, p, 'pan', 'Layer Pan', pan); put(g, d, p, 'transpose', 'Layer Coarse Tune'); put(g, d, p, 'fine', 'Layer Fine Tune');
        put(g, d, p, 'low', 'Keyboard Range Lower'); put(g, d, p, 'high', 'Keyboard Range Upper'); put(g, d, p, 'velLow', 'Velocity Range Lower', (x) => Math.max(1, x)); put(g, d, p, 'velHigh', 'Velocity Range Upper');
        r.mapped.push(`layer ${n + 1}`);
      });
      r.approximated.push(LEFT);
      if (parts.length > 4) r.dropped.push(`${parts.length - 4} parts beyond the four layers`);
      return { data: d, report: tidy(r) };
    },
  };

  // ---------------------------------------------------------------- registration: Upper, Lower, Solo, Percussion
  const RC = io(BUILT.registration, 'common'), RP = ['pu', 'pl', 'ps', 'pp'].map((s) => io(BUILT.registration, s));
  const NAMES = ['Upper', 'Lower', 'Solo', 'Percussion'];
  const BUTTONS = BUILT.registration.params.filter((p) => /^(Upper|Lower|Solo) (Rainbow Switch Number|Alternate Switch)$/.test(p.plain));
  /** A registration of the other unit: it has other tone buttons (number 0 without ALTERNATE: the unit finds the button by the tone) and other voice reserves. */
  const fromTwin = (d, base) => { for (const p of BUTTONS) d[p.offset] = 0; d.set(base.slice(20, 22), 20); return d; };
  const registration = {
    toCommon: (d) => ({
      model: COMMON_MODEL, kind: 'performance', name: text(d, 16), keyMode: RC.get(d, 'Split') ? 'split' : 'layer', tempo: RC.get(d, 'Registration Tempo'), extra: extra('registration', d),
      parts: RP.map((g, n) => {
        const b = partSound[n].bytes(d);
        return { on: !!g.get(d, 'Part Switch'), channel: 0, program: { bank: b[0] * 128 + b[1], number: b[2] }, ...(nameOf(b) ? { patchName: nameOf(b) } : {}), rhythm: b[0] === 86, level: unit(g.get(d, 'Level')), pan: bipolar(g.get(d, 'Pan'), 64, 63), transpose: 12 * g.get(d, 'Octave Shift') };
      }),
    }),
    fromCommon: (c, base) => {
      const whole = same(c, 'registration', base, 'registration');
      if (whole) return c.extra.family === `${DEV}-registration` ? whole : { ...whole, data: fromTwin(whole.data, base) };
      const d = Uint8Array.from(base), r = emptyReport(), parts = (c.parts ?? []).filter(Boolean);
      if (c.tempo) RC.set(d, 'Registration Tempo', Math.round(c.tempo));
      if (c.keyMode) { RC.set(d, 'Split', c.keyMode === 'split' ? 1 : 0); r.mapped.push('key mode'); }
      // a rhythm part goes to Percussion, the others to Upper, Lower and Solo in their order
      const rhythm = parts.find((p) => p.rhythm), rest = parts.filter((p) => p !== rhythm);
      [rest[0], rest[1], rest[2], rhythm].forEach((p, n) => {
        const g = RP[n];
        if (!p) { if (parts.length) g.set(d, 'Part Switch', 0); return; }
        if (p.on !== undefined) g.set(d, 'Part Switch', p.on ? 1 : 0);
        put(g, d, p, 'level', 'Level', fromUnit); put(g, d, p, 'pan', 'Pan', pan); put(g, d, p, 'transpose', 'Octave Shift', (x) => Math.round(x / 12));
        r.mapped.push(`part ${NAMES[n]}`);
      });
      if (parts.length) r.approximated.push(LEFT);
      if (rest.length > 3) r.dropped.push(`${rest.length - 3} parts beyond Upper, Lower and Solo`);
      return { data: d, report: tidy(r) };
    },
  };
  return { tone, liveset, registration };
}
