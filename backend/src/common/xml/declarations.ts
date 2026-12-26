// Up to about 1 s of parsing. The usual `<![endif]>` in an article costs about 100.
const MAX_COST = 50_000_000;
const DECLARATION = /<\s*!(?!--|\[CDATA\[|DOCTYPE)/i;

/**
 * The XML tokenizer (sax) reads a `<!…>` declaration again for each of its
 * characters, so it costs the square of its length. Comments, CDATA and
 * attributes are not skipped: one could be made to hide a declaration.
 */
export function hasCostlyDeclarations(xml: string): boolean {
  let cost = 0;
  return xml.split('>').some((part) => {
    const start = part.search(DECLARATION);
    if (start >= 0) cost += (part.length - start) ** 2;
    return cost > MAX_COST;
  });
}
