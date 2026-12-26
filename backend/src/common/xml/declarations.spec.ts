import { hasCostlyDeclarations } from './declarations';

const long = 'a'.repeat(10_000);

describe('hasCostlyDeclarations', () => {
  it.each([
    ['one long declaration', `<r><!${long}></r>`],
    ['one that never ends', `<r><!${long}`],
    ['spaces before the mark', `<r>< \n!${long}></r>`],
    ['many short ones', `<r>${`<!${'a'.repeat(300)}>`.repeat(1_000)}</r>`],
    ['one after a comment opener in an attribute', `<r a="<!--"/><!${long}>`],
  ])('is true for %s', (_name, xml) => {
    expect(hasCostlyDeclarations(xml)).toBe(true);
  });

  it.each([
    ['a comment', `<r><!--${long}--></r>`],
    ['CDATA', `<r><![CDATA[${long}]]></r>`],
    ['a doctype', `<!doctype r "${long}"><r/>`],
    ['text', `<r>${long}</r>`],
    [
      'conditional comments in many articles',
      '<![if !mso]>x<![endif]>'.repeat(50_000),
    ],
  ])('is false for %s', (_name, xml) => {
    expect(hasCostlyDeclarations(xml)).toBe(false);
  });
});
