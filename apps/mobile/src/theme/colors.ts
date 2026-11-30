import { Color } from "expo-router";
import { type ColorValue, Platform, useColorScheme } from "react-native";

export type ThemeMode = "system" | "light" | "dark";

/**
 * Static-safe platform semantic colors.
 * Resolved natively on iOS (UIKit) and Android (Material 3 Dynamic),
 * automatically adapting to light/dark mode and accessibility contrast.
 */
export const colors: {
  label: ColorValue;
  secondaryLabel: ColorValue;
  tertiaryLabel: ColorValue;
  systemBackground: ColorValue;
  secondarySystemBackground: ColorValue;
  tertiarySystemBackground: ColorValue;
  groupedBackground: ColorValue;
  secondaryGroupedBackground: ColorValue;
  separator: ColorValue;
  systemFill: ColorValue;
  tint: ColorValue;
  destructive: ColorValue;
  warning: ColorValue;
  success: ColorValue;
  favorite: ColorValue;
  onTint: string;
} = {
  label: Platform.select({
    ios: Color.ios.label,
    android: Color.android.dynamic.onSurface,
    default: "#09090b",
  }),
  secondaryLabel: Platform.select({
    ios: Color.ios.secondaryLabel,
    android: Color.android.dynamic.onSurfaceVariant,
    default: "#71717a",
  }),
  tertiaryLabel: Platform.select({
    ios: Color.ios.tertiaryLabel,
    android: Color.android.dynamic.outline,
    default: "#a1a1aa",
  }),
  systemBackground: Platform.select({
    ios: Color.ios.systemBackground,
    android: Color.android.dynamic.surface,
    default: "#ffffff",
  }),
  secondarySystemBackground: Platform.select({
    ios: Color.ios.secondarySystemBackground,
    android: Color.android.dynamic.surfaceContainerLow,
    default: "#f4f4f5",
  }),
  tertiarySystemBackground: Platform.select({
    ios: Color.ios.tertiarySystemBackground,
    android: Color.android.dynamic.surfaceContainer,
    default: "#fafafa",
  }),
  groupedBackground: Platform.select({
    ios: Color.ios.systemGroupedBackground,
    android: Color.android.dynamic.surfaceContainerLowest,
    default: "#f2f2f7",
  }),
  secondaryGroupedBackground: Platform.select({
    ios: Color.ios.secondarySystemGroupedBackground,
    android: Color.android.dynamic.surfaceContainerHigh,
    default: "#ffffff",
  }),
  separator: Platform.select({
    ios: Color.ios.separator,
    android: Color.android.dynamic.outlineVariant,
    default: "#e4e4e7",
  }),
  systemFill: Platform.select({
    ios: Color.ios.tertiarySystemFill,
    android: Color.android.dynamic.surfaceContainerHighest,
    default: "#e4e4e7",
  }),
  tint: Platform.select({
    ios: Color.ios.systemBlue,
    android: Color.android.dynamic.primary,
    default: "#007aff",
  }),
  destructive: Platform.select({
    ios: Color.ios.systemRed,
    android: Color.android.dynamic.error,
    default: "#dc2626",
  }),
  warning: Platform.select({
    ios: Color.ios.systemOrange,
    android: Color.android.dynamic.tertiary,
    default: "#d97706",
  }),
  success: Platform.select({
    ios: Color.ios.systemGreen,
    android: Color.android.dynamic.primary,
    default: "#16a34a",
  }),
  favorite: Platform.select({
    ios: Color.ios.systemYellow,
    android: Color.android.dynamic.tertiary,
    default: "#eab308",
  }),
  onTint: "#ffffff",
};

/**
 * Keyora neutral brand palette + Reanimated-safe static hex colors.
 * Never pass PlatformColor/Color objects into Reanimated worklet styles;
 * consume these via useBrandColors() instead.
 */
const brandPalettes = {
  light: {
    accent: "#18181b",
    accentContrast: "#fafafa",
    hairline: "rgba(9, 9, 11, 0.08)",
    rowHighlight: "rgba(9, 9, 11, 0.05)",
    surfaceSolid: "#ffffff",
    surfaceSubtle: "#f4f4f5",
    destructiveBg: "#dc2626",
    destructiveSoft: "rgba(220, 38, 38, 0.12)",
    warningSoft: "rgba(217, 119, 6, 0.14)",
    successSoft: "rgba(22, 163, 74, 0.12)",
    copyBg: "#18181b",
    toastBg: "#18181b",
    toastText: "#fafafa",
    tintHex: "#007aff",
  },
  dark: {
    accent: "#fafafa",
    accentContrast: "#09090b",
    hairline: "rgba(250, 250, 250, 0.12)",
    rowHighlight: "rgba(250, 250, 250, 0.08)",
    surfaceSolid: "#1c1c1e",
    surfaceSubtle: "#2c2c2e",
    destructiveBg: "#ef4444",
    destructiveSoft: "rgba(239, 68, 68, 0.18)",
    warningSoft: "rgba(251, 191, 36, 0.18)",
    successSoft: "rgba(74, 222, 128, 0.16)",
    copyBg: "#3f3f46",
    toastBg: "#27272a",
    toastText: "#fafafa",
    tintHex: "#0a84ff",
  },
} as const;

export type BrandColors =
  | (typeof brandPalettes)["light"]
  | (typeof brandPalettes)["dark"];

export function resolveColorScheme(
  mode: ThemeMode,
  systemScheme: "light" | "dark" | null | undefined,
): "light" | "dark" {
  if (mode === "light" || mode === "dark") return mode;
  return systemScheme === "dark" ? "dark" : "light";
}

export function useBrandColors(overrideMode?: ThemeMode) {
  const systemScheme = useColorScheme();
  const scheme = overrideMode
    ? resolveColorScheme(overrideMode, systemScheme)
    : systemScheme === "dark"
      ? "dark"
      : "light";
  return {
    scheme,
    isDark: scheme === "dark",
    brand: brandPalettes[scheme],
  };
}
