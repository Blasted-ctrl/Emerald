import { MAX_SNIPPET_CHARS } from '@/database/repositories/codeSnippets';

import type { CodeLanguage } from './languages';

/**
 * Hands a code block (for example from a tutor answer) to the Code Lab.
 * The code is only placed in the editor; it is not run. The editor shows
 * where it came from and waits for the student to press Run.
 */
export type ImportedCode = { code: string; language: CodeLanguage };

let pending: ImportedCode | null = null;

export function openInCodeEditor(code: string, language: CodeLanguage): void {
  pending = { code: code.slice(0, MAX_SNIPPET_CHARS), language };
  // Loaded on use: rich text renders in places (and tests) that never navigate.
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy load, see above
  const { router } = require('expo-router') as typeof import('expo-router');
  router.push('/lab/code');
}

/** Returns and clears code waiting for the editor. */
export function takeImportedCode(): ImportedCode | null {
  const p = pending;
  pending = null;
  return p;
}
