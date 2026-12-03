import type { MarkedToken, Token, Tokens } from 'marked';
import { Fragment, memo, type ReactNode } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text as RNText, View, type TextStyle } from 'react-native';

import { Text } from '@/components/ui/Text';
import { openInCodeEditor } from '@/features/code/handoff';
import { languageFromFence } from '@/features/code/languages';
import type { Palette } from '@/theme/colors';
import { fontFamily, radius, space, typography, type TextVariant } from '@/theme/tokens';

import { DisplayMath, InlineMath } from './Math';
import {
  PLACEHOLDER_SPLIT,
  placeholder,
  placeholderIndices,
  stripPlaceholders,
  type MathSegment,
} from './mathExtract';
import { decodeEntities, type RichBlock } from './parse';
import { exToPoints, texToSvg } from './texToSvg';

export type RichSize = 'body' | 'small';

/** Everything a block needs to render. Stable between renders of one doc. */
export type RenderCtx = {
  colors: Palette;
  segments: readonly MathSegment[];
  size: RichSize;
  selectable: boolean;
  /** Accessibility font scale, capped like the app's `Text`. */
  fontScale: number;
  /** Widest an inline formula may be before it is scaled down. */
  maxWidth: number;
  /** Changes whenever any of the values above (except segments) change. */
  styleKey: string;
};

/** Inline rendering state: the current ink and (unscaled) font size. */
type InlineCtx = RenderCtx & { color: string; fontSize: number };

const NBSP = String.fromCharCode(0xa0);
const SAFE_LINK = /^(https?:|mailto:)/i;
const MAX_FONT_SCALE = 1.6;

export const capFontScale = (scale: number) => Math.min(scale > 0 ? scale : 1, MAX_FONT_SCALE);

const bodyVariant = (size: RichSize): TextVariant => (size === 'small' ? 'small' : 'body');

// ---------------------------------------------------------------------------
// Inline
// ---------------------------------------------------------------------------

function openLink(href: string) {
  Linking.openURL(href).catch(() => undefined);
}

function renderSegment(index: number, c: InlineCtx, key: string): ReactNode {
  const seg = c.segments[index];
  if (!seg) return null;
  if (seg.kind === 'raw') return <Fragment key={key}>{seg.raw}</Fragment>;
  return (
    <InlineMath
      key={key}
      tex={seg.tex}
      raw={seg.raw}
      display={seg.kind === 'display'}
      fontSize={c.fontSize * c.fontScale}
      color={c.color}
      mutedColor={c.colors.textMuted}
      maxWidth={c.maxWidth}
    />
  );
}

/** Text that may contain math placeholders. */
function renderString(text: string, c: InlineCtx, key: string): ReactNode {
  const parts = text.split(PLACEHOLDER_SPLIT);
  if (parts.length === 1) return <Fragment key={key}>{decodeEntities(text)}</Fragment>;
  return (
    <Fragment key={key}>
      {parts.map((part, i) =>
        i % 2 === 0
          ? part
            ? decodeEntities(part)
            : null
          : renderSegment(Number(part), c, `${key}m${i}`),
      )}
    </Fragment>
  );
}

function renderInline(tokens: Token[] | undefined, c: InlineCtx, key: string): ReactNode[] {
  if (!tokens) return [];
  return tokens.map((token, i) => renderInlineToken(token, c, `${key}.${i}`));
}

