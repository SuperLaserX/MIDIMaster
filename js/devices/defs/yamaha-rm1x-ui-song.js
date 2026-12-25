// Yamaha RM1x: the Song page and the Chain page, both shared with the RS7000 (yamaha-remix-ui-song.js).

import { remixSong } from './yamaha-remix-ui-song.js';
import * as F from './yamaha-rm1x-files.js';
import * as S from './yamaha-rm1x-setup.js';
import * as W from './yamaha-rm1x-work.js';
import * as UI from './yamaha-rm1x-ui.js';
import * as TRACKS from './yamaha-rm1x-ui-tracks.js';

export const { nameField, songPage, chainPage } = remixSong({ F, S, W, ui: UI, tracks: TRACKS });
