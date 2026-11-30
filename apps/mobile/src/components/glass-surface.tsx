import { BlurView } from "expo-blur";
import {
  GlassView,
  isGlassEffectAPIAvailable,
  isLiquidGlassAvailable,
} from "expo-glass-effect";
import { type ReactNode, useEffect, useState } from "react";
import {
  AccessibilityInfo,
  type StyleProp,
  useColorScheme,
  View,
  type ViewStyle,
} from "react-native";
import { colors, radius, shadows, useBrandColors } from "@/theme";

const supportsLiquidGlass =
  process.env.EXPO_OS === "ios" &&
  isLiquidGlassAvailable() &&
  isGlassEffectAPIAvailable();

export function GlassSurface({
  children,
  interactive = false,
  cornerRadius = radius.lg,
  style,
}: {
  children: ReactNode;
  interactive?: boolean;
  cornerRadius?: number;
  style?: StyleProp<ViewStyle>;
}) {
  useColorScheme();
  const { brand } = useBrandColors();
  const [reduceTransparency, setReduceTransparency] = useState(false);

  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceTransparencyEnabled().then((enabled) => {
      if (active) setReduceTransparency(enabled);
    });
    const sub = AccessibilityInfo.addEventListener(
      "reduceTransparencyChanged",
      (enabled) => setReduceTransparency(enabled),
    );
    return () => {
      active = false;
      sub.remove();
    };
  }, []);

  const baseRadiusStyle: ViewStyle = {
    borderRadius: cornerRadius,
    borderCurve: "continuous",
  };

  if (reduceTransparency) {
    return (
      <View
        style={[
          baseRadiusStyle,
          {
            backgroundColor: colors.secondaryGroupedBackground,
            borderWidth: 1,
            borderColor: brand.hairline,
            boxShadow: shadows.card,
          },
          style,
        ]}
      >
        {children}
      </View>
    );
  }

  if (supportsLiquidGlass) {
    // GlassView clips itself via borderRadius + borderCurve; never set overflow: "hidden".
    return (
      <GlassView
        isInteractive={interactive}
        style={[
          baseRadiusStyle,
          {
            boxShadow: shadows.card,
          },
          style,
        ]}
      >
        {children}
      </GlassView>
    );
  }

  if (process.env.EXPO_OS === "ios") {
    return (
      <BlurView
        tint="systemMaterial"
        intensity={80}
        style={[
          baseRadiusStyle,
          {
            overflow: "hidden",
            borderWidth: 1,
            borderColor: brand.hairline,
            boxShadow: shadows.card,
          },
          style,
        ]}
      >
        {children}
      </BlurView>
    );
  }

  // Android Material 3 elevated container surface (avoids expensive per-frame BlurView on Android).
  return (
    <View
      style={[
        baseRadiusStyle,
        {
          backgroundColor: colors.secondaryGroupedBackground,
          borderWidth: 1,
          borderColor: brand.hairline,
          boxShadow: shadows.raised,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}