function renderInlineToken(token: Token, c: InlineCtx, key: string): ReactNode {
  const t = token as MarkedToken;
  switch (t.type) {
    case 'text':
      return t.tokens ? (
        <Fragment key={key}>{renderInline(t.tokens, c, key)}</Fragment>
      ) : (
        renderString(t.text, c, key)
      );
    case 'escape':
      return <Fragment key={key}>{t.text}</Fragment>;
    case 'strong':
      return (
        <RNText key={key} style={styles.strong}>
          {renderInline(t.tokens, c, key)}
        </RNText>
      );
    case 'em':
      return (
        <RNText key={key} style={styles.em}>
          {renderInline(t.tokens, c, key)}
        </RNText>
      );
    case 'del':
      return (
        <RNText key={key} style={styles.del}>
          {renderInline(t.tokens, c, key)}
        </RNText>
      );
    case 'codespan':
      return (
        <RNText
          key={key}
          style={[
            styles.codespan,
            { fontSize: Math.round(c.fontSize * 0.88), backgroundColor: c.colors.raised },
          ]}
        >
          {NBSP}
          {t.text}
          {NBSP}
        </RNText>
      );
    case 'link':
    case 'image': {
      const href = t.href ?? '';
      const safe = SAFE_LINK.test(href);
      const inner: InlineCtx = { ...c, color: c.colors.accent };
      const label =
        t.type === 'image'
          ? t.text || href
          : renderInline(t.tokens, inner, key);
      return (
        <RNText
          key={key}
          accessibilityRole="link"
          onPress={safe ? () => openLink(href) : undefined}
          style={[styles.link, { color: c.colors.accent }]}
        >
          {label}
        </RNText>
      );
    }
    case 'br':
      return <Fragment key={key}>{'\n'}</Fragment>;
    case 'html':
      return (
        <Fragment key={key}>
          {/^<br\s*\/?>$/i.test(t.text.trim()) ? '\n' : decodeEntities(t.text)}
        </Fragment>
      );
    case 'checkbox':
      return null;
    default: {
      const generic = token as Tokens.Generic;
      if (generic.tokens) return <Fragment key={key}>{renderInline(generic.tokens, c, key)}</Fragment>;
      return typeof generic.text === 'string' ? renderString(generic.text, c, key) : null;
    }
  }
}

// ---------------------------------------------------------------------------
// Inline flow (paragraph-like): text runs + inline formulas in one <Text>.
// ---------------------------------------------------------------------------

type FlowPart = { kind: 'inline'; tokens: Token[] } | { kind: 'display'; index: number };

const textToken = (text: string): Tokens.Text => ({ type: 'text', raw: text, text, escaped: false });

function isBlankGroup(tokens: Token[]): boolean {
  return tokens.every((t) => t.type === 'text' && !t.tokens && !(t as Tokens.Text).text.trim());
}

/** Trims whitespace left at the edges of a group by a removed display formula. */
function trimGroup(tokens: Token[]): Token[] {
  const out = tokens.slice();
  const first = out[0];
  if (first?.type === 'text' && !first.tokens) {
    const text = (first as Tokens.Text).text.replace(/^\s+/, '');
    out[0] = textToken(text);
  }
  const lastIndex = out.length - 1;
  const last = out[lastIndex];
  if (last?.type === 'text' && !last.tokens) {
    const text = (last as Tokens.Text).text.replace(/\s+$/, '');
    out[lastIndex] = textToken(text);
  }
  return out;
}

/**
 * Splits inline tokens at display formulas that sit at the top level, so a
 * `$$...$$` written inside a paragraph still gets its own centred line.
 */
function splitDisplay(tokens: Token[], segments: readonly MathSegment[]): FlowPart[] {
  const parts: FlowPart[] = [];
  let current: Token[] = [];
  const flush = () => {
    if (current.length && !isBlankGroup(current)) {
      parts.push({ kind: 'inline', tokens: parts.length ? trimGroup(current) : current });
    }
    current = [];
  };
  for (const token of tokens) {
    const text = token.type === 'text' && !token.tokens ? (token as Tokens.Text).text : null;
    if (text === null || !placeholderIndices(text).some((i) => segments[i]?.kind === 'display')) {
      current.push(token);
      continue;
    }
    const pieces = text.split(PLACEHOLDER_SPLIT);
    let buffer = '';
    for (let k = 0; k < pieces.length; k++) {
      if (k % 2 === 0) {
        buffer += pieces[k];
        continue;
      }
      const index = Number(pieces[k]);
      if (segments[index]?.kind !== 'display') {
        buffer += placeholder(index);
        continue;
      }
      if (buffer) current.push(textToken(buffer));
      buffer = '';
      flush();
      parts.push({ kind: 'display', index });
    }
    if (buffer) current.push(textToken(buffer));
  }
  flush();
  // Trim the trailing edge of a group that precedes a display formula.
  return parts.map((part, i) =>
    part.kind === 'inline' && parts[i + 1]?.kind === 'display'
      ? { kind: 'inline', tokens: trimGroup(part.tokens) }
      : part,
  );
}

