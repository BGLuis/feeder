import { stripHtml } from './text-utils';

describe('stripHtml', () => {
  it.each([
    ['<p>One</p><p>Two &amp; <b>three</b></p>', 'One\n\nTwo & three'],
    ['a<script src="x">var b;</script>c<STYLE>.d{}</STYLE>e', 'a c e'],
    ['line<br/>break &#65;', 'line\nbreak A'],
    ['a <> b, 1 < 2', 'a <> b, 1 < 2'],
  ])('%j -> %j', (html, text) => {
    expect(stripHtml(html)).toBe(text);
  });

  it.each(['<', '<p', '<script', '<script>'])(
    'stays linear when %j is repeated and never closed',
    (part) => {
      const html = part.repeat((256 * 1024) / part.length);
      const start = performance.now();
      stripHtml(html);
      expect(performance.now() - start).toBeLessThan(300);
    },
  );
});
