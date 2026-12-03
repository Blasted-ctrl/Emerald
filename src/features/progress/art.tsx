import { useMemo } from 'react';
import { View } from 'react-native';
import Svg, { Circle, Ellipse, G, Line, Path, Polygon, Rect } from 'react-native-svg';

import { Text } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';

import type { Rank } from './rules';

/** Deterministic pseudo-random numbers so patterns never change between renders. */
function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

const ring = (n: number, r: number, cx: number, cy: number, phase: number) =>
  Array.from({ length: n }, (_, i) => {
    const a = phase + (i * 2 * Math.PI) / n;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)] as const;
  });

/**
 * Rank emblem: a cut gem seen from above whose facet count grows with the
 * rank (three for Seed up to twelve for Luminary). Facets are shaded as if
 * lit from the top left. Ranks not yet reached are drawn as an outline.
 */
export function RankEmblem({ rank, size = 48, locked = false }: { rank: Rank; size?: number; locked?: boolean }) {
  const { colors } = useTheme();
  const n = rank.facets;
  const phase = -Math.PI / 2 + (n % 2 === 0 ? Math.PI / n : 0);
  const outer = ring(n, 46, 50, 50, phase);
  const inner = ring(n, 24, 50, 50, phase);
  const pts = (list: readonly (readonly [number, number])[]) => list.map((p) => `${p[0].toFixed(2)},${p[1].toFixed(2)}`).join(' ');
  const light = -Math.PI * 0.75; // top left
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100" accessibilityLabel={`${rank.label} emblem`}>
      {locked ? (
        <Polygon points={pts(outer)} fill="none" stroke={colors.hairlineStrong} strokeWidth={3} strokeLinejoin="round" />
      ) : (
        <G>
          {outer.map((p, i) => {
            const q = outer[(i + 1) % n]!;
            const mid = Math.atan2((p[1] + q[1]) / 2 - 50, (p[0] + q[0]) / 2 - 50);
            const lit = 0.5 + 0.5 * Math.cos(mid - light);
            return (
              <Polygon
                key={i}
                points={pts([p, q, inner[(i + 1) % n]!, inner[i]!])}
                fill={colors.primary}
                fillOpacity={0.35 + 0.6 * lit}
              />
            );
          })}
          <Polygon points={pts(inner)} fill={colors.primary} />
          {rank.id === 'luminary'
            ? ring(n, 49, 50, 50, phase + Math.PI / n).map((p, i) => (
                <Circle key={`s${i}`} cx={p[0]} cy={p[1]} r={1.8} fill={colors.accent} />
              ))
            : null}
        </G>
      )}
    </Svg>
  );
}

