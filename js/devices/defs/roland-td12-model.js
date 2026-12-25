// Roland TD-12 (OS 1.11): its parameters. See roland-td-model.js. No DOM.
import * as D from './roland-td12-data.js';
import { tdModel } from './roland-td-model.js';

const M = tdModel({
  name: 'TD-12', model: [0x00, 0x00, 0x09], sizes: { setup: 0x434, kits: 0x6f4 },
  pads: ['KICK', 'SNARE', 'TOM1', 'TOM2', 'TOM3', 'HIHAT', 'CRSH1', 'CRSH2', 'RIDE', 'EDGE', 'AUX1', 'AUX2'],
  notes: [36, 35, 38, 40, 48, 50, 45, 47, 43, 58, 46, 26, 49, 55, 57, 52, 51, 53, 25, 59, 27, 28, 29, 30],
  insts: [0, 70, 150, 151, 152, 292, 310, 312, 349, 351, 383, 384], trigs: [9, 1, 2, 2, 1, 19, 15, 15, 13, 15, 5, 5],
  outputs: [[1399, 'Output', 0]], eq: { at: 0x3f4, names: ['Output EQ 1', 'Output EQ 2', 'Output EQ 3', 'Output EQ 4'] },
}, D);
export const {
  NAME, B, SIDES, upTo, SOUNDS, PAD, padAt, noteText, instText, patternText, u16, put16, s16, nameOf, putName, groupOf, typeOf, inchesOf, setInst,
  setMfx, trigAt, setTrig, LABELS, param, PAD_GROUPS, padGroup, padParam, KIT_PARAMS, NOTES, firstKit, percAt, PERC_PARAMS, percParam, firstPerc,
  TRIG_PARAMS, trigParam, firstTrig, PARTS, AT, EQ_NAMES, chainAt, CHAIN, CHAIN_PARAMS, firstChain, SETUP_PARAMS, firstSetup, PART_AT, HEADER_SIZE,
  PATTERN_PARAMS, firstPattern, PADS, USER, PAD_SIZE, OFF, CHAINS,
} = M;
export default M;
