// Polyend Tracker Mini and Tracker+: what they have more than the Tracker (polyend-tracker.js): 16 tracks, three synthesizers with the patches
// of the Play+ (polyend-tracker-patch.js), their macros in the steps and in the Performance mode. From their own programs, 2.2.1 and 1.2.0,
// run in tools/polyend/tracker_m7_emu.py. docs/devices/polyend-tracker-mini.md.
import * as T from './polyend-tracker-data.js';
import * as X from './polyend-tracker-protocol.js';
import { settingsPath } from './polyend-tracker-card.js';
import { CONFIG_FILE, CONFIG_SIZE, configPage, readConfig, writeConfig } from './polyend-tracker-config.js';
import { trackerDefinition } from './polyend-tracker.js';
import PATCH from './polyend-tracker-patch.js';
import { playControls } from './polyend-play-patch-sound.js';
import { playTranslator } from './polyend-play-patch-translate.js';
import { patchPages, demoPatch } from './polyend-play-patches.js';

const { Y } = X, MACRO_TYPES = [8, 9, 10, 11, 12, 37], KEYS = [0, 1, 2], CONTROLS = playControls(PATCH);
/** The effects of a step: the controllers A to F move the macros of a synth. */
export const FX = T.FX.map((f) => (MACRO_TYPES.includes(f[0]) ? [f[0], `${f[1]} / Macro ${MACRO_TYPES.indexOf(f[0]) + 1}`, ...f.slice(2)] : f));
/** The effects of the Performance mode. */
export const PERFORMANCE = [...T.PERFORMANCE, ...['reverb', 'delay'].flatMap((n) => KEYS.map((k) => [`S${k + 1} ${n} send`, -100, 100])), ...KEYS.flatMap((k) => Array.from({ length: 6 }, (_, m) => [`S${k + 1} macro ${m + 1}`, -100, 100]))];

/** The settings of a project with a patch in one of its synths: engine, name, the macros in their middle or at 0, as the unit does it. */
export function inProject(settings, k, d) {
  const o = Uint8Array.from(settings), a = X.synthAt(k); X.set32(o, a + Y.model, X.MODELS.indexOf(PATCH.engineOf(d).name)); X.setTextAt(o, a + Y.name, X.SYNTH_NAME, PATCH.nameOf(d) || 'Init');
  if (!X.u32(o, a + Y.voices)) X.set32(o, a + Y.voices, 1); for (let m = 0; m < 6; m++) o[a + Y.macros + m] = PATCH.isBipolar(d, m) ? 63 : 0; return o;
}
const demos = () => [demoPatch(PATCH, 4, 'Two Saws', { 'Tune 2': 12, Detune: 9 }), demoPatch(PATCH, 1, 'Rubber', { Cutoff: 700 }), demoPatch(PATCH, 6, 'Small Kit'), demoPatch(PATCH, 2, 'Wide', { Fatness: 0.6 }), demoPatch(PATCH, 5, 'Glass')];

/** The definition of a Tracker with synthesizers. mini: it has Fn buttons; the other one has pads and a radio. */
export function synthTracker({ id, unit, ports, mini = false }) {
  const patches = patchPages({
    id, unit, X: PATCH, S: CONTROLS, ...playTranslator(PATCH, unit), demos, own: { settingsPath, read: X.readProject, write: X.writeProject, set: inProject },
    about: `A sound for one of the three synths. Save it to the card, then load it on the ${unit}. Use in a project puts it into a synth of a project at once. Patches of the Play+ fit, without those of its engine DIRT.`,
  });
  const demoFiles = (p) => Object.fromEntries(demos().slice(0, 3).map((d, k) => { p.set(inProject(p, k, d)); return [`Demo song/${k}.patch`, PATCH.writePatch(d)]; }).concat([[`../${CONFIG_FILE}`, config.init()]])), config = { ...configPage({ mini, effects: PERFORMANCE }), file: CONFIG_FILE, size: CONFIG_SIZE, read: readConfig, write: writeConfig };
  const def = trackerDefinition({ id, unit, ports, synths: { FX, effects: PERFORMANCE, patches, demoFiles, config } });
  return { ...def, _parts: { ...def._parts, patches, demoFiles, config, CONTROLS } };
}