/**
 * React Native forces every line of a `<Text>` with a fixed lineHeight to
 * that height (Android especially), so a tall inline formula would overlap
 * the line above. Grow the paragraph's lineHeight to fit its tallest formula.
 */
function flowLineHeight(tokens: Token[], c: InlineCtx, base: number): number | undefined {
  let tallest = 0;
  for (const index of placeholderIndices(tokens.map((t) => t.raw).join(''))) {
    const seg = c.segments[index];
    if (!seg || seg.kind === 'raw') continue;
    const result = texToSvg(seg.tex, seg.kind === 'display');
    if (result) tallest = Math.max(tallest, exToPoints(result.heightEx, c.fontSize));
  }
  const needed = Math.ceil(tallest + 4);
  return needed > base ? needed : undefined;
}

type FlowOptions = {
  variant: TextVariant;
  style?: TextStyle;
  header?: boolean;
};

function renderFlow(tokens: Token[], c: InlineCtx, key: string, options: FlowOptions): ReactNode {
  const parts = splitDisplay(tokens, c.segments);
  const base = typography[options.variant];
  const nodes = parts.map((part, i) => {
    if (part.kind === 'display') {
      const seg = c.segments[part.index];
      if (!seg || seg.kind === 'raw') return null;
      return (
        <DisplayMath
          key={`${key}d${i}`}
          tex={seg.tex}
          raw={seg.raw}
          fontSize={c.fontSize * c.fontScale}
          color={c.color}
          mutedColor={c.colors.textMuted}
          selectable={c.selectable}
        />
      );
    }
    const lineHeight = flowLineHeight(part.tokens, c, base.lineHeight);
    return (
      <Text
        key={`${key}t${i}`}
        variant={options.variant}
        selectable={c.selectable}
        accessibilityRole={options.header ? 'header' : undefined}
        style={[{ color: c.color }, options.style, lineHeight !== undefined && { lineHeight }]}
      >
        {renderInline(part.tokens, c, `${key}t${i}`)}
      </Text>
    );
  });
  if (nodes.length === 1) return nodes[0];
  return (
    <View key={key} style={styles.flowStack}>
      {nodes}
    </View>
  );
}

// ---------------------------------------------------------------------------
// Blocks
// ---------------------------------------------------------------------------

const HEADINGS: Record<RichSize, { variant: TextVariant; semibold: boolean }[]> = {
  body: [
    { variant: 'title', semibold: true },
    { variant: 'title', semibold: false },
    { variant: 'bodyMedium', semibold: true },
    { variant: 'bodyMedium', semibold: false },
  ],
  small: [
    { variant: 'bodyMedium', semibold: true },
    { variant: 'bodyMedium', semibold: false },
    { variant: 'label', semibold: true },
    { variant: 'label', semibold: false },
  ],
};

function inlineCtx(c: RenderCtx, color: string, variant: TextVariant): InlineCtx {
  return { ...c, color, fontSize: typography[variant].fontSize };
}

function renderBlocks(tokens: Token[], c: RenderCtx, color: string, key: string, depth: number) {
  return tokens.map((token, i) => renderBlock(token, c, color, `${key}.${i}`, depth));
}

