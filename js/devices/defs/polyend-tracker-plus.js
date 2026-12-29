// Polyend Tracker+ (2024): the Tracker with 16 tracks and three synthesizers (polyend-tracker-synths.js). From its own program, 1.2.0.
// docs/devices/polyend-tracker-mini.md.
import { synthTracker } from './polyend-tracker-synths.js';

export default synthTracker({ id: 'polyend-tracker-plus', unit: 'Tracker+', ports: /\btracker ?(plus\b|\+)/i });
