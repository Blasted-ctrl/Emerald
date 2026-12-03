import { StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated';

import { useTheme } from '@/theme/ThemeProvider';
import { fontFamily } from '@/theme/tokens';

import type { TextElement } from '../types';
import type { InkController, SurfacePage } from './controller';

type Props = {
  pages: SurfacePage[];
  offsets: number[];
  visible: number[];
  controller: InkController;
  tx: SharedValue<number>;
  ty: SharedValue<number>;
  scale: SharedValue<number>;
  editing: { index: number; original: TextElement | null; element: TextElement } | null;
  onEditChange: (element: TextElement) => void;
  onEditEnd: () => void;
};

/**
 * Text boxes are native Text views positioned in document space under the
 * same transform as the canvas, so they stay crisp and selectable by the
 * system keyboard while editing.
 */
export function TextLayer({ pages, offsets, visible, controller, tx, ty, scale, editing, onEditChange, onEditEnd }: Props) {
  const transform = useAnimatedStyle(() => ({
    transform: [{ translateX: tx.value }, { translateY: ty.value }, { scale: scale.value }],
  }));
  const selected = controller.selection;
  const { colors } = useTheme();

  return (
    <Animated.View pointerEvents="box-none" style={[styles.layer, { transformOrigin: 'top left' }, transform]}>
      {visible.map((i) => {
        const page = pages[i]!;
        const texts = controller.state(page.key)?.texts ?? [];
        return texts.map((t) => {
          if (editing?.element.id === t.id) return null;
          const hidden = selected?.pageKey === page.key && selected.textIds.has(t.id);
          return (
            <Text
              key={t.id}
              pointerEvents="none"
              style={[
                styles.text,
                {
                  left: t.x,
                  top: offsets[i]! + t.y,
                  width: t.width,
                  fontSize: t.fontSize,
                  lineHeight: t.fontSize * 1.3,
                  color: t.color,
                  opacity: hidden ? 0.35 : 1,
                },
              ]}
            >
              {t.text}
            </Text>
          );
        });
      })}
      {editing ? (
        <View
          style={[
            styles.editor,
            {
              borderColor: colors.primary,
              left: editing.element.x - 4,
              top: (offsets[editing.index] ?? 0) + editing.element.y - 4,
              width: editing.element.width + 8,
            },
          ]}
        >
          <TextInput
            autoFocus
            multiline
            value={editing.element.text}
            onChangeText={(text) => onEditChange({ ...editing.element, text })}
            onBlur={onEditEnd}
            placeholder="Type"
            placeholderTextColor="#9AA4AE"
            accessibilityLabel="Text box"
            style={[
              styles.text,
              styles.input,
              {
                fontSize: editing.element.fontSize,
                lineHeight: editing.element.fontSize * 1.3,
                color: editing.element.color,
              },
            ]}
          />
        </View>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  layer: { position: 'absolute', left: 0, top: 0, width: 1, height: 1, overflow: 'visible' },
  text: { position: 'absolute', fontFamily: fontFamily.regular },
  editor: {
    position: 'absolute',
    borderWidth: 1.5,
    borderRadius: 4,
    backgroundColor: 'rgba(255,255,255,0.92)',
    padding: 4,
  },
  input: { position: 'relative', padding: 0, margin: 0, minHeight: 24 },
});
