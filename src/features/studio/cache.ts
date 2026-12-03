import type { MaterialItem } from '@/services/ai/material';

import type { StudioKind } from './kinds';
import { MAX_TOPIC, normalizeSettings, normalizeText, settingsForKind, type StudioSettings } from './settings';

/**
 * Cache keys for Studio outputs.
 *
 * An output is reused when the same kind, topic, settings, sources (and the
 * same version of any notebook page in them) and linked concept are asked
 * for again with the same prompt version. The key is a hash of a canonical
 * JSON form of those inputs, so field order, whitespace and page order make
 * no difference. The prompt version is stored next to the hash rather than
 * in it, so an output made with an older prompt can be found and flagged as
 * out of date instead of silently missed.
 */

/** Studio sources: PDF pages and notebook pages (photos are never stored, so never cached). */
export type StudioSource = Extract<MaterialItem, { kind: 'document' } | { kind: 'notebook' }>;

export type StudioInputs = {
  kind: StudioKind;
  topic: string;
  settings: StudioSettings;
  sources: readonly StudioSource[];
  conceptId: string | null;
};

/** When each referenced notebook page last changed (page id → updated_at). */
export type PageVersions = ReadonlyMap<string, number>;

/** Keeps document and notebook references only, with pages de-duplicated and sorted. */
export function storableSources(items: readonly MaterialItem[]): StudioSource[] {
  const out: StudioSource[] = [];
  for (const it of items) {
    if (it.kind === 'document') {
      const pages = [...new Set(it.pages.filter((p) => Number.isInteger(p) && p >= 0))].sort((a, b) => a - b);
      if (pages.length) out.push({ kind: 'document', documentId: it.documentId, title: it.title, pages });
    } else if (it.kind === 'notebook') {
      const pairs = it.pageIds.map((id, i) => ({ id, n: it.pageNumbers[i] ?? i + 1 })).sort((a, b) => a.n - b.n);
      const seen = new Set<string>();
      const unique = pairs.filter((p) => (seen.has(p.id) ? false : (seen.add(p.id), true)));
      if (unique.length) out.push({ kind: 'notebook', notebookId: it.notebookId, title: it.title, pageIds: unique.map((p) => p.id), pageNumbers: unique.map((p) => p.n) });
    }
  }
  return out;
}

/** JSON with object keys sorted at every level, so equal values give equal strings. */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value ?? null);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(',')}}`;
}

/**
 * 64-bit FNV-1a over UTF-16 code units, as 16 hex characters. Not a security
 * hash: it only has to tell different inputs apart for a local cache.
 */
export function hashString(text: string): string {
  // Two 32-bit halves of the 64-bit state, multiplied by the FNV prime 0x100000001b3.
  let hi = 0xcbf29ce4;
  let lo = 0x84222325;
  for (let i = 0; i < text.length; i++) {
    // XOR yields a signed 32-bit value; bring it back to unsigned before multiplying.
    lo = (lo ^ text.charCodeAt(i)) >>> 0;
    // (hi, lo) * 0x1b3 + ((lo << 8) as the 2^40 part of the prime)
    const loMul = lo * 0x1b3;
    const carry = Math.floor(loMul / 0x100000000);
    const newLo = loMul >>> 0;
    const newHi = (hi * 0x1b3 + carry + ((lo << 8) >>> 0)) >>> 0;
    hi = newHi;
    lo = newLo;
  }
  return hi.toString(16).padStart(8, '0') + lo.toString(16).padStart(8, '0');
}

/** The canonical object behind the cache key. */
export function canonicalInputs(inputs: StudioInputs, pageVersions: PageVersions = new Map()): Record<string, unknown> {
  const settings = normalizeSettings(inputs.settings);
  return {
    kind: inputs.kind,
    topic: normalizeText(inputs.topic, MAX_TOPIC).toLowerCase(),
    settings: settingsForKind(inputs.kind, settings),
    concept: inputs.conceptId ?? null,
    sources: storableSources(inputs.sources)
      .map((s) =>
        s.kind === 'document'
          ? { d: s.documentId, p: s.pages }
          : { n: s.notebookId, p: s.pageIds.map((id) => `${id}@${pageVersions.get(id) ?? 0}`).sort() },
      )
      .sort((a, b) => stableStringify(a).localeCompare(stableStringify(b))),
  };
}

export function inputsHash(inputs: StudioInputs, pageVersions?: PageVersions): string {
  return hashString(stableStringify(canonicalInputs(inputs, pageVersions)));
}

export type Freshness =
  | { state: 'fresh' }
  | { state: 'prompt'; reason: string }
  | { state: 'sources'; reason: string }
  | { state: 'missing'; reason: string };

/**
 * Whether a stored output still matches its inputs: the prompt version it
 * was made with, and the current hash of its inputs (which changes when a
 * notebook page it used was edited).
 */
export function freshness(stored: { inputsHash: string; promptVersion: string }, current: { inputsHash: string; promptVersion: string; missingSources?: number }): Freshness {
  if (current.missingSources) {
    return { state: 'missing', reason: `${current.missingSources === 1 ? 'A source it used was' : `${current.missingSources} sources it used were`} deleted. Regenerating uses what is left.` };
  }
  if (stored.inputsHash !== current.inputsHash) return { state: 'sources', reason: 'Notebook pages it used have changed since it was made.' };
  if (stored.promptVersion !== current.promptVersion) return { state: 'prompt', reason: 'Made with an older version of the Studio instructions.' };
  return { state: 'fresh' };
}
