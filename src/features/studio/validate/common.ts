import type { StudioSource } from '../cache';

/**
 * Building blocks for the Studio validators. AI output is untrusted: every
 * validator rebuilds a clean object field by field from these helpers,
 * dropping unknown fields, capping lengths and counts, and refusing
 * anything structurally wrong. Nothing in validated content is executed.
 */

export type Validated<T> = { ok: true; value: T; warnings: string[] } | { ok: false; errors: string[] };

/** A reference to a page that was really sent with the request. */
export type Citation = { source: string; page: number };

/** Collects problems while a validator walks the input. */
export class Problems {
  readonly errors: string[] = [];
  readonly warnings: string[] = [];
  error(message: string): void {
    if (this.errors.length < 20) this.errors.push(message);
  }
  warn(message: string): void {
    if (!this.warnings.includes(message) && this.warnings.length < 20) this.warnings.push(message);
  }
  result<T>(value: T): Validated<T> {
    return this.errors.length ? { ok: false, errors: this.errors } : { ok: true, value, warnings: this.warnings };
  }
}

export const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Strips control characters (keeps newlines and tabs), trims and caps. */
export function cleanText(v: unknown, max: number): string {
  if (typeof v !== 'string') return '';
  const stripped = v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
  return stripped.length > max ? `${stripped.slice(0, max - 1).trimEnd()}…` : stripped;
}

/** A required string: records an error when it is missing or empty. */
export function requiredText(p: Problems, v: unknown, max: number, what: string): string {
  const s = cleanText(v, max);
  if (!s) p.error(`${what} is missing`);
  return s;
}

/** An array capped at `max` items; anything else becomes []. */
export function list(v: unknown, max: number): unknown[] {
  return Array.isArray(v) ? v.slice(0, max) : [];
}

export function textList(v: unknown, maxItems: number, maxLength: number): string[] {
  return list(v, maxItems)
    .map((s) => cleanText(s, maxLength))
    .filter(Boolean);
}

export function oneOf<T extends string>(allowed: readonly T[], v: unknown, fallback: T): T {
  return typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;
}

export function finite(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

// ---- Citations ----------------------------------------------------------------------------

const normTitle = (t: string) => t.replace(/[[\]]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * The pages that were sent, keyed by normalised title. Citations are only
 * kept when they point at one of these: a model cannot cite a page it was
 * never given.
 */
export type CitableIndex = Map<string, { title: string; pages: Set<number> }>;

export function citableIndex(sources: readonly StudioSource[]): CitableIndex {
  const index: CitableIndex = new Map();
  for (const s of sources) {
    const key = normTitle(s.title);
    const entry = index.get(key) ?? { title: s.title.replace(/[[\]]/g, '').trim(), pages: new Set<number>() };
    if (s.kind === 'document') for (const p of s.pages) entry.pages.add(p + 1);
    else for (const n of s.pageNumbers) entry.pages.add(n);
    index.set(key, entry);
  }
  return index;
}

export function citations(p: Problems, v: unknown, index: CitableIndex, max = 6): Citation[] {
  const out: Citation[] = [];
  for (const raw of list(v, 20)) {
    if (!isObject(raw)) continue;
    const title = cleanText(raw.source, 200);
    const page = finite(raw.page);
    const entry = index.get(normTitle(title));
    if (!entry || page == null || !Number.isInteger(page) || !entry.pages.has(page)) {
      if (title) p.warn('Some citations pointed at pages that were not sent and were removed.');
      continue;
    }
    if (out.some((c) => c.source === entry.title && c.page === page)) continue;
    out.push({ source: entry.title, page });
    if (out.length >= max) break;
  }
  return out;
}

/** "(Signals, p. 4; Signals, p. 7)". */
export function formatCitations(list: readonly Citation[]): string {
  if (!list.length) return '';
  return `(${list.map((c) => `${c.source}, p. ${c.page}`).join('; ')})`;
}

// ---- JSON schema pieces (strict structured output) ---------------------------------------

/** Every object is closed and lists every property as required (strict mode). */
export function obj(properties: Record<string, unknown>): Record<string, unknown> {
  return { type: 'object', additionalProperties: false, required: Object.keys(properties), properties };
}
export const str = { type: 'string' } as const;
export const nullableStr = { type: ['string', 'null'] } as const;
export const num = { type: 'number' } as const;
export const nullableNum = { type: ['number', 'null'] } as const;
export const bool = { type: 'boolean' } as const;
export const arr = (items: unknown) => ({ type: 'array', items });
export const strEnum = (values: readonly string[]) => ({ type: 'string', enum: [...values] });
export const CITATIONS_SCHEMA = arr(obj({ source: str, page: { type: 'integer' } }));
