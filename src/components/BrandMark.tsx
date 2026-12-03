import Svg, { Polygon } from 'react-native-svg';

/**
 * Emerald's mark: an emerald-cut gem seen from above, eight crown facets
 * around a flat table, lit from the top left. Same geometry as the app icon
 * (assets/brand/emerald-mark.svg); drawn in its own fixed tones.
 */
const OUTER = [[8.16, 3.36], [15.84, 3.36], [18.72, 6.24], [18.72, 17.76], [15.84, 20.64], [8.16, 20.64], [5.28, 17.76], [5.28, 6.24]] as const;
const TABLE = [[10.32, 7.44], [13.68, 7.44], [15.12, 8.88], [15.12, 15.12], [13.68, 16.56], [10.32, 16.56], [8.88, 15.12], [8.88, 8.88]] as const;
const FACETS = ['#34D399', '#0B9468', '#057A57', '#065F46', '#04684C', '#0B9468', '#2FCB92', '#6EE7B7'];
const pts = (list: readonly (readonly [number, number])[]) => list.map((p) => p.join(',')).join(' ');

export function BrandMark({ size = 22 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" pointerEvents="none">
      {FACETS.map((fill, i) => {
        const j = (i + 1) % 8;
        return <Polygon key={i} points={pts([OUTER[i]!, OUTER[j]!, TABLE[j]!, TABLE[i]!])} fill={fill} />;
      })}
      <Polygon points={pts(TABLE)} fill="#10B981" />
    </Svg>
  );
}
