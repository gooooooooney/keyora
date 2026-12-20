import {
  DarkTheme,
  DefaultTheme,
  ThemeProvider,
} from "expo-router/react-navigation";
import { Stack } from "expo-router/stack";
import * as ScreenCapture from "expo-screen-capture";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  Image,
  StyleSheet,
  View,
} from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { useReducedMotion } from "react-native-reanimated";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { FeedbackToast } from "@/components/feedback-toast";
import { ThemedText } from "@/components/themed-text";
import { WasmArgon2Host } from "@/crypto/WasmArgon2Host";
import { useMobileSession } from "@/session/use-mobile-session";
import {
  applySystemColorScheme,
  colors,
  spacing,
  useBrandColors,
} from "@/theme";

void SplashScreen.preventAutoHideAsync().catch(() => {
  // Ignore when already hidden (e.g. Fast Refresh or Expo Go reloads).
});

SplashScreen.setOptions({
  duration: 280,
  fade: true,
});

const SPLASH_HOLD_TIMEOUT_MS = 1200;

const splashIconLight = require("../../assets/splash-icon.png");
const splashIconDark = require("../../assets/splash-icon-dark.png");

export default function RootLayout() {
  const {
    phase,
    vault,
    themeMode,
    preventScreenCapture,
    error,
    notice,
    bootstrap,
    handleAppBackground,
    handleAppForeground,
    clearFeedback,
  } = useMobileSession();

  const { isDark } = useBrandColors(themeMode);
  const reducedMotion = useReducedMotion();
  const isUnlocked =
    (phase === "signed-in" || phase === "offline") && vault.kind === "open";

  const [rootLaidOut, setRootLaidOut] = useState(false);
  const [splashTimedOut, setSplashTimedOut] = useState(false);
  const splashHiddenRef = useRef(false);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  useEffect(() => {
    applySystemColorScheme(themeMode);
  }, [themeMode]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setSplashTimedOut(true);
    }, SPLASH_HOLD_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, []);

  const hideSplashIfReady = useCallback(() => {
    if (splashHiddenRef.current) return;
    if (!rootLaidOut) return;
    if (phase === "booting" && !splashTimedOut) return;
    splashHiddenRef.current = true;
    try {
      SplashScreen.hide();
    } catch {
      // Ignore if native splash is already dismissed.
    }
  }, [phase, rootLaidOut, splashTimedOut]);

  useEffect(() => {
    hideSplashIfReady();
  }, [hideSplashIfReady]);

  const handleRootLayout = useCallback(() => {
    if (!rootLaidOut) {
      setRootLaidOut(true);
    }
  }, [rootLaidOut]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (nextState) => {
      if (nextState === "background" || nextState === "inactive") {
        handleAppBackground();
      } else if (nextState === "active") {
        void handleAppForeground();
      }
    });
    return () => subscription.remove();
  }, [handleAppBackground, handleAppForeground]);

  useEffect(() => {
    if (
      preventScreenCapture &&
      (vault.kind === "open" || vault.kind === "recovery")
    ) {
      void ScreenCapture.preventScreenCaptureAsync();
      return () => {
        void ScreenCapture.allowScreenCaptureAsync();
      };
    }
    void ScreenCapture.allowScreenCaptureAsync();
    return undefined;
  }, [preventScreenCapture, vault.kind]);

  const activeToastMessage = error ?? notice;
  const activeToastKind = error ? "error" : "notice";

  return (
    <GestureHandlerRootView style={styles.root} onLayout={handleRootLayout}>
      <SafeAreaProvider>
        <ThemeProvider value={isDark ? DarkTheme : DefaultTheme}>
          <StatusBar style={isDark ? "light" : "dark"} />
          {!isUnlocked ? <WasmArgon2Host /> : null}

          {phase === "booting" ? (
            <View
              style={[
                styles.booting,
                { backgroundColor: isDark ? "#000000" : "#ffffff" },
              ]}
            >
              <Image
                source={isDark ? splashIconDark : splashIconLight}
                style={styles.bootMark}
                resizeMode="contain"
                accessibilityIgnoresInvertColors
              />
              <View style={styles.bootStatus}>
                <ActivityIndicator
                  size="small"
                  color={colors.secondaryLabel as string}
                />
                <ThemedText variant="footnote" style={styles.bootCaption}>
                  正在恢复安全会话…
                </ThemedText>
              </View>
            </View>
          ) : (
            <Stack
              screenOptions={{
                animation: reducedMotion ? "fade" : "default",
                headerBackButtonDisplayMode: "minimal",
              }}
            >
              <Stack.Protected guard={isUnlocked}>
                <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
                <Stack.Screen
                  name="record/[id]"
                  options={{
                    presentation: "formSheet",
                    sheetGrabberVisible: true,
                    sheetAllowedDetents: [0.65, 1.0],
                    headerShown: false,
                    contentStyle: { backgroundColor: "transparent" },
                  }}
                />
                <Stack.Screen
                  name="record/edit"
                  options={{
                    presentation: "formSheet",
                    sheetGrabberVisible: true,
                    sheetAllowedDetents: [0.85, 1.0],
                    headerShown: false,
                    contentStyle: { backgroundColor: "transparent" },
                  }}
                />
                <Stack.Screen
                  name="folder-sheet"
                  options={{
                    presentation: "formSheet",
                    sheetGrabberVisible: true,
                    sheetAllowedDetents: [0.65, 1.0],
                    headerShown: false,
                    contentStyle: { backgroundColor: "transparent" },
                  }}
                />
                <Stack.Screen
                  name="account-security"
                  options={{
                    presentation: "formSheet",
                    sheetGrabberVisible: true,
                    sheetAllowedDetents: [0.75, 1.0],
                    headerShown: false,
                    contentStyle: { backgroundColor: "transparent" },
                  }}
                />
              </Stack.Protected>

              <Stack.Protected guard={!isUnlocked}>
                <Stack.Screen name="(auth)" options={{ headerShown: false }} />
              </Stack.Protected>

              <Stack.Screen
                name="diagnostics"
                options={{
                  presentation: "formSheet",
                  sheetGrabberVisible: true,
                  sheetAllowedDetents: [0.75, 1.0],
                  headerShown: false,
                  contentStyle: { backgroundColor: "transparent" },
                }}
              />
            </Stack>
          )}

          <FeedbackToast
            message={activeToastMessage}
            kind={activeToastKind}
            onDismiss={clearFeedback}
          />
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  booting: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  bootMark: {
    width: 132,
    height: 132,
  },
  bootStatus: {
    position: "absolute",
    bottom: 72,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
  },
  bootCaption: {
    color: colors.secondaryLabel,
  },
});
