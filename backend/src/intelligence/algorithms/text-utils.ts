import { removeElements, replaceTags } from '../../common/html/tags';

export const STOPWORDS_EN = new Set([
  'a',
  'about',
  'above',
  'after',
  'again',
  'against',
  'all',
  'am',
  'an',
  'and',
  'any',
  'are',
  'aren',
  'as',
  'at',
  'be',
  'because',
  'been',
  'before',
  'being',
  'below',
  'between',
  'both',
  'but',
  'by',
  'can',
  'could',
  'couldn',
  'did',
  'didn',
  'do',
  'does',
  'doesn',
  'doing',
  'don',
  'down',
  'during',
  'each',
  'few',
  'for',
  'from',
  'further',
  'had',
  'hadn',
  'has',
  'hasn',
  'have',
  'haven',
  'having',
  'he',
  'her',
  'here',
  'hers',
  'herself',
  'him',
  'himself',
  'his',
  'how',
  'i',
  'if',
  'in',
  'into',
  'is',
  'isn',
  'it',
  'its',
  'itself',
  'just',
  'let',
  'me',
  'more',
  'most',
  'mustn',
  'my',
  'myself',
  'no',
  'nor',
  'not',
  'now',
  'of',
  'off',
  'on',
  'once',
  'only',
  'or',
  'other',
  'ought',
  'our',
  'ours',
  'ourselves',
  'out',
  'over',
  'own',
  'same',
  'she',
  'should',
  'shouldn',
  'so',
  'some',
  'such',
  'than',
  'that',
  'the',
  'their',
  'theirs',
  'them',
  'themselves',
  'then',
  'there',
  'these',
  'they',
  'this',
  'those',
  'through',
  'to',
  'too',
  'under',
  'until',
  'up',
  'very',
  'was',
  'wasn',
  'we',
  'were',
  'weren',
  'what',
  'when',
  'where',
  'which',
  'while',
  'who',
  'whom',
  'why',
  'will',
  'with',
  'won',
  'would',
  'wouldn',
  'you',
  'your',
  'yours',
  'yourself',
  'yourselves',
  'also',
  'said',
  'says',
  'new',
  'one',
  'two',
]);

export const STOPWORDS_PT = new Set([
  'a',
  'à',
  'ao',
  'aos',
  'aquela',
  'aquelas',
  'aquele',
  'aqueles',
  'aquilo',
  'as',
  'às',
  'até',
  'com',
  'como',
  'da',
  'das',
  'de',
  'dela',
  'delas',
  'dele',
  'deles',
  'depois',
  'do',
  'dos',
  'e',
  'ela',
  'elas',
  'ele',
  'eles',
  'em',
  'entre',
  'era',
  'eram',
  'é',
  'essa',
  'essas',
  'esse',
  'esses',
  'esta',
  'está',
  'estamos',
  'estão',
  'estas',
  'este',
  'estes',
  'estou',
  'eu',
  'foi',
  'fomos',
  'for',
  'foram',
  'há',
  'isso',
  'isto',
  'já',
  'lhe',
  'lhes',
  'mais',
  'mas',
  'me',
  'mesmo',
  'meu',
  'meus',
  'minha',
  'minhas',
  'muito',
  'na',
  'não',
  'nas',
  'nem',
  'no',
  'nos',
  'nós',
  'nossa',
  'nossas',
  'nosso',
  'nossos',
  'num',
  'numa',
  'o',
  'os',
  'ou',
  'para',
  'pela',
  'pelas',
  'pelo',
  'pelos',
  'per',
  'pode',
  'podem',
  'pois',
  'por',
  'porque',
  'qual',
  'quando',
  'que',
  'quem',
  'são',
  'se',
  'seja',
  'sem',
  'ser',
  'será',
  'seu',
  'seus',
  'só',
  'sob',
  'sobre',
  'somos',
  'sou',
  'sua',
  'suas',
  'também',
  'te',
  'tem',
  'têm',
  'temos',
  'tenho',
  'ter',
  'teu',
  'teus',
  'tinha',
  'toda',
  'todas',
  'todo',
  'todos',
  'tu',
  'tua',
  'tuas',
  'um',
  'uma',
  'umas',
  'uns',
  'vai',
  'vão',
  'você',
  'vocês',
  'vos',
  'disse',
  'afirmou',
  'segundo',
  'ainda',
  'após',
  'antes',
  'durante',
]);

