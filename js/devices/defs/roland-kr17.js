// Roland KR and HP digital pianos with a GS sound source of 128 voices and the GS insertion effect, send only: KR-17 / KR-15 (2003), KR-1077 / 977 / 577 and
// KR-377 / KR-277 / HP-557R (2000). Built from their MIDI Implementations, not from a program and not checked on a unit: docs/devices/roland-kr17.md.
// The shared part is roland-gs-piano.js. Here: the depth of the effect (40 03 1A), its controller numbers, and the page Organ and part effects:
//   40 4p 25 26        effect macro and depth of a part           40 1p 25   tone remain
//   40 4p 51-5B        footage: set (always 0), percussion, nine footages (00 off, 0F on)
import { dt1, parseDt1 } from '../../core/midi/roland.js';
import { GS_MODEL, BLOCK_OF_PART } from './roland-gs.js';
import { soundCanvas } from './roland-sc-common.js';
import { gsPiano } from './roland-gs-piano.js';
import * as SC from './roland-sc-data.js';
import { EFFECTS, EFX_TEXTS, LARGE_ONLY, GS_TONES } from './roland-kr17-data.js';

const DEV = 0x10, OFFON = [[0, 'Off'], [1, 'On']], upTo = (n) => Array.from({ length: n }, (_, i) => i);
const set = (addr, data) => dt1(GS_MODEL, DEV, addr, Array.from(data)), STANDARD = 3; // the GS list with 226 tones
/** Starting values: those that the documents print are the same as the Sound Canvas's. Receive bank LSB (byte 19, 1 = off) starts off. */
const lsbOff = (h) => `${h.slice(0, 50)}01${h.slice(52)}`;
const UNIT = { ...SC.UNITS.sc33, part: lsbOff(SC.UNITS.sc33.part), drumPart: lsbOff(SC.UNITS.sc33.drumPart), ident: '', kits: SC.UNITS.sc55.kits.filter(([pc]) => pc < 127) };

