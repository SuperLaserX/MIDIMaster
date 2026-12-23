// The Akai XR10's fixed names and values, read from its own OS (v2.2; the same in v1.1 and v2.1 unless said): sound and
// preset pattern names as its display writes them, tempos, the fixed pad banks, and the start contents of OS v1.1 (the
// charts of the owner's manual). See docs/devices/akai-xr10.md.

/** The 65 sounds (4 more banks of 8 user sounds follow: 66-97). */
export const SOUND_NAMES = [
  'KICK 1', 'KICK 2', 'KICK 3', 'KICK 4', 'KICK 5', 'KICK 6', 'KICK 7', 'KICK 8', 'KICK 9', 'KICK 10',
  'SNR 1', 'SNR 2', 'SNR 3', 'SNR 4', 'SNR 5', 'SNR 6', 'SNR 7', 'SNR 8', 'SNR 9', 'SNR 10',
  'RIM 1', 'RIM 2', 'HAT CL', 'HAT MD', 'HAT OP', 'TOM1 L', 'TOM1 M', 'TOM1 H', 'TOM2 L', 'TOM2 M',
  'TOM2 H', 'TOM3 L', 'TOM3 M', 'TOM3 H', 'TOM4 L', 'TOM4 M', 'TOM4 H', 'CRSH 1', 'CRSH 2', 'RIDE',
  'CHOKE', 'CLAPS', 'FINGER', 'CONGA 1', 'CONGA 2', 'CONGA 3', 'CONGA 4', 'VISL', 'GUIR 1', 'GUIR 2',
  'CABASA', 'TAMB', 'HITS', 'TRIANG L', 'TRIANG H', 'COWBL', 'CLAVE', 'WHISL', 'SKWK L', 'SKWK H',
  'TIMB L', 'TIMB H', 'AGOG L', 'AGOG H', 'CHOP',
];
/** The 50 preset rhythms (v1.1 writes S-ROCK for SLROCK). */
export const PRESET_NAMES = [
  'ROCK 1', 'ROCK 2', 'ROCK 3', 'ROCK 4', 'ROCK 5', 'DANCE1', 'DANCE2', 'DANCE3', 'DANCE4', 'DANCE5',
  'FUNK 1', 'FUNK 2', 'FUNK 3', 'FUNK 4', 'FUNK 5', 'ELEC 1', 'ELEC 2', 'ELEC 3', 'ELEC 4', 'ELEC 5',
  'DISCO1', 'DISCO2', 'DISCO3', 'DISCO4', 'DISCO5', 'BEATB1', 'BEATB2', 'SHUFF1', 'SHUFF2', 'SHUFF3',
  'SAMBA1', 'SAMBA2', 'MAMBO', 'SALSA', 'CHACH1', 'CHACH2', 'RHUMBA', 'BEGUIN', 'BOSSA1', 'BOSSA2',
  'WALTZ', 'COUNTR', 'MARCH', 'TWIST', 'SWING', 'SLROCK', 'BALLAD', 'REGGAE', 'JAZZ', 'TRIBAL',
];
/** Each preset's tempo - 40 in bits 0-6; bit 7: three beats a bar, else four. */
export const PRESET_TEMPO = [100, 95, 80, 93, 66, 88, 70, 75, 80, 80, 80, 95, 85, 70, 85, 78, 80, 80, 80, 79, 80, 80, 80, 80, 80, 80, 80, 105, 105, 45, 60, 60, 60, 70, 35, 33, 60, 40, 38, 35, 208, 70, 80, 120, 80, 35, 40, 40, 65, 65];
/** Pad banks 1-5, fixed in the unit: the sound (from 0) of pads 1-15. */
export const FIXED_BANKS = [[6, 11, 37, 25, 26, 27, 22, 23, 24, 38, 40, 39, 20, 41, 42],
  [2, 14, 18, 28, 29, 30, 22, 23, 24, 38, 40, 37, 21, 55, 51],
  [5, 12, 17, 31, 32, 33, 58, 59, 56, 10, 19, 50, 52, 53, 54],
  [0, 15, 20, 34, 35, 36, 62, 63, 57, 61, 43, 44, 60, 45, 46],
  [43, 44, 51, 45, 46, 55, 60, 61, 50, 49, 48, 47, 62, 63, 57]];
/** Pad banks 6-10 at the start: v2.x copies banks 1-5, v1.1 has these. */
export const START_BANKS = 'BxIJIiMkFhcYKCYlMzcnAw0lHB0eFhcYKCcmNBMpARMIHyAhFhcYNy8yOjspBBAKIiMkOjs4NTY3QUJDUlNUVVZXWFlaW1xdXl9g';
/** Which sound each user sound (66-97) plays at the start, and incoming notes 0-127 (255: none): v1.1. */
export const START_SOURCES = 'KioIFToPPD0LDhk+PyU0NDRAQEBAQEBAQEBAQEBAQEA=';
export const START_NOTES =
  'UlNUVVZXWFlaW1xdXl9g//////////////////////////8AACgBJwIDFgQXBRgGByUIJgkKGQsaDBsNDjoPOxARHBIdEx4UFTwpPSorHywgLSEuLz4wPzEyNDM1Njc4OSIjJEBBQkNERUZHSElKS0' +
  'xNTk9QUf////////////8=';
