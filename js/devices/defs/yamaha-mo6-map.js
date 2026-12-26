// Yamaha MO6 / MO8, OS 1.02: what it changes in the map of the Motif ES (yamaha-motif-es-map.js), from the tables and screens of its own operating system
// (docs/devices/yamaha-mo6.md).
import * as ES from './yamaha-motif-es-map.js';
import { changedMap } from './yamaha-motif-map.js';

/** 'hours minutes seconds': [bytes, [[offset, value layout, least, most, default, text], ...], how many when the block is new]. */
const BLOCKS = {
  '300000': [101,[[93,0,1,1,1,'ribbon'],[95,0,1,1,1],[96,2,0,15,7],[100,0,127,127,127,'plgPart']]],
  '310000': [58,[[30,0,0,0,0,'partOutput']]],
  '320000': [16,[[5,0,0,3,0],[12,0,0,127,67],[13,0,0,127,118]]],
  '360000': [101,[[0,0,32,32,32],[1,0,32,32,32],[2,0,32,32,32],[3,0,32,32,32],[4,0,32,32,32],[5,0,32,32,32],[6,0,32,32,32],[7,0,32,32,32],[8,0,32,32,32],[9,0,32,32,32],[16,0,0,127,16],[40,1,1,300,138],[93,0,1,1,1,'ribbon'],[95,0,1,1,1],[96,2,0,65535,7],[100,0,127,127,127,'plgPart']]],
  '370000': [58,[[30,0,0,0,0,'partOutput']]],
  '410000': [29,[[1,0,0,0,0,'waveBank']]],
  '470000': [19,[[1,0,0,1,0,'keySound'],[18,0,0,0,0,'output']]],
  '000000': [60,[[15,0,1,1,1,'gain'],[16,0,0,0,0],[20,0,1,1,1],[24,0,0,7,7,'one'],[25,0,0,1,0,'port'],[26,0,0,3,3],[28,0,0,1,1],[29,0,0,0,0],[32,0,0,10,0,'ms1'],[33,0,0,0,0],[34,0,0,0,0],[35,0,0,0,0],[37,0,1,1,1,'input'],[39,0,0,0,0],[40,0,0,0,0],[41,0,0,0,0],[47,0,1,1,1,'ribbon'],[49,0,0,101,64,'footswitch']]],
};

export const map = changedMap(ES, { blocks: BLOCKS });
