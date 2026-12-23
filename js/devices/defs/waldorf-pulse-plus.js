// Waldorf Pulse Plus with its audio input, CV and Gate, OS 2.01: see waldorf-pulse-common.js and docs/devices/waldorf-pulse.md.

import { pulseDefinition } from './waldorf-pulse-common.js';

export default pulseDefinition({ plus: true, id: 'waldorf-pulse-plus', name: 'Pulse Plus' });
