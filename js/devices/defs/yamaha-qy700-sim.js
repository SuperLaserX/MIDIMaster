// A simulated QY700 (the demo and the tests): the shared XG simulator with the QY700's name, identity and fixed places
// (docs/devices/yamaha-qy700.md). The answer for variation 11-16 holds the chorus's.

import * as X from './yamaha-qy700-xg.js';
import { xgSimulator } from './yamaha-xg-sim.js';

const fixed = (key, at) => {
  if (key === 'system') return at === 5;
  if (key !== 'parts') return false;
  const a = at % X.PART_SIZE;
  return (a > 0x28 && a < 0x4d) || (a > 0x52 && a < 0x67) || a > 0x6c;
};

export const qy700Simulator = xgSimulator({ X, name: 'QY700', identity: [0x01, 0x79, 0x00, 0x00, 0x00, 0x01], fixed });
