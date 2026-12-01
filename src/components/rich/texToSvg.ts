/**
 * TeX -> self-contained SVG string via mathjax-full, entirely in JS (no
 * WebView). MathJax is loaded lazily on the first formula so screens without
 * math never pay for it.
 */
import type { LiteElement } from 'mathjax-full/js/adaptors/lite/Element.js';

/**
 * Points per ex, as a fraction of the font size. MathJax reports sizes in ex;
 * the TeX x-height is ~0.43em and Inter's is ~0.55em, 0.45 sits between so
 * formulas read at the same visual size as the surrounding text.
 */
export const EX_TO_FONT_SIZE = 0.45;

export function exToPoints(ex: number, fontSize: number): number {
  return ex * EX_TO_FONT_SIZE * fontSize;
}

export type TexSvg = {
  /** Root `<svg>` with only `viewBox` sizing; still uses `currentColor`. */
  svg: string;
  widthEx: number;
  heightEx: number;
  /** Distance the formula extends below the text baseline, in ex (>= 0). */
  depthEx: number;
};

export const TEX_PACKAGES = ['base', 'ams', 'newcommand', 'noerrors', 'noundefined'];

type Converter = (tex: string, display: boolean) => string;

let converter: Converter | null = null;
let initFailed = false;

/**
 * mathjax-full/js/components/version.js reads the version with
 * `eval('require')(path.resolve(__dirname, ...))` unless a global
 * `PACKAGE_VERSION` exists. Under Metro/Hermes there is no global `require`
 * or `__dirname`, so define the global first.
 */
const MATHJAX_VERSION = '3.2.1';

/* eslint-disable @typescript-eslint/no-require-imports -- lazy load: MathJax is large */
function createConverter(): Converter {
  const g = globalThis as { PACKAGE_VERSION?: string };
  if (g.PACKAGE_VERSION === undefined) g.PACKAGE_VERSION = MATHJAX_VERSION;

  const { mathjax } = require('mathjax-full/js/mathjax.js') as typeof import('mathjax-full/js/mathjax.js');
  const { TeX } = require('mathjax-full/js/input/tex.js') as typeof import('mathjax-full/js/input/tex.js');
  const { SVG } = require('mathjax-full/js/output/svg.js') as typeof import('mathjax-full/js/output/svg.js');
  const { liteAdaptor } =
    require('mathjax-full/js/adaptors/liteAdaptor.js') as typeof import('mathjax-full/js/adaptors/liteAdaptor.js');
  const { RegisterHTMLHandler } =
    require('mathjax-full/js/handlers/html.js') as typeof import('mathjax-full/js/handlers/html.js');
  // Importing a package's configuration registers it by name.
  require('mathjax-full/js/input/tex/base/BaseConfiguration.js');
  require('mathjax-full/js/input/tex/ams/AmsConfiguration.js');
  require('mathjax-full/js/input/tex/newcommand/NewcommandConfiguration.js');
  require('mathjax-full/js/input/tex/noerrors/NoErrorsConfiguration.js');
  require('mathjax-full/js/input/tex/noundefined/NoUndefinedConfiguration.js');

  const adaptor = liteAdaptor();
  RegisterHTMLHandler(adaptor);
  const input = new TeX({
    packages: TEX_PACKAGES,
    // Undefined macros render as their name in the text colour, not red.
    noundefined: { color: '', background: '', size: '' },
  });
  const output = new SVG({ fontCache: 'none' });
  const doc = mathjax.document('', { InputJax: input, OutputJax: output });

  return (tex, display) => {
    const node = doc.convert(tex, { display, em: 16, ex: 8, containerWidth: 80 * 16 }) as LiteElement;
    return adaptor.innerHTML(node);
  };
}
/* eslint-enable @typescript-eslint/no-require-imports */

function getConverter(): Converter | null {
  if (converter || initFailed) return converter;
  try {
    converter = createConverter();
  } catch (error) {
    initFailed = true;
    console.warn('[rich] MathJax failed to load', error);
  }
  return converter;
}

const MAX_TEX_LENGTH = 4000;
const CACHE_LIMIT = 400;
const cache = new Map<string, TexSvg | null>();

/** `\tag{x}` makes MathJax emit a 100%-wide SVG; show the tag inline instead. */
function normaliseTex(tex: string): string {
  return tex
    .replace(/\\tag\*?\{([^{}]*)\}/g, '\\qquad\\text{($1)}')
    .replace(/\\label\{[^{}]*\}/g, '')
    .replace(/\\(?:nonumber|notag)\b/g, '');
}

function attr(tag: string, name: string): string | undefined {
  return new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
}

/** Parses MathJax's root tag, strips sizing/metadata. Null if unusable. */
export function parseMathJaxSvg(raw: string): TexSvg | null {
  if (raw.includes('data-mjx-error')) return null;
  const root = /^<svg\b[^>]*>/.exec(raw);
  if (!root) return null;
  const tag = root[0];
  const exValue = (value: string | undefined) =>
    value && /^[\d.]+ex$/.test(value) ? parseFloat(value) : NaN;
  const widthEx = exValue(attr(tag, 'width'));
  const heightEx = exValue(attr(tag, 'height'));
  const viewBox = attr(tag, 'viewBox');
  if (!viewBox || !(widthEx > 0) || !(heightEx > 0)) return null;
  const align = /vertical-align:\s*(-?[\d.]+)ex/.exec(attr(tag, 'style') ?? '');
  const depthEx = align ? Math.max(0, -parseFloat(align[1])) : 0;

  const cleanRoot = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}">`;
  const body = raw
    .slice(tag.length)
    .replace(/\s(?:data-[\w-]+|role|focusable|aria-hidden)="[^"]*"/g, '');
  return { svg: cleanRoot + body, widthEx, heightEx, depthEx };
}

/**
 * Converts TeX to an SVG description. Returns null (never throws) when the
 * TeX is invalid or MathJax is unavailable; callers show the raw TeX instead.
 */
export function texToSvg(tex: string, display: boolean): TexSvg | null {
  const key = (display ? 'D' : 'I') + tex;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;

  let result: TexSvg | null = null;
  if (tex.trim() !== '' && tex.length <= MAX_TEX_LENGTH) {
    const convert = getConverter();
    if (convert) {
      try {
        result = parseMathJaxSvg(convert(normaliseTex(tex), display));
      } catch {
        result = null;
      }
    }
  }

  if (cache.size >= CACHE_LIMIT) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, result);
  return result;
}

/** Substitutes the theme colour for MathJax's `currentColor`. */
export function colorizeSvg(svg: string, color: string): string {
  return svg.replace(/currentColor/g, color);
}

/** For tests. */
export function clearTexCache(): void {
  cache.clear();
}
