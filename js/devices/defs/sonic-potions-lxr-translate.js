// LXR kits <-> the shared synth model: lxr-translate.js with this unit's kit. A kit of the LXR-02 comes over setting by setting.
import { lxrTranslator } from './lxr-translate.js';
import { MODEL } from './sonic-potions-lxr-data.js';
import { MODEL as LXR02 } from './erica-lxr02-data.js';

export const FAMILY = 'sonic-potions-lxr';
export const { toCommon, fromCommon } = lxrTranslator({ id: FAMILY, model: MODEL, pw: false, waves: ['sine', 'triangle', 'saw', 'square', 'noise', 'noise'] }, () => [{ id: 'erica-lxr02', model: LXR02 }]);
