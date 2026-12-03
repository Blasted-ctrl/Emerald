/**
 * @jest-environment node
 */
import { imagePlacement } from '@/features/export/pdfExport';

jest.mock('expo-file-system', () => ({}));
jest.mock('expo-sharing', () => ({}));
jest.mock('@/database/client', () => ({ db: () => null }));
jest.mock('@/services/documents', () => ({ documentUri: () => '' }));

const box = { x: 0, y: 0, width: 500, height: 700 };
const k = 0.5;

/** Where the image's centre lands after pdf-lib rotates it about its bottom-left corner. */
function centreOf(p: ReturnType<typeof imagePlacement>) {
  const c = Math.cos(p.angle);
  const s = Math.sin(p.angle);
  return { x: p.x + (p.width / 2) * c - (p.height / 2) * s, y: p.y + (p.width / 2) * s + (p.height / 2) * c };
}

describe('pictures in the notebook PDF', () => {
  it('places an unrotated picture with PDF y growing upward', () => {
    const p = imagePlacement({ x: 100, y: 200, width: 300, height: 100, rotation: 0 }, box, k);
    expect(p).toEqual({ x: 50, y: 700 - 300 * k, width: 150, height: 50, angle: -0 });
  });

  it('keeps the centre fixed and turns the same way as on screen when rotated', () => {
    const img = { x: 100, y: 200, width: 300, height: 100 };
    for (const rotation of [Math.PI / 2, 0.7, -1.2, Math.PI]) {
      const p = imagePlacement({ ...img, rotation }, box, k);
      const c = centreOf(p);
      expect(c.x).toBeCloseTo((100 + 150) * k, 6);
      expect(c.y).toBeCloseTo(700 - (200 + 50) * k, 6);
      // Clockwise on screen (y down) is counter-clockwise negative in PDF space (y up).
      expect(p.angle).toBeCloseTo(-rotation, 9);
    }
  });
});
