// Polyend Tracker Mini (2023): the Tracker with 16 tracks and three synthesizers (polyend-tracker-synths.js). From its own program, 2.2.1.
// docs/devices/polyend-tracker-mini.md.
import { synthTracker } from './polyend-tracker-synths.js';

export default synthTracker({ id: 'polyend-tracker-mini', unit: 'Tracker Mini', ports: /\btracker mini\b/i, mini: true });
