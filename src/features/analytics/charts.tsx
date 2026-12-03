import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Line, Polyline, Rect, Text as SvgText } from 'react-native-svg';

import { Text } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { fontFamily, radius, space } from '@/theme/tokens';
import { format, formatDuration, startOfDay, weekdayNames } from '@/utils/date';

import { niceHoursMax, type Bucket, type HeatColumn, type HeatLevel } from './metrics';

const monthShort = new Intl.DateTimeFormat(undefined, { month: 'short' });

/** Opacity ramp of the primary colour for intensity steps 1..4 (step 0 uses a neutral). */
const RAMP: Record<Exclude<HeatLevel, 0>, number> = { 1: 0.28, 2: 0.5, 3: 0.75, 4: 1 };

function useWidth() {
  const [width, setWidth] = useState(0);
  return { width, onLayout: (e: { nativeEvent: { layout: { width: number } } }) => setWidth(e.nativeEvent.layout.width) };
}

function hoursLabel(seconds: number): string {
  if (seconds === 0) return '0';
  const h = seconds / 3600;
  return h < 1 ? `${Math.round(h * 60)}m` : `${Math.round(h * 10) / 10}h`;
}

export function bucketLabel(start: number, bucket: Bucket, count: number): string {
  if (bucket === 'month') return monthShort.format(start);
  if (bucket === 'week') return format.dayMonth(start);
  return count <= 7 ? format.weekdayShort(start) : String(new Date(start).getDate());
}

export type StudyBucket = { start: number; end: number; seconds: number };

const BAR_H = 200;
const AXIS_W = 36;
const LABEL_H = 22;
const TOP = 18;

/**
 * Study time per day, week or month. The bucket containing today carries the
 * accent, others sit in a neutral step, and days still ahead are left empty.
 * The dashed line is the goal for one bucket (daily goal for days, weekly
 * goal for weeks; none for months).
 */
