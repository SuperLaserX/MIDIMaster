// The Nord Stage EX 6.08 editor against the unit's own OS (tools/clavia/stage-check.mjs). Skipped without tools/clavia or the image.
import test from 'node:test';
import def from '../js/devices/defs/clavia-nordstageex.js';

const lab = await import('../tools/clavia/stage-check.mjs').catch(() => null);
if (lab) lab.checkStage('ex', def); else test('ex: against its OS', { skip: 'needs tools/clavia' }, () => {});
