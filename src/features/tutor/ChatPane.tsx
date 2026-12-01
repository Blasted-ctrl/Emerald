import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import { ArrowUp, Camera, ImageIcon, PlugZap, Square, Trash, X } from 'lucide-react-native';
import { useCallback, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, TextInput, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';

import { Button, IconButton, PressableScale, Text } from '@/components/ui';
import { db } from '@/database/client';
import { tutorRepo, type Conversation, type TutorMessage } from '@/database/repositories/tutor';
import { MaterialNotice, MaterialPicker } from '@/features/material/MaterialPicker';
import { useLayout } from '@/hooks/useLayout';
import { useQuery } from '@/hooks/useQuery';
import { useAiConfigured } from '@/services/ai/connection';
import { photoToDataUrl, type MaterialItem } from '@/services/ai/material';
import { mutate } from '@/stores/dataStore';
import { confirm, showError, showToast } from '@/stores/overlayStore';
import { useTheme } from '@/theme/ThemeProvider';
import { fontFamily, radius, space } from '@/theme/tokens';

import { makeCardsFromAnswer } from './actions';
import { MessageView } from './MessageView';
import { modeInfo, MODES } from './prompts';
import { useTutorChat } from './useTutorChat';

export function ChatPane({
  conversation,
  onDeleted,
  accessory,
}: {
  conversation: Conversation;
  onDeleted: () => void;
  /** Extra control at the end of the title row (e.g. a split-view close button). */
  accessory?: ReactNode;
}) {
  const { colors } = useTheme();
  const { gutter } = useLayout();
  const router = useRouter();
  const configured = useAiConfigured();
  const { data: messages = [] } = useQuery(() => tutorRepo.messages(db(), conversation.id), ['conversations'], [conversation.id]);
  const chat = useTutorChat(conversation, messages);

  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const pinned = useRef(true);
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
    pinned.current = contentOffset.y + layoutMeasurement.height >= contentSize.height - 80;
  };

  const update = (patch: Parameters<typeof tutorRepo.update>[2]) =>
    mutate(['conversations'], () => tutorRepo.update(db(), conversation.id, patch)).catch(showError);

  const remove = async () => {
    const ok = await confirm({
      title: 'Delete this conversation?',
      message: 'Its messages are deleted from this device. Saved study guides and flashcards are kept.',
      confirmLabel: 'Delete',
      destructive: true,
    });
    if (!ok) return;
    chat.stop();
    await mutate(['conversations'], () => tutorRepo.remove(db(), conversation.id)).catch(showError);
    onDeleted();
  };

  const saveGuide = useCallback(
    async (m: TutorMessage) => {
      try {
        const firstHeading = /^#{1,3}\s+(.+)$/m.exec(m.content)?.[1];
        const id = await mutate(['conversations'], () =>
          tutorRepo.saveGuide(db(), {
            courseId: conversation.courseId,
            title: firstHeading ?? conversation.title,
            content: m.content,
            sources: conversation.context.map((c) => (c.kind === 'image' ? c.label : c.title)),
          }),
        );
        showToast({ message: 'Saved as a study guide', actionLabel: 'Open', onAction: () => router.push(`/tutor/guide/${id}`) });
      } catch (e) {
        showError(e);
      }
    },
    [conversation, router],
  );

  const [cardsBusy, setCardsBusy] = useState(false);
  const makeCards = useCallback(
    async (m: TutorMessage) => {
      if (cardsBusy) return;
      setCardsBusy(true);
      try {
        await makeCardsFromAnswer(m, conversation);
      } catch (e) {
        showError(e);
      } finally {
        setCardsBusy(false);
      }
    },
    [conversation, cardsBusy],
  );

  const lastId = messages[messages.length - 1]?.id;
  const info = modeInfo(conversation.mode);

  return (
    <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      {/* Header: mode and material */}
      <View style={[styles.header, { paddingHorizontal: gutter, borderBottomColor: colors.hairline }]}>
        <View style={styles.titleRow}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="title" numberOfLines={1}>
              {conversation.title}
            </Text>
            <Text variant="small" tone="muted" numberOfLines={1}>
              {conversation.courseName ?? 'No course'} · {info.hint}
            </Text>
          </View>
          <IconButton icon={Trash} label="Delete conversation" onPress={remove} />
          {accessory}
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.modes}>
          {MODES.map((m) => {
            const on = m.mode === conversation.mode;
            return (
              <PressableScale
                key={m.mode}
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
                accessibilityHint={m.hint}
                onPress={() => update({ mode: m.mode })}
                style={[styles.mode, { backgroundColor: on ? colors.accentSoft : colors.raised, borderColor: on ? colors.accent : colors.hairline }]}
              >
                <Text variant="label" tone={on ? 'accent' : 'secondary'}>
                  {m.label}
                </Text>
              </PressableScale>
            );
          })}
        </ScrollView>
        <MaterialPicker value={conversation.context} onChange={(context) => update({ context })} courseId={conversation.courseId} allowPhotos={false} />
      </View>

      {/* Messages */}
      <ScrollView
        ref={scroller}
        style={styles.fill}
        contentContainerStyle={[styles.messages, { paddingHorizontal: gutter }]}
        onScroll={onScroll}
        scrollEventThrottle={64}
        onContentSizeChange={() => {
          if (pinned.current) scroller.current?.scrollToEnd({ animated: false });
        }}
        keyboardShouldPersistTaps="handled"
      >
        {!configured ? (
          <View style={[styles.banner, { backgroundColor: colors.raised, borderColor: colors.hairline }]}>
            <PlugZap size={18} color={colors.textSecondary} strokeWidth={1.75} />
            <Text variant="small" tone="secondary" style={{ flex: 1 }}>
              The tutor needs your Emerald AI server. Run it on your PC (see server/README.md), then enter its address and access token in Settings.
            </Text>
            <Button label="Open Settings" size="sm" onPress={() => router.push('/settings')} />
          </View>
        ) : null}
        {!messages.length ? <StarterHint mode={conversation.mode} hasMaterial={conversation.context.length > 0} /> : null}
        {messages.map((m) => (
          <MessageView
            key={m.id}
            message={m}
            liveText={chat.live?.messageId === m.id ? chat.live.text : undefined}
            livePhase={chat.live?.messageId === m.id ? chat.live.phase : undefined}
            liveProgress={chat.live?.messageId === m.id ? chat.live.progress : undefined}
            isLast={m.id === lastId}
            busy={chat.busy || cardsBusy}
            onRetry={() => chat.retry().catch(showError)}
            onSaveGuide={saveGuide}
            onMakeCards={makeCards}
          />
        ))}
      </ScrollView>

      <Composer
        conversation={conversation}
        disabled={!configured}
        busy={chat.busy}
        placeholder={info.placeholder}
        onSend={(text, photos) => {
          pinned.current = true;
          return chat.send(text, photos);
        }}
        onStop={chat.stop}
      />
    </KeyboardAvoidingView>
  );
}

