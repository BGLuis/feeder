import { extractAutoTags, extractEntities } from './yake-ner';

describe('YAKE/RAKE AutoTags & Lightweight NER', () => {
  describe('extractAutoTags', () => {
    it('extracts top 3-5 statistical keywords while filtering EN/PT/ES stopwords', () => {
      const title =
        'Kubernetes Security Vulnerability Discovered in Ingress Controller';
      const content =
        'Engineers reported a critical security vulnerability in the Kubernetes Ingress Controller. ' +
        'Organizations running Kubernetes clusters in production should patch the ingress controller immediately. ' +
        'The security team released patches and mitigation guidance for cluster administrators.';

      const tags = extractAutoTags(title, content, { maxTags: 5 });

      expect(tags.length).toBeGreaterThanOrEqual(3);
      expect(tags.length).toBeLessThanOrEqual(5);
      const joined = tags.join(' ');
      expect(joined).toContain('kubernetes');
      expect(joined).toMatch(/security|ingress|controller|vulnerability/);
      expect(tags).not.toContain('the');
      expect(tags).not.toContain('should');
    });

    it('supports Portuguese texts and filters Portuguese stopwords', () => {
      const title =
        'Petrobras anuncia investimento bilionário em energia solar no Brasil';
      const content =
        'A Petrobras confirmou que o investimento em energia solar no Nordeste brasileiro começa neste semestre. ' +
        'O projeto de energia solar deve gerar milhares de empregos e ampliar a matriz renovável.';

      const tags = extractAutoTags(title, content, { maxTags: 4 });
      expect(tags.length).toBeGreaterThanOrEqual(3);
      expect(tags.join(' ')).toMatch(/energia solar|petrobras|investimento/);
      expect(tags).not.toContain('para');
      expect(tags).not.toContain('neste');
    });
  });

  describe('extractEntities', () => {
    it('extracts PER, ORG, and LOC entities accurately', () => {
      const title = 'OpenAI CEO Sam Altman meets President Lula in Brasília';
      const content =
        'During a summit in São Paulo and Brasília, Dr. Elena Vance from Stanford University joined Google Inc. executives. ' +
        'Sam Altman said artificial intelligence infrastructure in Brazil will expand rapidly.';

      const entities = extractEntities(title, content);

      expect(entities).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            label: 'ORG',
            text: expect.stringMatching(/OpenAI/i),
          }),
          expect.objectContaining({
            label: 'ORG',
            text: expect.stringMatching(/Google/i),
          }),
          expect.objectContaining({
            label: 'LOC',
            text: expect.stringMatching(/Brasília|Brazil|São Paulo/i),
          }),
          expect.objectContaining({
            label: 'PER',
            text: expect.stringMatching(/Sam Altman|Elena Vance/i),
          }),
        ]),
      );
    });

    it('classifies corporate suffixes and acronyms as ORG and known places as LOC', () => {
      const title =
        'Anatel and NASA collaborate on satellite spectrum in Portugal';
      const content =
        'Acme Technologies Corp. partnered with European Space Agency in Lisbon to test low-orbit relays.';

      const entities = extractEntities(title, content);
      const orgs = entities.filter((e) => e.label === 'ORG').map((e) => e.text);
      const locs = entities.filter((e) => e.label === 'LOC').map((e) => e.text);

      expect(orgs.some((t) => /NASA/i.test(t))).toBe(true);
      expect(orgs.some((t) => /Anatel/i.test(t))).toBe(true);
      expect(orgs.some((t) => /Acme Technologies Corp/i.test(t))).toBe(true);
      expect(locs.some((t) => /Portugal|Lisbon/i.test(t))).toBe(true);
    });
  });
});
