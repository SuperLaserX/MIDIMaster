// Roland TD-20 (OS 1.10): its parameters. See roland-td-model.js. No DOM.
import * as D from './roland-td20-data.js';
import { tdModel } from './roland-td-model.js';

const M = tdModel({
  name: 'TD-20', model: [0x00, 0x7a], sizes: { setup: 0x424, kits: 0x88c },
  pads: ['KICK', 'SNARE', 'TOM1', 'TOM2', 'TOM3', 'TOM4', 'HIHAT', 'CRSH1', 'CRSH2', 'RIDE', 'EDGE', 'AUX1', 'AUX2', 'AUX3', 'AUX4'],
  notes: [36, 35, 38, 40, 48, 50, 45, 47, 43, 58, 41, 39, 46, 26, 49, 55, 57, 52, 51, 53, 25, 59, 27, 28, 29, 30, 31, 32, 33, 34],
  insts: [0, 70, 150, 151, 152, 153, 292, 310, 312, 349, 351, 383, 384, 385, 386], trigs: [9, 1, 2, 2, 1, 1, 19, 15, 15, 13, 15, 5, 5, 5, 5],
  outputs: [[411, 'to Master', 3], [412, 'to Direct', 0]], second: true, eq: { at: 0x3e4, names: ['Direct 1+2', 'Direct 3+4', 'Direct 5+6', 'Direct 7+8'] },
}, D);
export const {
  NAME, B, SIDES, upTo, SOUNDS, PAD, padAt, noteText, instText, patternText, u16, put16, s16, nameOf, putName, groupOf, typeOf, inchesOf, setInst,
  setMfx, trigAt, setTrig, LABELS, param, PAD_GROUPS, padGroup, padParam, KIT_PARAMS, NOTES, firstKit, percAt, PERC_PARAMS, percParam, firstPerc,
  TRIG_PARAMS, trigParam, firstTrig, PARTS, AT, EQ_NAMES, chainAt, CHAIN, CHAIN_PARAMS, firstChain, SETUP_PARAMS, firstSetup, PART_AT, HEADER_SIZE,
  PATTERN_PARAMS, firstPattern, PADS, USER, PAD_SIZE, OFF, CHAINS,
} = M;
export default M;
