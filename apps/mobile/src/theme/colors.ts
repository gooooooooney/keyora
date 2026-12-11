import { Color } from "expo-router";
import { useSyncExternalStore } from "react";
import {
  Appearance,
  type ColorValue,
  Platform,
  useColorScheme,
} from "react-native";

export type ThemeMode = "system" | "light" | "dark";
export type ThemePreset = "emerald" | "quantum" | "titanium" | "amber";

export const DEFAULT_THEME_PRESET: ThemePreset = "emerald";

export const THEME_PRESET_OPTIONS: {
  value: ThemePreset;
  label: string;
  subtitle: string;
  swatchLight: string;
  swatchDark: string;
}[] = [
  {
    value: "emerald",
    label: "极光青绿",
    subtitle: "零知识安全通道",
    swatchLight: "#059669",
    swatchDark: "#10B981",
  },
  {
    value: "quantum",
    label: "量子靛紫",
    subtitle: "Linear 精密光感",
    swatchLight: "#6366F1",
    swatchDark: "#818CF8",
  },
  {
    value: "titanium",
    label: "钛金银灰",
    subtitle: "硬件密钥极简",
    swatchLight: "#27272A",
    swatchDark: "#E4E4E7",
  },
  {
    value: "amber",
    label: "熔岩琥珀",
    subtitle: "高对比工业信号",
    swatchLight: "#D97706",
    swatchDark: "#F59E0B",
  },
];

let currentPreset: ThemePreset = DEFAULT_THEME_PRESET;
const presetListeners = new Set<() => void>();

export function setActiveThemePreset(preset: ThemePreset) {
  if (currentPreset === preset) return;
  currentPreset = preset;
  for (const listener of presetListeners) {
    listener();
  }
}

export function getActiveThemePreset(): ThemePreset {
  return currentPreset;
}

function subscribePreset(listener: () => void) {
  presetListeners.add(listener);
  return () => {
    presetListeners.delete(listener);
  };
}

export function applySystemColorScheme(mode: ThemeMode) {
  if (Platform.OS === "web") return;
  Appearance.setColorScheme(mode === "system" ? "unspecified" : mode);
}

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

type PresetTokens = {
  accent: string;
  accentContrast: string;
  techCyan: string;
  techSoft: string;
  techBorder: string;
  rowHighlight: string;
  stageGradient: string;
  subtleAuraGradient: string;
  buttonGradient: string;
  emblemGradient: string;
  emblemRing: string;
  emblemHalo: string;
  emblemGlow: string;
  buttonGlow: string;
  liveDot: string;
  copyBg: string;
  tintHex: string;
};

type BaseSchemeTokens = {
  specularBorder: string;
  hairline: string;
  surfaceSolid: string;
  surfaceSubtle: string;
  surfaceGlass: string;
  stageBackground: string;
  dotMatrixColor: string;
  destructiveBg: string;
  destructiveSoft: string;
  warningSoft: string;
  successSoft: string;
  toastBg: string;
  toastText: string;
};

const baseSchemes: Record<"light" | "dark", BaseSchemeTokens> = {
  light: {
    specularBorder: "rgba(255, 255, 255, 0.82)",
    hairline: "rgba(15, 23, 42, 0.09)",
    surfaceSolid: "#ffffff",
    surfaceSubtle: "#f1f5f9",
    surfaceGlass: "rgba(255, 255, 255, 0.78)",
    stageBackground: "#eef2f6",
    dotMatrixColor: "rgba(15, 23, 42, 0.065)",
    destructiveBg: "#dc2626",
    destructiveSoft: "rgba(220, 38, 38, 0.12)",
    warningSoft: "rgba(217, 119, 6, 0.14)",
    successSoft: "rgba(16, 185, 129, 0.12)",
    toastBg: "#0f172a",
    toastText: "#f8fafc",
  },
  dark: {
    specularBorder: "rgba(255, 255, 255, 0.15)",
    hairline: "rgba(148, 163, 184, 0.16)",
    surfaceSolid: "#0D131F",
    surfaceSubtle: "#162032",
    surfaceGlass: "rgba(13, 19, 31, 0.78)",
    stageBackground: "#06090F",
    dotMatrixColor: "rgba(148, 163, 184, 0.11)",
    destructiveBg: "#ef4444",
    destructiveSoft: "rgba(239, 68, 68, 0.18)",
    warningSoft: "rgba(251, 191, 36, 0.18)",
    successSoft: "rgba(52, 211, 153, 0.16)",
    toastBg: "#162032",
    toastText: "#f8fafc",
  },
};

const presetPalettes: Record<
  ThemePreset,
  Record<"light" | "dark", PresetTokens>