/** Five bytes for each of the 65 sounds: where its samples are. The unit keeps a copy for each user sound. */
export const WAVES =
  'AAAAgBYAgBZADADAIqAPAMAzeBYAAEvoAwCAUUAQAMBh0AcAAGugDwAAfoAfAICdwBUAQLOIEwMAAIAhAEDIgBkDgCGAJwEAAIA+AQA/PyYEAADQBwIAADQhAUBlQDYBgJt/GwDA7kAGAsAjwDAHwG' +
  'kABwXAxcAjBgAAvzwCwHsgTgOAYsBkA4BiwGQBALcAKgEAtwAqAQC3ACoCgNNAKwKA00ArAwBJgBkDQMfgLgNAx+AuA0DH4C4EQIAwdQUAI/98BEAWqGEFAKDAJQKAVEAnAMDhuAsEgAq/CwbAPMAE' +
  'BoBBwAUFgPuABAZAR4BwBsC3QCMGANuACgeAYT8IB8BwQBgHQMHgLgcAiUA4BwCJQDgHAADADAfADMACB4APABQBAOFwFwWA6awNB4AjwBwHQEBAIQaA5UAZBoDlQBkFAAD/Ig==';
/** The 97 sounds' start values, 9 bytes each (bytes 3 and 4, which the unit works out itself, are 0): v1.1. */
export const START_SOUNDS =
  'aIAAAAD4eB//aIAAAADYeB//agAAAADYeB//aIAAAADAeB//aIAAAAD4eB//aIAAAADgeB//aIAAAAD4eB//aIAAAAD4eB//aIAAAADQeB//aIAAAADYeB//aIAAAAD4eB//aIAAAADAeB//aIAAAA' +
  'DIeB//aIAAAACQeB//aIAAAAD4eB//aIAAAAD4eB//aIAAAAD4eAAvaIAAAAD4eB//aIAAAAD4eB//agAAAAD4eB//YgAAAAD4eB//aIAAAAB4eB//aIAAAADYyAAHaMAAAAB4yB//aMAAAACAyB//' +
  'ZQAAAADIAB/HZUAAAACgeB/PgcAAAAD48B/HaIAAAADIAB//cIAAAACAeA9/gIAAAACw8Ap/bIAAAAD4AA9/fIAAAACweBTPaIAAAAD48B//YIAAAAD4ABSnaIAAAACweAqngIAAAAD48Ap/aIAAAA' +
  'CgyB//aIAAAAB4UB//aIAAAAB4KB/PaIAAAABgqApXaIAAAACgeA+naIAAAACweBR/aIAAAAC4eAAvaIAAAACQeB//aIAAAACQeB//aIAAAACQeB//aIAAAABQeB//aIAAAAB4eB//aIAAAAB4eB//' +
  'aIAAAABgeB//fIAAAABgeB//aIAAAADIeBS3gIAAAAB4eAIXiIAAAAB4eA//aIAAAABgeB//aIAAAAD4eAAfaIAAAAB4eB//aIAAAAB4eAV/aIAAAACgeB//aIAAAAB4eB//aIAAAABoeB//aIAAAA' +
  'BQeAWHgAAAAABgeAqnaIAAAACgeBRXQjKfAAD4eR//ajKfAAD5eR//QgAgAAD5eB//agAgAAD5eR//agAgAAD5eB//agAAAAD5eB//agAAAAD5eB//agAAAAD5eB//agAAAAD5eB//agAAAAD5eB//' +
  'aTcWAAD4eB//ZgAAAAD48B//egAAAAD4AB//agAgAAD4eB//bgAAAAD4AB//egAAAAD48B//ggAAAAD4eB//ZgAAAAD4eB//agAAAAD4eB//bgAAAAD4eB//cgAAAAD4eB//dgAAAAD4eB//egAAAA' +
  'D4eB//fgAAAAD4eB//ggAAAAD4eB//hgAAAAD4eB//igAAAAD4eB//jgAAAAD4eB//kgAAAAD4eB//lgAAAAD4eB//mgAAAAD4eB//ngAAAAD4eB//';
/** Preset rhythms 28-50: where the streams of their 12 patterns start, and the last ends, in RAM (13 words each, low byte first). */
export const PRESET_DIR =
  'AIAMgCaAQIBggHyAmoC2gM6A6IAKgRiBKIEpgTmBTYFhgXeBjYGngb2B3YHvgQGCC4Iegh+CL4JFgluCe4KbgseC9YIbgz+DV4Nig22DboOCg7yD9oM8hIKE0oQihUqFeIWShaSFrYWuhceFEYZbhq' +
  'eG84ZPh6mH0of8hzKIRIhZiFqIfIjEiA6JXomuiRSKeorUijaLjouYi7eLuIvSiyKMcIzAjA6NXo2sjcyNBo5GjlaOb45wjoqO6I5Ej6KP/o9ckLiQCpFekaSRrJH0kfWRC5Jxks+SNZOTk/mTV5Sd' +
  'lOOUKZVDlX+VgJWYleCVJpZ0lsaWFJdol6qX8pcqmD6YeJh5mImYxZj7mDWZbZmzmfmZK5plmp2aqZq2mreaxZr7mjGbdZu5mwWcUZyHnMGcAZ0VnSOdJJ0ynWidnp3gnSKeap60nuyeIp9Yn2Sfe5' +
  '98n4afjJ+Sn56fqp+8n9Cf3p/qn/ifAKAKoAugGaAxoEmgaaCJoKOgvaDXoPWgE6EfoSShJaE7oVmhd6GXob+h5aEToiuiQ6Jlom+ig6KEoo6ioKKyosyi6qL8ohKjKqNAo1qjY6Nqo2uje6ONo6Gj' +
  'u6PVo+ej+6MTpCmkPaRIpF6kX6R1pI+kqaTFpOGk/aQbpTWlU6VvpXulgqWDpZulsaXHpeelB6YnpkemY6aBpp2mp6aupq+mw6bppg+nNadbp4Onq6fNp/enIag1qEaoR6htqI2op6jHqOmoEak5qV' +
  '2pkam5qcWp4aniqQCqRqqMqtKqEKteq6Kr/KterKqszKzZrA==';