export const STOPWORDS_ES = new Set([
  'a',
  'al',
  'algo',
  'algunas',
  'algunos',
  'ante',
  'antes',
  'como',
  'con',
  'contra',
  'cual',
  'cuando',
  'de',
  'del',
  'desde',
  'donde',
  'durante',
  'e',
  'el',
  'él',
  'ella',
  'ellas',
  'ellos',
  'en',
  'entre',
  'era',
  'es',
  'esa',
  'esas',
  'ese',
  'eso',
  'esos',
  'esta',
  'está',
  'están',
  'estas',
  'este',
  'esto',
  'estos',
  'fue',
  'fueron',
  'ha',
  'han',
  'hasta',
  'hay',
  'la',
  'las',
  'le',
  'les',
  'lo',
  'los',
  'más',
  'me',
  'mi',
  'mis',
  'mucho',
  'muy',
  'nada',
  'ni',
  'no',
  'nos',
  'nosotros',
  'nuestra',
  'nuestro',
  'o',
  'otra',
  'otras',
  'otro',
  'otros',
  'para',
  'pero',
  'por',
  'porque',
  'que',
  'qué',
  'quien',
  'se',
  'sea',
  'según',
  'ser',
  'si',
  'sí',
  'sin',
  'sobre',
  'son',
  'su',
  'sus',
  'también',
  'te',
  'tiene',
  'tienen',
  'todo',
  'todos',
  'tras',
  'tu',
  'tus',
  'un',
  'una',
  'unas',
  'uno',
  'unos',
  'y',
  'ya',
  'yo',
  'dijo',
]);

function stripDiacritics(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

export const STOPWORDS_NORMALIZED: Set<string> = new Set([
  ...[...STOPWORDS_EN].map(stripDiacritics),
  ...[...STOPWORDS_PT].map(stripDiacritics),
  ...[...STOPWORDS_ES].map(stripDiacritics),
]);

export function normalizeWord(word: string): string {
  return stripDiacritics(word.toLowerCase().trim());
}

export function isStopword(word: string): boolean {
  return STOPWORDS_NORMALIZED.has(normalizeWord(word));
}

const HTML_ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&apos;': "'",
  '&nbsp;': ' ',
};

const BLOCK_TAG = /^<\/?(?:p|div|br|li|h[1-6]|blockquote|tr)/i;

export function stripHtml(input?: string | null): string {
  if (!input) return '';
  const html = removeElements(input, ['script', 'style'], ' ');
  return replaceTags(html, (tag) => {
    if (tag === '<>') return tag;
    return BLOCK_TAG.test(tag) ? '\n' : ' ';
  })
    .replace(/&(amp|lt|gt|quot|apos|nbsp|#39);/gi, (m) => {
      return HTML_ENTITIES[m.toLowerCase()] ?? ' ';
    })
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(Number(dec)))
    .replace(/[ \t\r]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export interface TokenizeOptions {
  removeStopwords?: boolean;
  minLength?: number;
  normalize?: boolean;
}

export function tokenizeWords(
  text: string,
  options: TokenizeOptions = {},
): string[] {
  const { removeStopwords = true, minLength = 2, normalize = true } = options;
  const matches = text.match(/[\p{L}\p{N}]+/gu) ?? [];
  const tokens: string[] = [];

  for (const raw of matches) {
    const token = normalize ? normalizeWord(raw) : raw;
    if (token.length < minLength) continue;
    if (/^\d+$/.test(token)) continue;
    if (removeStopwords && STOPWORDS_NORMALIZED.has(normalizeWord(raw))) {
      continue;
    }
    tokens.push(token);
  }

  return tokens;
}

export function buildIdfMap(documentsTokens: string[][]): Map<string, number> {
  const docCount = documentsTokens.length;
  const df = new Map<string, number>();

  for (const tokens of documentsTokens) {
    const unique = new Set(tokens);
    for (const token of unique) {
      df.set(token, (df.get(token) ?? 0) + 1);
    }
  }

  const idf = new Map<string, number>();
  for (const [term, freq] of df.entries()) {
    // Smoothed IDF so single-document terms remain > 0
    idf.set(term, Math.log((docCount + 1) / (freq + 1)) + 1);
  }
  return idf;
}

export function computeTfIdfVector(
  tokens: string[],
  idfMap?: Map<string, number>,
): Map<string, number> {
  const vec = new Map<string, number>();
  if (tokens.length === 0) return vec;

  const tf = new Map<string, number>();
  for (const token of tokens) {
    tf.set(token, (tf.get(token) ?? 0) + 1);
  }

  const len = tokens.length;
  for (const [term, count] of tf.entries()) {
    const normalizedTf = count / len;
    const idf = idfMap?.get(term) ?? 1;
    vec.set(term, normalizedTf * idf);
  }
  return vec;
}

export function vectorNorm(vec: Map<string, number>): number {
  let sum = 0;
  for (const value of vec.values()) {
    sum += value * value;
  }
  return Math.sqrt(sum);
}

export function cosineSimilarity(
  vecA: Map<string, number>,
  vecB: Map<string, number>,
  normB = vectorNorm(vecB),
): number {
  if (vecA.size === 0 || vecB.size === 0) return 0;

  let dot = 0;
  const normA = vectorNorm(vecA);
  if (normA === 0 || normB === 0) return 0;

  // Iterate over smaller map for dot product
  const [smaller, larger] =
    vecA.size <= vecB.size ? [vecA, vecB] : [vecB, vecA];
  for (const [term, val] of smaller.entries()) {
    const other = larger.get(term);
    if (other !== undefined) {
      dot += val * other;
    }
  }

  return dot / (normA * normB);
}
