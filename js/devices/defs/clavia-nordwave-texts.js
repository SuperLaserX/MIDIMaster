// Nord Wave: the value texts and waveform names of OS 2.14, read off its display in the emulator. The scales it shares with
// the Stages are taken from there.
import { SCALE, ATTACK, DECAY, FREQ as STAGE_FREQ } from './clavia-nordstage-texts.js';
import { LFO, FM, WAVETABLES } from './clavia-nordstage2-texts.js';
export { SCALE, ATTACK, DECAY, LFO, FM, WAVETABLES };

const all = (f) => Array.from({ length: 128 }, (_, v) => f(v));
/** One decimal, halves to the even digit, as the OS prints them. */
const tenth = (x) => { const t = x * 10, lo = Math.floor(t), n = t - lo === 0.5 ? lo + (lo & 1) : Math.round(t); return (n / 10).toFixed(1); };
export const FREQ = all((v) => (v === 114 ? '10.0kHz' : STAGE_FREQ[v]));
/** The Mod Envelope's Decay ends in "Inf s"; an Amp or Filter Envelope's in a time. */
export const MOD_DECAY = all((v) => (v === 127 ? 'Inf s' : DECAY[v]));
export const TWO_WAY = all((v) => (v === 64 ? '0.0' : v < 64 ? `-${tenth((10 * (64 - v)) / 64)}` : `+${tenth((10 * (v - 64)) / 63)}`));
export const FINE = all((v) => (v === 64 ? '0' : v < 64 ? `-${Math.floor(50 - (49 * v) / 63)}` : `+${Math.floor(1 + (49 * (v - 65)) / 62)}`));
export const MIX = all((v) => (v === 64 ? '50%' : v < 64 ? `1:${Math.floor(100 - (49 * v) / 63)}%` : `2:${Math.floor(51 + (49 * (v - 65)) / 62)}%`));
export const EQ = all((v) => `${v === 64 ? '0.0' : v < 64 ? `-${tenth((15 * (64 - v)) / 64)}` : `+${tenth((15 * (v - 63)) / 64)}`}dB`);
export const MISC = ['Noise+LP', 'Noise+BP', 'Metal Noise', 'Sin Shapable Odd', 'Sin Shapable All', 'Sine Synced', 'Pulse Fixed Time'];
/** The delay's Tempo knob; the value has nine more bits than the knob, which Tap Tempo uses. */
export const DELAY = '2.26s|1.61s|1.49s|1.40s|1.34s|1.28s|1.24s|1.20s|1.16s|1.13s|1.10s|1.07s|1.04s|1.02s|996ms|974ms|953ms|933ms|914ms|896ms|878ms|861ms|845ms|829ms|813ms|799ms|784ms|770ms|756ms|743ms|730ms|718ms|705ms|693ms|681ms|670ms|659ms|648ms|637ms|626ms|616ms|606ms|596ms|586ms|576ms|567ms|557ms|548ms|539ms|530ms|521ms|513ms|504ms|496ms|487ms|479ms|471ms|463ms|455ms|448ms|440ms|432ms|425ms|418ms|410ms|403ms|396ms|389ms|382ms|375ms|368ms|362ms|355ms|348ms|342ms|335ms|329ms|323ms|316ms|310ms|304ms|298ms|292ms|286ms|280ms|274ms|268ms|262ms|257ms|251ms|245ms|240ms|234ms|229ms|223ms|218ms|213ms|207ms|202ms|197ms|191ms|186ms|181ms|176ms|171ms|166ms|161ms|156ms|151ms|146ms|141ms|137ms|132ms|127ms|122ms|118ms|113ms|108ms|104ms|99ms|95ms|90ms|86ms|81ms|77ms|73ms|68ms|64ms'.split('|');
