import {
  type ColorSchemeName,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { triggerSelectionHaptic } from "@/hooks/use-haptics";
import { colors, radius, shadows, spacing } from "@/theme";
import { ThemedText } from "./themed-text";

export type SegmentedOption<T extends string> = {
  value: T;
  label: string;
};

export type SegmentedControlProps<T extends string> = {
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  accessibilityLabel?: string;
  colorScheme?: ColorSchemeName;
};

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  accessibilityLabel,
}: SegmentedControlProps<T>) {
  return (
    <View
      accessibilityRole="tablist"
      accessibilityLabel={accessibilityLabel}
      style={[styles.track, { backgroundColor: colors.systemFill }]}
    >
      {options.map((option) => {
        const active = value === option.value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="tab"
            accessibilityLabel={option.label}
            accessibilityState={{ selected: active }}
            onPress={() => {
              if (active) return;
              triggerSelectionHaptic();
              onChange(option.value);
            }}
            style={[
              styles.option,
              active && {
                backgroundColor: colors.secondaryGroupedBackground,
                boxShadow: shadows.card,
              },
            ]}
          >
            <ThemedText
              variant="subhead"
              numberOfLines={1}
              style={{
                color: active ? colors.label : colors.secondaryLabel,
                fontWeight: active ? "600" : "400",
              }}
            >
              {option.label}
            </ThemedText>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    width: "100%",
    flexDirection: "row",
    padding: 2,
    borderRadius: radius.full,
    gap: 2,
  },
  option: {
    flex: 1,
    minHeight: 34,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.sm,
  },
});
