/**
 * Pulls TeX out of a Markdown string before it reaches `marked`, so the
 * Markdown lexer never sees (and never mangles) `_`, `*`, `\\` or `|` inside a
 * formula. Each formula is replaced by a placeholder made of private-use
 * characters; the renderer swaps the placeholders back for native math.
 *
 * Rules:
 * - Display: `$$...$$` and `\[...\]`. Inline: `$...$` and `\(...\)`.
 * - Inline `$`: no whitespace right after the opening `$` or right before the
 *   closing `$`, the closing `$` is not followed by a digit, and the formula
 *   contains no other unescaped `$`. So `$5 and $10` stays text.
 * - `\$` is a literal dollar (left for marked, which unescapes it).
 * - Code spans and fenced code blocks are copied through untouched.
 * - Formulas never span a blank line.
 * - Streaming: an unclosed `$$`, `\[`, `\(` or code fence at the end of the
 *   text becomes a "raw" segment, rendered as literal text until it closes.
 */

export type MathSegment =
  | { kind: 'inline' | 'display'; tex: string; raw: string }
  /** Literal text shown exactly as written (no Markdown, no math). */
  | { kind: 'raw'; raw: string };

export type MathExtraction = {
  /** Markdown with every formula replaced by a placeholder. */
  source: string;
  segments: MathSegment[];
};

export const PLACEHOLDER_OPEN = '\uE000';
export const PLACEHOLDER_CLOSE = '\uE001';
/** Splits a string into `[text, index, text, index, ..., text]`. */
export const PLACEHOLDER_SPLIT = /\uE000(\d+)\uE001/;
const PLACEHOLDER_GLOBAL = /\uE000(\d+)\uE001/g;
const PLACEHOLDER_CHARS = /[\uE000\uE001]/g;

const FENCE_OPEN = /^(?:[ \t]*>)*[ \t]*(`{3,}|~{3,})/;

export function placeholder(index: number): string {
  return `${PLACEHOLDER_OPEN}${index}${PLACEHOLDER_CLOSE}`;
}

/** Indices of every placeholder in `text`, in order. */
export function placeholderIndices(text: string): number[] {
  const out: number[] = [];
  for (const m of text.matchAll(PLACEHOLDER_GLOBAL)) out.push(Number(m[1]));
  return out;
}

export function stripPlaceholders(text: string): string {
  return text.replace(PLACEHOLDER_GLOBAL, '');
}

/** Replaces placeholders with their original source, e.g. for signatures. */
export function restorePlaceholders(text: string, segments: readonly MathSegment[]): string {
  return text.replace(PLACEHOLDER_GLOBAL, (_, i: string) => segments[Number(i)]?.raw ?? '');
}

const isSpace = (ch: string | undefined) => ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r';
const isDigit = (ch: string | undefined) => ch !== undefined && ch >= '0' && ch <= '9';

/** True if a blank line starts right after the newline at `nl`. */
function blankLineAfter(s: string, nl: number): boolean {
  let k = nl + 1;
  while (k < s.length && (s[k] === ' ' || s[k] === '\t' || s[k] === '\r')) k++;
  return k >= s.length || s[k] === '\n';
}

/**
 * Finds `close` starting at `from`, skipping backslash escapes and never
 * crossing a blank line. Returns -1 when not found, -2 when a blank line was
 * reached first.
 */
function findCloser(s: string, from: number, close: string): number {
  let j = from;
  while (j < s.length) {
    const ch = s[j];
    if (s.startsWith(close, j)) return j;
    if (ch === '\\') {
      j += 2;
      continue;
    }
    if (ch === '\n' && blankLineAfter(s, j)) return -2;
    j++;
  }
  return -1;
}

/** End index (exclusive) of a code span opening at `i`, or -1. */
function codeSpanEnd(s: string, i: number, runLength: number): number {
  let j = i + runLength;
  while (j < s.length) {
    const ch = s[j];
    if (ch === '\n' && blankLineAfter(s, j)) return -1;
    if (ch === '`') {
      let k = j;
      while (k < s.length && s[k] === '`') k++;
      if (k - j === runLength) return k;
      j = k;
      continue;
    }
    j++;
  }
  return -1;
}

