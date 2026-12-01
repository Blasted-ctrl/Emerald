import { Lexer, type Token } from 'marked';

import { extractMath, placeholder, restorePlaceholders, type MathSegment } from './mathExtract';

export type RichBlock = {
  token: Token;
  /**
   * The block's source with formulas restored. Equal signatures render the
   * same, so blocks that did not change between streaming chunks skip render.
   */
  sig: string;
};

export type RichDoc = {
  blocks: RichBlock[];
  segments: MathSegment[];
};

const CACHE_LIMIT = 200;
const cache = new Map<string, RichDoc>();

function plainDoc(text: string): RichDoc {
  const segments: MathSegment[] = [{ kind: 'raw', raw: text }];
  const ph = placeholder(0);
  const token = {
    type: 'paragraph',
    raw: text,
    text: ph,
    tokens: [{ type: 'text', raw: ph, text: ph, escaped: false }],
  } as Token;
  return { blocks: [{ token, sig: text }], segments };
}

/** Markdown + TeX -> block tokens. Memoised by text; never throws. */
export function parseRich(text: string, streaming = false): RichDoc {
  const key = (streaming ? 's' : 'f') + text;
  const hit = cache.get(key);
  if (hit) {
    // Refresh recency.
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }

  let doc: RichDoc;
  try {
    const { source, segments } = extractMath(text, streaming);
    const tokens = new Lexer({ gfm: true, breaks: false }).lex(source);
    const blocks: RichBlock[] = [];
    for (const token of tokens) {
      if (token.type === 'space' || token.type === 'def') continue;
      blocks.push({ token, sig: `${token.type}:${restorePlaceholders(token.raw, segments)}` });
    }
    doc = { blocks, segments };
  } catch {
    doc = plainDoc(text);
  }

  if (cache.size >= CACHE_LIMIT) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, doc);
  return doc;
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  times: '×',
  divide: '÷',
  plusmn: '±',
  deg: '°',
  copy: '©',
  rarr: '→',
  larr: '←',
};

/** marked keeps entities verbatim in text tokens (HTML would decode them). */
export function decodeEntities(text: string): string {
  if (!text.includes('&')) return text;
  return text.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (match, body: string) => {
    if (body[0] === '#') {
      const code =
        body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    }
    return NAMED_ENTITIES[body.toLowerCase()] ?? match;
  });
}
