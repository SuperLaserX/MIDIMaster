// Roland TD-12: the notes of its user patterns. See roland-td-pattern.js.
import M from './roland-td12-model.js';
import { tdPattern } from './roland-td-pattern.js';

export const {
  PPQ, SPARE, freeBlocks, readFile, writeFiles, emptyMemory, PART_KEYS, DRUMS, DRUM_NOTES, parts, barOf, PAD_CC, toModel, toFile, toHead, ticksOf, fit,
  headOf, SIZE, BASE, BLOCKS, PER_BLOCK, EVENT,
} = tdPattern(M);
