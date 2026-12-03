import { AlertCircle, BookmarkPlus, Layers, Paperclip, RotateCcw } from 'lucide-react-native';
import { memo } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { RichText } from '@/components/rich';
import { Button, Text } from '@/components/ui';
import type { TutorMessage } from '@/database/repositories/tutor';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';

type Props = {
  message: TutorMessage;
  /** Live text while this answer streams. */
  liveText?: string;
  livePhase?: 'preparing' | 'streaming';
  liveProgress?: string | null;
  /** Model the server picked for the answer that is streaming. */
  liveModel?: string | null;
  isLast: boolean;
  busy: boolean;
  onRetry: () => void;
  onSaveGuide: (message: TutorMessage) => void;
  onMakeCards: (message: TutorMessage) => void;
};

const fmt = new Intl.NumberFormat();

export const MessageView = memo(function MessageView({ message, liveText, livePhase, liveProgress, liveModel, isLast, busy, onRetry, onSaveGuide, onMakeCards }: Props) {
  const { colors } = useTheme();

  if (message.role === 'user') {
    return (
      <View style={styles.userWrap}>
        <View style={[styles.user, { backgroundColor: colors.raised, borderColor: colors.hairline }]}>
          {message.content ? (
            <Text variant="body" selectable>
              {message.content}
            </Text>
          ) : null}
          {message.attachments?.lines.length ? (
            <View style={styles.attachments}>
              {message.attachments.lines.map((l) => (
                <View key={l} style={styles.attachment}>
                  <Paperclip size={12} color={colors.textMuted} strokeWidth={2} />
                  <Text variant="caption" tone="muted" numberOfLines={1}>
                    {l}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}
        </View>
      </View>
    );
  }

  const streaming = liveText !== undefined;
  const text = streaming ? liveText : message.content;
  return (
    <View style={styles.assistant} accessibilityLiveRegion={streaming ? 'polite' : 'none'}>
      {streaming && !text ? (
        <View style={styles.waiting}>
          <ActivityIndicator size="small" color={colors.textMuted} />
          <Text variant="small" tone="muted">
            {livePhase === 'preparing' ? (liveProgress ?? 'Preparing your material') : 'Thinking'}
          </Text>
          {livePhase !== 'preparing' && liveModel ? (
            <Text variant="mono" tone="muted" numberOfLines={1} style={styles.model}>
              {liveModel}
            </Text>
          ) : null}
        </View>
      ) : text ? (
        <RichText text={text} streaming={streaming} selectable={!streaming} />
      ) : null}

      {message.status === 'error' && !streaming ? (
        <View style={[styles.error, { backgroundColor: colors.dangerSoft }]}>
          <AlertCircle size={16} color={colors.danger} strokeWidth={2} style={{ marginTop: 2 }} />
          <Text variant="small" style={{ flex: 1, color: colors.danger }}>
            {message.error ?? 'The answer failed.'}
          </Text>
          {isLast ? <Button label="Retry" size="sm" icon={RotateCcw} onPress={onRetry} disabled={busy} /> : null}
        </View>
      ) : null}

      {!streaming && message.status === 'stopped' ? (
        <Text variant="caption" tone="muted">
          Stopped{message.content ? '' : ' before any text arrived'}
        </Text>
      ) : null}

      {!streaming && (message.status === 'complete' || message.status === 'stopped') && message.content ? (
        <View style={styles.actions}>
          <Button label="Flashcards" size="sm" variant="ghost" icon={Layers} onPress={() => onMakeCards(message)} disabled={busy} accessibilityHint="Turns this answer into flashcards you can review and edit" />
          <Button label="Save as guide" size="sm" variant="ghost" icon={BookmarkPlus} onPress={() => onSaveGuide(message)} />
          {isLast ? <Button label="Retry" size="sm" variant="ghost" icon={RotateCcw} onPress={onRetry} disabled={busy} /> : null}
          <View style={{ flex: 1 }} />
          <AnswerMeta model={message.model} tokensIn={message.tokensIn} tokensOut={message.tokensOut} />
        </View>
      ) : null}
    </View>
  );
});

/** The model that wrote an answer and its size, in small muted type. */
function AnswerMeta({ model, tokensIn, tokensOut }: { model: string | null; tokensIn: number | null; tokensOut: number | null }) {
  const tokens = tokensIn != null || tokensOut != null ? `${fmt.format((tokensIn ?? 0) + (tokensOut ?? 0))} tokens` : null;
  const text = [model, tokens].filter(Boolean).join(' · ');
  if (!text) return null;
  return (
    <Text variant="mono" tone="muted" tabular numberOfLines={1} style={styles.model} accessibilityLabel={model ? `Answered by ${model}` : undefined}>
      {text}
    </Text>
  );
}

const styles = StyleSheet.create({
  model: { flexShrink: 1, fontSize: 11 },
  userWrap: { alignItems: 'flex-end' },
  user: {
    maxWidth: '82%',
    paddingHorizontal: space[4],
    paddingVertical: space[3],
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    gap: space[2],
  },
  attachments: { gap: 2 },
  attachment: { flexDirection: 'row', alignItems: 'center', gap: space[1] },
  assistant: { gap: space[2] },
  waiting: { flexDirection: 'row', alignItems: 'center', gap: space[2], minHeight: 28 },
  error: { flexDirection: 'row', alignItems: 'flex-start', gap: space[2], padding: space[3], borderRadius: radius.md },
  actions: { flexDirection: 'row', alignItems: 'center', gap: space[1], flexWrap: 'wrap', marginLeft: -space[2] },
});
