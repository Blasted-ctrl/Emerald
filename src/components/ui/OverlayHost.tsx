import { useEffect } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown, FadeOutDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useOverlayStore } from '@/stores/overlayStore';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';

import { Button } from './Button';
import { PressableScale } from './Pressable';
import { Text } from './Text';

const TOAST_MS = 4500;

/** Renders the global confirm dialog and toast. Mount once at the root. */
export function OverlayHost() {
  return (
    <>
      <ConfirmDialog />
      <ToastView />
    </>
  );
}

function ConfirmDialog() {
  const { colors } = useTheme();
  const request = useOverlayStore((s) => s.confirmRequest);
  const resolve = useOverlayStore((s) => s.resolveConfirm);

  return (
    <Modal
      visible={!!request}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={() => resolve(false)}
    >
      <Pressable
        style={[styles.scrim, { backgroundColor: colors.scrim }]}
        onPress={() => resolve(false)}
        accessibilityRole="button"
        accessibilityLabel="Dismiss dialog"
      >
        {request ? (
          <Pressable
            accessibilityRole="alert"
            style={[styles.dialog, { backgroundColor: colors.surface, borderColor: colors.hairlineStrong }]}
            onPress={() => undefined}
          >
            <Text variant="title">{request.title}</Text>
            {request.message ? (
              <Text variant="body" tone="secondary">
                {request.message}
              </Text>
            ) : null}
            {request.details?.length ? (
              <View style={[styles.details, { backgroundColor: colors.raised }]}>
                {request.details.map((d) => (
                  <Text key={d} variant="small" tone="secondary">
                    {d}
                  </Text>
                ))}
              </View>
            ) : null}
            <View style={styles.actions}>
              <Button
                label={request.cancelLabel ?? 'Cancel'}
                variant="ghost"
                onPress={() => resolve(false)}
              />
              <Button
                label={request.confirmLabel ?? 'Confirm'}
                variant={request.destructive ? 'danger' : 'primary'}
                onPress={() => resolve(true)}
              />
            </View>
          </Pressable>
        ) : null}
      </Pressable>
    </Modal>
  );
}

function ToastView() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const toast = useOverlayStore((s) => s.toast);
  const dismiss = useOverlayStore((s) => s.dismissToast);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => dismiss(toast.id), TOAST_MS);
    return () => clearTimeout(t);
  }, [toast, dismiss]);

  if (!toast) return null;
  return (
    <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, styles.toastLayer]}>
      <Animated.View
        key={toast.id}
        entering={FadeInDown.duration(220)}
        exiting={FadeOutDown.duration(150)}
        accessibilityLiveRegion="polite"
        style={[
          styles.toast,
          {
            marginBottom: insets.bottom + space[6],
            backgroundColor: colors.inverseSurface,
          },
        ]}
      >
        <Text
          variant="label"
          style={{
            color: toast.tone === 'danger' ? colors.inverseDanger : colors.inverseText,
            flexShrink: 1,
          }}
        >
          {toast.message}
        </Text>
        {toast.actionLabel ? (
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel={toast.actionLabel}
            hitSlop={8}
            onPress={() => {
              toast.onAction?.();
              dismiss(toast.id);
            }}
            style={styles.toastAction}
          >
            <Text variant="label" style={{ color: colors.inverseAccent }}>
              {toast.actionLabel}
            </Text>
          </PressableScale>
        ) : null}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space[6] },
  dialog: {
    width: '100%',
    maxWidth: 440,
    borderRadius: radius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    padding: space[6],
    gap: space[3],
  },
  details: { borderRadius: radius.md, padding: space[3], gap: space[1] },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: space[2], marginTop: space[2] },
  toastLayer: { justifyContent: 'flex-end', alignItems: 'center', zIndex: 1000 },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[4],
    maxWidth: 520,
    minHeight: 44,
    paddingHorizontal: space[4],
    paddingVertical: space[2],
    borderRadius: radius.md,
    marginHorizontal: space[4],
  },
  toastAction: { minHeight: 32, justifyContent: 'center' },
});
