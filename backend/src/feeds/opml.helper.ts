import { BadRequestException } from '@nestjs/common';
import { Builder, parseStringPromise } from 'xml2js';
import { hasCostlyDeclarations } from '../common/xml/declarations';

export interface OpmlFeed {
  url: string;
  name?: string;
  tags: string[];
  isPrivate: boolean;
}

interface OutlineNode {
  $?: Record<string, string>;
  outline?: (OutlineNode | string)[];
}

interface OpmlDocument {
  opml?: { body?: (OutlineNode | string)[] };
}

/** What SubscribeDto accepts for one subscription. */
const MAX_TAGS = 50;
/** Still over the limit of SubscribeDto, which counts some emoji as one. */
const TAG_CUT = 200;

/**
 * OPML has no notion of a private feed. Without this marker, importing an
 * exported file would turn a private feed into a shared, public Source.
 */
const FEEDER_NAMESPACE = 'https://github.com/BGLuis/feeder';
const PRIVATE_ATTRIBUTE = 'feeder:private';

export function buildOpml(feeds: OpmlFeed[]): string {
  const outline = feeds.map((feed) => {
    const name = stripIllegalXmlChars(feed.name || feed.url);
    return {
      $: {
        type: 'rss',
        text: name,
        title: name,
        xmlUrl: stripIllegalXmlChars(feed.url),
        category: stripIllegalXmlChars(feed.tags.join(',')),
        ...(feed.isPrivate ? { [PRIVATE_ATTRIBUTE]: 'true' } : {}),
      },
    };
  });

  return new Builder().buildObject({
    opml: {
      $: { version: '2.0', 'xmlns:feeder': FEEDER_NAMESPACE },
      head: { title: 'Feeder subscriptions' },
      body: { outline },
    },
  });
}

/**
 * Lists the feeds of an OPML file, one entry per URL. Other readers repeat a
 * feed under each of its folders, so the tags of the repetitions are merged.
 */
export async function parseOpml(file: Buffer): Promise<OpmlFeed[]> {
  let document: OpmlDocument | null;
  try {
    const xml = new TextDecoder('utf-8', { fatal: true }).decode(file);
    if (hasCostlyDeclarations(xml)) throw new Error('Oversized declarations');
    document = (await parseStringPromise(xml, {
      attrNameProcessors: [(name) => name.toLowerCase()],
    })) as OpmlDocument | null;
  } catch {
    throw new BadRequestException(
      'The file is not valid UTF-8 XML, or has oversized declarations',
    );
  }
  if (document?.opml === undefined) {
    throw new BadRequestException('The file is not an OPML document');
  }

  const feeds = new Map<string, OpmlFeed>();
  const pending = (document.opml.body ?? []).map((node) => ({
    node,
    folderTags: [] as string[],
  }));

  // A growing list instead of recursion: the file decides how deep it nests.
  for (const { node, folderTags } of pending) {
    if (typeof node === 'string') continue;
    const attributes = node.$ ?? {};
    const name = attributes.text?.trim() || attributes.title?.trim();
    let childTags = folderTags;

    if (attributes.xmlurl !== undefined) {
      const url = attributes.xmlurl.trim();
      const known = feeds.get(url);
      feeds.set(url, {
        url,
        name: known?.name ?? name,
        tags: mergeTags(
          known?.tags ?? [],
          folderTags,
          splitTags(attributes.category),
        ),
        isPrivate: known?.isPrivate || attributes[PRIVATE_ATTRIBUTE] === 'true',
      });
    } else if (name) {
      childTags = mergeTags(folderTags, splitTags(name));
    }

    for (const child of node.outline ?? []) {
      pending.push({ node: child, folderTags: childTags });
    }
  }

  return [...feeds.values()];
}

/**
 * Tags are stored comma-separated, so a comma can never be part of one. A tag is
 * validated again for each feed of its folder, so a very long one is cut.
 */
function splitTags(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((tag) => tag.trim().slice(0, TAG_CUT))
    .filter(Boolean);
}

/**
 * One tag over the limit is enough to get the feed rejected. Keeping more would
 * let deep nesting or a much repeated URL pile up tags at quadratic cost.
 */
function mergeTags(...lists: string[][]): string[] {
  return [...new Set(lists.flat())].slice(0, MAX_TAGS + 1);
}

/** The XML builder throws on these, and one odd name would block the export. */
function stripIllegalXmlChars(value: string): string {
  // eslint-disable-next-line no-control-regex
  return value.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]|\p{Cs}/gu, '');
}
