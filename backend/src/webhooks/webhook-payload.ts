import type { Article } from '../feeds/entities/article.entity';

const DEFAULT_TEMPLATE = JSON.stringify({
  event: 'new_article',
  feed: '{{feed.name}}',
  article: {
    title: '{{item.title}}',
    url: '{{item.url}}',
    image: '{{item.imageUrl}}',
  },
});

/** Throws a SyntaxError when the rendered template is not valid JSON. */
export function renderWebhookPayload(
  payloadTemplate: string | null,
  article: Pick<Article, 'title' | 'url' | 'content' | 'imageUrl'>,
  feedName: string,
): any {
  // Every substitution is JSON-string-escaped so scraped values can never
  // break out of their string position or inject structure.
  const esc = (v: string | null | undefined) =>
    JSON.stringify(v ?? '').slice(1, -1);
  const rendered = (payloadTemplate || DEFAULT_TEMPLATE)
    .replace(/\{\{item\.title\}\}/g, esc(article.title))
    .replace(/\{\{item\.url\}\}/g, esc(article.url))
    .replace(/\{\{item\.content\}\}/g, esc(article.content))
    .replace(/\{\{item\.imageUrl\}\}/g, esc(article.imageUrl))
    .replace(/\{\{feed\.name\}\}/g, esc(feedName));

  return JSON.parse(rendered);
}
