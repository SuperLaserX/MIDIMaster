// "a" or "an" before a name, by the first sound of the name as it is said: an MC-808, an RD-800, a U-20, an opsix, a JUNO-106.

// A short group of capitals is spelled out (MC, SRV, XV), a longer one with a vowel in it is a word (JUNO, FANTOM, SYSTEM).
const AN_LETTERS = /^[AEFHILMNORSX]/;
// Short groups of capitals that are said as words
const WORDS = new Set(['MOX', 'MIX', 'FAN', 'RIM', 'SUB', 'MAX', 'NOVA', 'NORD', 'MONO', 'MINI', 'SOLO', 'RACK', 'HEX', 'SID', 'SET', 'SUN']);
// Said as "you..." or "w...", though written with a vowel
const YOU = /^(uni(?!nt|nf)|use|usu|euro|euph|ewe|one(?![a-z])|once|u(?![a-z]))/i;

/** 'a' or 'an' for the text that follows it. */
export function article(text) {
  const s = String(text ?? '').trim().replace(/^[^\p{L}\p{N}]+/u, '');
  if (/^\d/.test(s)) return /^(8|11(?!\d)|18(?!\d))/.test(s) ? 'an' : 'a'; // eight, eleven, eighteen
  const word = /^\p{L}+/u.exec(s)?.[0] ?? '';
  const capitals = /^[A-Z]+$/.test(word);
  const spelled = word.length === 1 || (capitals && !WORDS.has(word) && (word.length < 4 || !/[AEIOUY]/.test(word)));
  if (spelled) return AN_LETTERS.test(word.toUpperCase()) ? 'an' : 'a';
  return !YOU.test(word) && /^[aeiou]/i.test(word) ? 'an' : 'a';
}

/** The text with its article: withArticle('MC-808') is 'an MC-808'. */
export const withArticle = (text) => `${article(text)} ${text}`;
