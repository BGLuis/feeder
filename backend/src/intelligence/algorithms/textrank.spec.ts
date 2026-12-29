import { segmentSentences, summarizeTextRank } from './textrank';

describe('TextRank Extractive Summarization', () => {
  it('segments PT/EN/ES sentences while preserving abbreviations and decimals', () => {
    const ptText =
      'O Dr. Carlos Silva apresentou o relatório da S.A. em São Paulo. A receita cresceu 12.5% no terceiro trimestre de 2026. Novos investimentos serão anunciados em breve.';
    const sentences = segmentSentences(ptText);

    expect(sentences).toHaveLength(3);
    expect(sentences[0]).toContain('Dr. Carlos Silva');
    expect(sentences[1]).toContain('12.5%');
  });

  it.each(['\uE0010\uE002', '&#57345;0&#57346;'])(
    'does not expand URL placeholders written in the article (%j)',
    (placeholder) => {
      const url = `https://example.com/${'a-'.repeat(1_000)}`;
      const sentences = segmentSentences(
        `Read more at ${url}\n${placeholder} some other words here`,
      );
      expect(sentences).toEqual([
        `Read more at ${url}`,
        '0 some other words here',
      ]);
    },
  );

  it('returns top 3 original sentences in original order with zero hallucination', () => {
    const article = [
      'Global semiconductor manufacturers are expanding fabrication capacity across Europe and North America to prevent future supply chain bottlenecks.',
      'In a minor side note, cafeteria menus at several campuses were updated last Tuesday.',
      'Major foundries announced $40 billion in new semiconductor fabrication equipment and cleanroom facilities over the next four years.',
      'Supply chain analysts say expanded fabrication capacity will stabilize chip prices for automotive and server hardware manufacturers.',
      'Local weather remained sunny throughout the press conference.',
      'Government subsidies in Brussels and Washington accelerated semiconductor fabrication investments across both continents.',
    ].join(' ');

    const summary = summarizeTextRank(article, { maxSentences: 3 });

    expect(summary).toHaveLength(3);
    // Zero hallucination: every returned sentence must appear verbatim in the source text
    for (const s of summary) {
      expect(article).toContain(s);
    }
    // Irrelevant filler sentences should not beat the core semiconductor sentences
    expect(summary.join(' ')).not.toContain('cafeteria menus');
    expect(summary.join(' ')).not.toContain('weather remained sunny');

    // Original narrative order preserved
    const positions = summary.map((s) => article.indexOf(s));
    expect(positions[0]).toBeLessThan(positions[1]);
    expect(positions[1]).toBeLessThan(positions[2]);
  });

  it('works cleanly on Portuguese and Spanish articles', () => {
    const esArticle = [
      'El banco central anunció una nueva política de tasas de interés para controlar la inflación anual.',
      'Los mercados financieros reaccionaron positivamente tras el anuncio de la política monetaria.',
      'Muchos ciudadanos salieron a caminar por el parque durante la tarde del domingo.',
      'Economistas prevén que la nueva política de tasas estabilizará los precios de alimentos y energía.',
      'Además, la política monetaria fortalecerá la moneda frente al dólar en los próximos meses.',
    ].join(' ');

    const summary = summarizeTextRank(esArticle, { maxSentences: 2 });
    expect(summary).toHaveLength(2);
    expect(summary.join(' ')).not.toContain('parque');
    for (const s of summary) {
      expect(esArticle).toContain(s);
    }
  });

  it('handles empty or very short HTML inputs gracefully', () => {
    expect(summarizeTextRank('')).toEqual([]);
    expect(summarizeTextRank('<p>Short notice.</p>')).toEqual([]);
    const single =
      '<p>PostgreSQL 18 delivers major asynchronous I/O gains for heavy workloads.</p>';
    expect(summarizeTextRank(single)).toEqual([
      'PostgreSQL 18 delivers major asynchronous I/O gains for heavy workloads.',
    ]);
  });
});
