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
 * Keyora Precision Optical Glass palette + Reanimated-safe static hex/rgba colors.
 * Ice Cyan / Cobalt tech accent paired with neutral titanium surfaces.
 * Never pass PlatformColor/Color objects into Reanimated worklet styles;
 * consume these via useBrandColors() instead.
 */
const brandPalettes = {
  light: {
    accent: "#1D4ED8",
    accentContrast: "#ffffff",
    techCyan: "#0284C7",
    techCobalt: "#2563EB",
    techSoft: "rgba(37, 99, 235, 0.10)",
    techBorder: "rgba(37, 99, 235, 0.22)",
    specularBorder: "rgba(255, 255, 255, 0.78)",
    hairline: "rgba(15, 23, 42, 0.09)",
    rowHighlight: "rgba(37, 99, 235, 0.06)",
    surfaceSolid: "#ffffff",
    surfaceSubtle: "#f1f5f9",
    surfaceGlass: "rgba(255, 255, 255, 0.76)",
    stageBackground: "#eef3f9",
    stageGradient:
      "radial-gradient(ellipse 85% 55% at 50% -8%, rgba(56, 189, 248, 0.24) 0%, rgba(37, 99, 235, 0.09) 42%, transparent 74%), radial-gradient(circle at 88% 22%, rgba(99, 102, 241, 0.14) 0%, transparent 48%), radial-gradient(circle at 12% 78%, rgba(14, 165, 233, 0.12) 0%, transparent 52%)",
    subtleAuraGradient:
      "radial-gradient(ellipse 90% 42% at 50% -10%, rgba(56, 189, 248, 0.16) 0%, rgba(37, 99, 235, 0.05) 48%, transparent 78%)",
    dotMatrixColor: "rgba(15, 23, 42, 0.06)",
    buttonGradient:
      "linear-gradient(135deg, #0284C7 0%, #2563EB 58%, #1D4ED8 100%)",
    emblemGradient:
      "linear-gradient(145deg, #0F172A 0%, #1E293B 55%, #1D4ED8 100%)",
    emblemRing: "rgba(37, 99, 235, 0.24)",
    emblemHalo: "rgba(56, 189, 248, 0.16)",
    emblemGlow: "0 10px 28px rgba(37, 99, 235, 0.24)",
    buttonGlow: "0 6px 18px rgba(37, 99, 235, 0.26)",
    destructiveBg: "#dc2626",
    destructiveSoft: "rgba(220, 38, 38, 0.12)",
    warningSoft: "rgba(217, 119, 6, 0.14)",
    successSoft: "rgba(16, 185, 129, 0.12)",
    liveDot: "#0EA5E9",
    copyBg: "#0284C7",
    toastBg: "#0f172a",
    toastText: "#f8fafc",
    tintHex: "#2563EB",
  },
  dark: {
    accent: "#38BDF8",
    accentContrast: "#041220",
    techCyan: "#38BDF8",
    techCobalt: "#60A5FA",
    techSoft: "rgba(56, 189, 248, 0.14)",
    techBorder: "rgba(56, 189, 248, 0.28)",
    specularBorder: "rgba(255, 255, 255, 0.14)",
    hairline: "rgba(148, 163, 184, 0.16)",
    rowHighlight: "rgba(56, 189, 248, 0.10)",
    surfaceSolid: "#111827",
    surfaceSubtle: "#1e293b",
    surfaceGlass: "rgba(15, 23, 42, 0.72)",
    stageBackground: "#070B14",
    stageGradient:
      "radial-gradient(ellipse 85% 55% at 50% -8%, rgba(56, 189, 248, 0.24) 0%, rgba(37, 99, 235, 0.14) 40%, transparent 74%), radial-gradient(circle at 86% 24%, rgba(99, 102, 241, 0.16) 0%, transparent 48%), radial-gradient(circle at 14% 76%, rgba(14, 165, 233, 0.14) 0%, transparent 52%)",
    subtleAuraGradient:
      "radial-gradient(ellipse 90% 42% at 50% -10%, rgba(56, 189, 248, 0.16) 0%, rgba(37, 99, 235, 0.08) 45%, transparent 76%)",
    dotMatrixColor: "rgba(148, 163, 184, 0.10)",
    buttonGradient:
      "linear-gradient(135deg, #38BDF8 0%, #3B82F6 60%, #2563EB 100%)",
    emblemGradient:
      "linear-gradient(145deg, #0F172A 0%, #172554 55%, #0284C7 100%)",
    emblemRing: "rgba(56, 189, 248, 0.34)",
    emblemHalo: "rgba(56, 189, 248, 0.16)",
    emblemGlow: "0 12px 32px rgba(56, 189, 248, 0.28)",
    buttonGlow: "0 6px 20px rgba(56, 189, 248, 0.28)",
    destructiveBg: "#ef4444",
    destructiveSoft: "rgba(239, 68, 68, 0.18)",
    warningSoft: "rgba(251, 191, 36, 0.18)",
    successSoft: "rgba(52, 211, 153, 0.16)",
    liveDot: "#38BDF8",
    copyBg: "#0284C7",
    toastBg: "#1e293b",
    toastText: "#f8fafc",
    tintHex: "#38BDF8",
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
