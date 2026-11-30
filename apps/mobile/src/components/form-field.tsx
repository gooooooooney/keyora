import type { ReactNode } from "react";
import {
  StyleSheet,
  TextInput,
  type TextInputProps,
  useColorScheme,
  View,
} from "react-native";
import { colors, radius, spacing, type, useBrandColors } from "@/theme";
import { ThemedText } from "./themed-text";

export function FormField({
  label,
  helper,
  rightSlot,
  mono = false,
  multiline = false,
  style,
  ...inputProps
}: TextInputProps & {
  label: string;
  helper?: string;
  rightSlot?: ReactNode;
  mono?: boolean;
}) {
  useColorScheme();
  const { brand } = useBrandColors();

  return (
    <View style={styles.field}>
      <View style={styles.header}>
        <ThemedText variant="caption" style={styles.label}>
          {label}
        </ThemedText>
        {rightSlot}
      </View>
      <TextInput
        placeholderTextColor={colors.tertiaryLabel as string}
        multiline={multiline}
        style={[
          styles.input,
          mono ? type.mono : type.callout,
          {
            backgroundColor: colors.secondarySystemBackground,
            borderColor: brand.hairline,
            color: colors.label,
          },
          multiline && styles.multiline,
          style,
        ]}
        {...inputProps}
      />
      {helper ? (
        <ThemedText variant="footnote" style={styles.helper}>
          {helper}
        </ThemedText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  field: {
    gap: spacing.xs,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  label: {
    textTransform: "none",
  },
  input: {
    minHeight: 46,
    borderWidth: 1,
    borderRadius: radius.md,
    borderCurve: "continuous",
    paddingHorizontal: spacing.smMd,
    paddingVertical: spacing.smMd,
  },
  multiline: {
    minHeight: 96,
    textAlignVertical: "top",
  },
  helper: {
    paddingHorizontal: spacing.xs,
  },
});
