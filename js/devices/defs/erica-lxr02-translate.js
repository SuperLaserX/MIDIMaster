// LXR-02 kits <-> the shared synth model: lxr-translate.js with this unit's kit. A kit of the first LXR comes over setting by setting.
import { lxrTranslator } from './lxr-translate.js';
import { MODEL } from './erica-lxr02-data.js';
import { MODEL as LXR } from './sonic-potions-lxr-data.js';

export const FAMILY = 'erica-lxr02';
export const { toCommon, fromCommon } = lxrTranslator({ id: FAMILY, model: MODEL, pw: true, waves: ['sine', 'triangle', 'saw', 'square', 'noise', 'square'] }, () => [{ id: 'sonic-potions-lxr', model: LXR }]);
