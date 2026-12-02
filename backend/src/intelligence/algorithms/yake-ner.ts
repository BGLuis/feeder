import { isStopword, normalizeWord, stripHtml } from './text-utils';

export type EntityLabel = 'PER' | 'ORG' | 'LOC';

export interface ExtractedEntity {
  text: string;
  label: EntityLabel;
}

export interface AutoTagOptions {
  maxTags?: number;
}

interface TermStats {
  term: string;
  tf: number;
  inTitle: number;
  capCount: number;
  firstPos: number;
  positions: number[];
  sentences: Set<number>;
  degree: number;
}

const NON_CONTENT_NER_WORDS = new Set([
  'the',
  'this',
  'that',
  'these',
  'those',
  'here',
  'there',
  'when',
  'where',
  'while',
  'after',
  'before',
  'during',
  'however',
  'meanwhile',
  'moreover',
  'therefore',
  'according',
  'breaking',
  'update',
  'news',
  'today',
  'yesterday',
  'tomorrow',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
  'hoje',
  'ontem',
  'amanha',
  'segundo',
  'enquanto',
  'entretanto',
  'portanto',
  'segunda',
  'terca',
  'quarta',
  'quinta',
  'sexta',
  'sabado',
  'domingo',
  'janeiro',
  'fevereiro',
  'marco',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
  'hoy',
  'ayer',
  'manana',
  'mientras',
  'embargo',
  'lunes',
  'martes',
  'miercoles',
  'jueves',
  'viernes',
  'enero',
  'febrero',
  'marzo',
  'enero',
  'junio',
  'julio',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
]);

const ORG_LEXICON = new Set([
  'google',
  'alphabet',
  'apple',
  'microsoft',
  'meta',
  'amazon',
  'nvidia',
  'openai',
  'anthropic',
  'netflix',
  'tesla',
  'spacex',
  'ibm',
  'intel',
  'amd',
  'oracle',
  'github',
  'gitlab',
  'cloudflare',
  'nasa',
  'esa',
  'onu',
  'who',
  'oms',
  'imf',
  'fmi',
  'wto',
  'omc',
  'nato',
  'otan',
  'eu',
  'fbi',
  'cia',
  'sec',
  'fda',
  'cdc',
  'stf',
  'stj',
  'tse',
  'anatel',
  'ibama',
  'anvisa',
  'petrobras',
  'vale',
  'embraer',
  'itau',
  'bradesco',
  'nubank',
  'bndes',
  'bbc',
  'reuters',
  'bloomberg',
  'ieee',
  'w3c',
  'cern',
  'unesco',
  'unicef',
]);

const ORG_SUFFIX_WORDS = new Set([
  'inc',
  'corp',
  'corporation',
  'llc',
  'ltd',
  'ltda',
  'plc',
  'gmbh',
  'sa',
  's.a',
  'group',
  'grupo',
  'labs',
  'technologies',
  'systems',
  'solutions',
  'foundation',
  'fundacao',
  'fundacion',
  'institute',
  'instituto',
  'university',
  'universidade',
  'universidad',
  'ministry',
  'ministerio',
  'bank',
  'banco',
  'agency',
  'agencia',
  'association',
  'associacao',
  'asociacion',
  'commission',
  'comissao',
  'comision',
  'council',
  'conselho',
  'consejo',
  'court',
  'tribunal',
  'committee',
  'comite',
  'authority',
  'autoridade',
  'department',
  'departamento',
  'airlines',
  'motors',
  'holdings',
  'partners',
  'ventures',
]);

