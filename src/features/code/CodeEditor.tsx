import { IndentDecrease, IndentIncrease, MessageSquareCode } from 'lucide-react-native';
import { memo, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import {
  Platform,
  ScrollView,
  StyleSheet,
  Text as RNText,
  TextInput,
  View,
  type TextInputSelectionChangeEvent,
} from 'react-native';

import { IconButton, PressableScale, Text } from '@/components/ui';
import type { Palette } from '@/theme/colors';
import { useTheme } from '@/theme/ThemeProvider';
import { fontFamily, radius, space } from '@/theme/tokens';

import {
  autoIndent,
  indent,
  insertText,
  lineCount,
  longestLine,
  outdent,
  toggleComment,
  type Edit,
  type Selection,
} from './editing';
import { highlight, HIGHLIGHT_MAX_CHARS, type HighlightedLine, type TokenKind } from './highlight';
import { LANGUAGES, type CodeLanguage } from './languages';

const FONT_SIZE = 14;
const LINE_HEIGHT = 21;
/** JetBrains Mono advance width is 0.6 em. */
const CHAR_WIDTH = FONT_SIZE * 0.6;
const PAD = space[3];

const SYMBOLS: Record<CodeLanguage, string[]> = {
  javascript: [
    '{',
    '}',
    '(',
    ')',
    '[',
    ']',
    ';',
    '=',
    '=>',
    "'",
    '"',
    '`',
    '<',
    '>',
    '+',
    '-',
    '*',
    '/',
    '!',
    '&',
    '|',
    '.',
    ',',
  ],
  python: [
    ':',
    '(',
    ')',
    '[',
    ']',
    '{',
    '}',
    '=',
    "'",
    '"',
    '<',
    '>',
    '+',
    '-',
    '*',
    '/',
    '%',
    '_',
    '.',
    ',',
    '#',
  ],
};

function tokenColor(kind: TokenKind, c: Palette): string {
  switch (kind) {
    case 'keyword':
      return c.accent;
    case 'string':
      return c.warning;
    case 'number':
      return c.positive;
    case 'comment':
      return c.textMuted;
    case 'builtin':
      return c.accent;
    case 'function':
      return c.text;
    case 'punct':
      return c.textSecondary;
    default:
      return c.text;
  }
}

/** Highlighted children for the TextInput: one nested Text per token, newlines as plain strings. */
const Highlighted = memo(function Highlighted({
  lines,
  colors,
}: {
  lines: HighlightedLine[];
  colors: Palette;
}) {
  const out: ReactNode[] = [];
  lines.forEach((line, li) => {
    if (li > 0) out.push('\n');
    line.forEach((t, ti) => {
      if (t.kind === 'plain') out.push(t.text);
      else
        out.push(
          <RNText
            key={`${li}:${ti}`}
            style={{
              color: tokenColor(t.kind, colors),
              fontFamily: t.kind === 'keyword' ? fontFamily.monoMedium : fontFamily.mono,
            }}
          >
            {t.text}
          </RNText>,
        );
    });
  });
  return <RNText>{out}</RNText>;
});

export type CodeEditorProps = {
  value: string;
  onChange: (text: string) => void;
  language: CodeLanguage;
};

/**
 * Monospace code editor: line numbers, highlighting, Tab/Shift-Tab and
 * comment toggles, auto-indent on Enter, and a symbol bar for the symbols a
 * tablet keyboard hides. Lines do not wrap; the code scrolls sideways.
 */
export function CodeEditor({ value, onChange, language }: CodeEditorProps) {
  const { colors } = useTheme();
  const info = LANGUAGES[language];
  const selection = useRef<Selection>({ start: value.length, end: value.length });
  const [forced, setForced] = useState<Selection | undefined>(undefined);
  const [scrollY, setScrollY] = useState(0);
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const input = useRef<ComponentRef<typeof TextInput>>(null);

  const lines = lineCount(value);
  const gutterWidth = Math.max(2, String(lines).length) * CHAR_WIDTH + PAD * 2;
  const contentWidth = Math.max(
    viewport.width - gutterWidth,
    longestLine(value) * CHAR_WIDTH + PAD * 2 + CHAR_WIDTH * 4,
  );
  const highlighted = useMemo(
    () =>
      Platform.OS !== 'web' && value.length <= HIGHLIGHT_MAX_CHARS
        ? highlight(value, language)
        : null,
    [value, language],
  );
  const numbers = useMemo(
    () => Array.from({ length: lines }, (_, i) => String(i + 1)).join('\n'),
    [lines],
  );

  const apply = (edit: Edit) => {
    selection.current = edit.selection;
    setForced(edit.selection);
    onChange(edit.text);
  };

  const onChangeText = (next: string) => {
    const ai = autoIndent(value, next, language, info.indent);
    if (ai) apply(ai);
    else onChange(next);
  };

  const onSelectionChange = (e: TextInputSelectionChangeEvent) => {
    selection.current = e.nativeEvent.selection;
    if (forced) setForced(undefined);
  };

  const sel = () => {
    const s = selection.current;
    const clamp = (n: number) => Math.max(0, Math.min(value.length, n));
    return { start: clamp(Math.min(s.start, s.end)), end: clamp(Math.max(s.start, s.end)) };
  };

  return (
    <View style={[styles.root, { borderColor: colors.hairline, backgroundColor: colors.surface }]}>
      <View
        style={styles.body}
        onLayout={(e) =>
          setViewport({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })
        }
      >
        <View
          style={[
            styles.gutter,
            {
              width: gutterWidth,
              backgroundColor: colors.chrome,
              borderRightColor: colors.hairline,
            },
          ]}
          pointerEvents="none"
        >
          <RNText
            accessible={false}
            style={[
              styles.mono,
              styles.numbers,
              { color: colors.textMuted, transform: [{ translateY: -scrollY }] },
            ]}
          >
            {numbers}
          </RNText>
        </View>
        <ScrollView
          horizontal
          keyboardShouldPersistTaps="handled"
          showsHorizontalScrollIndicator
          style={styles.fill}
        >
          <TextInput
            ref={input}
            testID="code-editor-input"
            accessibilityLabel={`${info.label} code`}
            multiline
            scrollEnabled
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="off"
            spellCheck={false}
            keyboardType={Platform.OS === 'android' ? 'visible-password' : 'default'}
            textAlignVertical="top"
            selectionColor={colors.accentSoft}
            cursorColor={colors.primary}
            selection={forced}
            onSelectionChange={onSelectionChange}
            onChangeText={onChangeText}
            onScroll={(e) => setScrollY(e.nativeEvent.contentOffset.y)}
            style={[
              styles.mono,
              styles.input,
              { color: colors.text, width: contentWidth, height: viewport.height || undefined },
            ]}
            {...(highlighted
              ? { children: <Highlighted lines={highlighted} colors={colors} /> }
              : { value })}
          />
        </ScrollView>
      </View>
      <View
        style={[styles.bar, { borderTopColor: colors.hairline, backgroundColor: colors.chrome }]}
      >
        <IconButton
          icon={IndentIncrease}
          label="Indent"
          size={36}
          onPress={() => apply(indent(value, sel(), info.indent))}
        />
        <IconButton
          icon={IndentDecrease}
          label="Outdent"
          size={36}
          onPress={() => apply(outdent(value, sel(), info.indent))}
        />
        <IconButton
          icon={MessageSquareCode}
          label="Comment or uncomment lines"
          size={36}
          onPress={() => apply(toggleComment(value, sel(), info.comment))}
        />
        <View style={[styles.divider, { backgroundColor: colors.hairline }]} />
        <ScrollView
          horizontal
          keyboardShouldPersistTaps="always"
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.symbols}
        >
          {SYMBOLS[language].map((s) => (
            <PressableScale
              key={s}
              accessibilityRole="button"
              accessibilityLabel={`Insert ${s}`}
              onPress={() => apply(insertText(value, sel(), s))}
              style={({ pressed }) => [
                styles.symbol,
                {
                  borderColor: colors.hairline,
                  backgroundColor: pressed ? colors.pressed : colors.raised,
                },
              ]}
            >
              <Text variant="mono" style={{ fontSize: 14, lineHeight: 18 }}>
                {s}
              </Text>
            </PressableScale>
          ))}
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
    overflow: 'hidden',
  },
  body: { flex: 1, flexDirection: 'row', minHeight: 160 },
  fill: { flex: 1 },
  gutter: { overflow: 'hidden', borderRightWidth: StyleSheet.hairlineWidth },
  mono: {
    fontFamily: fontFamily.mono,
    fontSize: FONT_SIZE,
    lineHeight: LINE_HEIGHT,
    includeFontPadding: false,
  },
  numbers: { textAlign: 'right', paddingTop: PAD, paddingHorizontal: PAD },
  input: { paddingTop: PAD, paddingBottom: PAD, paddingHorizontal: PAD, margin: 0 },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[1],
    paddingHorizontal: space[2],
    paddingVertical: space[1],
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  divider: { width: StyleSheet.hairlineWidth, alignSelf: 'stretch', marginHorizontal: space[1] },
  symbols: { gap: space[1], alignItems: 'center', paddingRight: space[2] },
  symbol: {
    minWidth: 36,
    height: 32,
    paddingHorizontal: space[2],
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
