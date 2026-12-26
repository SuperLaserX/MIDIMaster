// Yamaha A3000: the files of its floppy disks. A disk is a plain PC disk (FAT12). YAMAHA.SYM lists what each file is. Made for the A3000 by the module of its family.
import { make } from './yamaha-aseries-disk.js';
import { A3000 } from './yamaha-aseries-models.js';

export const { SETTINGS, ENTRIES, ENTRY, EX, EXTRA, FIRST, FOLDERS, HEAD, KINDS, OEM, REC, SYM, WAVE, diskFiles, dosNameOf, extraOf, joinDisks, missingDisks, readDisk, readList, readObject, volumeDisks, writeObject } = make(A3000);
