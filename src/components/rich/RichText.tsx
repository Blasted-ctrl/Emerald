import { Component, memo, useCallback, useMemo, useState, type ReactNode } from 'react';
import { StyleSheet, View, useWindowDimensions, type LayoutChangeEvent } from 'react-native';

import { Text } from '@/components/ui/Text';
import { useTheme } from '@/theme/ThemeProvider';
import { space } from '@/theme/tokens';

import { parseRich } from './parse';
import { RichBlockView, capFontScale, type RenderCtx, type RichSize } from './render';

export type RichTextProps = {
  /** Markdown with `$...$`, `\(...\)`, `$$...$$` and `\[...\]` math. */
  text: string;
  /** The text is still arriving: unfinished formulas/fences render as plain text. */
  streaming?: boolean;
  size?: RichSize;
  selectable?: boolean;
};

type BoundaryProps = { text: string; fallback: ReactNode; children: ReactNode };
type BoundaryState = { failedText: string | null };

/** Last line of defence: a render error shows the plain text, never a crash. */
class RichErrorBoundary extends Component<BoundaryProps, BoundaryState> {
  override state: BoundaryState = { failedText: null };

  static getDerivedStateFromError(): Partial<BoundaryState> {
    return { failedText: '' };
  }

  override componentDidCatch(error: unknown) {
    console.warn('[rich] render failed, showing plain text', error);
    this.setState({ failedText: this.props.text });
  }

  override componentDidUpdate(prev: BoundaryProps) {
    // New text gets a fresh attempt.
    if (this.state.failedText !== null && prev.text !== this.props.text) {
      this.setState({ failedText: null });
    }
  }

  override render() {
    return this.state.failedText !== null ? this.props.fallback : this.props.children;
  }
}

/** Native Markdown + LaTeX for tutor answers and flashcards. */
export const RichText = memo(function RichText({
  text,
  streaming = false,
  size = 'body',
  selectable = false,
}: RichTextProps) {
  const { colors, scheme } = useTheme();
  const window = useWindowDimensions();
  const [layoutWidth, setLayoutWidth] = useState<number | null>(null);

  const doc = useMemo(() => parseRich(text, streaming), [text, streaming]);
  const fontScale = capFontScale(window.fontScale);
  const maxWidth = Math.max(80, Math.floor(layoutWidth ?? window.width - space[4] * 2));

  const ctx = useMemo<RenderCtx>(
    () => ({
      colors,
      segments: doc.segments,
      size,
      selectable,
      fontScale,
      maxWidth,
      styleKey: `${scheme}|${size}|${selectable ? 1 : 0}|${fontScale}|${maxWidth}`,
    }),
    [colors, scheme, doc.segments, size, selectable, fontScale, maxWidth],
  );

  const onLayout = useCallback((event: LayoutChangeEvent) => {
    const width = Math.floor(event.nativeEvent.layout.width);
    setLayoutWidth((prev) => (prev !== null && Math.abs(prev - width) < 1 ? prev : width));
  }, []);

  return (
    <RichErrorBoundary
      text={text}
      fallback={
        <Text variant={size === 'small' ? 'small' : 'body'} selectable={selectable}>
          {text}
        </Text>
      }
    >
      <View onLayout={onLayout} style={size === 'small' ? styles.small : styles.body}>
        {doc.blocks.map((block, i) => (
          <RichBlockView key={i} block={block} ctx={ctx} />
        ))}
      </View>
    </RichErrorBoundary>
  );
});

const styles = StyleSheet.create({
  body: { gap: space[3] },
  small: { gap: space[2] },
});
