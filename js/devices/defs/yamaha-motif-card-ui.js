// Yamaha Motif ES line: the pages of a unit's card files (yamaha-motif-card.js). The Song, Pattern and Phrases pages are shared with the RS7000 and
// RM1x (yamaha-remix-ui-song.js, -style.js); a pattern plays its own user phrases only, and has its chain in itself.

import { remixSong } from './yamaha-remix-ui-song.js';
import { remixStyle } from './yamaha-remix-ui-style.js';
import { motifUi } from './yamaha-motif-ui.js';
import { motifTracks } from './yamaha-motif-ui-tracks.js';
import { motifArpsPage } from './yamaha-motif-ui-arps.js';
import { motifSamplesPage } from './yamaha-motif-ui-samples.js';
import { motifPlayPage } from './yamaha-motif-ui-play.js';

const made = new Map(); // card -> its pages
/** { ui, song, pattern, phrases, arpeggios, samples, play, sounds, disk }: the pages of a card. */
export function cardPages(card) {
  if (made.has(card)) return made.get(card);
  const { F, S, W, unit } = card, ui = motifUi(card), tracks = motifTracks(card, ui), generalLabel = tracks.GENERAL;
  const { nameField, songPage } = remixSong({ F, S, W, ui, tracks: { ...tracks, more: tracks.songMore }, generalLabel, styleWord: 'Pattern' });
  const { patternPage, phrasesPage } = remixStyle({ id: unit.def.format.id, name: W.NAME, F, S, W, X: W.X, PHRASE_CATEGORIES: [], PHRASE_KINDS: [], presetPhrases: () => [], presetPage: false, presets: false, word: 'pattern', nameField,
    ui, tracks: { ...tracks, more: tracks.patternMore }, generalLabel });
  const pages = { ui, tracks, song: songPage, pattern: patternPage, phrases: phrasesPage, arpeggios: motifArpsPage(card, ui, tracks).arpsPage, samples: motifSamplesPage(card, ui).samplesPage, play: motifPlayPage(card, ui).playPage, sounds: ui.soundsPage, disk: ui.filesHome };
  made.set(card, pages);
  return pages;
}
