// Polyend Synth patches to and from the shared model: polyend-patch-translate.js with the Synth's codec.
import * as X from './polyend-synth-protocol.js';
import { patchTranslator } from './polyend-patch-translate.js';

export const { toCommon, fromCommon } = patchTranslator(X, { family: 'polyend-synth', unit: 'Synth' });
