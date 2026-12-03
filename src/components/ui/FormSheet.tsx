import { usePreventRemove, useRouter } from 'expo-router';
import { X } from 'lucide-react-native';
import { useState, type ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useLayout } from '@/hooks/useLayout';
import { confirm, showError } from '@/stores/overlayStore';
import { closeModal } from '@/utils/navigation';
import { useTheme } from '@/theme/ThemeProvider';
import { layout, radius, space } from '@/theme/tokens';

import { Button, IconButton } from './Button';
import { Text } from './Text';

export type FormSheetProps = {
  title: string;
  saveLabel?: string;
  /**
   * Return normally to close the sheet; throw to keep it open and show the
   * error. Return a route to replace the sheet with that screen instead.
   */
  onSave: () => Promise<void | string> | void | string;
  canSave?: boolean;
  /** When true, closing asks before discarding edits. */
  dirty?: boolean;
  children: ReactNode;
  /** Left side of the footer, e.g. a secondary action. */
  footerStart?: ReactNode;
  /**
   * Shows a Delete action. Resolve true when the item was deleted; the sheet
   * then closes without asking about unsaved edits.
   */
  onDelete?: () => Promise<boolean>;
  /** Where to go after a delete (default: back). Use when the previous screen showed the deleted item. */
  afterDeleteHref?: string;
  /** Label of the delete action, e.g. "Move to trash" when the delete can be undone. */
  deleteLabel?: string;
};

/**
 * Container for create/edit routes. Tablets get a centred panel over a scrim
 * (the route is a transparent modal); phones get a full-screen sheet.
 */
export function FormSheet({
  title,
  saveLabel = 'Save',
  onSave,
  canSave = true,
  dirty = false,
  children,
  footerStart,
  onDelete,
  afterDeleteHref,
  deleteLabel = 'Delete',
}: FormSheetProps) {
  const { colors } = useTheme();
  const { isTablet, height } = useLayout();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [allowLeave, setAllowLeave] = useState(false);

  usePreventRemove(dirty && !allowLeave, ({ repeat }) => {
    confirm({
      title: 'Discard changes?',
      message: 'Your edits to this form have not been saved.',
      confirmLabel: 'Discard',
      cancelLabel: 'Keep editing',
      destructive: true,
    }).then((ok) => {
      if (ok) repeat();
    });
  });

  const close = () => closeModal(router);

  const save = async () => {
    if (saving || !canSave) return;
    setSaving(true);
    try {
      const next = await onSave();
      setAllowLeave(true);
      // Let the prevention flag flush before navigating away.
      requestAnimationFrame(() => (typeof next === 'string' ? router.replace(next as never) : closeModal(router)));
    } catch (e) {
      showError(e);
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!onDelete) return;
    try {
      if (await onDelete()) {
        setAllowLeave(true);
        requestAnimationFrame(() =>
          afterDeleteHref ? router.dismissTo(afterDeleteHref as never) : closeModal(router),
        );
      }
    } catch (e) {
      showError(e);
    }
  };

  const panel = (
    <View
      style={[
        styles.panel,
        {
          backgroundColor: colors.surface,
          borderColor: colors.hairlineStrong,
        },
        isTablet
          ? { maxHeight: height - space[16] * 2, borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth }
          : { flex: 1, paddingTop: insets.top },
      ]}
    >
      <View style={[styles.header, { borderColor: colors.hairline }]}>
        <Text variant="title" accessibilityRole="header" style={{ flex: 1 }} numberOfLines={1}>
          {title}
        </Text>
        <IconButton icon={X} label="Close" onPress={close} />
      </View>
      <ScrollView
        style={isTablet ? undefined : { flex: 1 }}
        contentContainerStyle={styles.body}
        keyboardShouldPersistTaps="handled"
      >
        {children}
      </ScrollView>
      <View
        style={[
          styles.footer,
          { borderColor: colors.hairline, paddingBottom: (isTablet ? 0 : insets.bottom) + space[4] },
        ]}
      >
        <View style={styles.footerStart}>
          {onDelete ? <Button label={deleteLabel} variant="danger" onPress={remove} /> : null}
          {footerStart}
        </View>
        <Button label="Cancel" variant="ghost" onPress={close} />
        <Button label={saveLabel} variant="primary" onPress={save} loading={saving} disabled={!canSave} />
      </View>
    </View>
  );

  return (
    <KeyboardAvoidingView
      style={styles.fill}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      {isTablet ? (
        <Animated.View entering={FadeIn.duration(180)} style={[styles.fill, styles.center, { backgroundColor: colors.scrim }]}>
          <Pressable accessibilityRole="button" style={StyleSheet.absoluteFill} onPress={close} accessibilityLabel="Close form" />
          <Animated.View entering={FadeInDown.duration(260)} style={styles.tabletPanelWrap}>
            {panel}
          </Animated.View>
        </Animated.View>
      ) : (
        panel
      )}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center', padding: space[8] },
  tabletPanelWrap: { width: '100%', maxWidth: layout.formMaxWidth },
  panel: { overflow: 'hidden' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    paddingLeft: space[6],
    paddingRight: space[3],
    minHeight: 60,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  body: { padding: space[6], gap: space[5] },
  footerStart: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space[2] },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    paddingHorizontal: space[6],
    paddingTop: space[4],
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});
