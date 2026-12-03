/**
 * @jest-environment node
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vm from 'node:vm';

import {
  buildSandboxHtml,
  SANDBOX_CSP,
  SUPERVISOR_SOURCE,
  WORKER_PRELUDE,
} from '@/features/code/sandbox/page';

describe('sandbox page', () => {
  it('forbids the network, eval and plugins in its CSP', () => {
    const d = Object.fromEntries(
      SANDBOX_CSP.split('; ').map((p) => [p.split(' ')[0], p.split(' ').slice(1)]),
    );
    expect(d['default-src']).toEqual(["'none'"]);
    expect(d['connect-src']).toEqual(["'none'"]);
    expect(d['worker-src']).toEqual(['blob:']);
    expect(d['object-src']).toEqual(["'none'"]);
    expect(d['frame-src']).toEqual(["'none'"]);
    expect(SANDBOX_CSP).not.toMatch(/unsafe-eval|wasm-unsafe-eval|https?:|\*/);
  });

  it('builds one self-contained page with no external resources', () => {
    const html = buildSandboxHtml();
    expect(html).toContain(`content="${SANDBOX_CSP}"`);
    expect(html.match(/<script>/g)).toHaveLength(1);
    expect(html.match(/<\/script>/gi)).toHaveLength(1);
    expect(html).not.toMatch(/\bsrc=|href=|https?:\/\/(?!sandbox\.emerald\.invalid)/);
  });

  it('page and prelude sources parse, and never use eval', () => {
    expect(() => new vm.Script(SUPERVISOR_SOURCE)).not.toThrow();
    expect(() => new vm.Script(WORKER_PRELUDE)).not.toThrow();
    const script = /<script>([\s\S]*)<\/script>/.exec(buildSandboxHtml())![1]!;
    expect(() => new vm.Script(script)).not.toThrow();
    for (const src of [SUPERVISOR_SOURCE, WORKER_PRELUDE, script])
      expect(src).not.toMatch(/\beval\s*\(|new\s+Function\s*\(|\bFunction\s*\(/);
  });

  it('boots against a fake page: posts ready and exposes only receive()', () => {
    const script = /<script>([\s\S]*)<\/script>/.exec(buildSandboxHtml())![1]!;
    const posted: string[] = [];
    const window: Record<string, unknown> = {
      ReactNativeWebView: { postMessage: (s: string) => posted.push(s) },
    };
    window.parent = window;
    const ctx = vm.createContext({ window, Worker: function Worker() {}, URL, Blob, Date, JSON });
    vm.runInContext(script, ctx);
    expect(posted.map((s) => JSON.parse(s))).toEqual([{ type: 'ready', worker: true }]);
    expect(Object.keys(window.__emeraldSandbox as object)).toEqual(['receive']);
    expect(Object.isFrozen(window.__emeraldSandbox)).toBe(true);
  });
});

describe('the app never evaluates code', () => {
  it('no eval or Function constructor anywhere in the Code Lab sources', () => {
    const root = path.join(__dirname, '../../src/features/code');
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (/\.(ts|tsx)$/.test(e.name)) files.push(p);
      }
    };
    walk(root);
    expect(files.length).toBeGreaterThan(5);
    for (const f of files) {
      const src = fs.readFileSync(f, 'utf8');
      expect({
        file: path.basename(f),
        hit: /\beval\s*\(|new\s+Function\s*\(|=\s*Function\s*\(/.exec(src)?.[0] ?? null,
      }).toEqual({ file: path.basename(f), hit: null });
    }
  });
});