/** Profile banner patterns. All drawn from the theme, so they follow the accent and light/dark. */
export function Banner({ id, height: requested }: { id: string; height?: number }) {
  // The plain banner is a slim band so the default profile has no empty block.
  const height = requested ?? (id === 'banner-plain' ? 56 : 112);
  const { colors } = useTheme();
  const art = useMemo(() => {
    const W = 800;
    const H = 120;
    const r = seeded(id.length * 7919 + id.charCodeAt(id.length - 1));
    switch (id) {
      case 'banner-facets': {
        const out: React.ReactElement[] = [];
        const s = 40;
        for (let y = 0; y < H + s; y += s)
          for (let x = -s; x < W + s; x += s) {
            const o = (y / s) % 2 ? s / 2 : 0;
            const a = 0.04 + r() * 0.22;
            const b = 0.04 + r() * 0.22;
            out.push(<Polygon key={`${x}-${y}a`} points={`${x + o},${y} ${x + o + s},${y} ${x + o + s / 2},${y + s}`} fill={colors.primary} fillOpacity={a} />);
            out.push(<Polygon key={`${x}-${y}b`} points={`${x + o + s / 2},${y + s} ${x + o + s},${y} ${x + o + s * 1.5},${y + s}`} fill={colors.primary} fillOpacity={b} />);
          }
        return out;
      }
      case 'banner-contour':
        return Array.from({ length: 12 }, (_, i) => {
          const k = 30 + i * 22;
          let d = '';
          for (let t = 0; t <= 64; t++) {
            const a = (t / 64) * 2 * Math.PI;
            const rr = k * (1 + 0.12 * Math.sin(3 * a + i * 0.5) + 0.06 * Math.cos(5 * a));
            d += `${t ? 'L' : 'M'}${(620 + rr * 1.4 * Math.cos(a)).toFixed(1)},${(70 + rr * 0.6 * Math.sin(a)).toFixed(1)}`;
          }
          return <Path key={i} d={`${d}Z`} fill="none" stroke={colors.primary} strokeOpacity={0.12 + (i % 3) * 0.08} strokeWidth={1.2} />;
        });
      case 'banner-grid': {
        const out: React.ReactElement[] = [];
        for (let x = 0; x <= W; x += 16) out.push(<Line key={`x${x}`} x1={x} y1={0} x2={x} y2={H} stroke={colors.textMuted} strokeOpacity={x % 80 ? 0.12 : 0.26} strokeWidth={1} />);
        for (let y = 0; y <= H; y += 16) out.push(<Line key={`y${y}`} x1={0} y1={y} x2={W} y2={y} stroke={colors.textMuted} strokeOpacity={y % 80 ? 0.12 : 0.26} strokeWidth={1} />);
        let d = '';
        for (let x = 0; x <= W; x += 8) d += `${x ? 'L' : 'M'}${x},${(64 - 36 * Math.sin(x / 70) * Math.exp(-x / 900)).toFixed(1)}`;
        out.push(<Path key="f" d={d} fill="none" stroke={colors.primary} strokeWidth={2.5} />);
        return out;
      }
      case 'banner-orbit':
        return [
          ...[0, 1, 2, 3].map((i) => (
            <Ellipse key={i} cx={600} cy={60} rx={70 + i * 55} ry={22 + i * 16} fill="none" stroke={colors.primary} strokeOpacity={0.2 + i * 0.05} strokeWidth={1.2} transform={`rotate(${-12 + i * 4} 600 60)`} />
          )),
          <Circle key="c" cx={600} cy={60} r={10} fill={colors.primary} />,
          ...[0, 1, 2, 3].map((i) => {
            const a = 0.6 + i * 1.7;
            return <Circle key={`p${i}`} cx={600 + (70 + i * 55) * Math.cos(a)} cy={60 + (22 + i * 16) * Math.sin(a)} r={3 + (i % 2)} fill={colors.accent} />;
          }),
        ];
      case 'banner-circuit': {
        const out: React.ReactElement[] = [];
        for (let i = 0; i < 16; i++) {
          let x = Math.floor(r() * 50) * 16;
          let y = Math.floor(r() * 7) * 16 + 8;
          let d = `M${x},${y}`;
          for (let s = 0; s < 4; s++) {
            if (s % 2 === 0) x += (2 + Math.floor(r() * 6)) * 16;
            else y = Math.max(8, Math.min(H - 8, y + (r() > 0.5 ? 1 : -1) * 2 * 16));
            d += ` L${x},${y}`;
          }
          out.push(<Path key={i} d={d} fill="none" stroke={colors.primary} strokeOpacity={0.35} strokeWidth={1.5} strokeLinejoin="round" />);
          out.push(<Circle key={`n${i}`} cx={x} cy={y} r={3} fill={colors.primary} fillOpacity={0.7} />);
        }
        return out;
      }
      case 'banner-waves':
        return Array.from({ length: 7 }, (_, i) => {
          let d = '';
          for (let x = 0; x <= W; x += 8) d += `${x ? 'L' : 'M'}${x},${(60 + (14 + i * 4) * Math.sin(x / (60 + i * 9) + i)).toFixed(1)}`;
          return <Path key={i} d={d} fill="none" stroke={colors.primary} strokeOpacity={0.12 + i * 0.07} strokeWidth={1.4} />;
        });
      default:
        return [<Rect key="edge" x={0} y={117} width={800} height={3} fill={colors.primary} fillOpacity={0.5} />];
    }
  }, [id, colors]);
  return (
    <View style={{ height, backgroundColor: colors.raised, overflow: 'hidden' }}>
      <Svg width="100%" height={height} viewBox="0 0 800 120" preserveAspectRatio="xMidYMid slice">
        <Rect x={0} y={0} width={800} height={120} fill={colors.raised} />
        {art}
      </Svg>
    </View>
  );
}

/** Monogram avatar with an optional earned frame. */
export function Avatar({ name, frame, size = 72 }: { name: string; frame: string; size?: number }) {
  const { colors } = useTheme();
  const initials =
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() ?? '')
      .join('') || 'E';
  const c = size / 2;
  const oct = ring(8, c - 2, c, c, Math.PI / 8)
    .map((p) => p.join(','))
    .join(' ');
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={{ position: 'absolute' }}>
        <Circle cx={c} cy={c} r={c - 6} fill={colors.surface} stroke={colors.hairlineStrong} strokeWidth={1} />
        <Circle cx={c} cy={c} r={c - 6} fill={colors.accentSoft} />
        {frame === 'frame-ring' ? <Circle cx={c} cy={c} r={c - 2} fill="none" stroke={colors.primary} strokeWidth={3} /> : null}
        {frame === 'frame-double' ? (
          <G>
            <Circle cx={c} cy={c} r={c - 1.5} fill="none" stroke={colors.primary} strokeWidth={2} />
            <Circle cx={c} cy={c} r={c - 5} fill="none" stroke={colors.accent} strokeWidth={1.2} />
          </G>
        ) : null}
        {frame === 'frame-facet' ? <Polygon points={oct} fill="none" stroke={colors.primary} strokeWidth={3} strokeLinejoin="round" /> : null}
      </Svg>
      <Text variant="heading" style={{ color: colors.accent, fontSize: size * 0.34, lineHeight: size * 0.42 }}>
        {initials}
      </Text>
    </View>
  );
}
