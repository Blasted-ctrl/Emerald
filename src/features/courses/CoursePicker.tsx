import { StyleSheet, View } from 'react-native';

import { Dot, FieldLabel, PressableScale, Text } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';
import type { Course } from '@/types/models';

/** Chip list for choosing a course in forms. */
export function CoursePicker({
  courses,
  value,
  onChange,
  label = 'Course',
  allowNone,
  error,
}: {
  courses: Course[];
  value: string | null;
  onChange: (id: string | null) => void;
  label?: string;
  allowNone?: boolean;
  error?: string | null;
}) {
  const { colors } = useTheme();
  const options: { id: string | null; name: string; color: string | null }[] = [
    ...(allowNone ? [{ id: null, name: 'No course', color: null }] : []),
    ...courses.map((c) => ({ id: c.id as string | null, name: c.code || c.name, color: c.color })),
  ];
  return (
    <View style={{ gap: space[2] }}>
      <FieldLabel label={label} required={!allowNone} />
      <View style={styles.wrap} accessibilityRole="radiogroup" accessibilityLabel={label}>
        {options.map((o) => {
          const selected = o.id === value;
          return (
            <PressableScale
              key={o.id ?? 'none'}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              accessibilityLabel={o.name}
              onPress={() => onChange(o.id)}
              style={[
                styles.chip,
                {
                  backgroundColor: selected ? colors.accentSoft : colors.raised,
                  borderColor: selected ? colors.accent : colors.hairline,
                },
              ]}
            >
              {o.color ? <Dot color={o.color} /> : null}
              <Text variant="label" tone={selected ? 'primary' : 'secondary'} numberOfLines={1}>
                {o.name}
              </Text>
            </PressableScale>
          );
        })}
      </View>
      {error ? (
        <Text variant="caption" tone="danger">
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    minHeight: 36,
    paddingHorizontal: space[3],
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    maxWidth: 260,
  },
});