const LOC_LEXICON = new Set([
  'brazil',
  'brasil',
  'sao paulo',
  'rio de janeiro',
  'brasilia',
  'belo horizonte',
  'curitiba',
  'porto alegre',
  'recife',
  'salvador',
  'fortaleza',
  'manaus',
  'united states',
  'estados unidos',
  'usa',
  'eua',
  'eeuu',
  'new york',
  'nova york',
  'nueva york',
  'washington',
  'san francisco',
  'silicon valley',
  'los angeles',
  'chicago',
  'boston',
  'austin',
  'seattle',
  'california',
  'texas',
  'florida',
  'uk',
  'united kingdom',
  'reino unido',
  'london',
  'londres',
  'england',
  'inglaterra',
  'europe',
  'europa',
  'european union',
  'uniao europeia',
  'union europea',
  'france',
  'franca',
  'francia',
  'paris',
  'germany',
  'alemanha',
  'alemania',
  'berlin',
  'berlim',
  'munich',
  'spain',
  'espanha',
  'espana',
  'madrid',
  'barcelona',
  'portugal',
  'lisbon',
  'lisboa',
  'porto',
  'italy',
  'italia',
  'rome',
  'roma',
  'milan',
  'switzerland',
  'suica',
  'geneva',
  'zurich',
  'china',
  'beijing',
  'pequim',
  'shanghai',
  'hong kong',
  'taiwan',
  'japan',
  'japao',
  'japon',
  'tokyo',
  'toquio',
  'india',
  'new delhi',
  'russia',
  'russia',
  'rusia',
  'moscow',
  'moscou',
  'ukraine',
  'ucrania',
  'kyiv',
  'israel',
  'tel aviv',
  'jerusalem',
  'canada',
  'toronto',
  'vancouver',
  'ottawa',
  'mexico',
  'mexico city',
  'cidade do mexico',
  'argentina',
  'buenos aires',
  'chile',
  'santiago',
  'colombia',
  'bogota',
  'australia',
  'sydney',
  'melbourne',
  'africa',
  'asia',
  'latin america',
  'america latina',
  'north america',
]);

const LOC_PREFIXES = new Set([
  'city of',
  'state of',
  'republic of',
  'cidade de',
  'estado de',
  'republica de',
  'ciudad de',
  'estado de',
  'mount',
  'monte',
  'lake',
  'lago',
  'river',
  'rio',
]);

const PER_TITLES = new Set([
  'dr',
  'dra',
  'prof',
  'mr',
  'mrs',
  'ms',
  'sr',
  'sra',
  'pres',
  'president',
  'presidente',
  'ceo',
  'cto',
  'cfo',
  'coo',
  'senator',
  'senador',
  'senadora',
  'minister',
  'ministro',
  'ministra',
  'governor',
  'governador',
  'governadora',
  'mayor',
  'prefeito',
  'prefeita',
  'alcalde',
  'judge',
  'juiz',
  'juiza',
  'juez',
  'director',
  'diretor',
  'diretora',
  'founder',
  'fundador',
  'premier',
  'chancellor',
  'chanceler',
  'prime minister',
]);

const REPORTING_VERBS = new Set([
  'said',
  'says',
  'told',
  'announced',
  'stated',
  'wrote',
  'explained',
  'warned',
  'confirmed',
  'disse',
  'afirmou',
  'declarou',
  'anunciou',
  'explicou',
  'alertou',
  'confirmou',
  'escreveu',
  'dijo',
  'afirmo',
  'declaro',
  'anuncio',
  'explico',
  'advirtio',
]);

