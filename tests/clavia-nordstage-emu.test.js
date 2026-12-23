// The Nord Stage Classic 5.08 editor against the unit's own OS (tools/clavia/stage-check.mjs). Skipped without tools/clavia or the image.
import test from 'node:test';
import def from '../js/devices/defs/clavia-nordstage.js';

const lab = await import('../tools/clavia/stage-check.mjs').catch(() => null);
if (lab) lab.checkStage('classic', def); else test('classic: against its OS', { skip: 'needs tools/clavia' }, () => {});