function renderBlock(token: Token, c: RenderCtx, color: string, key: string, depth: number): ReactNode {
  const t = token as MarkedToken;
  const variant = bodyVariant(c.size);
  switch (t.type) {
    case 'space':
    case 'def':
    case 'checkbox':
      return null;
    case 'paragraph':
      return renderFlow(t.tokens, inlineCtx(c, color, variant), key, { variant });
    case 'text':
      return renderFlow(t.tokens ?? [textToken(t.text)], inlineCtx(c, color, variant), key, { variant });
    case 'heading': {
      const level = HEADINGS[c.size][Math.min(Math.max(t.depth, 1), 4) - 1];
      return renderFlow(t.tokens, inlineCtx(c, color, level.variant), key, {
        variant: level.variant,
        header: true,
        style: level.semibold ? styles.semibold : undefined,
      });
    }
    case 'code':
      return (
        <CodeBlock
          key={key}
          code={t.text}
          lang={t.lang?.trim().split(/\s+/)[0] ?? ''}
          colors={c.colors}
          size={c.size}
          selectable={c.selectable}
        />
      );
    case 'blockquote':
      return (
        <View key={key} style={[styles.quote, { borderLeftColor: c.colors.hairlineStrong }]}>
          {renderBlocks(t.tokens, c, c.colors.textSecondary, key, depth)}
        </View>
      );
    case 'hr':
      return <View key={key} style={[styles.hr, { backgroundColor: c.colors.hairlineStrong }]} />;
    case 'list':
      return renderList(t, c, color, key, depth);
    case 'table':
      return <TableBlock key={key} token={t} c={c} color={color} />;
    case 'html':
      return (
        <Text key={key} variant={variant} selectable={c.selectable} style={{ color }}>
          {decodeEntities(t.text.trim())}
        </Text>
      );
    default: {
      const generic = token as Tokens.Generic;
      if (generic.tokens) {
        return renderFlow(generic.tokens, inlineCtx(c, color, variant), key, { variant });
      }
      return null;
    }
  }
}

// Lists ----------------------------------------------------------------------

function Bullet({ depth, color, size }: { depth: number; color: string; size: number }) {
  const kind = depth % 3;
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: kind === 2 ? 1 : size / 2,
        backgroundColor: kind === 1 ? 'transparent' : color,
        borderWidth: kind === 1 ? 1 : 0,
        borderColor: color,
      }}
    />
  );
}

function Checkbox({ checked, size, colors }: { checked: boolean; size: number; colors: Palette }) {
  return (
    <View
      accessible
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      style={[
        styles.checkbox,
        {
          width: size,
          height: size,
          borderColor: checked ? colors.accent : colors.textMuted,
          backgroundColor: checked ? colors.accent : 'transparent',
        },
      ]}
    >
      {checked ? (
        <View
          style={[
            styles.checkmark,
            { width: size * 0.3, height: size * 0.55, borderColor: colors.onPrimary },
          ]}
        />
      ) : null}
    </View>
  );
}

function renderList(t: Tokens.List, c: RenderCtx, color: string, key: string, depth: number) {
  const variant = bodyVariant(c.size);
  const { fontSize, lineHeight } = typography[variant];
  const start = t.ordered && typeof t.start === 'number' ? t.start : 1;
  const digits = String(start + t.items.length - 1).length;
  const hasTask = t.items.some((item) => item.task);
  const markerWidth = Math.ceil(
    hasTask
      ? fontSize + space[2]
      : t.ordered
        ? (digits + 1) * fontSize * 0.62 + space[1]
        : fontSize + space[1],
  );

  return (
    <View key={key} style={styles.list}>
      {t.items.map((item, i) => {
        let marker: ReactNode;
        if (item.task) {
          marker = <Checkbox checked={!!item.checked} size={Math.round(fontSize * 0.95)} colors={c.colors} />;
        } else if (t.ordered) {
          marker = (
            <Text variant={variant} tabular style={{ color: c.colors.textSecondary }}>
              {`${start + i}.`}
            </Text>
          );
        } else {
          marker = <Bullet depth={depth} color={c.colors.textSecondary} size={Math.max(4, Math.round(fontSize / 3))} />;
        }
        return (
          <View key={i} style={styles.listItem}>
            <View
              style={[
                styles.marker,
                { width: markerWidth * c.fontScale, height: lineHeight * c.fontScale },
                t.ordered && !item.task ? styles.markerText : null,
              ]}
            >
              {marker}
            </View>
            <View style={styles.listBody}>
              {renderBlocks(
                item.tokens.filter((x) => x.type !== 'checkbox'),
                c,
                color,
                `${key}.${i}`,
                depth + 1,
              )}
            </View>
          </View>
        );
      })}
    </View>
  );
}

