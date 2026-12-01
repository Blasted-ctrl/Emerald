import Svg, { Path } from 'react-native-svg';

import { useTheme } from '@/theme/ThemeProvider';

/**
 * Emerald's mark: an emerald-cut gem outline (a rectangle with stepped
 * corners) with its table facet. Drawn flat in one colour.
 */
export function BrandMark({ size = 22, color }: { size?: number; color?: string }) {
  const { colors } = useTheme();
  const c = color ?? colors.primary;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" pointerEvents="none">
      <Path
        d="M7 3h10l4 4v10l-4 4H7l-4-4V7z"
        fill="none"
        stroke={c}
        strokeWidth={1.75}
        strokeLinejoin="round"
      />
      <Path
        d="M9.5 7.5h5l2 2v5l-2 2h-5l-2-2v-5z"
        fill={c}
        opacity={0.9}
      />
    </Svg>
  );
}
