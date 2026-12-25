// Roland TD-15 and TD-11: their USB memory (roland-td-drive.js).
import { tdDrive } from './roland-td-drive.js';
import * as F from './roland-td15-files.js';

export const { driveOf, setDrive, openFolder, chooseDrive, placeText, readKit, openKit, openSetup, places, saveKit, saveSetup, putBack, drivePage } = tdDrive(F);
