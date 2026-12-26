// The controls of a Studio Vocalist program (OS 1.02): digitech-vocalist-program.js with this unit's numbers.
import * as X from './digitech-studiovocalist-common.js';
import { makeProgram } from './digitech-vocalist-program.js';

export const { HTYPE, VOICING, noteOf, setNote, NO_NOTE, notesTitle, setHarmonyType, NAME_FIELDS, programParams, nameField, programLayout, initProgram } = makeProgram(X);
