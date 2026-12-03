/**
 * Minimal typings for the Node built-ins the Code Lab tests use (a separate
 * V8 context, worker threads and a source scan), in the same spirit as
 * tests/backup/node-shims.d.ts. Ambient declarations merge with those.
 */
declare module 'node:vm' {
  export type Context = Record<string, unknown>;
  export function createContext<T extends object>(sandbox?: T): T & Context;
  export function runInContext(
    code: string,
    context: Context,
    options?: { filename?: string },
  ): unknown;
  export class Script {
    constructor(code: string, options?: { filename?: string });
  }
}

declare module 'node:worker_threads' {
  export class Worker {
    constructor(source: string, options: { eval: boolean; workerData: unknown });
    on(event: 'message', listener: (data: unknown) => void): this;
    on(event: 'error', listener: (error: unknown) => void): this;
    on(event: 'exit', listener: (code: number) => void): this;
    terminate(): Promise<number>;
  }
}

declare module 'node:fs' {
  export function readFileSync(path: string, encoding: 'utf8'): string;
  export function readdirSync(
    path: string,
    options: { withFileTypes: true },
  ): { name: string; isDirectory(): boolean }[];
}

declare module 'node:path' {
  export function basename(path: string): string;
}

declare const __dirname: string;