function isCapitalizedToken(token: string): boolean {
  return /^\p{Lu}[\p{Ll}\p{Lu}\d'-]*$/u.test(token);
}

/**
 * YAKE/RAKE-inspired statistical keyword extraction (PT/EN/ES).
 * Combines term frequency, title presence, capitalization ratio, early position,
 * sentence spread, and RAKE-like phrase degree/frequency scoring.
 */
export function extractAutoTags(
  title: string,
  content: string | null | undefined,
  options: AutoTagOptions = {},
): string[] {
  const maxTags = Math.max(1, Math.min(8, options.maxTags ?? 5));
  const cleanTitle = stripHtml(title);
  const cleanBody = stripHtml(content);

  const combinedSentences = [
    cleanTitle,
    ...cleanBody.split(/(?<=[.!?])\s+|\n+/),
  ].filter((s) => s.trim().length > 0);

  if (combinedSentences.length === 0) return [];

  const termStats = new Map<string, TermStats>();
  const phraseCandidates = new Map<
    string,
    { words: string[]; freq: number; inTitle: boolean; firstSentence: number }
  >();

  let globalPos = 0;

  for (let sIdx = 0; sIdx < combinedSentences.length; sIdx++) {
    const sentence = combinedSentences[sIdx];
    const isTitleSentence = sIdx === 0;
    const rawWords = sentence.match(/[\p{L}\p{N}-]+/gu) ?? [];

    let currentPhrase: string[] = [];

    const addPhraseCandidate = (words: string[]) => {
      const key = words.join(' ');
      const existing = phraseCandidates.get(key);
      if (existing) {
        existing.freq += 1;
        existing.inTitle = existing.inTitle || isTitleSentence;
      } else {
        phraseCandidates.set(key, {
          words: [...words],
          freq: 1,
          inTitle: isTitleSentence,
          firstSentence: sIdx,
        });
      }
    };

    const flushPhrase = () => {
      if (currentPhrase.length === 0) return;
      for (let i = 0; i < currentPhrase.length; i++) {
        // Always record unigrams, plus sliding 2-grams and 3-grams
        addPhraseCandidate([currentPhrase[i]]);
        if (i + 1 < currentPhrase.length) {
          addPhraseCandidate([currentPhrase[i], currentPhrase[i + 1]]);
        }
        if (i + 2 < currentPhrase.length) {
          addPhraseCandidate([
            currentPhrase[i],
            currentPhrase[i + 1],
            currentPhrase[i + 2],
          ]);
        }
      }
      // Update co-occurrence degree for each word in the phrase
      const degreeInc = Math.max(0, currentPhrase.length - 1);
      for (const w of currentPhrase) {
        const stats = termStats.get(w);
        if (stats) stats.degree += degreeInc;
      }
      currentPhrase = [];
    };

    for (let wIdx = 0; wIdx < rawWords.length; wIdx++) {
      const raw = rawWords[wIdx];
      const norm = normalizeWord(raw);
      if (norm.length < 3 || /^\d+$/.test(norm) || isStopword(norm)) {
        flushPhrase();
        globalPos++;
        continue;
      }

      const isCap = isCapitalizedToken(raw) && (wIdx > 0 || isTitleSentence);

      let stats = termStats.get(norm);
      if (!stats) {
        stats = {
          term: norm,
          tf: 0,
          inTitle: 0,
          capCount: 0,
          firstPos: globalPos,
          positions: [],
          sentences: new Set<number>(),
          degree: 1,
        };
        termStats.set(norm, stats);
      }
      stats.tf += 1;
      if (isTitleSentence) stats.inTitle += 1;
      if (isCap) stats.capCount += 1;
      stats.positions.push(globalPos);
      stats.sentences.add(sIdx);

      currentPhrase.push(norm);
      globalPos++;
    }
    flushPhrase();
  }

  if (termStats.size === 0) return [];

  const totalSentences = Math.max(1, combinedSentences.length);
  const wordScores = new Map<string, number>();

  for (const [term, s] of termStats.entries()) {
    const tfScore = Math.log1p(s.tf);
    const titleBoost = s.inTitle > 0 ? 1.8 : 1.0;
    const capRatio = s.capCount / s.tf;
    const capBoost = 1 + 0.6 * capRatio;
    const medianPos = s.positions[Math.floor(s.positions.length / 2)];
    const posScore = 1 / Math.log(3 + medianPos / 5);
    const spreadScore = 1 + 0.35 * (s.sentences.size / totalSentences);
    const rakeSpecificity = Math.min(2.5, (s.degree + s.tf) / s.tf);

    const score =
      tfScore *
      titleBoost *
      capBoost *
      posScore *
      spreadScore *
      (0.7 + 0.3 * rakeSpecificity);
    wordScores.set(term, score);
  }

  const scoredCandidates: { text: string; score: number; words: string[] }[] =
    [];

  for (const [phrase, info] of phraseCandidates.entries()) {
    // Keep single words always, and multi-word phrases if they appear >= 2 times or in title
    if (info.words.length > 1 && info.freq < 2 && !info.inTitle) {
      continue;
    }
    const wordScoreSum = info.words.reduce(
      (sum, w) => sum + (wordScores.get(w) ?? 0),
      0,
    );
    const avgWordScore = wordScoreSum / info.words.length;
    const multiWordBonus =
      info.words.length === 2 ? 1.25 : info.words.length === 3 ? 1.15 : 1.0;
    const freqFactor = 1 + 0.25 * Math.log1p(info.freq);
    const titleFactor = info.inTitle ? 1.25 : 1.0;

    scoredCandidates.push({
      text: phrase,
      words: info.words,
      score: avgWordScore * multiWordBonus * freqFactor * titleFactor,
    });
  }

  scoredCandidates.sort((a, b) => b.score - a.score);

  const selected: string[] = [];
  const coveredUnigrams = new Set<string>();

  for (const cand of scoredCandidates) {
    if (selected.length >= maxTags) break;
    // Skip unigram if already covered by a selected multi-word tag, or vice-versa duplicate
    if (cand.words.length === 1 && coveredUnigrams.has(cand.text)) {
      continue;
    }
    const overlapsExisting = selected.some(
      (existing) =>
        existing.includes(cand.text) || cand.text.includes(existing),
    );
    if (overlapsExisting) continue;

    selected.push(cand.text);
    for (const w of cand.words) coveredUnigrams.add(w);
  }

  return selected;
}

/**
 * Lightweight pattern/lexicon/capitalized-phrase NER (PT/EN/ES).
 * Extracts { text, label: 'PER' | 'ORG' | 'LOC' }.
 */
export function extractEntities(
  title: string,
  content?: string | null,
): ExtractedEntity[] {
  const fullText = `${stripHtml(title)}\n${stripHtml(content)}`.trim();
  if (!fullText) return [];

  const found = new Map<
    string,
    { text: string; label: EntityLabel; count: number }
  >();

  const record = (rawText: string, label: EntityLabel) => {
    const clean = rawText.replace(/^[,;:\s]+|[,;:\s.]+$/g, '').trim();
    if (clean.length < 2) return;
    const norm = normalizeWord(clean);
    if (!norm || NON_CONTENT_NER_WORDS.has(norm) || isStopword(norm)) return;

    const key = `${label}:${norm}`;
    const existing = found.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      found.set(key, { text: clean, label, count: 1 });
    }
  };

  // 1. Honorific / title + Capitalized Name -> PER
  const titleWords = [...PER_TITLES].join('|');
  const perTitleRegex = new RegExp(
    `\\b(?:${titleWords})\\.?\\s+([\\p{Lu}][\\p{Ll}\\p{Lu}'-]+(?:\\s+(?:da|de|do|dos|das|del|e|y|van|von)\\s+|\\s+)[\\p{Lu}][\\p{Ll}\\p{Lu}'-]+(?:\\s+[\\p{Lu}][\\p{Ll}\\p{Lu}'-]+)?)`,
    'gu',
  );
  for (const match of fullText.matchAll(perTitleRegex)) {
    record(match[1], 'PER');
  }

  // 2. Capitalized Name + reporting verb -> PER
  const capName = `([\\p{Lu}][\\p{Ll}'-]+(?:\\s+(?:da|de|do|dos|das|del)\\s+|\\s+)[\\p{Lu}][\\p{Ll}'-]+)`;
  const verbsPattern = [...REPORTING_VERBS].join('|');
  const perVerbRegex = new RegExp(`${capName}\\s+(?:${verbsPattern})\\b`, 'gu');
  for (const match of fullText.matchAll(perVerbRegex)) {
    const candidate = match[1];
    const norm = normalizeWord(candidate);
    if (!LOC_LEXICON.has(norm) && !ORG_LEXICON.has(norm)) {
      record(candidate, 'PER');
    }
  }

  // 3. Explicit ORG patterns with corporate/institutional suffixes (strictly capitalized words, no 'i' flag)
  const orgSuffixes = [...ORG_SUFFIX_WORDS]
    .map((s) => s.replace(/\./g, '\\.'))
    .flatMap((s) => [
      s.charAt(0).toUpperCase() + s.slice(1),
      s.toUpperCase(),
      s,
    ])
    .join('|');
  const orgSuffixRegex = new RegExp(
    `\\b([\\p{Lu}][\\p{L}\\p{N}&'\\.-]+(?:\\s+(?:of|for|de|da|do|del|and|&|e)\\s+[\\p{Lu}][\\p{L}\\p{N}&'\\.-]+|\\s+[\\p{Lu}][\\p{L}\\p{N}&'\\.-]+){0,3}\\s+(?:${orgSuffixes}))\\b\\.?`,
    'gu',
  );
  for (const match of fullText.matchAll(orgSuffixRegex)) {
    const phrase = match[1];
    if (/^\p{Lu}/u.test(phrase)) {
      record(phrase, 'ORG');
    }
  }

  // 4. All-caps acronyms (2-6 letters) -> ORG (excluding titles like CEO/CTO and known LOCs)
  const acronymRegex = /\b([A-Z]{2,6})\b/g;
  for (const match of fullText.matchAll(acronymRegex)) {
    const acr = match[1];
    const norm = normalizeWord(acr);
    if (PER_TITLES.has(norm)) continue;
    if (LOC_LEXICON.has(norm)) {
      record(acr, 'LOC');
    } else if (ORG_LEXICON.has(norm) || acr.length >= 3) {
      if (!NON_CONTENT_NER_WORDS.has(norm)) {
        record(acr, 'ORG');
      }
    }
  }

  // 5. Location prefixes ("City of X", "Estado de Y")
  const locPrefixPatterns = [...LOC_PREFIXES].flatMap((p) => [
    p.charAt(0).toUpperCase() + p.slice(1),
    p,
  ]);
  const locPrefixRegex = new RegExp(
    `\\b(?:${locPrefixPatterns.join('|')})\\s+([\\p{Lu}][\\p{Ll}'-]+(?:\\s+[\\p{Lu}][\\p{Ll}'-]+){0,2})`,
    'gu',
  );
  for (const match of fullText.matchAll(locPrefixRegex)) {
    record(match[1], 'LOC');
  }

  // 6. General capitalized spans (1-4 words) matched against ORG / LOC lexicons or fallback PER
  const capSpanRegex =
    /\b([\p{Lu}][\p{L}'-]+(?:\s+(?:da|de|do|dos|das|del|of)\s+[\p{Lu}][\p{L}'-]+|\s+[\p{Lu}][\p{L}'-]+){0,3})\b/gu;
  for (const match of fullText.matchAll(capSpanRegex)) {
    const span = match[1];
    const norm = normalizeWord(span);
    if (LOC_LEXICON.has(norm)) {
      record(span, 'LOC');
      continue;
    }
    if (ORG_LEXICON.has(norm)) {
      record(span, 'ORG');
      continue;
    }

    // Check individual tokens inside multi-word spans against ORG/LOC lexicons or titles
    const parts = span.split(/\s+/);
    for (const part of parts) {
      const pNorm = normalizeWord(part);
      if (ORG_LEXICON.has(pNorm)) record(part, 'ORG');
      else if (LOC_LEXICON.has(pNorm)) record(part, 'LOC');
    }

    const lastNorm = normalizeWord(parts[parts.length - 1]);
    if (ORG_SUFFIX_WORDS.has(lastNorm) && parts.length >= 2) {
      record(span, 'ORG');
      continue;
    }

    // Strip leading ORG/LOC/PER_TITLE tokens when evaluating remaining multi-word PER span
    const remainingParts = parts.filter((p) => {
      const pNorm = normalizeWord(p);
      return (
        !PER_TITLES.has(pNorm) &&
        !ORG_LEXICON.has(pNorm) &&
        !LOC_LEXICON.has(pNorm)
      );
    });

    if (
      remainingParts.length >= 2 &&
      remainingParts.length <= 3 &&
      remainingParts.every((p) => !NON_CONTENT_NER_WORDS.has(normalizeWord(p)))
    ) {
      const remSpan = remainingParts.join(' ');
      const remNorm = normalizeWord(remSpan);
      if (!found.has(`ORG:${remNorm}`) && !found.has(`LOC:${remNorm}`)) {
        record(remSpan, 'PER');
      }
    }
  }

  // Remove shorter duplicates subsumed by a longer entity of the same label
  const entries = [...found.values()].sort((a, b) => b.count - a.count);
  const filtered: ExtractedEntity[] = [];
  for (const entry of entries) {
    const normEntry = normalizeWord(entry.text);
    const subsumed = entries.some(
      (other) =>
        other !== entry &&
        other.label === entry.label &&
        normalizeWord(other.text).includes(normEntry) &&
        other.text.length > entry.text.length,
    );
    if (!subsumed) {
      filtered.push({ text: entry.text, label: entry.label });
    }
  }

  return filtered;
}
