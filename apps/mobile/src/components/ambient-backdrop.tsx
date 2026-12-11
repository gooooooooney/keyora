import { StyleSheet, View } from "react-native";
import { type ThemeMode, useBrandColors } from "@/theme";

const RETICLE_ROWS = [0, 1, 2, 3];
const RETICLE_COLS = [0, 1, 2, 3, 4, 5, 6];

/**
 * Full-bleed precision atmospheric backdrop using React Native New Architecture
 * CSS gradients (experimental_backgroundImage) — zero extra native dependencies.
 *
 * - "stage": rich Ice Cyan / Cobalt radial aura + subtle optical dot matrix for Auth screens
 * - "subtle": restrained top-edge atmospheric glow for internal Vault / Folders / Search screens
 */
export function AmbientBackdrop({
  variant = "subtle",
  themeMode,
}: {
  variant?: "stage" | "subtle";
  themeMode?: ThemeMode;
}) {
  const { isDark, brand } = useBrandColors(themeMode);

  if (variant === "subtle") {
    return (
      <View
        pointerEvents="none"
        style={[
          styles.subtleAura,
          { experimental_backgroundImage: brand.subtleAuraGradient },
        ]}
      >
        {isDark ? (
          <View style={styles.subtleGrid}>
            {RETICLE_ROWS.slice(0, 3).map((row) => (
              <View key={row} style={styles.dotRow}>
                {RETICLE_COLS.map((col) => (
                  <View
                    key={col}
                    style={[
                      styles.dot,
                      { backgroundColor: brand.dotMatrixColor },
                    ]}
                  />
                ))}
              </View>
            ))}
          </View>
        ) : null}
      </View>
    );
  }

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <View
        style={[
          StyleSheet.absoluteFill,
          { experimental_backgroundImage: brand.stageGradient },
        ]}
      />
      <View style={styles.reticleWrap}>
        <View
          style={[
            styles.orbitalRingOuter,
            { borderColor: brand.dotMatrixColor },
          ]}
        />
        <View
          style={[
            styles.orbitalRingInner,
            { borderColor: brand.dotMatrixColor },
          ]}
        />
        <View style={styles.dotGrid}>
          {RETICLE_ROWS.map((row) => (
            <View key={row} style={styles.dotRow}>
              {RETICLE_COLS.map((col) => (
                <View
                  key={col}
                  style={[
                    styles.dot,
                    { backgroundColor: brand.dotMatrixColor },
                  ]}
                />
              ))}
            </View>
          ))}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  subtleAura: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 260,
    alignItems: "center",
  },
  subtleGrid: {
    marginTop: 24,
    gap: 36,
    opacity: 0.65,
  },
  reticleWrap: {
    position: "absolute",
    top: 36,
    left: 0,
    right: 0,
    height: 260,
    alignItems: "center",
    justifyContent: "center",
  },
  orbitalRingOuter: {
    position: "absolute",
    width: 300,
    height: 300,
    borderRadius: 150,
    borderWidth: StyleSheet.hairlineWidth,
  },
  orbitalRingInner: {
    position: "absolute",
    width: 204,
    height: 204,
    borderRadius: 102,
    borderWidth: StyleSheet.hairlineWidth,
  },
  dotGrid: {
    gap: 34,
    opacity: 0.9,
  },
  dotRow: {
    flexDirection: "row",
    gap: 34,
  },
  dot: {
    width: 2.5,
    height: 2.5,
    borderRadius: 1.25,
  },
});