// ------------------------------------------------------------------ the page "Organ and part effects": 14 bytes a part, by block
const ROW = 14, EXTRA = 16 * ROW, FEET = ["16'", "5 1/3'", "8'", "4'", "2 2/3'", "2'", "1 3/5'", "1 1/3'", "1'"];
const PERC = [[0, 'Off'], [1, "4' short"], [2, "2 2/3' short"], [0x41, "4' long"], [0x42, "2 2/3' long"]];
const firstExtra = () => { const d = new Uint8Array(EXTRA); for (const b of upTo(16)) d[b * ROW] = 1; return d; };
/** Bytes of a part in one message: [address byte 2, address byte 3, first byte, how many]. */
const EXTRA_RUNS = [[0x10, 0x25, 0, 1], [0x40, 0x25, 1, 2], [0x40, 0x51, 3, 11]];
function extraPage({ name, footageOf, remainOnly, footage }) {
  const params = [], runs = EXTRA_RUNS.slice(0, remainOnly ? 1 : footage ? 3 : 2), page = remainOnly ? 'Tone remain' : footage ? 'Organ and part effects' : 'Part effects';
  for (const b of BLOCK_OF_PART) {
    const add = (at, label, group, mid, a, p) => params.push({ key: `x${b.toString(16)}_${at}`, label, group, ...(remainOnly ? {} : { section: `b${b.toString(16)}` }), offset: b * ROW + at, ...p, send: (v) => set([0x40, mid | b, a], [v]) });
    if (!remainOnly && footage) {
      add(4, 'Percussion', 'Organ footage', 0x40, 0x52, { options: PERC, control: 'list', help: 'The percussion of the drawbar organ and how long it sounds.' });
      FEET.forEach((x, i) => add(5 + i, x, 'Organ footage', 0x40, 0x53 + i, { options: [[0, 'Off'], [0x0f, 'On']], control: 'switch' }));
    }
    if (!remainOnly) {
      add(1, 'Effect macro', 'Effect of the part', 0x40, 0x25, { min: 0, max: 127, help: 'The manual gives this setting without saying what it does.' });
      add(2, 'Effect depth', 'Effect of the part', 0x40, 0x26, { min: 0, max: 127 });
    }
    add(0, remainOnly ? `Part ${BLOCK_OF_PART.indexOf(b) + 1}` : 'Tone remain', remainOnly ? 'Tone remain' : 'Tone', 0x10, 0x25, { options: OFFON, control: 'switch', help: 'On: held notes keep their sound when the tone changes.' });
  }
  const messages = (d) => BLOCK_OF_PART.flatMap((b) => runs.map(([mid, a, at, n]) => set([0x40, mid | b, a], d.subarray(b * ROW + at, b * ROW + at + n))));
  const placeOf = (raw) => { const x = parseDt1(raw, GS_MODEL, 3); if (!x?.ok || x.addr[0] !== 0x40) return null; const run = runs.find(([mid, a, , n]) => (x.addr[1] & 0xf0) === mid && x.addr[2] >= a && x.addr[2] < a + n); return run ? { at: (x.addr[1] & 15) * ROW + run[2] + x.addr[2] - run[1], data: x.data.slice(0, run[1] + run[3] - x.addr[2]) } : null; };
  const from = (msgs) => { const d = firstExtra(); let hit = false; for (const m of msgs) { const p = placeOf(m); if (p) { d.set(p.data, p.at); hit = true; } } return hit ? d : null; };
  return {
    key: 'krExtra', page, icon: '▥', label: page, size: EXTRA, params, init: firstExtra, cols: 3, mainlib: false, generator: false,
    ...(remainOnly ? {} : { sections: BLOCK_OF_PART.map((b, i) => ({ key: `b${b.toString(16)}`, label: `Part ${i + 1}` })), sectionLabel: 'Part' }),
    groupInfo: { ...(!remainOnly && !footage ? {} : { 'Organ footage': { note: footageOf ?? 'For parts that play a drawbar organ tone.' } }) },
    sendAll: { label: `Send to ${name}`, title: 'These settings of all 16 parts', memory: false, build: messages }, toSyx: (d) => messages(d).flat(), fromSyx: from, placeOf, messages,
  };
}

/** One group of pianos. `effects`: the insertion effects it has; `tones`: its names of the GS tones; `models`: the pairs of bytes that tell the models in an identity reply.
    For the E-500 (roland-e500.js): `allTones` tones of other lists [program, CC 0, CC 32, name], `kits` the drum kits it has, `remainOnly` without footage and part effects,
    `controlDepth` the starting value of the depths of the effect's two controllers. For roland-kr375.js: `footage` false for a unit without drawbars,
    `effects` null for one without an insertion effect, a drum kit of `kits` as [program from 0, name] when its name is its own. */
