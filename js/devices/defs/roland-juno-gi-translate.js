// JUNO-Gi sounds <-> the shared synth model (js/core/mainlib/common.js). Within the family the whole object travels in extra.data, so
// JUNO-Gi -> JUNO-Gi is exact. The PCM tone, the rhythm set and the studio set are built as those of the INTEGRA-7 and use its translator;
// a live set is a performance of four layers. The unit has no names for its waves: a wave goes by the name of a sound that plays it.

import { COMMON_MODEL, unit, fromUnit, bipolar, fromBipolar, emptyReport } from '../../core/mainlib/common.js';
import { tidy, nearestName } from './translate-helpers.js';
import { text, io, exact, extra } from './roland-sn-translate.js';
import { integraTranslator } from './roland-integra7-translate.js';

const DEV = 'roland-juno-gi', MODEL = 'JUNO-Gi';
/** The waves of group 55 that its sounds "Saw Wave", "Square Wave", "Simple Tri", "Simple Sine", "Pulse Lead 1", "Super Saws 1" and "WHITE NOISE" play. */
const SYNTH = [[408, 'Saw', 'saw'], [412, 'Square', 'square'], [414, 'Triangle', 'triangle'], [417, 'Sine', 'sine'], [397, 'Pulse', 'pulse'], [381, 'Super saw', 'supersaw'], [446, 'White noise', 'noise']];

export function gigTranslator(BUILT, { HOLD, KEYS, WAVES, NAMES, bytesAt, setModify, modifyFirst, presetOf }) {
  const PART = BUILT.studio.parts.filter((p) => p.fw === 'part'), waves = Object.fromEntries(Object.entries(WAVES).map(([id, l]) => [id, l.map((s) => s ?? '')]));
  const nameOf = ([msb, lsb, pc]) => NAMES[`${msb}.${lsb}`]?.[pc];
  const T = integraTranslator({ studio: BUILT.studio, pcm: BUILT.tone, pcmkit: BUILT.kit }, {
    PART, KEYS, dev: DEV, model: MODEL, modifyFirst, own: 16384 + 55, waves: waves[55], expansions: { 56: waves[56] }, synthWaves: SYNTH, inExpansion: () => null,
    setKit: (g, d) => { const x = HOLD.find((h) => h.object === 'studio' && h.o === g.p('Tone Bank Select MSB').offset), b = presetOf('kit'); d.set(b, x.o); setModify(d, x.modify, b); return `the rhythm set ${nameOf(b)}`; },
  });
  const LC = io(BUILT.live, 'common'), LP = io(BUILT.live, 'play'), LL = [0, 1, 2, 3].map((n) => io(BUILT.live, `l${n}`));
  const put = (g, d, p, key, l, f = (x) => x) => { if (typeof p[key] === 'number') g.set(d, l, f(p[key])); };
  const tones = Object.entries(NAMES).filter(([k]) => /^87\./.test(k)).flatMap(([k, l]) => l.map((name, pc) => ({ name, bytes: [...k.split('.').map(Number), pc] })));
  /** The first layer plays the tone with the nearest name. */
  const setTone = (d, n, bytes) => { d.set(bytes, HOLD[n].o); setModify(d, HOLD[n].modify, bytes); };
  const live = {
    toCommon: (d) => ({
      model: COMMON_MODEL, kind: 'performance', name: text(d, 16), keyMode: LP.get(d, 'Split Switch') ? 'split' : 'layer', tempo: LC.get(d, 'Live Set Tempo'), extra: extra(`${DEV}-live`, MODEL, d),
      parts: LL.map((g, n) => {
        const b = bytesAt(n, d);
        return {
          on: !!g.get(d, 'Layer Switch') && !g.get(d, 'Mute Switch'), channel: 0, program: { bank: b[0] * 128 + b[1], number: b[2] }, ...(nameOf(b) ? { patchName: nameOf(b) } : {}), rhythm: b[0] === 86 || b[0] === 120,
          level: unit(g.get(d, 'Layer Level')), pan: bipolar(g.get(d, 'Layer Pan'), 64, 63), transpose: g.get(d, 'Layer Coarse Tune') + 12 * g.get(d, 'Layer Octave Shift'), fine: g.get(d, 'Layer Fine Tune'),
          low: g.get(d, 'Keyboard Range Lower'), high: g.get(d, 'Keyboard Range Upper'), velLow: g.get(d, 'Velocity Range Lower'), velHigh: g.get(d, 'Velocity Range Upper'),
        };
      }),
    }),
    fromCommon: (c, base) => {
      const all = exact(c, `${DEV}-live`, base, 'live set');
      if (all) return all;
      const d = Uint8Array.from(base), r = emptyReport(), parts = (c.parts ?? []).filter(Boolean);
      if (c.tempo) LC.set(d, 'Live Set Tempo', Math.round(c.tempo));
      if (!parts.length) { // one instrument (a patch)
        const wanted = /^rom:(.*)$/.exec(String(c.osc?.[0]?.wave ?? ''))?.[1], names = tones.map((t) => t.name);
        const i = [c.name, wanted].filter(Boolean).map((w) => nearestName(w, names)).find((x) => x >= 0) ?? -1;
        if (i >= 0) { setTone(d, 0, tones[i].bytes); r.approximated.push(`${c.name || wanted} → tone ${tones[i].name} on layer 1`); } else r.dropped.push('the sound (a live set plays tones: put it on the PCM tone page)');
        return { data: d, report: tidy(r) };
      }
      if (c.keyMode) LP.set(d, 'Split Switch', c.keyMode === 'split' ? 1 : 0);
      LL.forEach((g, n) => {
        const p = parts[n];
        if (!p) { g.set(d, 'Layer Switch', 0); return; }
        if (p.on !== undefined) g.set(d, 'Layer Switch', p.on ? 1 : 0);
        put(g, d, p, 'level', 'Layer Level', fromUnit); put(g, d, p, 'pan', 'Layer Pan', (x) => fromBipolar(x, 64, 63)); put(g, d, p, 'transpose', 'Layer Coarse Tune'); put(g, d, p, 'fine', 'Layer Fine Tune');
        put(g, d, p, 'low', 'Keyboard Range Lower'); put(g, d, p, 'high', 'Keyboard Range Upper'); put(g, d, p, 'velLow', 'Velocity Range Lower', (x) => Math.max(1, x)); put(g, d, p, 'velHigh', 'Velocity Range Upper');
        if (p.rhythm) { setTone(d, n, presetOf('kit')); r.approximated.push(`layer ${n + 1} plays the rhythm set ${nameOf(presetOf('kit'))}`); }
        r.mapped.push(`layer ${n + 1}`);
      });
      r.approximated.push('the sounds of the layers are left to choose (another instrument\'s program numbers do not apply)');
      if (parts.length > 4) r.dropped.push(`${parts.length - 4} parts beyond the four layers`);
      return { data: d, report: tidy(r) };
    },
  };
  return {
    live, tone: { toCommon: T.pcmToCommon, fromCommon: T.pcmFromCommon }, kit: { toCommon: T.pcmkitToCommon, fromCommon: T.pcmkitFromCommon },
    studio: { toCommon: (d) => { const { tempo: _none, ...c } = T.studioToCommon(d); return c; }, fromCommon: T.studioFromCommon }, // the studio set has no tempo
  };
}
