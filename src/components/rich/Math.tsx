import { memo, useMemo } from 'react';
import { ScrollView, StyleSheet, Text as RNText, View } from 'react-native';
import { SvgXml } from 'react-native-svg';

import { fontFamily, space } from '@/theme/tokens';

import { colorizeSvg, exToPoints, texToSvg, type TexSvg } from './texToSvg';

export type MathSize = {
  width: number;
  height: number;
  /** Below-baseline part, in points. */
  depth: number;
};

/** Point size of a rendered formula, shrunk to `maxWidth` if needed. */
export function measureMath(result: TexSvg, fontSize: number, maxWidth?: number): MathSize {
  let width = exToPoints(result.widthEx, fontSize);
  let height = exToPoints(result.heightEx, fontSize);
  let depth = exToPoints(result.depthEx, fontSize);
  if (maxWidth !== undefined && maxWidth > 0 && width > maxWidth) {
    const k = maxWidth / width;
    width *= k;
    height *= k;
    depth *= k;
  }
  return { width, height, depth };
}

type MathFallbackProps = { raw: string; fontSize: number; mutedColor: string };

/** Raw TeX in mono, muted: shown when MathJax cannot render the formula. */
function MathFallback({ raw, fontSize, mutedColor }: MathFallbackProps) {
  return (
    <RNText style={[styles.fallback, { fontSize: fontSize * 0.9, color: mutedColor }]}>{raw}</RNText>
  );
}

type InlineMathProps = {
  tex: string;
  raw: string;
  /** `$$` that ended up inside inline content (table cell, heading, ...). */
  display?: boolean;
  /** Effective (font-scaled) font size of the surrounding text. */
  fontSize: number;
  color: string;
  mutedColor: string;
  maxWidth: number;
};

/**
 * Formula placed inside a `<Text>` as an inline view. React Native lays the
 * view's bottom edge on the text baseline, so it is shifted down by the
 * formula's depth to line MathJax's baseline up with the text's.
 */
export const InlineMath = memo(function InlineMath({
  tex,
  raw,
  display = false,
  fontSize,
  color,
  mutedColor,
  maxWidth,
}: InlineMathProps) {
  const result = useMemo(() => texToSvg(tex, display), [tex, display]);
  const xml = useMemo(() => (result ? colorizeSvg(result.svg, color) : null), [result, color]);
  if (!result || !xml) return <MathFallback raw={raw} fontSize={fontSize} mutedColor={mutedColor} />;
  const { width, height, depth } = measureMath(result, fontSize, maxWidth);
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={tex}
      style={{ width, height, transform: [{ translateY: depth }] }}
    >
      <SvgXml xml={xml} width={width} height={height} />
    </View>
  );
});

type DisplayMathProps = {
  tex: string;
  raw: string;
  fontSize: number;
  color: string;
  mutedColor: string;
  selectable?: boolean;
};

/** Centred formula on its own line; scrolls sideways when wider than the screen. */
export const DisplayMath = memo(function DisplayMath({
  tex,
  raw,
  fontSize,
  color,
  mutedColor,
  selectable,
}: DisplayMathProps) {
  const result = useMemo(() => texToSvg(tex, true), [tex]);
  const xml = useMemo(() => (result ? colorizeSvg(result.svg, color) : null), [result, color]);
  if (!result || !xml) {
    return (
      <RNText
        selectable={selectable}
        style={[styles.fallback, { fontSize: fontSize * 0.9, color: mutedColor }]}
      >
        {raw}
      </RNText>
    );
  }
  const { width, height } = measureMath(result, fontSize);
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.displayContent}
    >
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={tex}
        style={{ width, height }}
      >
        <SvgXml xml={xml} width={width} height={height} />
      </View>
    </ScrollView>
  );
});

const styles = StyleSheet.create({
  fallback: {
    fontFamily: fontFamily.mono,
  },
  displayContent: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: space[1],
  },
});
