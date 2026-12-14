import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, severityColor } from '../theme';

export function SeverityBadge({ severity }: { severity?: string }) {
  if (!severity) return null;
  const color = severityColor(severity);
  return (
    <View style={[styles.badge, { borderColor: color }]}>
      <Text style={[styles.badgeText, { color }]}>{severity.toUpperCase()}</Text>
    </View>
  );
}

export function ToolBadge({ label }: { label: string }) {
  return (
    <View style={styles.toolBadge}>
      <Text style={styles.toolBadgeText}>🤖 {label}</Text>
    </View>
  );
}

/** Horizontal single-select chip row used for service + severity pickers. */
export function ChipPicker<T extends string>({
  label,
  options,
  value,
  onChange,
  colorFor,
}: {
  label: string;
  options: readonly T[];
  value: T;
  onChange: (next: T) => void;
  colorFor?: (option: T) => string;
}) {
  return (
    <View style={styles.pickerWrap}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.chipRow}>
        {options.map((option) => {
          const selected = option === value;
          const tint = colorFor?.(option);
          return (
            <Pressable
              key={option}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={() => onChange(option)}
              style={[
                styles.chip,
                selected && styles.chipSelected,
                selected && tint ? { borderColor: tint, backgroundColor: tint } : null,
              ]}>
              <Text
                style={[
                  styles.chipText,
                  selected && tint ? styles.chipTextOnTint : selected && styles.chipTextSelected,
                ]}>
                {option}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export const styles = StyleSheet.create({
  badge: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
    alignSelf: 'flex-start',
  },
  badgeText: { fontSize: 11, fontWeight: '800', letterSpacing: 0.5 },
  toolBadge: {
    backgroundColor: colors.toolBadge,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
    alignSelf: 'flex-start',
  },
  toolBadgeText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  pickerWrap: { gap: 8 },
  label: { color: colors.muted, fontSize: 12, fontWeight: '700', letterSpacing: 0.6, textTransform: 'uppercase' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    borderWidth: 1,
    borderColor: colors.cardBorder,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 9,
    backgroundColor: colors.bg,
  },
  chipSelected: { borderColor: colors.accent, backgroundColor: colors.accent },
  chipText: { color: colors.text, fontSize: 14, fontWeight: '600' },
  chipTextSelected: { color: colors.accentText },
  chipTextOnTint: { color: '#14100A' },
});
