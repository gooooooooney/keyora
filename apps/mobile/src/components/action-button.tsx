import {
  ActivityIndicator,
  type StyleProp,
  StyleSheet,
  type ViewStyle,
} from "react-native";
import { colors, radius, spacing, useBrandColors } from "@/theme";
import { PressableScale } from "./pressable-scale";
import { type AppSymbolName, SymbolIcon } from "./symbol-icon";
import { ThemedText } from "./themed-text";

export type ActionButtonVariant =
  | "primary"
  | "secondary"
  | "destructive"
  | "ghost";
export type ActionButtonSize = "sm" | "md";

export function ActionButton({
  title,
  variant = "primary",
  size = "md",
  icon,
  loading = false,
  disabled = false,
  haptic = true,
  style,
  onPress,
}: {
  title: string;
  variant?: ActionButtonVariant;
  size?: ActionButtonSize;
  icon?: AppSymbolName;
  loading?: boolean;
  disabled?: boolean;
  haptic?: boolean;
  style?: StyleProp<ViewStyle>;
  onPress?: () => void;
}) {
  const { brand } = useBrandColors();
  const isDisabled = disabled || loading;

  const paletteStyle: ViewStyle =
    variant === "primary"
      ? {
          backgroundColor: brand.accent,
          experimental_backgroundImage: brand.buttonGradient,
          borderWidth: 1,
          borderColor: brand.specularBorder,
          boxShadow: isDisabled ? undefined : brand.buttonGlow,
        }
      : variant === "destructive"
        ? { backgroundColor: brand.destructiveBg }
        : variant === "secondary"
          ? {
              backgroundColor: colors.secondarySystemBackground,
              borderWidth: 1,
              borderColor: brand.techBorder,
            }
          : { backgroundColor: "transparent" };

  const textColor =
    variant === "primary"
      ? "#ffffff"
      : variant === "destructive"
        ? colors.onTint
        : colors.label;

  const sizeStyle: ViewStyle =
    size === "sm"
      ? {
          minHeight: 36,
          paddingVertical: spacing.sm,
          paddingHorizontal: spacing.smMd,
        }
      : {
          minHeight: 48,
          paddingVertical: spacing.smMd,
          paddingHorizontal: spacing.md,
        };

  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      disabled={isDisabled}
      haptic={haptic}
      onPress={onPress}
      style={[
        styles.button,
        sizeStyle,
        paletteStyle,
        isDisabled && styles.disabled,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={textColor as string} />
      ) : (
        <>
          {icon ? (
            <SymbolIcon
              name={icon}
              size={size === "sm" ? 15 : 17}
              color={textColor}
              weight="semibold"
            />
          ) : null}
          <ThemedText
            variant={size === "sm" ? "footnote" : "headline"}
            style={{
              color: textColor,
              fontWeight: "600",
            }}
            numberOfLines={1}
          >
            {title}
          </ThemedText>
        </>
      )}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  button: {
    borderRadius: radius.md,
    borderCurve: "continuous",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
  },
  disabled: {
    opacity: 0.45,
  },
});