export function krPiano({ id, name, effects, tones, footageOf, models, coverage, unitSetup, midiNotes = [], voices = 128, allTones = [], kits = null, remainOnly = false, controlDepth = 0x7f, footage = true }) {
  const base = soundCanvas({
    id, name, data: { ...UNIT, tones: 0, ...(kits ? { kits: UNIT.kits.flatMap((k) => { const own = kits.find((x) => x === k[1] || x[0] === k[0]); return own ? [[k[0], typeof own === 'string' ? own : own[1], ...k.slice(2)]] : []; }) } : {}) }, pools: { ...SC, TONES: [tones] }, generation: 2, ident: /^$/, coverage,
    options: { voices, fallback: true, kitRound: 0x40, bendMin: 0x40, voiceLimit: false, receiveBankLsb: true },
  });
  const insertion = !!effects, list = effects ?? EFFECTS;
  const START = [...list[0].type, 0, ...Array(20).fill(0), 0, 0, 0, 0x7f, 0, controlDepth, 0, controlDepth];
  const extra = extraPage({ name, footageOf, remainOnly, footage });
  const silent = () => [...(insertion ? [set([0x40, 3, 0], list[0].type)] : []), ...extra.messages(firstExtra())];
  const GSP = gsPiano({ name, family: list[0].type[1] ? 'roland-e500-effect' : 'roland-kr17-effect', SC: base, MIDI_TONES: allTones, EFFECTS: list, EFX_TEXTS, insertion, effectStays: false, startEffect: START, resetMessages: (_set, reset) => [reset, ...silent()] });
  const { GS, ONE, effectPage: fx } = GSP;
  for (const p of GS.PARTS) if (p.mid === 0x10 && p.a >= 0x30 && p.a <= 0x37) { p.min = 0x0e; p.max = 0x72; }

  // ---------------------------------------------------------------- the insertion effect
  const typeParam = fx.params.find((p) => !p.offset), chosen = typeParam.after;
  typeParam.after = (d, v) => { chosen(d, v); d[0x17] = d[0x18] = 0; }; // the sends go to 0 with every type
  for (const p of fx.params) if (/^Controller/.test(p.label)) p.options = p.options.map(([v, l]) => [v >= 0x70 ? v + 1 : v, l]);
  fx.params.splice(fx.params.findIndex((p) => p.offset === 0x17), 0, { key: 'fxDepth', label: 'Depth', group: 'Sends and controllers', offset: 0x1a, min: 0, max: 127, help: '0: the sound without the effect. 127: the effect alone.', send: (v) => set([0x40, 3, 0x1a], [v]) });
  const depth = (d) => set([0x40, 3, 0x1a], [d[0x1a]]), effectMessages = (d) => { const m = GSP.effectMessages(d); return [...m.slice(0, 3), depth(d), ...m.slice(3)]; };
  fx.sendAll = { ...fx.sendAll, build: effectMessages }; fx.toSyx = (d) => effectMessages(d).flat();

  // ---------------------------------------------------------------- the pages
  const pages = [...GSP.objects, extra], of = (key) => pages.find((o) => o.key === key);
  const everything = (g) => ['gsSystem', 'gsParts', 'gsEffect', 'krExtra'].filter(of).flatMap((k) => { const o = of(k), d = g.objectData[k] ?? o.init(); return o.sendAll.build(d, g.ctx); });
  const ALL = { label: 'Send everything', title: 'All pages but the drum maps, for example after switching the unit on', sends: true, run: async (api) => { api.send(everything(api.g)); return true; } };
  const [RESET, , LISTS] = GSP.objects.find((o) => o.key === 'gsParts').actions, reset = { ...RESET, run: async (api) => { if ((await RESET.run(api)) === false) return false; api.g.setObjectData('krExtra', firstExtra()); return true; } };
  const NUMBER = {
    label: 'Tone by number', title: 'Select a tone that is not in the lists by its bank and program numbers',
    run: async (api) => {
      const r = await api.form('Tone by number', [
        { key: 'ch', label: 'MIDI channel', type: 'select', value: '0', options: upTo(16).map((c) => ({ value: String(c), label: String(c + 1) })) },
        { key: 'msb', label: 'Bank MSB (0 to 127)', type: 'number', value: 0, min: 0, max: 127 }, { key: 'lsb', label: 'Bank LSB (0 to 127)', type: 'number', value: 0, min: 0, max: 127 },
        { key: 'pc', label: 'Program (1 to 128)', type: 'number', value: 1, min: 1, max: 128 },
      ], 'Send', 'The unit takes the bank LSB from 64 to 67 only, or all of them with Receive bank LSB On. The Tone list of this page stays as it is.');
      if (!r) return; const lim = (v, a, b) => Math.max(a, Math.min(b, Math.round(Number(v) || 0))), ch = lim(r.ch, 0, 15);
      api.send([[0xb0 | ch, 0, lim(r.msb, 0, 127)], [0xb0 | ch, 32, lim(r.lsb, 0, 127)], [0xc0 | ch, lim(r.pc, 1, 128) - 1]]);
    },
  };
  for (const o of pages) o.actions = o.key === 'gsEffect' ? [ALL] : o.key === 'gsParts' ? [reset, ALL, ...(allTones.length ? [LISTS] : []), NUMBER] : [reset, ALL];
  const drums = of('gsDrums');
  drums.note = `Send only. The levels and pans shown at first are those of a Sound Canvas: the manual does not print the ${name}'s own. Change single drums; Send to ${name} replaces all of them.`;
  extra.note = `Send only: the ${name} cannot send these settings.`;

  // ---------------------------------------------------------------- demo unit: it answers an identity request only
  function simulate() {
    const u = ONE.def.simulate(), f = GSP.demoEffect(), state = { ...u.state, ...f.x, extra: firstExtra() };
    return {
      state,
      handle(b) {
        if (b[0] === 0xf0 && b[1] === 0x7e && b[3] === 6 && b[4] === 1) return [Uint8Array.from([0xf0, 0x7e, DEV, 6, 2, 0x41, 0x42, 0, ...models[0], 0, 1, 0, 0, 0xf7])];
        const p = extra.placeOf(b); if (p) { state.extra.set(p.data, p.at); return null; }
        if (f.take(b)) return null;
        return b[4] === 0x12 ? u.handle(b) : null;
      },
    };
  }
  const isUnit = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 6 && raw[4] === 2 && raw[5] === 0x41 && raw[6] === 0x42 && !raw[7] && models.some(([a, b]) => raw[8] === a && raw[9] === b);
  const recognise = (raw) => !!extra.placeOf(raw) || GSP.recognise(raw);
  const def = {
    ...ONE.def, objects: pages, simulate, coverage, ...(unitSetup ? { unitSetup } : {}), identity: isUnit, minGap: 40, deviceId: false,
    recognise: GSP.recognise, isOwn: recognise, libraryItems: GSP.libraryItems, describe: (raw) => (extra.placeOf(raw) ? `${extra.label} settings` : GSP.describe(raw)),
    midiNotes: ['All 16 channels play the sound source.', ...midiNotes],
  };
  return { def, _test: { ...GSP, effectMessages, extra, firstExtra, everything, set } };
}

