/**
 * Languages the Code Lab edits. Every language gets highlighting and indent
 * handling; only languages with an offline, isolated runtime can be run.
 */
export const CODE_LANGUAGES = ['javascript', 'python'] as const;
export type CodeLanguage = (typeof CODE_LANGUAGES)[number];

export type LanguageInfo = {
  label: string;
  /** Spaces inserted by the indent key. */
  indent: number;
  /** Line comment marker. */
  comment: string;
  /** Can run offline in the sandbox. */
  runnable: boolean;
  /** Shown instead of a Run button when the language cannot run. */
  unavailableReason?: string;
  starter: string;
};

export const LANGUAGES: Record<CodeLanguage, LanguageInfo> = {
  javascript: {
    label: 'JavaScript',
    indent: 2,
    comment: '//',
    runnable: true,
    starter:
      "// Runs in an isolated sandbox with no network.\nconst xs = [5, 3, 8, 1];\nconsole.log('sorted', [...xs].sort((a, b) => a - b));\n",
  },
  python: {
    label: 'Python',
    indent: 4,
    comment: '#',
    runnable: false,
    unavailableReason:
      'Python cannot run on this device yet. It needs the Pyodide runtime (about 10 MB and more for its standard library), which is not bundled, and loading it from the internet would break offline use and the no-network sandbox. You can still write, highlight and save Python here.',
    starter:
      '# Python is saved and highlighted, not run, on this device.\ndef fib(n):\n    a, b = 0, 1\n    for _ in range(n):\n        a, b = b, a + b\n    return a\n\nprint([fib(i) for i in range(10)])\n',
  },
};

export function isCodeLanguage(x: unknown): x is CodeLanguage {
  return typeof x === 'string' && (CODE_LANGUAGES as readonly string[]).includes(x);
}

const ALIASES: Record<string, CodeLanguage> = {
  js: 'javascript',
  javascript: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  node: 'javascript',
  jsx: 'javascript',
  py: 'python',
  python: 'python',
  python3: 'python',
  py3: 'python',
};

/** Maps a Markdown fence language (```js, ```python3 ...) to an editor language. */
export function languageFromFence(lang: string | null | undefined): CodeLanguage | null {
  if (!lang) return null;
  return ALIASES[lang.trim().toLowerCase()] ?? null;
}
