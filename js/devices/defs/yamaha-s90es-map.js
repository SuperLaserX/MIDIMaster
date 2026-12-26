// Yamaha S90 ES, OS 1.03: what it changes in the map of the Motif ES (yamaha-motif-es-map.js), from the tables and screens of its own operating system
// (docs/devices/yamaha-s90es.md).
import * as ES from './yamaha-motif-es-map.js';
import { changedMap } from './yamaha-motif-map.js';

/** 'hours minutes seconds': [bytes, [[offset, value layout, least, most, default, text], ...], how many when the block is new]. */
const BLOCKS = {
  '300000': [101,[[52,0,0,6,2,'knobs'],[93,0,0,0,0,'ribbon']]],
  '320000': [16,[[5,0,0,3,0],[13,0,0,63,63],[15,0,0,0,0,'zeroOff']]],
  '330000': [19,[[18,0,0,7,2,'knobsZone']]],
  '360000': [101,[[0,0,32,126,73],[1,0,32,126,110],[2,0,32,126,105],[3,0,32,126,116],[4,0,32,126,32],[5,0,32,126,77],[6,0,32,126,117],[7,0,32,126,108],[8,0,32,126,116],[9,0,32,126,105],[16,0,0,127,16],[40,1,1,300,138],[52,0,0,6,0,'knobs'],[93,0,0,0,0,'ribbon']]],
  '407000': [82,[[52,0,0,6,2,'knobs']]],
  '410000': [30,[[1,0,0,0,0,'waveBank'],[29,0,0,1,0,'on']]],
  '410020': [31,[[30,0,0,127,127]]],
  '467000': [82,[[52,0,0,6,2,'knobs']]],
  '470000': [19,[[1,0,0,1,0,'keySound']]],
  '000000': [60,[[26,0,0,3,3],[27,0,0,1,1,'on'],[31,0,0,6,5,'power'],[35,0,0,0,0],[39,0,0,0,0],[40,0,0,0,0],[59,0,0,2,0,'pedal']]],
};

/** Its own piano waves, behind those of the Motif ES. */
const PIANO = ["S700ppSt","S700ppL","S700ppR","S700ppMn","S700ppSt+","S700ppL+","S700ppR+","S700ppMn+","S700ppSt-","S700ppL-","S700ppR-","S700ppMn-","S700mfSt","S700mfL","S700mfR","S700mfMn","S700mfSt+","S700mfL+","S700mfR+","S700mfMn+","S700mfSt-","S700mfL-","S700mfR-","S700mfMn-","S700ffSt","S700ffL","S700ffR","S700ffMn","S700ffSt+","S700ffL+","S700ffR+","S700ffMn+","S700ffSt-","S700ffL-","S700ffR-","S700ffMn-","S700SwSt1","S700SwSt2","S700ppSt*","S700ppL*","S700ppR*","S700ppMn*","S700ppSt+*","S700ppL+*","S700ppR+*","S700ppMn+*","S700ppSt-*","S700ppL-*","S700ppR-*","S700ppMn-*","S700mfSt*","S700mfL*","S700mfR*","S700mfMn*","S700mfSt+*","S700mfL+*","S700mfR+*","S700mfMn+*","S700mfSt-*","S700mfL-*","S700mfR-*","S700mfMn-*","S700ffSt*","S700ffL*","S700ffR*","S700ffMn*","S700ffSt+*","S700ffL+*","S700ffR+*","S700ffMn+*","S700ffSt-*","S700ffL-*","S700ffR-*","S700ffMn-*","S700SwSt1*","S700SwSt2*"];

export const map = changedMap(ES, { blocks: BLOCKS, waves: [['Ap', PIANO]] });
