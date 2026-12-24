// Jomox AirBase 99 in memory, for demo mode and the tests: it takes and answers what OS 1.15 does.
import * as P from './jomox-airbase99-params.js';
import { simulator } from './jomox-base-sim.js';

export const { DEMO_KITS, demoMemory, simulate } = simulator(P);