// Code -----------------------------------------------------------------------

type CodeBlockProps = {
  code: string;
  lang: string;
  colors: Palette;
  size: RichSize;
  selectable: boolean;
};

export const CodeBlock = memo(function CodeBlock({ code, lang, colors, size, selectable }: CodeBlockProps) {
  const fontSize = size === 'small' ? 12 : 13;
  const editorLang = languageFromFence(lang);
  return (
    <View
      style={[styles.code, { backgroundColor: colors.raised, borderColor: colors.hairlineStrong }]}
    >
      {lang ? (
        <View style={styles.codeHead}>
          <Text variant="caption" tone="muted" style={styles.codeLang}>
            {lang}
          </Text>
          {editorLang ? (
            // Only copies the code into the editor; it runs when the student presses Run there.
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Open this code in the code editor"
              hitSlop={8}
              onPress={() => openInCodeEditor(code, editorLang)}
              style={styles.codeLang}
            >
              <Text variant="caption" tone="accent">
                Open in editor
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={[styles.codeScroll, !lang && styles.codeScrollNoLang]}
      >
        <RNText
          selectable={selectable}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          style={[styles.codeText, { fontSize, lineHeight: fontSize + 6, color: colors.text }]}
        >
          {code}
        </RNText>
      </ScrollView>
    </View>
  );
});

// Tables ---------------------------------------------------------------------

const MIN_COLUMN = 56;
const MAX_COLUMN = 260;
const CELL_PADDING_X = space[3];

/** Columns must line up across rows without measuring, so estimate widths. */
function columnWidths(t: Tokens.Table, c: RenderCtx, fontSize: number): number[] {
  const rows = [t.header, ...t.rows];
  return t.header.map((_, col) => {
    let widest = 0;
    for (const row of rows) {
      const cell = row[col];
      if (!cell) continue;
      const indices = placeholderIndices(cell.text);
      const plain = stripPlaceholders(cell.text).replace(/[*_`~\\]/g, '');
      let width = plain.length * fontSize * 0.56;
      for (const index of indices) {
        const seg = c.segments[index];
        if (!seg) continue;
        if (seg.kind === 'raw') {
          width += seg.raw.length * fontSize * 0.56;
          continue;
        }
        const result = texToSvg(seg.tex, seg.kind === 'display');
        width += result
          ? exToPoints(result.widthEx, fontSize * c.fontScale) / c.fontScale
          : seg.raw.length * fontSize * 0.6;
      }
      widest = Math.max(widest, width);
    }
    const scaled = widest * c.fontScale + CELL_PADDING_X * 2 + 2;
    return Math.round(Math.min(MAX_COLUMN * c.fontScale, Math.max(MIN_COLUMN, scaled)));
  });
}

type TableBlockProps = { token: Tokens.Table; c: RenderCtx; color: string };

function TableBlock({ token, c, color }: TableBlockProps) {
  const variant: TextVariant = c.size === 'small' ? 'caption' : 'small';
  const { fontSize } = typography[variant];
  const widths = columnWidths(token, c, fontSize);
  const ictx = inlineCtx(c, color, variant);
  const hairline = { borderColor: c.colors.hairlineStrong };

  const renderRow = (cells: Tokens.TableCell[], rowIndex: number, header: boolean) => (
    <View
      key={rowIndex}
      style={[
        styles.tableRow,
        rowIndex > 0 && [styles.tableRowDivider, hairline],
        header && { backgroundColor: c.colors.raised },
      ]}
    >
      {widths.map((width, col) => {
        const cell = cells[col];
        const align = cell?.align ?? token.align[col] ?? 'left';
        const lineHeight = cell
          ? flowLineHeight(cell.tokens, ictx, typography[variant].lineHeight)
          : undefined;
        return (
          <View
            key={col}
            style={[styles.tableCell, { width }, col > 0 && [styles.tableCellDivider, hairline]]}
          >
            {cell ? (
              <Text
                variant={variant}
                selectable={c.selectable}
                style={[
                  { color, textAlign: align },
                  header && styles.semibold,
                  lineHeight !== undefined && { lineHeight },
                ]}
              >
                {renderInline(cell.tokens, ictx, `r${rowIndex}c${col}`)}
              </Text>
            ) : null}
          </View>
        );
      })}
    </View>
  );

  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false}>
      <View style={[styles.table, hairline]}>
        {renderRow(token.header, 0, true)}
        {token.rows.map((row, i) => renderRow(row, i + 1, false))}
      </View>
    </ScrollView>
  );
}

// ---------------------------------------------------------------------------
// Memoised block
// ---------------------------------------------------------------------------

type BlockProps = { block: RichBlock; ctx: RenderCtx };

/**
 * One top-level block. Re-renders only when its source (with formulas) or the
 * style context changes, so while streaming only the last block re-renders.
 */
export const RichBlockView = memo(
  function RichBlockView({ block, ctx }: BlockProps) {
    return <>{renderBlock(block.token, ctx, ctx.colors.text, 'b', 0)}</>;
  },
  (prev, next) => prev.block.sig === next.block.sig && prev.ctx.styleKey === next.ctx.styleKey,
);

const styles = StyleSheet.create({
  strong: { fontFamily: fontFamily.semibold },
  semibold: { fontFamily: fontFamily.semibold },
  em: { fontStyle: 'italic' },
  del: { textDecorationLine: 'line-through' },
  link: { textDecorationLine: 'underline' },
  codespan: { fontFamily: fontFamily.mono },
  flowStack: { gap: space[2] },
  quote: { borderLeftWidth: 2, paddingLeft: space[3], gap: space[2] },
  hr: { height: StyleSheet.hairlineWidth, marginVertical: space[1] },
  list: { gap: space[1] },
  listItem: { flexDirection: 'row' },
  marker: { justifyContent: 'center', alignItems: 'flex-start' },
  markerText: { justifyContent: 'flex-start' },
  listBody: { flex: 1, minWidth: 0, gap: space[1] },
  checkbox: {
    borderWidth: 1.5,
    borderRadius: radius.xs,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkmark: {
    borderRightWidth: 1.75,
    borderBottomWidth: 1.75,
    transform: [{ rotate: '45deg' }],
    marginTop: -2,
  },
  code: {
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  codeHead: { flexDirection: 'row', justifyContent: 'space-between' },
  codeLang: { paddingHorizontal: space[3], paddingTop: space[2] },
  codeScroll: { paddingHorizontal: space[3], paddingTop: space[1], paddingBottom: space[3] },
  codeScrollNoLang: { paddingTop: space[3] },
  codeText: { fontFamily: fontFamily.mono },
  table: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.sm,
    overflow: 'hidden',
  },
  tableRow: { flexDirection: 'row' },
  tableRowDivider: { borderTopWidth: StyleSheet.hairlineWidth },
  tableCell: { paddingHorizontal: CELL_PADDING_X, paddingVertical: space[2] },
  tableCellDivider: { borderLeftWidth: StyleSheet.hairlineWidth },
});