/** End index (exclusive) of the fenced block whose opening line starts at `i`. */
function fenceEnd(s: string, i: number, fence: string): number {
  const char = fence[0];
  let lineStart = s.indexOf('\n', i);
  while (lineStart !== -1) {
    lineStart += 1;
    const nl = s.indexOf('\n', lineStart);
    const line = s.slice(lineStart, nl === -1 ? s.length : nl);
    const m = /^(?:[ \t]*>)*[ \t]*(`{3,}|~{3,})[ \t]*\r?$/.exec(line);
    if (m && m[1][0] === char && m[1].length >= fence.length) {
      return nl === -1 ? s.length : nl;
    }
    lineStart = nl;
  }
  return -1;
}

export function extractMath(input: string, streaming = false): MathExtraction {
  // Placeholders are private-use characters; strip any that came in.
  const s = input.replace(PLACEHOLDER_CHARS, '');
  const segments: MathSegment[] = [];
  let out = '';
  let i = 0;
  let atLineStart = true;

  const push = (segment: MathSegment) => {
    segments.push(segment);
    out += placeholder(segments.length - 1);
  };
  const rawTail = () => {
    push({ kind: 'raw', raw: s.slice(i) });
    i = s.length;
  };

  /** Delimited math (`$$`, `\[`, `\(`). Returns false if not matched. */
  const delimited = (open: string, close: string, kind: 'inline' | 'display'): boolean => {
    const start = i + open.length;
    const end = findCloser(s, start, close);
    if (end >= 0) {
      const tex = s.slice(start, end);
      if (tex.trim() !== '') {
        push({ kind, tex: tex.trim(), raw: s.slice(i, end + close.length) });
        i = end + close.length;
        return true;
      }
    } else if (end === -1 && streaming) {
      rawTail();
      return true;
    }
    return false;
  };

  while (i < s.length) {
    if (atLineStart) {
      atLineStart = false;
      const nl = s.indexOf('\n', i);
      const fence = FENCE_OPEN.exec(s.slice(i, nl === -1 ? s.length : nl));
      if (fence) {
        const end = fenceEnd(s, i, fence[1]);
        if (end !== -1) {
          out += s.slice(i, end);
          i = end;
          continue;
        }
        if (streaming) {
          rawTail();
          break;
        }
        // Not streaming: marked treats an unclosed fence as code to the end.
        out += s.slice(i);
        break;
      }
    }

    const ch = s[i];

    if (ch === '\n') {
      out += ch;
      i++;
      atLineStart = true;
      continue;
    }

    if (ch === '\\') {
      const next = s[i + 1];
      if (next === '[' || next === '(') {
        const close = next === '[' ? '\\]' : '\\)';
        if (delimited(`\\${next}`, close, next === '[' ? 'display' : 'inline')) continue;
        // Keep the backslash visible; marked would otherwise eat it.
        push({ kind: 'raw', raw: `\\${next}` });
        i += 2;
        continue;
      }
      // Any other escape (including `\$` and `\\`) passes through to marked.
      out += ch + (next ?? '');
      i += next === undefined ? 1 : 2;
      continue;
    }

    if (ch === '`') {
      let k = i;
      while (k < s.length && s[k] === '`') k++;
      const end = codeSpanEnd(s, i, k - i);
      if (end !== -1) {
        out += s.slice(i, end);
        i = end;
      } else {
        out += s.slice(i, k);
        i = k;
      }
      continue;
    }

    if (ch === '$') {
      if (s[i + 1] === '$') {
        if (delimited('$$', '$$', 'display')) continue;
        out += '$$';
        i += 2;
        continue;
      }
      const end = inlineDollarEnd(s, i);
      if (end !== -1) {
        push({ kind: 'inline', tex: s.slice(i + 1, end), raw: s.slice(i, end + 1) });
        i = end + 1;
        continue;
      }
    }

    out += ch;
    i++;
  }

  return { source: out, segments };
}

/** Index of the closing `$` for an inline formula opening at `i`, or -1. */
function inlineDollarEnd(s: string, i: number): number {
  const first = s[i + 1];
  if (first === undefined || isSpace(first) || first === '$') return -1;
  let j = i + 1;
  while (j < s.length) {
    const ch = s[j];
    if (ch === '\\') {
      j += 2;
      continue;
    }
    if (ch === '\n' && blankLineAfter(s, j)) return -1;
    if (ch === '$') {
      // The first unescaped `$` decides: it closes the formula or nothing does.
      if (isSpace(s[j - 1]) || isDigit(s[j + 1]) || s[j + 1] === '$') return -1;
      return j;
    }
    j++;
  }
  return -1;
}
