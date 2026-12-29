// innodb_ft_min_token_size of a stock MySQL.
const MIN_WORD_LENGTH = 3;

// INFORMATION_SCHEMA.INNODB_FT_DEFAULT_STOPWORD, without the words that
// MIN_WORD_LENGTH already excludes.
const STOPWORDS = new Set([
  'about',
  'are',
  'com',
  'for',
  'from',
  'how',
  'that',
  'the',
  'this',
  'und',
  'was',
  'what',
  'when',
  'where',
  'who',
  'will',
  'with',
  'www',
]);

// InnoDB has no Portuguese or Spanish stopwords, but these are in most articles
// in those languages: they would match nearly every row, slowly. Left out are
// words that people also search for: "como", "con", "dos", "foi", "são".
// The index ignores accents but this list must not: each spelling is listed, so
// that "Pará", "pôr" and "uña" stay searchable.
const PT_ES_FUNCTION_WORDS = new Set([
  'del',
  'las',
  'los',
  'mais',
  'mas',
  'más',
  'nao',
  'não',
  'para',
  'por',
  'que',
  'quê',
  'qué',
  'uma',
  'una',
]);

// InnoDB splits words on spaces and punctuation, so in these scripts it indexes
// a whole sentence (or, in Korean, a noun with its particle) as one word.
const UNSEGMENTED_SCRIPT =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;

/**
 * The words of `search` that the FULLTEXT index of `Article` can match, or ''
 * when there is none. Punctuation is dropped because InnoDB parses some of it
 * as operators even in natural language mode: `*` can be a syntax error.
 */
export function fullTextWords(search: string): string {
  const words = search.match(/[\p{L}\p{M}\p{N}_]+/gu) ?? [];
  return words
    .filter(
      (word) =>
        word.length >= MIN_WORD_LENGTH &&
        !STOPWORDS.has(word.toLowerCase()) &&
        !PT_ES_FUNCTION_WORDS.has(word.toLowerCase()) &&
        !UNSEGMENTED_SCRIPT.test(word),
    )
    .join(' ');
}
