import { Platform, type TextStyle } from "react-native";
import { colors } from "./colors";

const monoFont = Platform.select({
  ios: "Menlo",
  android: "monospace",
  default: "monospace",
});

/**
 * Apple HIG semantic type ramp.
 * Dynamic Type stays enabled (never disable allowFontScaling).
 */
export const type = {
  largeTitle: {
    fontSize: 34,
    lineHeight: 41,
    fontWeight: "700",
    letterSpacing: -0.4,
    color: colors.label,
  },
  title: {
    fontSize: 22,
    lineHeight: 28,
    fontWeight: "600",
    letterSpacing: -0.2,
    color: colors.label,
  },
  title3: {
    fontSize: 20,
    lineHeight: 25,
    fontWeight: "600",
    letterSpacing: -0.2,
    color: colors.label,
  },
  headline: {
    fontSize: 17,
    lineHeight: 22,
    fontWeight: "600",
    color: colors.label,
  },
  body: {
    fontSize: 17,
    lineHeight: 22,
    fontWeight: "400",
    color: colors.label,
  },
  callout: {
    fontSize: 16,
    lineHeight: 21,
    fontWeight: "400",
    color: colors.label,
  },
  subhead: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: "400",
    color: colors.secondaryLabel,
  },
  footnote: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: "400",
    color: colors.secondaryLabel,
  },
  caption: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "500",
    color: colors.secondaryLabel,
  },
  mono: {
    fontSize: 15,
    lineHeight: 22,
    fontWeight: "500",
    fontFamily: monoFont,
    fontVariant: ["tabular-nums"],
    color: colors.label,
  },
  telemetry: {
    fontSize: 11,
    lineHeight: 15,
    fontWeight: "600",
    letterSpacing: 0.9,
    fontFamily: monoFont,
    fontVariant: ["tabular-nums"],
    color: colors.secondaryLabel,
  },
  metric: {
    fontSize: 24,
    lineHeight: 28,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
    color: colors.label,
  },
} as const satisfies Record<string, TextStyle>;

export type TypeVariant = keyof typeof type;