export const smallEffects = EFFECTS.filter((e) => !LARGE_ONLY.some(([m, l]) => m === e.type[0] && l === e.type[1]));
export const STANDARD_TONES = SC.TONES[STANDARD];
export { EFFECTS };

const NOT_YET = 'Built from the MIDI Implementation, not checked on a unit.';
const KR17 = krPiano({
  id: 'roland-kr17', name: 'KR-17', effects: EFFECTS, tones: GS_TONES, models: [[0, 0x0f]],
  coverage: `Edits the sound source of the KR-17 and KR-15 behind MIDI IN: 16 GS parts, drum maps, reverb, chorus, 54 insertion effects, organ footage. Not covered: the piano's own keys, styles, songs and panel settings, for which it has no messages. The unit cannot send its settings. ${NOT_YET}`,
  unitSetup: [
    { name: 'Computer switch', value: 'MIDI', where: 'On the bottom of the unit. Move it only while the unit is off.', need: 'everything this editor sends.', required: true },
    { name: 'MIDI Ensemble', value: 'Normal', where: 'Basic screen, Functions, MIDI Ensemble', need: 'selecting tones from here.', required: true },
  ],
  midiNotes: ['A connected device cannot change the tone of the piano\'s own keys.', 'The unit sends what you play on one channel (1 when it is switched on), the left hand of a split on channel 3.', 'Some tones of the panel lists (EX, Velo Strings, Jazz Scat ...) are in other banks. The manual does not print their numbers.'],
});
export const _test = KR17._test;
export default KR17.def;
