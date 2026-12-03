import { ACCENTS, darkPaletteFor, lightPaletteFor } from '@/theme/colors';
import type { AccentId } from '@/types/models';

function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
}

function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
}

describe('accent contrast', () => {
  for (const id of Object.keys(ACCENTS) as AccentId[]) {
    it(`${id}: button text and accent ink meet 4.5:1`, () => {
      const light = lightPaletteFor(id);
      const dark = darkPaletteFor(id);
      expect(contrast(light.onPrimary, light.primary)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(light.accent, light.surface)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(dark.onPrimary, dark.primary)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(dark.accent, dark.surface)).toBeGreaterThanOrEqual(4.5);
    });
  }

  it('body text meets 4.5:1 on both themes', () => {
    for (const p of [lightPaletteFor('emerald'), darkPaletteFor('emerald')]) {
      expect(contrast(p.text, p.background)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(p.textSecondary, p.surface)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(p.textMuted, p.surface)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
