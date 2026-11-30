import {
  DarkTheme,
  DefaultTheme,
  ThemeProvider,
} from "expo-router/react-navigation";
import { Stack } from "expo-router/stack";
import * as ScreenCapture from "expo-screen-capture";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { AppState, StyleSheet, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { useReducedMotion } from "react-native-reanimated";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { FeedbackToast } from "@/components/feedback-toast";
import { StateView } from "@/components/state-view";
import { WasmArgon2Host } from "@/crypto/WasmArgon2Host";
import { useMobileSession } from "@/session/use-mobile-session";
import { colors, useBrandColors } from "@/theme";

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
  const isUnlocked = phase === "signed-in" && vault.kind === "open";

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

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
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <ThemeProvider value={isDark ? DarkTheme : DefaultTheme}>
          <StatusBar style={isDark ? "light" : "dark"} />
          {!isUnlocked ? <WasmArgon2Host /> : null}

          {phase === "booting" ? (
            <View
              style={[
                styles.booting,
                { backgroundColor: colors.systemBackground },
              ]}
            >
              <StateView
                kind="loading"
                title="正在恢复安全会话"
                message="正在检查本地安全存储与加密环境…"
              />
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
    justifyContent: "center",
  },
});
