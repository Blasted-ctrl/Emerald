import { LIMIT_BOUNDS, DEFAULT_LIMITS, MAX_CODE_CHARS } from './protocol';

/**
 * The code sandbox page.
 *
 * Layers, from the outside in:
 *
 * 1. Host. On Android/iOS the page lives in a hidden react-native-webview
 *    with file and content access off, no storage, no cookies and its own
 *    renderer process. On web it lives in an `<iframe sandbox="allow-scripts">`
 *    (opaque origin: no access to the app's DOM, storage or cookies).
 * 2. Page. A Content Security Policy forbids every network fetch
 *    (`connect-src 'none'`, `default-src 'none'`), `eval` and plugins. The
 *    page's own script is only the supervisor below; it never runs user code.
 * 3. Worker. Each run gets a brand-new dedicated Web Worker built from blob
 *    URLs. A prelude runs first and removes networking, storage, nested
 *    workers and the message port from the worker's global scope (own
 *    properties and prototypes), then loads the user's code as a separate
 *    script so nothing the user writes can run before the lockdown.
 * 4. Limits. The supervisor terminates the worker (`Worker.terminate()`, which
 *    stops even an infinite loop) on the time limit, on Stop, or when output
 *    passes its budget. The app keeps its own watchdog on top: if the page
 *    stops answering, the WebView is destroyed and a fresh one is created.
 *
 * The sources below are plain strings because the page is not bundled by
 * Metro (and Hermes cannot print a function's source). Tests evaluate them
 * in Node's `vm` with fake workers and timers.
 */

