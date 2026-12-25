// Yamaha RM1x: the Pattern page and the Phrases page, both shared with the RS7000 (yamaha-remix-ui-style.js).

import { remixStyle } from './yamaha-remix-ui-style.js';
import { PHRASE_CATEGORIES, PHRASE_KINDS, presetPhrases } from './yamaha-rm1x-data.js';
import * as F from './yamaha-rm1x-files.js';
import * as S from './yamaha-rm1x-setup.js';
import * as W from './yamaha-rm1x-work.js';
import * as X from './yamaha-rm1x-xg.js';
import * as UI from './yamaha-rm1x-ui.js';
import * as TRACKS from './yamaha-rm1x-ui-tracks.js';
import { nameField } from './yamaha-rm1x-ui-song.js';

export const { patternPage, phrasesPage } = remixStyle({ id: 'yamaha-rm1x', name: 'RM1x', F, S, W, X, PHRASE_CATEGORIES, PHRASE_KINDS, presetPhrases, nameField, ui: UI, tracks: TRACKS });
