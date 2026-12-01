import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Line, Rect, Text as SvgText } from 'react-native-svg';

import { Text } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { fontFamily, space } from '@/theme/tokens';
import { addDays, format, formatDuration } from '@/utils/date';

const HEIGHT = 196;
const LABEL_H = 22;
const TOP_PAD = 22;

/**
 * Study time per day for the current week. Today carries the accent; other
 * days sit in a neutral step. The dashed line is the daily goal.
 */
export function WeekChart({
  weekStart,
  seconds,
  todayIndex,
  goalMinutes,
}: {
  weekStart: number;
  seconds: number[];
  todayIndex: number;
  goalMinutes: number;
}) {
  const { colors } = useTheme();
  const [width, setWidth] = useState(0);

  const goalSeconds = goalMinutes * 60;
  const max = Math.max(goalSeconds * 1.15, ...seconds, 3600);
  const plotH = HEIGHT - LABEL_H - TOP_PAD;
  const slot = width / 7;
  const barW = Math.min(36, slot * 0.46);
  const y = (s: number) => TOP_PAD + plotH - (s / max) * plotH;

  const total = seconds.reduce((a, b) => a + b, 0);
  const summary = seconds
    .map((s, i) => `${format.weekday(addDays(weekStart, i))} ${formatDuration(s)}`)
    .join(', ');

  return (
    <View
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      accessible
      accessibilityRole="image"
      accessibilityLabel={`Study time this week: ${formatDuration(total)} total. ${summary}. Daily goal ${goalMinutes} minutes.`}
      style={styles.root}
    >
      {width > 0 ? (
        <Svg width={width} height={HEIGHT}>
          {[0.5, 1].map((f) => (
            <Line
              key={f}
              x1={0}
              x2={width}
              y1={TOP_PAD + plotH * (1 - f)}
              y2={TOP_PAD + plotH * (1 - f)}
              stroke={colors.chartGrid}
              strokeWidth={1}
            />
          ))}
          <Line x1={0} x2={width} y1={TOP_PAD + plotH} y2={TOP_PAD + plotH} stroke={colors.hairline} strokeWidth={1} />
          {seconds.map((s, i) => {
            const cx = slot * i + slot / 2;
            const h = Math.max(s > 0 ? 3 : 0, (s / max) * plotH);
            const isToday = i === todayIndex;
            const future = i > todayIndex;
            return (
              <Rect
                key={i}
                x={cx - barW / 2}
                y={TOP_PAD + plotH - h}
                width={barW}
                height={h}
                rx={4}
                fill={isToday ? colors.primary : colors.chartMuted}
                opacity={future ? 0.5 : 1}
              />
            );
          })}
          {seconds.map((s, i) =>
            s > 0 ? (
              <SvgText
                key={`v${i}`}
                x={slot * i + slot / 2}
                y={y(s) - 6}
                fill={i === todayIndex ? colors.accent : colors.textMuted}
                fontSize={11}
                fontFamily={fontFamily.mono}
                textAnchor="middle"
              >
                {formatDuration(s)}
              </SvgText>
            ) : null,
          )}
          <Line
            x1={0}
            x2={width}
            y1={y(goalSeconds)}
            y2={y(goalSeconds)}
            stroke={colors.textMuted}
            strokeWidth={1}
            strokeDasharray="4 4"
            opacity={0.7}
          />
          {seconds.map((_, i) => (
            <SvgText
              key={`d${i}`}
              x={slot * i + slot / 2}
              y={HEIGHT - 4}
              fill={i === todayIndex ? colors.text : colors.textMuted}
              fontSize={12}
              fontFamily={i === todayIndex ? fontFamily.medium : fontFamily.regular}
              textAnchor="middle"
            >
              {format.weekdayShort(addDays(weekStart, i))}
            </SvgText>
          ))}
        </Svg>
      ) : null}
      <View style={styles.legend}>
        <View style={[styles.dash, { borderColor: colors.textMuted }]} />
        <Text variant="caption" tone="muted">
          Daily goal {formatDuration(goalSeconds)}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { minHeight: HEIGHT + 24 },
  legend: { flexDirection: 'row', alignItems: 'center', gap: space[2], marginTop: space[2] },
  dash: { width: 16, borderTopWidth: 1, borderStyle: 'dashed' },
});