/** Runs inside the worker before any user code. `cfg` = { limits, userUrl }. */
export const WORKER_PRELUDE = String.raw`function emeraldPrelude(cfg) {
  'use strict';
  var G = self;
  var send = G.postMessage.bind(G);
  var load = G.importScripts.bind(G);
  var later = G.setTimeout.bind(G);
  var cancelLater = G.clearTimeout.bind(G);
  var repeat = G.setInterval.bind(G);
  var cancelRepeat = G.clearInterval.bind(G);
  var listen = G.addEventListener.bind(G);
  var hasOwn = Object.prototype.hasOwnProperty;
  var getProto = Object.getPrototypeOf;
  var define = Object.defineProperty;
  var keysOf = Object.keys;
  var isArray = Array.isArray;
  var P = Promise;
  var then = Promise.prototype.then;
  var limits = cfg.limits;

  // Networking, storage, other threads and the message port: gone.
  var BLOCKED = ['fetch', 'XMLHttpRequest', 'WebSocket', 'WebSocketStream', 'EventSource', 'WebTransport',
    'importScripts', 'indexedDB', 'caches', 'CacheStorage', 'BroadcastChannel', 'Worker', 'SharedWorker',
    'ServiceWorker', 'navigator', 'Notification', 'FileReaderSync', 'webkitRequestFileSystem',
    'webkitRequestFileSystemSync', 'webkitResolveLocalFileSystemURL', 'requestAnimationFrame',
    'cancelAnimationFrame', 'postMessage', 'onmessage', 'onmessageerror', 'close', 'Request', 'Response', 'Headers'];
  function block(name) {
    var o = G;
    for (var depth = 0; o && depth < 12; depth++) {
      if (hasOwn.call(o, name)) {
        try { define(o, name, { value: undefined, writable: false, configurable: false, enumerable: false }); }
        catch (e) { try { delete o[name]; } catch (e2) { /* keep going */ } }
      }
      o = getProto(o);
    }
    try { define(G, name, { value: undefined, writable: false, configurable: false, enumerable: false }); } catch (e) { /* already locked */ }
  }
  for (var b = 0; b < BLOCKED.length; b++) block(BLOCKED[b]);

  // Output, with a budget so a flood of logs cannot pile up messages.
  var chars = 0, lines = 0, over = false, finished = false;
  function countLines(t) { var n = 1; for (var i = 0; i < t.length; i++) if (t.charCodeAt(i) === 10) n++; return n; }
  function emit(stream, text) {
    if (over || finished) return;
    var n = countLines(text);
    var roomLines = limits.outputLines - lines, roomChars = limits.outputChars - chars;
    if (n > roomLines || text.length > roomChars) {
      // Send what still fits, then say the budget is spent. The supervisor applies the same cut
      // and terminates the worker; nothing else (not even "done") is sent after this.
      over = true;
      finished = true;
      var part = n > roomLines ? (roomLines > 0 ? text.split('\n').slice(0, roomLines).join('\n') : '') : text;
      if (part.length > roomChars) part = part.slice(0, Math.max(0, roomChars));
      if (part) send({ k: 'out', s: stream, t: part });
      send({ k: 'limit' });
      return;
    }
    chars += text.length;
    lines += n;
    send({ k: 'out', s: stream, t: text });
  }

  function quote(s) { return "'" + s.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n') + "'"; }
  function keyText(k) { return /^[A-Za-z_$][\w$]*$/.test(k) ? k : quote(k); }
  function fmt(v, top, depth, seen) {
    var t = typeof v;
    if (t === 'string') return top ? v : quote(v);
    if (t === 'number') return v === 0 && 1 / v < 0 ? '-0' : String(v);
    if (t === 'bigint') return String(v) + 'n';
    if (v === null || t === 'undefined' || t === 'boolean') return String(v);
    if (t === 'symbol') return v.toString();
    if (t === 'function') return '[Function' + (v.name ? ': ' + v.name : ' (anonymous)') + ']';
    if (seen.indexOf(v) !== -1) return '[Circular]';
    try {
      if (v instanceof Error) return (v.name || 'Error') + ': ' + v.message;
      if (v instanceof Date) return isNaN(v.getTime()) ? 'Invalid Date' : v.toISOString();
      if (v instanceof RegExp) return String(v);
      if (depth > 3) return isArray(v) ? '[Array]' : '[Object]';
      seen.push(v);
      var parts = [], i, k;
      if (isArray(v)) {
        for (i = 0; i < v.length && i < 100; i++) parts.push(fmt(v[i], false, depth + 1, seen));
        if (v.length > 100) parts.push('... ' + (v.length - 100) + ' more');
        return parts.length ? '[ ' + parts.join(', ') + ' ]' : '[]';
      }
      if (v instanceof Map) {
        v.forEach(function (val, key) { if (parts.length < 100) parts.push(fmt(key, false, depth + 1, seen) + ' => ' + fmt(val, false, depth + 1, seen)); });
        return 'Map(' + v.size + ') {' + (parts.length ? ' ' + parts.join(', ') + ' ' : '') + '}';
      }
      if (v instanceof Set) {
        v.forEach(function (val) { if (parts.length < 100) parts.push(fmt(val, false, depth + 1, seen)); });
        return 'Set(' + v.size + ') {' + (parts.length ? ' ' + parts.join(', ') + ' ' : '') + '}';
      }
      if (v instanceof P) return 'Promise {}';
      if (ArrayBuffer.isView(v) && typeof v.length === 'number') {
        for (i = 0; i < v.length && i < 100; i++) parts.push(fmt(v[i], false, depth + 1, seen));
        return v.constructor.name + '(' + v.length + ') [ ' + parts.join(', ') + ' ]';
      }
      var ks = keysOf(v);
      for (i = 0; i < ks.length && i < 100; i++) { k = ks[i]; parts.push(keyText(k) + ': ' + fmt(v[k], false, depth + 1, seen)); }
      if (ks.length > 100) parts.push('... ' + (ks.length - 100) + ' more');
      var proto = getProto(v);
      var name = proto && proto.constructor && proto.constructor.name !== 'Object' ? proto.constructor.name + ' ' : (proto === null ? '[Object: null prototype] ' : '');
      return name + (parts.length ? '{ ' + parts.join(', ') + ' }' : '{}');
    } catch (e) {
      return '[Unprintable]';
    } finally {
      if (seen[seen.length - 1] === v) seen.pop();
    }
  }
  function line(args) {
    var out = [];
    for (var i = 0; i < args.length; i++) out.push(fmt(args[i], true, 0, []));
    return out.join(' ');
  }
  function writer(stream) { return function () { emit(stream, line(arguments)); }; }
  var counts = {}, timers = {};
  var con = {
    log: writer('out'), info: writer('out'), debug: writer('out'), dir: writer('out'), table: writer('out'),
    warn: writer('err'), error: writer('err'), trace: writer('err'),
    assert: function (ok) { if (!ok) emit('err', 'Assertion failed' + (arguments.length > 1 ? ': ' + line([].slice.call(arguments, 1)) : '')); },
    count: function (label) { var l = label === undefined ? 'default' : String(label); counts[l] = (counts[l] || 0) + 1; emit('out', l + ': ' + counts[l]); },
    time: function (label) { timers[label === undefined ? 'default' : String(label)] = Date.now(); },
    timeEnd: function (label) { var l = label === undefined ? 'default' : String(label); if (l in timers) { emit('out', l + ': ' + (Date.now() - timers[l]) + ' ms'); delete timers[l]; } },
    group: writer('out'), groupEnd: function () {}, clear: function () {}
  };
  define(G, 'console', { value: con, writable: false, configurable: false });

  // Errors, reported with the line in the user's own code when it can be found.
  function lineOf(err) {
    var stack = err && typeof err.stack === 'string' ? err.stack.split('\n') : [];
    for (var i = 0; i < stack.length; i++) {
      if (stack[i].indexOf(cfg.userUrl) === -1) continue;
      var m = /:(\d+):\d+\)?\s*$/.exec(stack[i]);
      if (m) { var n = Number(m[1]) - 1; return n > 0 ? n : undefined; }
    }
    return undefined;
  }
  function describe(err) {
    if (err instanceof Error) return (err.name || 'Error') + ': ' + err.message;
    return 'Uncaught ' + fmt(err, false, 0, []);
  }
  function fail(err) {
    if (finished) return;
    finished = true;
    send({ k: 'error', m: describe(err), l: lineOf(err) });
  }
  listen('unhandledrejection', function (ev) { ev.preventDefault(); fail(ev.reason); });

  // Timers are counted so a run ends when its body and every timer are done.
  var pending = 0, live = {}, bodyDone = false;
  function settle() {
    if (!bodyDone || pending !== 0 || finished) return;
    later(function () {
      if (bodyDone && pending === 0 && !finished) { finished = true; send({ k: 'done' }); }
    }, 0);
  }
  function call(fn, args) { try { fn.apply(undefined, args); } catch (e) { fail(e); } }
  function needFn(fn, name) { if (typeof fn !== 'function') throw new TypeError(name + ' needs a function'); }
  define(G, 'setTimeout', { value: function (fn, ms) {
    needFn(fn, 'setTimeout');
    var args = [].slice.call(arguments, 2);
    pending++;
    var id = later(function () { if (!live[id]) return; delete live[id]; pending--; call(fn, args); settle(); }, ms);
    live[id] = 1;
    return id;
  }, writable: false, configurable: false });
  define(G, 'setInterval', { value: function (fn, ms) {
    needFn(fn, 'setInterval');
    var args = [].slice.call(arguments, 2);
    pending++;
    var id = repeat(function () { call(fn, args); }, ms);
    live[id] = 2;
    return id;
  }, writable: false, configurable: false });
  function clear(id) {
    if (!live[id]) return;
    if (live[id] === 2) cancelRepeat(id); else cancelLater(id);
    delete live[id];
    pending--;
    settle();
  }
  define(G, 'clearTimeout', { value: clear, writable: false, configurable: false });
  define(G, 'clearInterval', { value: clear, writable: false, configurable: false });

  define(G, '__emeraldMain', { value: function (body) {
    var result;
    try { result = body(); } catch (e) { fail(e); return; }
    then.call(P.resolve(result), function () { bodyDone = true; settle(); }, fail);
  }, writable: false, configurable: false });

  // The user's code is a separate script: it is parsed and run only now.
  load(cfg.userUrl);
}`;

