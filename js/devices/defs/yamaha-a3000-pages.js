// Yamaha A3000: the pages Samples (its sounds as WAV files and back), Sequences (MIDI files), Disk (its floppy disks as images) and Panel Made for the A3000 by the module of its family.
import { make } from './yamaha-aseries-pages.js';
import { A3000 } from './yamaha-aseries-models.js';

export const { _pages, diskPage, imagesOf, importSounds, infoOf, openDisk, openSounds, panelPage, putOnDisk, samplesPage, saveSamples, saveWavs, sendObjects, sequencesPage, toItems, withParts } = make(A3000);
