// Roland TD-25: kits <-> the shared model (roland-td3x-translate.js). Its notes and pans are in the setup, for all kits: a kit is read with the notes of a new unit.
import * as F from './roland-td25-files.js';
import { tdTranslate } from './roland-td3x-translate.js';

export const { kitToCommon, kitFromCommon } = tdTranslate(F);