/** The page's own script. Never runs user code; only starts and stops workers. */
export const SUPERVISOR_SOURCE = String.raw`function createSupervisor(env) {
  'use strict';
  var BOUNDS = ${JSON.stringify(LIMIT_BOUNDS)};
  var DEFAULTS = ${JSON.stringify(DEFAULT_LIMITS)};
  var MAX_CODE = ${MAX_CODE_CHARS};
  var FLUSH_MS = 50;
  var run = null;

  function clampLimit(v, key) {
    var b = BOUNDS[key];
    return typeof v === 'number' && isFinite(v) ? Math.min(b[1], Math.max(b[0], Math.round(v))) : DEFAULTS[key];
  }
  function lineCount(t) { var n = 1; for (var i = 0; i < t.length; i++) if (t.charCodeAt(i) === 10) n++; return n; }

  function flush(r) {
    if (r.flushTimer !== null) { env.clearTimeout(r.flushTimer); r.flushTimer = null; }
    if (!r.buf.length) return;
    var chunks = r.buf;
    r.buf = [];
    env.post({ type: 'output', runId: r.id, chunks: chunks });
  }
  function scheduleFlush(r) {
    if (r.flushTimer !== null) return;
    r.flushTimer = env.setTimeout(function () { r.flushTimer = null; if (run === r) flush(r); }, FLUSH_MS);
  }

  function finish(r, status, error) {
    if (run !== r) return;
    run = null;
    if (r.timer !== null) env.clearTimeout(r.timer);
    try { if (r.handle) r.handle.terminate(); } catch (e) { /* already gone */ }
    flush(r);
    var msg = { type: 'end', runId: r.id, status: status, durationMs: Math.max(0, env.now() - r.t0), truncated: r.truncated };
    if (error) msg.error = error;
    env.post(msg);
  }

  function addOutput(r, stream, text) {
    if (r.truncated) return;
    var roomChars = r.limits.outputChars - r.chars;
    var roomLines = r.limits.outputLines - r.lines;
    if (roomChars <= 0 || roomLines <= 0) { r.truncated = true; finish(r, 'output-limit'); return; }
    var n = lineCount(text);
    if (n > roomLines) {
      var cut = -1;
      for (var i = 0; i < roomLines; i++) cut = text.indexOf('\n', cut + 1);
      text = text.slice(0, cut);
      r.truncated = true;
    }
    if (text.length > roomChars) { text = text.slice(0, roomChars); r.truncated = true; }
    r.chars += text.length;
    r.lines += lineCount(text);
    r.buf.push({ stream: stream, text: text });
    if (r.truncated) finish(r, 'output-limit');
    else scheduleFlush(r);
  }

  function onWorkerMessage(r, d) {
    if (run !== r || !d || typeof d !== 'object') return;
    if (d.k === 'out' && typeof d.t === 'string') addOutput(r, d.s === 'err' ? 'err' : 'out', d.t);
    else if (d.k === 'limit') { r.truncated = true; finish(r, 'output-limit'); }
    else if (d.k === 'done') finish(r, 'ok');
    else if (d.k === 'error') {
      var err = { message: typeof d.m === 'string' ? d.m.slice(0, 2000) : 'Error' };
      if (typeof d.l === 'number' && d.l > 0) err.line = d.l;
      finish(r, 'error', err);
    }
  }

  function start(cmd) {
    if (run) finish(run, 'cancelled');
    var id = cmd.runId;
    if (typeof id !== 'string' || !id || id.length > 64) return;
    var t0 = env.now();
    if (cmd.language !== 'javascript') {
      env.post({ type: 'end', runId: id, status: 'unavailable', error: { message: 'This language cannot run in the sandbox.' }, durationMs: 0, truncated: false });
      return;
    }
    if (typeof cmd.code !== 'string' || cmd.code.length > MAX_CODE) {
      env.post({ type: 'end', runId: id, status: 'error', error: { message: 'The program is too long to run.' }, durationMs: 0, truncated: false });
      return;
    }
    var l = cmd.limits || {};
    var limits = { timeMs: clampLimit(l.timeMs, 'timeMs'), outputChars: clampLimit(l.outputChars, 'outputChars'), outputLines: clampLimit(l.outputLines, 'outputLines') };
    var r = { id: id, limits: limits, t0: t0, chars: 0, lines: 0, truncated: false, buf: [], flushTimer: null, timer: null, handle: null };
    run = r;
    env.post({ type: 'started', runId: id });
    try {
      r.handle = env.createWorker(cmd.code, limits, {
        message: function (d) { onWorkerMessage(r, d); },
        error: function (message, line) {
          if (run !== r) return;
          var err = { message: typeof message === 'string' && message ? message.slice(0, 2000) : 'The program could not run.' };
          if (typeof line === 'number' && line > 0) err.line = line;
          finish(r, 'error', err);
        }
      });
    } catch (e) {
      finish(r, 'unavailable', { message: 'This device could not start an isolated worker, so the code was not run.' });
      return;
    }
    r.timer = env.setTimeout(function () { r.timer = null; finish(r, 'timeout'); }, limits.timeMs);
  }

  function receive(raw) {
    var cmd = raw;
    if (typeof raw === 'string') { try { cmd = JSON.parse(raw); } catch (e) { return; } }
    if (!cmd || typeof cmd !== 'object') return;
    if (cmd.type === 'run') start(cmd);
    else if (cmd.type === 'stop' && run && run.id === cmd.runId) finish(run, 'cancelled');
  }

  return { receive: receive, busy: function () { return run !== null; } };
}`;

