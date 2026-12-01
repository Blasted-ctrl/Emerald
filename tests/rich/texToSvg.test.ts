/**
 * @jest-environment node
 */
import {
  colorizeSvg,
  EX_TO_FONT_SIZE,
  exToPoints,
  parseMathJaxSvg,
  texToSvg,
} from '@/components/rich/texToSvg';

describe('texToSvg', () => {
  it('renders \\frac{a}{b} to a self-contained SVG with ex sizes', () => {
    const result = texToSvg('\\frac{a}{b}', false);
    expect(result).not.toBeNull();
    expect(result!.svg.startsWith('<svg')).toBe(true);
    expect(result!.svg).toContain('viewBox=');
    expect(result!.svg).toContain('<path');
    expect(result!.svg).not.toContain('<use');
    expect(result!.widthEx).toBeGreaterThan(0);
    expect(result!.heightEx).toBeGreaterThan(0);
    expect(result!.depthEx).toBeGreaterThan(0);
  });

  it('renders a display integral', () => {
    const result = texToSvg('\\int_0^\\infty e^{-st} f(t)\\,dt', true);
    expect(result).not.toBeNull();
    expect(result!.svg).toMatch(/^<svg[^>]*viewBox="[^"]+"/);
    expect(result!.widthEx).toBeGreaterThan(5);
    expect(result!.heightEx).toBeGreaterThan(2);
  });

  it('caches by (tex, display)', () => {
    const a = texToSvg('x+y', false);
    expect(texToSvg('x+y', false)).toBe(a);
    expect(texToSvg('x+y', true)).not.toBe(a);
  });

  it('returns null (no throw) for invalid TeX', () => {
    expect(() => texToSvg('\\frac{a}', false)).not.toThrow();
    expect(texToSvg('\\frac{a}', false)).toBeNull();
    expect(texToSvg('\\begin{matrix} a', true)).toBeNull();
    expect(texToSvg('', false)).toBeNull();
  });

  it('keeps \\tag usable by rendering it inline', () => {
    const result = texToSvg('E = mc^2 \\tag{1}', true);
    expect(result).not.toBeNull();
    expect(result!.widthEx).toBeGreaterThan(0);
  });

  it('substitutes the theme colour for currentColor', () => {
    const result = texToSvg('a', false)!;
    expect(result.svg).toContain('currentColor');
    const colored = colorizeSvg(result.svg, '#E6EDF3');
    expect(colored).not.toContain('currentColor');
    expect(colored).toContain('#E6EDF3');
  });

  it('converts ex to points', () => {
    expect(EX_TO_FONT_SIZE).toBeCloseTo(0.45);
    expect(exToPoints(2, 15)).toBeCloseTo(13.5);
  });

  it('rejects SVGs without ex sizing', () => {
    expect(parseMathJaxSvg('<svg width="100%" height="2ex"></svg>')).toBeNull();
    expect(parseMathJaxSvg('not svg')).toBeNull();
  });
});