> = {
  emerald: {
    light: {
      accent: "#059669",
      accentContrast: "#ffffff",
      techCyan: "#0D9488",
      techSoft: "rgba(13, 148, 136, 0.10)",
      techBorder: "rgba(13, 148, 136, 0.24)",
      rowHighlight: "rgba(13, 148, 136, 0.06)",
      stageGradient:
        "radial-gradient(ellipse 85% 55% at 50% -8%, rgba(20, 184, 166, 0.22) 0%, rgba(16, 185, 129, 0.08) 44%, transparent 74%), radial-gradient(circle at 86% 24%, rgba(6, 182, 212, 0.14) 0%, transparent 48%), radial-gradient(circle at 14% 78%, rgba(16, 185, 129, 0.10) 0%, transparent 52%)",
      subtleAuraGradient:
        "radial-gradient(ellipse 92% 45% at 50% -10%, rgba(20, 184, 166, 0.16) 0%, rgba(16, 185, 129, 0.05) 48%, transparent 78%)",
      buttonGradient:
        "linear-gradient(135deg, #0D9488 0%, #059669 58%, #047857 100%)",
      emblemGradient:
        "linear-gradient(145deg, #0F172A 0%, #064E3B 55%, #0D9488 100%)",
      emblemRing: "rgba(13, 148, 136, 0.26)",
      emblemHalo: "rgba(20, 184, 166, 0.14)",
      emblemGlow: "0 10px 28px rgba(13, 148, 136, 0.24)",
      buttonGlow: "0 6px 18px rgba(5, 150, 105, 0.26)",
      liveDot: "#10B981",
      copyBg: "#0D9488",
      tintHex: "#059669",
    },
    dark: {
      accent: "#10B981",
      accentContrast: "#041A13",
      techCyan: "#2DD4BF",
      techSoft: "rgba(45, 212, 191, 0.14)",
      techBorder: "rgba(45, 212, 191, 0.30)",
      rowHighlight: "rgba(45, 212, 191, 0.10)",
      stageGradient:
        "radial-gradient(ellipse 85% 55% at 50% -8%, rgba(20, 184, 166, 0.26) 0%, rgba(16, 185, 129, 0.14) 40%, transparent 74%), radial-gradient(circle at 86% 24%, rgba(6, 182, 212, 0.16) 0%, transparent 48%), radial-gradient(circle at 14% 78%, rgba(16, 185, 129, 0.12) 0%, transparent 52%)",
      subtleAuraGradient:
        "radial-gradient(ellipse 92% 45% at 50% -10%, rgba(20, 184, 166, 0.20) 0%, rgba(16, 185, 129, 0.08) 46%, transparent 78%)",
      buttonGradient:
        "linear-gradient(135deg, #2DD4BF 0%, #10B981 58%, #059669 100%)",
      emblemGradient:
        "linear-gradient(145deg, #09131C 0%, #064E3B 55%, #0D9488 100%)",
      emblemRing: "rgba(45, 212, 191, 0.36)",
      emblemHalo: "rgba(20, 184, 166, 0.16)",
      emblemGlow: "0 12px 32px rgba(45, 212, 191, 0.28)",
      buttonGlow: "0 6px 20px rgba(16, 185, 129, 0.30)",
      liveDot: "#34D399",
      copyBg: "#0D9488",
      tintHex: "#2DD4BF",
    },
  },
  quantum: {
    light: {
      accent: "#4F46E5",
      accentContrast: "#ffffff",
      techCyan: "#6366F1",
      techSoft: "rgba(99, 102, 241, 0.10)",
      techBorder: "rgba(99, 102, 241, 0.24)",
      rowHighlight: "rgba(99, 102, 241, 0.06)",
      stageGradient:
        "radial-gradient(ellipse 85% 55% at 50% -8%, rgba(129, 140, 248, 0.24) 0%, rgba(99, 102, 241, 0.09) 44%, transparent 74%), radial-gradient(circle at 86% 24%, rgba(168, 85, 247, 0.14) 0%, transparent 48%), radial-gradient(circle at 14% 78%, rgba(59, 130, 246, 0.12) 0%, transparent 52%)",
      subtleAuraGradient:
        "radial-gradient(ellipse 92% 45% at 50% -10%, rgba(129, 140, 248, 0.18) 0%, rgba(99, 102, 241, 0.06) 48%, transparent 78%)",
      buttonGradient:
        "linear-gradient(135deg, #6366F1 0%, #4F46E5 58%, #4338CA 100%)",
      emblemGradient:
        "linear-gradient(145deg, #0F172A 0%, #312E81 55%, #4F46E5 100%)",
      emblemRing: "rgba(99, 102, 241, 0.26)",
      emblemHalo: "rgba(129, 140, 248, 0.16)",
      emblemGlow: "0 10px 28px rgba(79, 70, 229, 0.24)",
      buttonGlow: "0 6px 18px rgba(79, 70, 229, 0.26)",
      liveDot: "#6366F1",
      copyBg: "#4F46E5",
      tintHex: "#4F46E5",
    },
    dark: {
      accent: "#818CF8",
      accentContrast: "#0B0D26",
      techCyan: "#A5B4FC",
      techSoft: "rgba(129, 140, 248, 0.15)",
      techBorder: "rgba(129, 140, 248, 0.30)",
      rowHighlight: "rgba(129, 140, 248, 0.10)",
      stageGradient:
        "radial-gradient(ellipse 85% 55% at 50% -8%, rgba(129, 140, 248, 0.26) 0%, rgba(99, 102, 241, 0.14) 40%, transparent 74%), radial-gradient(circle at 86% 24%, rgba(168, 85, 247, 0.18) 0%, transparent 48%), radial-gradient(circle at 14% 78%, rgba(56, 189, 248, 0.12) 0%, transparent 52%)",
      subtleAuraGradient:
        "radial-gradient(ellipse 92% 45% at 50% -10%, rgba(129, 140, 248, 0.20) 0%, rgba(99, 102, 241, 0.08) 46%, transparent 78%)",
      buttonGradient:
        "linear-gradient(135deg, #A5B4FC 0%, #818CF8 55%, #6366F1 100%)",
      emblemGradient:
        "linear-gradient(145deg, #090D1A 0%, #312E81 55%, #6366F1 100%)",
      emblemRing: "rgba(129, 140, 248, 0.36)",
      emblemHalo: "rgba(129, 140, 248, 0.16)",
      emblemGlow: "0 12px 32px rgba(129, 140, 248, 0.28)",
      buttonGlow: "0 6px 20px rgba(99, 102, 241, 0.30)",
      liveDot: "#818CF8",
      copyBg: "#6366F1",
      tintHex: "#818CF8",
    },
  },
  titanium: {
    light: {
      accent: "#18181B",
      accentContrast: "#ffffff",
      techCyan: "#3F3F46",
      techSoft: "rgba(24, 24, 27, 0.07)",
      techBorder: "rgba(24, 24, 27, 0.16)",
      rowHighlight: "rgba(24, 24, 27, 0.05)",
      stageGradient:
        "radial-gradient(ellipse 85% 55% at 50% -8%, rgba(148, 163, 184, 0.24) 0%, rgba(100, 116, 139, 0.08) 44%, transparent 74%), radial-gradient(circle at 86% 24%, rgba(71, 85, 105, 0.10) 0%, transparent 48%)",
      subtleAuraGradient:
        "radial-gradient(ellipse 92% 45% at 50% -10%, rgba(148, 163, 184, 0.16) 0%, rgba(100, 116, 139, 0.05) 48%, transparent 78%)",
      buttonGradient:
        "linear-gradient(135deg, #3F3F46 0%, #27272A 58%, #18181B 100%)",
      emblemGradient:
        "linear-gradient(145deg, #27272A 0%, #18181B 60%, #09090B 100%)",
      emblemRing: "rgba(39, 39, 42, 0.22)",
      emblemHalo: "rgba(113, 113, 122, 0.12)",
      emblemGlow: "0 10px 26px rgba(9, 9, 11, 0.20)",
      buttonGlow: "0 6px 16px rgba(9, 9, 11, 0.22)",
      liveDot: "#27272A",
      copyBg: "#27272A",
      tintHex: "#27272A",
    },
    dark: {
      accent: "#E4E4E7",
      accentContrast: "#09090B",
      techCyan: "#E4E4E7",
      techSoft: "rgba(228, 228, 231, 0.11)",
      techBorder: "rgba(228, 228, 231, 0.24)",
      rowHighlight: "rgba(228, 228, 231, 0.08)",
      stageGradient:
        "radial-gradient(ellipse 85% 55% at 50% -8%, rgba(203, 213, 225, 0.16) 0%, rgba(148, 163, 184, 0.07) 42%, transparent 74%), radial-gradient(circle at 86% 24%, rgba(100, 116, 139, 0.12) 0%, transparent 48%)",
      subtleAuraGradient:
        "radial-gradient(ellipse 92% 45% at 50% -10%, rgba(203, 213, 225, 0.12) 0%, rgba(148, 163, 184, 0.04) 48%, transparent 78%)",
      buttonGradient:
        "linear-gradient(135deg, #52525B 0%, #3F3F46 58%, #27272A 100%)",
      emblemGradient:
        "linear-gradient(145deg, #3F3F46 0%, #18181B 60%, #09090B 100%)",
      emblemRing: "rgba(228, 228, 231, 0.28)",
      emblemHalo: "rgba(228, 228, 231, 0.10)",
      emblemGlow: "0 12px 28px rgba(0, 0, 0, 0.45)",
      buttonGlow: "0 6px 18px rgba(0, 0, 0, 0.35)",
      liveDot: "#E4E4E7",
      copyBg: "#3F3F46",
      tintHex: "#E4E4E7",
    },
  },
  amber: {
    light: {
      accent: "#D97706",
      accentContrast: "#ffffff",
      techCyan: "#B45309",
      techSoft: "rgba(217, 119, 6, 0.11)",
      techBorder: "rgba(217, 119, 6, 0.25)",
      rowHighlight: "rgba(217, 119, 6, 0.06)",
      stageGradient:
        "radial-gradient(ellipse 85% 55% at 50% -8%, rgba(251, 191, 36, 0.22) 0%, rgba(217, 119, 6, 0.08) 44%, transparent 74%), radial-gradient(circle at 86% 24%, rgba(249, 115, 22, 0.13) 0%, transparent 48%)",
      subtleAuraGradient:
        "radial-gradient(ellipse 92% 45% at 50% -10%, rgba(251, 191, 36, 0.16) 0%, rgba(217, 119, 6, 0.05) 48%, transparent 78%)",
      buttonGradient:
        "linear-gradient(135deg, #F59E0B 0%, #D97706 58%, #B45309 100%)",
      emblemGradient:
        "linear-gradient(145deg, #18181B 0%, #78350F 55%, #D97706 100%)",
      emblemRing: "rgba(217, 119, 6, 0.26)",
      emblemHalo: "rgba(245, 158, 11, 0.14)",
      emblemGlow: "0 10px 28px rgba(217, 119, 6, 0.24)",
      buttonGlow: "0 6px 18px rgba(217, 119, 6, 0.26)",
      liveDot: "#F59E0B",
      copyBg: "#D97706",
      tintHex: "#D97706",
    },
    dark: {
      accent: "#F59E0B",
      accentContrast: "#1C1002",
      techCyan: "#FBBF24",
      techSoft: "rgba(245, 158, 11, 0.14)",
      techBorder: "rgba(245, 158, 11, 0.30)",
      rowHighlight: "rgba(245, 158, 11, 0.10)",
      stageGradient:
        "radial-gradient(ellipse 85% 55% at 50% -8%, rgba(245, 158, 11, 0.24) 0%, rgba(234, 88, 12, 0.12) 42%, transparent 74%), radial-gradient(circle at 86% 24%, rgba(251, 191, 36, 0.14) 0%, transparent 48%)",
      subtleAuraGradient:
        "radial-gradient(ellipse 92% 45% at 50% -10%, rgba(245, 158, 11, 0.18) 0%, rgba(234, 88, 12, 0.07) 48%, transparent 78%)",
      buttonGradient:
        "linear-gradient(135deg, #FBBF24 0%, #F59E0B 58%, #D97706 100%)",
      emblemGradient:
        "linear-gradient(145deg, #111827 0%, #78350F 55%, #D97706 100%)",
      emblemRing: "rgba(245, 158, 11, 0.34)",
      emblemHalo: "rgba(245, 158, 11, 0.15)",
      emblemGlow: "0 12px 30px rgba(245, 158, 11, 0.26)",
      buttonGlow: "0 6px 20px rgba(245, 158, 11, 0.28)",
      liveDot: "#FBBF24",
      copyBg: "#D97706",
      tintHex: "#FBBF24",
    },
  },
};

export type BrandColors = BaseSchemeTokens & PresetTokens;

export function resolveColorScheme(
  mode: ThemeMode,
  systemScheme: "light" | "dark" | null | undefined,
): "light" | "dark" {
  if (mode === "light" || mode === "dark") return mode;
  return systemScheme === "dark" ? "dark" : "light";
}

export function useBrandColors(
  overrideMode?: ThemeMode,
  overridePreset?: ThemePreset,
) {
  const systemScheme = useColorScheme();
  const subscribedPreset = useSyncExternalStore(
    subscribePreset,
    getActiveThemePreset,
    getActiveThemePreset,
  );
  const preset = overridePreset ?? subscribedPreset;
  const scheme = overrideMode
    ? resolveColorScheme(overrideMode, systemScheme)
    : systemScheme === "dark"
      ? "dark"
      : "light";

  return {
    scheme,
    preset,
    isDark: scheme === "dark",
    brand: {
      ...baseSchemes[scheme],
      ...presetPalettes[preset][scheme],
    } as BrandColors,
  };
}