/** Wires the supervisor to the real page: blob workers, the message channel and the ready signal. */
const BOOT_SOURCE = String.raw`(function () {
  'use strict';
  var PRELUDE = PRELUDE_JSON;
  var native = !!(window.ReactNativeWebView && window.ReactNativeWebView.postMessage);
  function post(o) {
    var s = JSON.stringify(o);
    if (native) window.ReactNativeWebView.postMessage(s);
    else if (window.parent && window.parent !== window) window.parent.postMessage(s, '*');
  }
  function blobUrl(src) { return URL.createObjectURL(new Blob([src], { type: 'text/javascript' })); }
  function createWorker(code, limits, on) {
    if (typeof Worker !== 'function') throw new Error('no worker');
    var userUrl = blobUrl('__emeraldMain(async function () {\n' + code + '\n});');
    var preludeUrl = blobUrl(PRELUDE + '\nemeraldPrelude(' + JSON.stringify({ limits: limits, userUrl: userUrl }) + ');');
    var w;
    try { w = new Worker(preludeUrl); } catch (e) { URL.revokeObjectURL(userUrl); URL.revokeObjectURL(preludeUrl); throw e; }
    w.onmessage = function (e) { on.message(e.data); };
    w.onmessageerror = function () { on.error('A message from the program could not be read.'); };
    w.onerror = function (e) {
      e.preventDefault();
      var line = e.filename === userUrl && e.lineno > 1 ? e.lineno - 1 : undefined;
      on.error(e.message, line);
    };
    return {
      terminate: function () {
        w.onmessage = null; w.onerror = null;
        w.terminate();
        URL.revokeObjectURL(userUrl); URL.revokeObjectURL(preludeUrl);
      }
    };
  }
  var sup = createSupervisor({
    post: post,
    createWorker: createWorker,
    setTimeout: function (f, ms) { return window.setTimeout(f, ms); },
    clearTimeout: function (id) { window.clearTimeout(id); },
    now: function () { return Date.now(); }
  });
  Object.defineProperty(window, '__emeraldSandbox', { value: Object.freeze({ receive: sup.receive }), writable: false, configurable: false });
  if (!native) {
    window.addEventListener('message', function (e) { if (e.source === window.parent) sup.receive(e.data); });
  }
  post({ type: 'ready', worker: typeof Worker === 'function' });
})();`;

/** Nothing may be fetched; only the inline page script and blob workers may run. No eval. */
export const SANDBOX_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline' blob:",
  'worker-src blob:',
  'child-src blob:',
  "connect-src 'none'",
  "img-src 'none'",
  "style-src 'unsafe-inline'",
  "font-src 'none'",
  "media-src 'none'",
  "object-src 'none'",
  "frame-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
].join('; ');

/** Base URL for the native WebView: a reserved, unresolvable name gives the page a real (not opaque) origin. */
export const SANDBOX_BASE_URL = 'https://sandbox.emerald.invalid/';

/** Escapes text for a JS string literal inside an HTML script element. */
function scriptLiteral(s: string): string {
  return JSON.stringify(s)
    .replace(/</g, '\\u003c')
    .replace(/[\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16)}`);
}

export function buildSandboxHtml(): string {
  const boot = BOOT_SOURCE.replace('PRELUDE_JSON', () => scriptLiteral(WORKER_PRELUDE));
  const script = `${SUPERVISOR_SOURCE}\n${boot}`.replace(/<\/script/gi, '<\\/script');
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${SANDBOX_CSP}"><meta name="referrer" content="no-referrer"><title>sandbox</title></head><body><script>${script}</script></body></html>`;
}
