export type ThemeMode = "system" | "light" | "dark";

export type ColorPalette = {
  background: string;
  surface: string;
  surfaceMuted: string;
  border: string;
  text: string;
  textMuted: string;
  primary: string;
  primaryText: string;
  danger: string;
  dangerSurface: string;
  warning: string;
  warningSurface: string;
  success: string;
  badgeBg: string;
};

export const lightPalette: ColorPalette = {
  background: "#ffffff",
  surface: "#fafafa",
  surfaceMuted: "#f4f4f5",
  border: "#e4e4e7",
  text: "#09090b",
  textMuted: "#71717a",
  primary: "#18181b",
  primaryText: "#fafafa",
  danger: "#dc2626",
  dangerSurface: "#fef2f2",
  warning: "#b45309",
  warningSurface: "#fffbeb",
  success: "#15803d",
  badgeBg: "#f4f4f5",
};

export const darkPalette: ColorPalette = {
  background: "#09090b",
  surface: "#111113",
  surfaceMuted: "#18181b",
  border: "#27272a",
  text: "#fafafa",
  textMuted: "#a1a1aa",
  primary: "#fafafa",
  primaryText: "#09090b",
  danger: "#f87171",
  dangerSurface: "#2a1215",
  warning: "#fbbf24",
  warningSurface: "#29200d",
  success: "#4ade80",
  badgeBg: "#27272a",
};

export function resolvePalette(
  mode: ThemeMode,
  systemScheme: "light" | "dark" | null | undefined,
): { palette: ColorPalette; isDark: boolean } {
  const isDark =
    mode === "dark" || (mode === "system" && systemScheme === "dark");
  return { palette: isDark ? darkPalette : lightPalette, isDark };
}