function StarterHint({ mode, hasMaterial }: { mode: Conversation['mode']; hasMaterial: boolean }) {
  const info = modeInfo(mode);
  return (
    <View style={{ gap: space[2], paddingVertical: space[6], maxWidth: 560 }}>
      <Text variant="heading">{info.label}</Text>
      <Text variant="body" tone="secondary">
        {info.hint}.{' '}
        {hasMaterial
          ? 'Your selected material is attached to every message in this conversation.'
          : 'Attach PDF or notebook pages above so answers can use and cite your own material.'}
      </Text>
    </View>
  );
}

function Composer({
  conversation,
  disabled,
  busy,
  placeholder,
  onSend,
  onStop,
}: {
  conversation: Conversation;
  disabled: boolean;
  busy: boolean;
  placeholder: string;
  onSend: (text: string, photos: MaterialItem[]) => Promise<void>;
  onStop: () => void;
}) {
  const { colors } = useTheme();
  const { gutter } = useLayout();
  const [text, setText] = useState('');
  const [photos, setPhotos] = useState<MaterialItem[]>([]);
  const [adding, setAdding] = useState(false);
  const canSend = !disabled && !busy && (text.trim().length > 0 || photos.length > 0 || conversation.context.length > 0);

  const addPhoto = async (source: 'camera' | 'library') => {
    try {
      if (source === 'camera') {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) throw new Error('Camera access was not allowed. You can allow it in Android settings.');
      }
      const result =
        source === 'camera'
          ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.9 })
          : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.9, allowsMultipleSelection: true, selectionLimit: 6 });
      if (result.canceled) return;
      setAdding(true);
      const added: MaterialItem[] = [];
      for (const asset of result.assets) {
        added.push({ kind: 'image', label: asset.fileName ?? 'Photo', dataUrl: await photoToDataUrl(asset.uri) });
      }
      setPhotos((p) => [...p, ...added]);
    } catch (e) {
      showError(e);
    } finally {
      setAdding(false);
    }
  };

  const submit = () => {
    if (!canSend) return;
    const t = text;
    const p = photos;
    setText('');
    setPhotos([]);
    onSend(t, p).catch(showError);
  };

  return (
    <View style={[styles.composerWrap, { paddingHorizontal: gutter, borderTopColor: colors.hairline, backgroundColor: colors.background }]}>
      <MaterialNotice items={[...conversation.context, ...photos]} />
      {photos.length ? (
        <View style={styles.photoRow}>
          {photos.map((p, i) => (
            <View key={`${i}-${p.kind === 'image' ? p.label : ''}`} style={[styles.photoChip, { backgroundColor: colors.raised, borderColor: colors.hairline }]}>
              <ImageIcon size={14} color={colors.textSecondary} strokeWidth={1.75} />
              <Text variant="small" numberOfLines={1} style={{ maxWidth: 200 }}>
                {p.kind === 'image' ? p.label : ''}
              </Text>
              <PressableScale accessibilityRole="button" accessibilityLabel="Remove photo" hitSlop={10} onPress={() => setPhotos((all) => all.filter((_, j) => j !== i))}>
                <X size={14} color={colors.textMuted} strokeWidth={2} />
              </PressableScale>
            </View>
          ))}
        </View>
      ) : null}
      <View style={[styles.composer, { backgroundColor: colors.surface, borderColor: colors.hairlineStrong }]}>
        {Platform.OS !== 'web' ? <IconButton icon={Camera} label="Take a photo to attach" onPress={() => addPhoto('camera')} disabled={adding || busy} /> : null}
        <IconButton icon={ImageIcon} label="Attach images" onPress={() => addPhoto('library')} disabled={adding || busy} />
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder={disabled ? 'Connect the AI server in Settings to start' : placeholder}
          placeholderTextColor={colors.textMuted}
          multiline
          editable={!disabled}
          accessibilityLabel="Message"
          style={[styles.input, { color: colors.text, fontFamily: fontFamily.regular }]}
          onKeyPress={(e) => {
            // Hardware keyboards: Enter sends, Shift+Enter adds a line (web and Android keyboards with this event).
            const ne = e.nativeEvent as { key: string; shiftKey?: boolean };
            if (ne.key === 'Enter' && !ne.shiftKey && Platform.OS === 'web') {
              e.preventDefault();
              submit();
            }
          }}
        />
        {busy ? (
          <PressableScale accessibilityRole="button" accessibilityLabel="Stop the answer" onPress={onStop} style={[styles.send, { backgroundColor: colors.text }]}>
            <Square size={14} color={colors.background} fill={colors.background} strokeWidth={2} />
          </PressableScale>
        ) : (
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel="Send"
            accessibilityState={{ disabled: !canSend }}
            disabled={!canSend}
            onPress={submit}
            style={[styles.send, { backgroundColor: canSend ? colors.primary : colors.raised }]}
          >
            <ArrowUp size={18} color={canSend ? colors.onPrimary : colors.textMuted} strokeWidth={2.25} />
          </PressableScale>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  header: { gap: space[3], paddingVertical: space[3], borderBottomWidth: StyleSheet.hairlineWidth },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  modes: { gap: space[2], paddingRight: space[4] },
  mode: { minHeight: 36, paddingHorizontal: space[3], borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth, justifyContent: 'center' },
  messages: { gap: space[6], paddingVertical: space[6], maxWidth: 920, width: '100%', alignSelf: 'center' },
  banner: { flexDirection: 'row', alignItems: 'center', gap: space[3], padding: space[4], borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth },
  composerWrap: { gap: space[2], paddingTop: space[3], paddingBottom: space[4], borderTopWidth: StyleSheet.hairlineWidth },
  photoRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  photoChip: { flexDirection: 'row', alignItems: 'center', gap: space[2], minHeight: 32, paddingHorizontal: space[3], borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: space[1], padding: space[1], borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth },
  input: { flex: 1, minHeight: 44, maxHeight: 200, fontSize: 15, lineHeight: 22, paddingHorizontal: space[2], paddingTop: 11, paddingBottom: 11 },
  send: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', margin: 2 },
});
