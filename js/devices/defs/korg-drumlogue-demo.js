// The drive of the demo mode: units and samples made here.
import { makeUnit2, PLATFORMS } from './korg-logue-units2.js';
import { writeWav } from '../../core/wav.js';

const P = PLATFORMS.drumlogue;
const hit = (hz, seconds) => { const n = Math.round(48000 * seconds); return new Uint8Array(writeWav([Int16Array.from({ length: n }, (_, i) => 20000 * Math.sin((2 * Math.PI * hz * i) / 48000) * Math.exp((-6 * i) / n))], 48000)); };
export const demoFiles = () => ({
  'Units/Synths/01_Demo_Pluck.drmlgunit': makeUnit2(P, 5, 'Demo Pluck', [['Note', 0, 127, 18, 60], ['Tone', 0, 100, 1, 50], ['Decay', 0, 1000, 9, 200], ['Detune', -50, 50, 3, 0], ['Click', 0, 1, 17, 0]]),
  'Units/DelayFXs/Demo_Echo.drmlgunit': makeUnit2(P, 2, 'Demo Echo', [['Time', 10, 1000, 9, 300], ['Feedback', 0, 100, 1, 40]]),
  'Units/ReverbFXs/Demo_Room.drmlgunit': makeUnit2(P, 3, 'Demo Room', [['Size', 0, 100, 1, 50], ['Damp', 0, 100, 1, 30]]),
  'Units/MasterFXs/Demo_Warmth.drmlgunit': makeUnit2(P, 6, 'Demo Warmth', [['Drive', 0, 100, 1, 10], ['Level', -240, 60, 2, 0, 0x11]]),
  'Samples/001_Demo_Tick.wav': hit(1800, 0.05), 'Samples/002_Demo_Tock.wav': hit(700, 0.12),
});
