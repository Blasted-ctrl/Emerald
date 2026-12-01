import { ImagePlus, Trash2 } from 'lucide-react-native';
import { forwardRef, type ComponentRef } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { Button, Text, TextField } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';

import { CardFace } from './CardFace';

/**
 * Editor for one side of a card: Markdown/LaTeX input, optional image, and a
 * live preview (beside the input on wide screens, below it otherwise).
 */
export const SideEditor = forwardRef<
  ComponentRef<typeof TextInput>,
  {
    label: string;
    value: string;
    onChange: (text: string) => void;
    image: string | null;
    onPickImage?: () => void;
    onRemoveImage?: () => void;
    picking?: boolean;
    placeholder: string;
    sideBySide: boolean;
    autoFocus?: boolean;
  }
>(function SideEditor({ label, value, onChange, image, onPickImage, onRemoveImage, picking, placeholder, sideBySide, autoFocus }, ref) {
  const { colors } = useTheme();
  const empty = !value.trim() && !image;
  return (
    <View style={[styles.root, sideBySide && styles.row]}>
      <View style={[styles.col, { gap: space[3] }]}>
        <TextField
          ref={ref}
          label={label}
          value={value}
          onChangeText={onChange}
          placeholder={placeholder}
          multiline
          autoFocus={autoFocus}
          autoCorrect={false}
          maxLength={8000}
          style={styles.input}
          helper="Markdown and LaTeX: $x^2$ inline, $$\int f$$ on its own line"
        />
        {onPickImage ? (
          <View style={styles.imageActions}>
            <Button label={image ? 'Replace image' : 'Add image'} icon={ImagePlus} size="sm" loading={picking} onPress={onPickImage} />
            {image && onRemoveImage ? <Button label="Remove image" icon={Trash2} size="sm" variant="ghost" onPress={onRemoveImage} /> : null}
          </View>
        ) : null}
      </View>
      <View style={[styles.col, styles.preview, { backgroundColor: colors.background, borderColor: colors.hairline }]}>
        <Text variant="caption" tone="muted">
          {label} preview
        </Text>
        {empty ? (
          <Text variant="small" tone="muted">
            Nothing to show yet
          </Text>
        ) : (
          <CardFace text={value} image={image} imageHeight={160} label={`${label} image`} />
        )}
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  root: { gap: space[3] },
  row: { flexDirection: 'row', alignItems: 'stretch', gap: space[5] },
  col: { flex: 1, minWidth: 0 },
  input: { minHeight: 140 },
  imageActions: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  preview: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.md, padding: space[4], gap: space[3], minHeight: 120 },
});
