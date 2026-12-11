import { StyleSheet, View } from "react-native";
import Animated, { useReducedMotion } from "react-native-reanimated";
import { radius, type ThemeMode, useBrandColors } from "@/theme";
import { type AppSymbolName, SymbolIcon } from "./symbol-icon";

const HALO_PULSE = {
  "0%": { transform: [{ scale: 0.96 }], opacity: 0.42 },
  "50%": { transform: [{ scale: 1.07 }], opacity: 0.85 },
  "100%": { transform: [{ scale: 0.96 }], opacity: 0.42 },
};

/**
 * Keyora precision optical emblem for Auth & Unlock hero stages.
 * Uses UI-thread Reanimated 4 CSS keyframes and strictly honors Reduce Motion.
 */
export function VaultEmblem({
  icon = "key.fill",
  size = 72,
  iconSize = 30,
  themeMode,
}: {
  icon?: AppSymbolName;
  size?: number;
  iconSize?: number;
  themeMode?: ThemeMode;
}) {
  const { brand } = useBrandColors(themeMode);
  const reducedMotion = useReducedMotion();

  const outerRingSize = size + 36;
  const innerRingSize = size + 16;

  return (
    <View
      style={[styles.stage, { width: outerRingSize, height: outerRingSize }]}
    >
      <Animated.View
        pointerEvents="none"
        style={[
          styles.haloRing,
          {
            width: outerRingSize,
            height: outerRingSize,
            borderRadius: outerRingSize / 2,
            borderColor: brand.emblemRing,
            backgroundColor: brand.emblemHalo,
          },
          !reducedMotion && {
            animationName: HALO_PULSE,
            animationDuration: "3.8s",
            animationTimingFunction: "ease-in-out",
            animationIterationCount: "infinite",
          },
        ]}
      />
      <View
        pointerEvents="none"
        style={[
          styles.precisionRing,
          {
            width: innerRingSize,
            height: innerRingSize,
            borderRadius: radius.xl + 6,
            borderColor: brand.techBorder,
          },
        ]}
      />
      <View
        style={[
          styles.core,
          {
            width: size,
            height: size,
            borderRadius: radius.xl,
            experimental_backgroundImage: brand.emblemGradient,
            borderColor: brand.specularBorder,
            boxShadow: brand.emblemGlow,
          },
        ]}
      >
        <SymbolIcon
          name={icon}
          size={iconSize}
          color="#ffffff"
          weight="semibold"
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  stage: {
    alignItems: "center",
    justifyContent: "center",
  },
  haloRing: {
    position: "absolute",
    borderWidth: 1,
  },
  precisionRing: {
    position: "absolute",
    borderCurve: "continuous",
    borderWidth: 1,
  },
  core: {
    borderCurve: "continuous",
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
});
