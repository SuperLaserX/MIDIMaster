// Ensoniq ASR-10: its wavesample, layer, instrument, track and system settings, from OS 3.53 (the shared part: ensoniq-sampler-params.js).
import { samplerParams } from './ensoniq-sampler-params.js';

const P = samplerParams({
  mods: 'LFO|NOISE|ENV1|ENV2|PR+VL|VEL 1|VEL|VEL 2|KBD|PITCH|WHEEL|PEDAL|XCTRL|PRESS|WL+PR|OFF', outs: 'BUS1 JUST REVERB|BUS2 MORE REVERB|BUS3 ALSO REVERB|AUX1|AUX2|AUX3',
  lfos: 'TRIANGLE|SINE/TRI|SINEWAVE|POS/TRI|POS/SINE|SAWTOOTH|SQUARE', clickOuts: 'BUS1|BUS2|BUS3|AUX1|AUX2|AUX3',
});
export default P;
export const { WAVE_SIZE, LAYER_SIZE, INSTRUMENT_SIZE, NAME_LENGTH, KEYS, FIRST_KEY, MAP, LAYERS, WAVES, INSTRUMENTS, TABLES, TABLE_SIZE, MODS, FILTERS, LFOS, LOOPS, GLIDES, keyName, to99, signed99, eighths, getName, setName, spot, setSpot, envGroup, waveParams, ZONES, zones, setMap, at, waveName, tables, tableName, layerParams, PATCHES, layersOf, wavesOf, tablesOf, instrumentParams, pitchOf, setPitch, pitchFrom, TABLE_OCTAVES, TABLE_SECTIONS, tableParams, TRACK, trackParams, systemParams } = P;
