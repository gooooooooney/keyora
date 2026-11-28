import type { ReactNode } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  type TextInputProps,
  View,
} from "react-native";
import type { ColorPalette } from "../theme/tokens";

export function Button({
  label,
  onPress,
  palette,
  variant = "primary",
  disabled = false,
  loading = false,
  compact = false,
}: {
  label: string;
  onPress: () => void;
  palette: ColorPalette;
  variant?: "primary" | "secondary" | "danger" | "ghost";
  disabled?: boolean;
  loading?: boolean;
  compact?: boolean;
}) {
  const bg =
    variant === "primary"
      ? palette.primary
      : variant === "danger"
        ? palette.danger
        : variant === "secondary"
          ? palette.surfaceMuted
          : "transparent";
  const fg =
    variant === "primary"
      ? palette.primaryText
      : variant === "danger"
        ? "#ffffff"
        : palette.text;
  const borderColor =
    variant === "secondary"
      ? palette.border
      : variant === "ghost"
        ? "transparent"
        : bg;

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.button,
        compact && styles.buttonCompact,
        {
          backgroundColor: bg,
          borderColor,
          opacity: disabled || loading ? 0.5 : pressed ? 0.8 : 1,
        },
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={fg} />
      ) : (
        <Text
          style={[
            styles.buttonText,
            compact && styles.buttonTextCompact,
            { color: fg },
          ]}
        >
          {label}
        </Text>
      )}
    </Pressable>
  );
}

export function TextField({
  label,
  palette,
  helper,
  rightSlot,
  ...inputProps
}: TextInputProps & {
  label: string;
  palette: ColorPalette;
  helper?: string;
  rightSlot?: ReactNode;
}) {
  return (
    <View style={styles.fieldGroup}>
      <View style={styles.fieldLabelRow}>
        <Text style={[styles.fieldLabel, { color: palette.text }]}>
          {label}
        </Text>
        {rightSlot}
      </View>
      <TextInput
        placeholderTextColor={palette.textMuted}
        style={[
          styles.input,
          inputProps.multiline && styles.multilineInput,
          {
            backgroundColor: palette.surface,
            borderColor: palette.border,
            color: palette.text,
          },
        ]}
        {...inputProps}
      />
      {helper ? (
        <Text style={[styles.helper, { color: palette.textMuted }]}>
          {helper}
        </Text>
      ) : null}
    </View>
  );
}

export function Banner({
  message,
  kind,
  palette,
  onDismiss,
}: {
  message: string;
  kind: "error" | "notice" | "warning";
  palette: ColorPalette;
  onDismiss?: () => void;
}) {
  const bg =
    kind === "error"
      ? palette.dangerSurface
      : kind === "warning"
        ? palette.warningSurface
        : palette.surfaceMuted;
  const fg =
    kind === "error"
      ? palette.danger
      : kind === "warning"
        ? palette.warning
        : palette.text;
  return (
    <Pressable
      onPress={onDismiss}
      style={[
        styles.banner,
        { backgroundColor: bg, borderColor: palette.border },
      ]}
    >
      <Text style={[styles.bannerText, { color: fg }]}>{message}</Text>
    </Pressable>
  );
}

export function Chip({
  label,
  active,
  onPress,
  palette,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
  palette: ColorPalette;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={[
        styles.chip,
        {
          backgroundColor: active ? palette.primary : palette.surfaceMuted,
          borderColor: active ? palette.primary : palette.border,
        },
      ]}
    >
      <Text
        style={[
          styles.chipText,
          { color: active ? palette.primaryText : palette.text },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export function ModalHeader({
  title,
  onClose,
  palette,
  rightSlot,
}: {
  title: string;
  onClose: () => void;
  palette: ColorPalette;
  rightSlot?: ReactNode;
}) {
  return (
    <View
      style={[
        styles.modalHeader,
        {
          borderBottomColor: palette.border,
          backgroundColor: palette.background,
        },
      ]}
    >
      <Pressable onPress={onClose} hitSlop={8}>
        <Text style={[styles.modalAction, { color: palette.textMuted }]}>
          关闭
        </Text>
      </Pressable>
      <Text
        style={[styles.modalTitle, { color: palette.text }]}
        numberOfLines={1}
      >
        {title}
      </Text>
      <View style={styles.modalRight}>{rightSlot}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  buttonCompact: {
    minHeight: 34,
    paddingHorizontal: 12,
    borderRadius: 8,
  },
  buttonText: {
    fontSize: 15,
    fontWeight: "600",
  },
  buttonTextCompact: {
    fontSize: 13,
  },
  fieldGroup: {
    gap: 6,
  },
  fieldLabelRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: "600",
  },
  input: {
    minHeight: 44,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
  },
  multilineInput: {
    minHeight: 96,
    textAlignVertical: "top",
  },
  helper: {
    fontSize: 12,
    lineHeight: 17,
  },
  banner: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  bannerText: {
    fontSize: 13,
    lineHeight: 18,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  chipText: {
    fontSize: 13,
    fontWeight: "500",
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: "600",
    flex: 1,
    textAlign: "center",
  },
  modalAction: {
    fontSize: 15,
    minWidth: 48,
  },
  modalRight: {
    minWidth: 48,
    alignItems: "flex-end",
  },
});
