import { View } from 'react-native';
import Svg, { Line, Polyline, Text as SvgText } from 'react-native-svg';

import { useTheme } from '@/theme/ThemeProvider';

import type { GraphSpec } from './types';

const W = 320;
const H = 200;
const PAD = { left: 40, right: 12, top: 12, bottom: 32 };

/** Five round tick values across a range. */
function ticks([a, b]: [number, number]): number[] {
  const step = (b - a) / 4;
  return [0, 1, 2, 3, 4].map((i) => Number((a + step * i).toPrecision(3)));
}

/** A plotted curve with labelled axes and a light grid, for graph-reading drills. */
export function DrillGraph({ graph, label }: { graph: GraphSpec; label: string }) {
  const { colors } = useTheme();
  const [x0, x1] = graph.xRange;
  const [y0, y1] = graph.yRange;
  const sx = (x: number) => PAD.left + ((x - x0) / (x1 - x0 || 1)) * (W - PAD.left - PAD.right);
  const sy = (y: number) => H - PAD.bottom - ((y - y0) / (y1 - y0 || 1)) * (H - PAD.top - PAD.bottom);
  const points = graph.points
    .filter((p) => p.x >= x0 && p.x <= x1 && p.y >= y0 - (y1 - y0) && p.y <= y1 + (y1 - y0))
    .map((p) => `${sx(p.x).toFixed(1)},${sy(Math.max(y0, Math.min(y1, p.y))).toFixed(1)}`)
    .join(' ');
  const axisX = y0 <= 0 && y1 >= 0 ? sy(0) : H - PAD.bottom;
  const axisY = x0 <= 0 && x1 >= 0 ? sx(0) : PAD.left;
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={label} style={{ width: '100%', maxWidth: 520, aspectRatio: W / H }}>
      <Svg width="100%" height="100%" viewBox={`0 0 ${W} ${H}`}>
        {ticks(graph.xRange).map((t) => (
          <Line key={`gx${t}`} x1={sx(t)} x2={sx(t)} y1={PAD.top} y2={H - PAD.bottom} stroke={colors.hairline} strokeWidth={1} />
        ))}
        {ticks(graph.yRange).map((t) => (
          <Line key={`gy${t}`} x1={PAD.left} x2={W - PAD.right} y1={sy(t)} y2={sy(t)} stroke={colors.hairline} strokeWidth={1} />
        ))}
        <Line x1={PAD.left} x2={W - PAD.right} y1={axisX} y2={axisX} stroke={colors.textMuted} strokeWidth={1} />
        <Line x1={axisY} x2={axisY} y1={PAD.top} y2={H - PAD.bottom} stroke={colors.textMuted} strokeWidth={1} />
        {ticks(graph.xRange).map((t) => (
          <SvgText key={`tx${t}`} x={sx(t)} y={H - PAD.bottom + 13} fontSize={9} fill={colors.textMuted} textAnchor="middle">
            {String(t)}
          </SvgText>
        ))}
        {ticks(graph.yRange).map((t) => (
          <SvgText key={`ty${t}`} x={PAD.left - 4} y={sy(t) + 3} fontSize={9} fill={colors.textMuted} textAnchor="end">
            {String(t)}
          </SvgText>
        ))}
        <SvgText x={(PAD.left + W - PAD.right) / 2} y={H - 4} fontSize={10} fill={colors.textSecondary} textAnchor="middle">
          {graph.xLabel}
        </SvgText>
        <SvgText x={10} y={PAD.top + 4} fontSize={10} fill={colors.textSecondary}>
          {graph.yLabel}
        </SvgText>
        <Polyline points={points} fill="none" stroke={colors.accent} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      </Svg>
    </View>
  );
}