export function StudyBars({
  buckets,
  bucket,
  now,
  goalSeconds,
  goalLabel,
  summary,
}: {
  buckets: readonly StudyBucket[];
  bucket: Bucket;
  now: number;
  goalSeconds: number | null;
  goalLabel: string | null;
  summary: string;
}) {
  const { colors } = useTheme();
  const { width, onLayout } = useWidth();
  const n = buckets.length;
  const plotW = Math.max(0, width - AXIS_W);
  const plotH = BAR_H - TOP - LABEL_H;
  const peak = Math.max(0, ...buckets.map((b) => b.seconds));
  const { max, step } = niceHoursMax(Math.max(peak, goalSeconds ? goalSeconds * 1.05 : 0));
  const slot = n ? plotW / n : 0;
  const barW = Math.max(2, Math.min(28, slot * 0.6));
  const y = (s: number) => TOP + plotH - (Math.min(s, max) / max) * plotH;
  const today = startOfDay(now);
  const ticks: number[] = [];
  for (let v = 0; v <= max + 1; v += step) ticks.push(v);
  const minLabelGap = bucket === 'day' && n <= 7 ? 28 : bucket === 'day' ? 22 : 46;
  const stride = Math.max(1, Math.ceil(minLabelGap / Math.max(1, slot)));
  const showValues = n <= 8;

  return (
    <View onLayout={onLayout} accessible accessibilityRole="image" accessibilityLabel={summary} style={{ minHeight: BAR_H }}>
      {width > 0 ? (
        <Svg width={width} height={BAR_H}>
          {ticks.map((v) => (
            <Line key={`g${v}`} x1={AXIS_W} x2={width} y1={y(v)} y2={y(v)} stroke={v === 0 ? colors.hairline : colors.chartGrid} strokeWidth={1} />
          ))}
          {ticks.map((v) => (
            <SvgText key={`t${v}`} x={AXIS_W - 6} y={y(v) + 4} fill={colors.textMuted} fontSize={11} fontFamily={fontFamily.mono} textAnchor="end">
              {hoursLabel(v)}
            </SvgText>
          ))}
          {buckets.map((b, i) => {
            if (b.start > today) return null;
            const h = b.seconds > 0 ? Math.max(2, (Math.min(b.seconds, max) / max) * plotH) : 0;
            const current = today >= b.start && today < b.end;
            return (
              <Rect
                key={b.start}
                x={AXIS_W + slot * i + (slot - barW) / 2}
                y={TOP + plotH - h}
                width={barW}
                height={h}
                rx={Math.min(3, barW / 2)}
                fill={current ? colors.primary : colors.chartMuted}
              />
            );
          })}
          {showValues
            ? buckets.map((b, i) =>
                b.seconds > 0 ? (
                  <SvgText
                    key={`v${b.start}`}
                    x={AXIS_W + slot * i + slot / 2}
                    y={y(b.seconds) - 6}
                    fill={today >= b.start && today < b.end ? colors.accent : colors.textMuted}
                    fontSize={11}
                    fontFamily={fontFamily.mono}
                    textAnchor="middle"
                  >
                    {formatDuration(b.seconds)}
                  </SvgText>
                ) : null,
              )
            : null}
          {goalSeconds ? (
            <Line
              x1={AXIS_W}
              x2={width}
              y1={y(goalSeconds)}
              y2={y(goalSeconds)}
              stroke={colors.textMuted}
              strokeWidth={1}
              strokeDasharray="4 4"
              opacity={0.7}
            />
          ) : null}
          {buckets.map((b, i) =>
            i % stride === 0 ? (
              <SvgText
                key={`l${b.start}`}
                x={AXIS_W + slot * i + slot / 2}
                y={BAR_H - 4}
                fill={today >= b.start && today < b.end ? colors.text : colors.textMuted}
                fontSize={11}
                fontFamily={fontFamily.mono}
                textAnchor="middle"
              >
                {bucketLabel(b.start, bucket, n)}
              </SvgText>
            ) : null,
          )}
        </Svg>
      ) : null}
      {goalSeconds && goalLabel ? (
        <View style={styles.legend}>
          <View style={[styles.dash, { borderColor: colors.textMuted }]} />
          <Text variant="caption" tone="muted">
            {goalLabel}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const CELL_MAX = 16;
const GAP = 3;
const DAY_LABEL_W = 30;
const MONTH_H = 16;

/** Month names above the columns where a month starts, at least three columns apart. */
function heatmapMonthLabels(columns: readonly HeatColumn[]): ({ i: number; text: string } | null)[] {
  const out: ({ i: number; text: string } | null)[] = [];
  let lastLabelled = -10;
  columns.forEach((c, i) => {
    const firstOfMonth = c.cells.find((d) => new Date(d.day).getDate() === 1);
    if ((i === 0 || firstOfMonth != null) && i - lastLabelled >= 3) {
      lastLabelled = i;
      out.push({ i, text: monthShort.format(firstOfMonth?.day ?? c.weekStart) });
    } else {
      out.push(null);
    }
  });
  return out;
}

/** Twelve weeks of daily study as a calendar grid in a ramp of the primary colour. */
export function Heatmap({
  columns,
  weekStartsOn,
  summary,
}: {
  columns: readonly HeatColumn[];
  weekStartsOn: 0 | 1;
  summary: string;
}) {
  const { colors } = useTheme();
  const { width, onLayout } = useWidth();
  const n = columns.length;
  const cell = Math.max(6, Math.min(CELL_MAX, Math.floor((width - DAY_LABEL_W - GAP * (n - 1)) / Math.max(1, n))));
  const gridW = DAY_LABEL_W + n * cell + (n - 1) * GAP;
  // The SVG gets 28 extra points so a month label on the last column is not clipped.
  const gridH = MONTH_H + 7 * cell + 6 * GAP;
  const names = weekdayNames('short');
  const rowLabel = (row: number) => names[(row + weekStartsOn) % 7]!;

  const monthLabels = heatmapMonthLabels(columns);

  return (
    <View onLayout={onLayout} accessible accessibilityRole="image" accessibilityLabel={summary}>
      {width > 0 ? (
        <Svg width={Math.min(width, gridW + 28)} height={gridH}>
          {monthLabels.map((m) =>
            m ? (
              <SvgText key={`m${m.i}`} x={DAY_LABEL_W + m.i * (cell + GAP)} y={11} fill={colors.textMuted} fontSize={11} fontFamily={fontFamily.mono}>
                {m.text}
              </SvgText>
            ) : null,
          )}
          {[0, 2, 4, 6].map((row) => (
            <SvgText
              key={`r${row}`}
              x={0}
              y={MONTH_H + row * (cell + GAP) + cell / 2 + 4}
              fill={colors.textMuted}
              fontSize={11}
              fontFamily={fontFamily.mono}
            >
              {rowLabel(row)}
            </SvgText>
          ))}
          {columns.map((c, ci) =>
            c.cells.map((d, ri) =>
              d.future ? null : (
                <Rect
                  key={d.day}
                  x={DAY_LABEL_W + ci * (cell + GAP)}
                  y={MONTH_H + ri * (cell + GAP)}
                  width={cell}
                  height={cell}
                  rx={Math.min(3, cell / 4)}
                  fill={d.level === 0 ? colors.raised : colors.primary}
                  opacity={d.level === 0 ? 1 : RAMP[d.level]}
                />
              ),
            ),
          )}
        </Svg>
      ) : (
        <View style={{ height: MONTH_H + 7 * CELL_MAX + 6 * GAP }} />
      )}
      <View style={styles.rampLegend}>
        <Text variant="caption" tone="muted">
          Less
        </Text>
        {([0, 1, 2, 3, 4] as const).map((l) => (
          <View
            key={l}
            style={[
              styles.rampCell,
              { backgroundColor: l === 0 ? colors.raised : colors.primary, opacity: l === 0 ? 1 : RAMP[l] },
            ]}
          />
        ))}
        <Text variant="caption" tone="muted">
          Goal reached
        </Text>
      </View>
    </View>
  );
}

const TREND_H = 132;

/** Practice scores in order of submission: a thin line with dots, the latest emphasised. */
export function ScoreTrend({ points, summary }: { points: readonly { id: string; ratio: number }[]; summary: string }) {
  const { colors } = useTheme();
  const { width, onLayout } = useWidth();
  const plotW = Math.max(0, width - AXIS_W - 8);
  const plotH = TREND_H - 16;
  const x = (i: number) => AXIS_W + (points.length > 1 ? (plotW * i) / (points.length - 1) : plotW / 2);
  const y = (r: number) => 8 + plotH - r * plotH;
  return (
    <View onLayout={onLayout} accessible accessibilityRole="image" accessibilityLabel={summary} style={{ minHeight: TREND_H }}>
      {width > 0 ? (
        <Svg width={width} height={TREND_H}>
          {[0, 0.5, 1].map((r) => (
            <Line key={`g${r}`} x1={AXIS_W} x2={width} y1={y(r)} y2={y(r)} stroke={r === 0 ? colors.hairline : colors.chartGrid} strokeWidth={1} />
          ))}
          {[0, 0.5, 1].map((r) => (
            <SvgText key={`t${r}`} x={AXIS_W - 6} y={y(r) + 4} fill={colors.textMuted} fontSize={11} fontFamily={fontFamily.mono} textAnchor="end">
              {`${r * 100}%`}
            </SvgText>
          ))}
          {points.length > 1 ? (
            <Polyline
              points={points.map((p, i) => `${x(i)},${y(p.ratio)}`).join(' ')}
              fill="none"
              stroke={colors.primary}
              strokeWidth={1.5}
              strokeLinejoin="round"
              opacity={0.6}
            />
          ) : null}
          {points.map((p, i) => {
            const last = i === points.length - 1;
            return (
              <Circle
                key={p.id}
                cx={x(i)}
                cy={y(p.ratio)}
                r={last ? 4.5 : 3}
                fill={last ? colors.primary : colors.surface}
                stroke={colors.primary}
                strokeWidth={1.5}
              />
            );
          })}
        </Svg>
      ) : null}
    </View>
  );
}

export type StageSegment = { key: string; label: string; count: number; level: Exclude<HeatLevel, 0> | 0 };

/** One stacked bar of card stages with a legend that repeats the counts. */
export function StageBar({ segments, summary }: { segments: readonly StageSegment[]; summary: string }) {
  const { colors } = useTheme();
  const total = segments.reduce((a, b) => a + b.count, 0);
  const fill = (level: StageSegment['level']) => ({
    backgroundColor: level === 0 ? colors.chartMuted : colors.primary,
    opacity: level === 0 ? 1 : RAMP[level],
  });
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={summary} style={{ gap: space[3] }}>
      <View style={[styles.stack, { backgroundColor: colors.raised }]}>
        {total > 0
          ? segments
              .filter((s) => s.count > 0)
              .map((s) => <View key={s.key} style={[{ flex: s.count }, fill(s.level)]} />)
          : null}
      </View>
      <View style={styles.stageLegend}>
        {segments.map((s) => (
          <View key={s.key} style={styles.stageItem}>
            <View style={[styles.swatch, fill(s.level)]} />
            <Text variant="small" tone="secondary">
              {s.label}
            </Text>
            <Text variant="mono" tabular>
              {s.count}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

/** Thin horizontal meter used for goals and shares. */
export function Meter({ value, color }: { value: number; color?: string }) {
  const { colors } = useTheme();
  const pct = Math.max(0, Math.min(1, value));
  return (
    <View style={[styles.track, { backgroundColor: colors.raised }]}>
      <View style={[styles.track, { width: `${pct * 100}%`, backgroundColor: color ?? colors.primary }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  legend: { flexDirection: 'row', alignItems: 'center', gap: space[2], marginTop: space[2] },
  dash: { width: 16, borderTopWidth: 1, borderStyle: 'dashed' },
  rampLegend: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: space[3] },
  rampCell: { width: 10, height: 10, borderRadius: 2 },
  stack: { flexDirection: 'row', height: 10, borderRadius: radius.xs, overflow: 'hidden', gap: 2 },
  stageLegend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space[4], rowGap: space[2] },
  stageItem: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  swatch: { width: 10, height: 10, borderRadius: 2 },
  track: { height: 4, borderRadius: 2, overflow: 'hidden' },
});
